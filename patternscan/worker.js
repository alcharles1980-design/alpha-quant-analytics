// Chart Pattern Scan: the Worker in front of the scan container (AQA v794, 13 Dec 2026).
//
// Albert, 13 Dec 2026: a page where he types a ticker and taps Scan, running the research lab's pattern scan (trendlines, the lab
// scanner, the outside pattern libraries, trend states) on several time frames; results kept only for the day.
//
//   GET  /api/scan?sym=SYM          the day's result if there is one, else the state of a scan in progress ('none' if neither)
//   POST /api/scan {sym, again}     start a scan (a cached result is returned instead unless again=true); counts toward the limit
//   GET  /api/img/DAY/SYM/KIND      a chart (WebP) of that day's scan
//   GET  /api/usage                 scans started today and the daily limit
//
// Results live in KV (namespace aqa-pattern-scan) until 4 am ET the next day; a "day" runs 4 am to 4 am ET. At most DAILY_LIMIT
// scans a day are started (a cached result costs nothing). The Alpaca key is AQA's own (rpc get_app_client_keys, read with the
// app's public key, as the app itself does); it goes to the container with each run and is never stored here. No Supabase writes.
import { Container } from '@cloudflare/containers';

export class Scanner extends Container {
  defaultPort = 8080;
  sleepAfter = '90s';   // the page polls every few seconds while a scan runs, which keeps it awake
  enableInternet = true;

  // Before going to sleep (v795): a phone that locks or leaves the page stops polling, so the container could sleep with a scan
  // still running or a finished result nobody collected (it lives only in the container's memory). Store finished results and
  // errors in KV, stay awake while a scan runs, and only then stop.
  async onActivityExpired() {
    if (!this.container.running) return;
    let jobs = [];
    try { jobs = await (await this.containerFetch('http://scanner/jobs')).json(); } catch (e) { jobs = []; }
    const now = Date.now();
    let busy = false;
    for (const jb of jobs || []) {
      if (jb.state === 'running') { busy = true; continue; }
      try {
        const s = await (await this.containerFetch(`http://scanner/status?sym=${encodeURIComponent(jb.sym)}`)).json();
        if (s.state === 'done') await store(this.env, scanDay(now), jb.sym, s, nextFourAm(now), jb.day);
        else if (s.state === 'error') await keepError(this.env, jb.day || scanDay(now), jb.sym, s.error);
        await this.containerFetch(`http://scanner/ack?sym=${encodeURIComponent(jb.sym)}`, { method: 'POST' });
      } catch (e) { busy = true; }        // could not collect it: try again at the next expiry rather than lose it
    }
    console.log(`scanner idle check: ${(jobs || []).length} job(s); ${busy ? 'staying awake' : 'stopping'}`);
    if (busy) { this.renewActivityTimeout(); return; }
    await this.stop();
  }
}

const SYM_RE = /^[A-Z]{1,5}(\.[A-Z])?$/;
const KIND_RE = /^(30m|1h|4h|1D|1W|1M|1Y)_(lab|libs)$/;   // v795: one chart per time frame and source
const ORIGINS = ['https://alpha-quant-analytics.alcharles1980.workers.dev'];

function etParts(ms) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  const o = {}; for (const p of f.formatToParts(new Date(ms))) o[p.type] = p.value;
  return o;
}
// the scan day: the ET date of (now - 4 h), so 00:00-03:59 ET still belongs to the previous day
function scanDay(ms) { const o = etParts(ms - 4 * 3600e3); return `${o.year}-${o.month}-${o.day}`; }
// epoch seconds of the next 04:00 ET (DST-safe: found by stepping, not by a fixed offset)
function nextFourAm(ms) {
  const day = scanDay(ms);
  // start from 08:00 UTC the next calendar day (03:00 or 04:00 ET) and step to the first minute whose scan day differs
  const [y, m, d] = day.split('-').map(Number);
  let t = Date.UTC(y, m - 1, d + 1, 7, 0, 0);
  while (scanDay(t) === day) t += 60e3;
  return Math.floor(t / 1000);
}

function cors(req) {
  const o = req.headers.get('Origin') || '';
  return { 'Access-Control-Allow-Origin': ORIGINS.includes(o) ? o : ORIGINS[0], 'Vary': 'Origin',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' };
}
function json(req, obj, status = 200, extra = {}) {
  return new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors(req), ...extra } });
}

async function alpacaKey(env) {
  const r = await fetch(`${env.SB_URL}/rest/v1/rpc/get_app_client_keys`, { method: 'POST',
    headers: { apikey: env.SB_ANON_KEY, Authorization: `Bearer ${env.SB_ANON_KEY}`, 'Content-Type': 'application/json' }, body: '{}' });
  if (!r.ok) throw new Error(`could not read the Alpaca key (database ${r.status})`);
  const kv = {};
  for (const x of (await r.json()) || []) kv[x.key] = x.value;     // rows of {key, value}
  const id = kv.alpaca_key, sec = kv.alpaca_secret;
  if (!id || !sec) throw new Error('the Alpaca key is not set in Settings');
  return { id, sec };
}

const scanner = (env) => env.SCANNER.getByName('scanner');

async function readDone(env, day, sym) {
  const r = await env.KV.get(`r:${day}:${sym}`, 'json');
  return r ? { state: 'done', day, ...r } : null;
}

// a finished run from the container: images to KV (binary), the rest as one JSON value
async function store(env, day, sym, j, exp, jobDay) {
  const kinds = [];
  for (const [k, im] of Object.entries(j.images || {})) {
    if (!KIND_RE.test(k) || !im) continue;
    const bin = Uint8Array.from(atob(im.b64), (c) => c.charCodeAt(0));
    await env.KV.put(`i:${day}:${sym}:${k}`, bin, { expiration: exp });
    kinds.push({ kind: k, w: im.w, h: im.h });
  }
  const val = { sym, made_at: new Date(Date.now()).toISOString(), seconds: j.seconds, images: kinds, result: j.result, expires: exp };
  await env.KV.put(`r:${day}:${sym}`, JSON.stringify(val), { expiration: exp });
  await env.KV.delete(`job:${day}:${sym}`);
  if (jobDay && jobDay !== day) await env.KV.delete(`job:${jobDay}:${sym}`);
  return { state: 'done', day, ...val };
}
// a failed scan the page was not there to see: kept on its job key so the next look says why
async function keepError(env, jobDay, sym, error) {
  const k = `job:${jobDay}:${sym}`;
  const job = await env.KV.get(k, 'json');
  if (job) await env.KV.put(k, JSON.stringify({ ...job, error: error || 'the scan failed' }), { expirationTtl: 900 });
}
// the job of a scan started today, or (for 15 minutes after 4 am ET) one started the day before
async function getJob(env, now, sym) {
  const day = scanDay(now);
  let job = await env.KV.get(`job:${day}:${sym}`, 'json');
  if (job) return { job, jobDay: day };
  const prev = scanDay(now - 15 * 60e3);
  if (prev !== day) { job = await env.KV.get(`job:${prev}:${sym}`, 'json'); if (job) return { job, jobDay: prev }; }
  return null;
}

async function usage(env, day) {
  return { day, used: Number(await env.KV.get(`n:${day}`)) || 0, limit: Number(env.DAILY_LIMIT) || 50 };
}

export default {
  async fetch(req, env, ctx) {
    const u = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) });
    const now = Date.now(), day = scanDay(now), exp = nextFourAm(now);

    if (u.pathname === '/api/usage') return json(req, await usage(env, day));

    const m = u.pathname.match(/^\/api\/img\/(\d{4}-\d{2}-\d{2})\/([A-Z.]{1,7})\/([0-9A-Za-z_]+)$/);
    if (m) {
      const v = await env.KV.get(`i:${m[1]}:${m[2]}:${m[3]}`, 'arrayBuffer');
      if (!v) return new Response('not found', { status: 404, headers: cors(req) });
      return new Response(v, { headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'private, max-age=3600', ...cors(req) } });
    }

    if (u.pathname !== '/api/scan') return json(req, { error: 'not found' }, 404);

    if (req.method === 'GET') {
      const sym = (u.searchParams.get('sym') || '').toUpperCase();
      if (!SYM_RE.test(sym)) return json(req, { error: 'bad ticker' }, 400);
      const jg = await getJob(env, now, sym);
      if (jg && jg.job.error) {                       // it failed while nobody was looking (stored before the container slept)
        await env.KV.delete(`job:${jg.jobDay}:${sym}`);
        return json(req, { state: 'error', error: jg.job.error, day });
      }
      if (jg) {                                      // a scan was started: ask the container (only then, so idle reads never wake it)
        const job = jg.job, jobDay = jg.jobDay;
        let s;
        try {
          s = await (await scanner(env).fetch(new Request(`http://scanner/status?sym=${encodeURIComponent(sym)}`))).json();
        } catch (e) {
          return json(req, { state: 'running', phase: 'starting', elapsed_s: Math.round((now - job.t) / 1000), note: 'the scanner is starting' });
        }
        if (s.state === 'done') {
          const out = await store(env, day, sym, s, exp, jobDay);
          try { await scanner(env).fetch(new Request(`http://scanner/ack?sym=${encodeURIComponent(sym)}`, { method: 'POST' })); } catch (e) { /* forgotten later anyway */ }
          return json(req, out);
        }
        if (s.state === 'error') { await env.KV.delete(`job:${jobDay}:${sym}`); return json(req, { state: 'error', error: s.error, day }); }
        if (s.state === 'running') return json(req, { state: 'running', phase: s.phase, elapsed_s: Math.round((now - job.t) / 1000) });
        // idle: the result may have been stored just before the container slept; otherwise it restarted and lost the scan
        const kept = await readDone(env, day, sym);
        if (kept && Date.parse(kept.made_at) >= job.t) { await env.KV.delete(`job:${jobDay}:${sym}`); return json(req, kept); }
        if (now - job.t > 20e3) { await env.KV.delete(`job:${jobDay}:${sym}`); return json(req, { state: 'error', error: 'the scan was interrupted; tap Scan again', day }); }
        return json(req, { state: 'running', phase: 'starting', elapsed_s: Math.round((now - job.t) / 1000) });
      }
      const done = await readDone(env, day, sym);
      if (done) return json(req, done);
      return json(req, { state: 'none', day, ...(await usage(env, day)) });
    }

    if (req.method === 'POST') {
      const o = req.headers.get('Origin');
      if (o && !ORIGINS.includes(o)) return json(req, { error: 'origin not allowed' }, 403);
      let b = {};
      try { b = await req.json(); } catch (e) { /* empty body */ }
      const sym = String(b.sym || '').toUpperCase();
      if (!SYM_RE.test(sym)) return json(req, { error: 'bad ticker' }, 400);
      if (!b.again) {
        const done = await readDone(env, day, sym);
        if (done) return json(req, done);
      }
      const jg = await getJob(env, now, sym), job = jg && !jg.job.error ? jg.job : null;
      if (job && now - job.t < 360e3) return json(req, { state: 'running', phase: 'running', elapsed_s: Math.round((now - job.t) / 1000) });
      const us = await usage(env, day);
      if (us.used >= us.limit) return json(req, { state: 'limit', error: `today's limit of ${us.limit} scans is used up; it resets at 4 am ET`, ...us }, 429);
      let key;
      try { key = await alpacaKey(env); } catch (e) { return json(req, { state: 'error', error: e.message }, 502); }
      let r;
      try {
        r = await scanner(env).fetch(new Request('http://scanner/run', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sym, day, key_id: key.id, secret: key.sec }) }));
      } catch (e) {
        return json(req, { state: 'error', error: `the scanner could not start (${String(e.message || e).slice(0, 120)}); try again in a minute` }, 503);
      }
      if (r.status !== 202) return json(req, { state: 'error', error: `the scanner refused (${r.status})` }, 502);
      await env.KV.put(`job:${day}:${sym}`, JSON.stringify({ t: now }), { expirationTtl: 900 });
      await env.KV.put(`n:${day}`, String(us.used + 1), { expiration: exp + 86400 });
      return json(req, { state: 'running', phase: 'queued', elapsed_s: 0, used: us.used + 1, limit: us.limit }, 202);
    }
    return json(req, { error: 'method not allowed' }, 405);
  },
};

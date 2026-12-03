// AQA database watchdog (Cloudflare Worker, cron every 5 minutes). Added Nov 24 2026 after the fourth freeze of the free
// (Nano) Supabase instance: the database goes from calm to unresponsive in about two minutes when its Disk IO budget runs out
// (baseline 5 MB/s), and stays frozen until someone restarts it (CLAUDE.md section 10).
//
// Every run:
//   1. Probe the database with a one-row read (up to 3 tries, 25 s apart, 20 s timeout each).
//   2. Two failed runs in a row (5+ minutes frozen) -> if Supabase says the project is ACTIVE_HEALTHY, restart it through the
//      Management API (at most once per 30 minutes) and push to the phone. Still down 15 minutes after that restart -> one
//      urgent push. Back up -> one "recovered" push.
//   3. When healthy: record the host's memory, swap, disk and CPU counters from the project's Metrics API into KV, so the
//      next freeze can be explained (Postgres's own statistics reset at every restart and never see swap).
//
// Secret: SUPABASE_ACCESS_TOKEN (a Supabase account access token), set in the Cloudflare dashboard on this Worker. Nothing
// else is stored here: the service key is fetched per run from the Management API and never written anywhere; the ntfy topic
// is read from app_config.ops_ntfy_topic (the one ops_push already uses) and cached in KV so a push works while the database
// is down. Without the token the watchdog only probes and records.
const REF = 'haeqzegdlwryvaecanrn';
const SB = 'https://' + REF + '.supabase.co';
const MGMT = 'https://api.supabase.com';
// Public anon key (the same one the app ships); the probe table is anon-readable.
const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhhZXF6ZWdkbHdyeXZhZWNhbnJuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQ3MTYxODAsImV4cCI6MjA5MDI5MjE4MH0.j3E_EZsiS4VmNjmXA90kKxL_DgPOV0Ku_DKwMDqGjgw';
const PROBE_URL = SB + '/rest/v1/cached_regime_meta?select=asof&limit=1';
const RESTART_GAP_MS = 30 * 60e3, ESCALATE_AFTER_MS = 15 * 60e3;

const sleep = ms => new Promise(r => setTimeout(r, ms));
const et = ms => new Intl.DateTimeFormat('en-GB', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms));
const mins = ms => Math.max(1, Math.round(ms / 60e3));

async function probe(fetchFn) {
  try {
    const r = await fetchFn(PROBE_URL, { headers: { apikey: ANON, Authorization: 'Bearer ' + ANON }, signal: AbortSignal.timeout(20000) });
    if (r.status === 200) { await r.text(); return { ok: true }; }
    return { ok: false, kind: r.status >= 500 ? 'down' : 'bad', status: r.status };
  } catch (e) { return { ok: false, kind: 'down', err: String(e && e.name || e).slice(0, 40) }; }
}

async function mgmt(fetchFn, tok, path, method, body) {
  try {
    const h = { Authorization: 'Bearer ' + tok }; if (body !== undefined) h['Content-Type'] = 'application/json';
    const r = await fetchFn(MGMT + path, { method: method || 'GET', headers: h, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20000) });
    const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (e) { }
    return { status: r.status, json: j };
  } catch (e) { return { status: 0, json: null }; }
}

async function serviceKey(fetchFn, tok) {
  const r = await mgmt(fetchFn, tok, '/v1/projects/' + REF + '/api-keys?reveal=true');
  if (r.status !== 200 || !Array.isArray(r.json)) return null;
  const sec = r.json.find(k => k.type === 'secret' && k.api_key && !/\*/.test(k.api_key));
  if (sec) return { key: sec.api_key, jwt: false };
  const leg = r.json.find(k => k.name === 'service_role' && k.api_key && !/\*/.test(k.api_key));
  return leg ? { key: leg.api_key, jwt: true } : null;
}

function keyHeaders(k) { return k.jwt ? { apikey: k.key, Authorization: 'Bearer ' + k.key } : { apikey: k.key }; }

async function refreshTopic(fetchFn, env, k, cached) {
  try {
    const r = await fetchFn(SB + '/rest/v1/app_config?key=eq.ops_ntfy_topic&select=value', { headers: keyHeaders(k), signal: AbortSignal.timeout(15000) });
    if (r.status !== 200) return cached;
    const j = await r.json(); const v = j && j[0] && j[0].value;
    if (v && v !== cached) await env.KV.put('ntfy', v);
    return v || cached;
  } catch (e) { return cached; }
}

async function push(fetchFn, topic, title, message, priority, tags) {
  if (!topic) return false;
  try {
    const r = await fetchFn('https://ntfy.sh/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(15000),
      body: JSON.stringify({ topic, title, message, priority: priority || 3, tags: tags || ['database'] }) });
    return r.status >= 200 && r.status < 300;
  } catch (e) { return false; }
}

// Host counters from the Prometheus text. Counters are stored raw; rates are taken between samples when read.
// Dec 2 2026: the scrape labels every series ({service_type=...}), and the first version kept only label-free lines, so it
// recorded no memory or swap at all ("ok 13": CPU + disk only). Labelled lines of these names are now kept (first series wins).
const WANT = ['node_memory_MemTotal_bytes', 'node_memory_MemAvailable_bytes', 'node_memory_MemFree_bytes', 'node_memory_SwapTotal_bytes',
  'node_memory_SwapFree_bytes', 'node_memory_SwapCached_bytes', 'node_memory_Cached_bytes', 'node_memory_Buffers_bytes',
  'node_memory_Active_file_bytes', 'node_memory_Inactive_file_bytes', 'node_memory_AnonPages_bytes', 'node_memory_Shmem_bytes',
  'node_memory_Mapped_bytes', 'node_memory_Committed_AS_bytes', 'node_memory_CommitLimit_bytes', 'node_memory_PageTables_bytes',
  'node_vmstat_pswpin', 'node_vmstat_pswpout', 'node_vmstat_pgmajfault', 'node_vmstat_pgfault', 'node_vmstat_pgpgin',
  'node_vmstat_pgpgout', 'node_vmstat_oom_kill', 'node_load1',
  'node_pressure_io_stalled_seconds_total', 'node_pressure_io_waiting_seconds_total', 'node_pressure_memory_stalled_seconds_total',
  'node_pressure_memory_waiting_seconds_total', 'node_pressure_cpu_waiting_seconds_total', 'pg_stat_database_num_backends'];
const SUM = { node_disk_read_bytes_total: 'disk_rd', node_disk_written_bytes_total: 'disk_wr', node_disk_reads_completed_total: 'disk_rops',
  node_disk_writes_completed_total: 'disk_wops', node_disk_io_time_seconds_total: 'disk_busy' };
export function parseMetrics(text) {
  const out = {}, names = new Set(), heads = {};
  for (const line of text.split('\n')) {
    if (!line || line.charCodeAt(0) === 35) continue;              // '#'
    const sp = line.lastIndexOf(' '); if (sp < 0) continue;
    const head = line.slice(0, sp), val = Number(line.slice(sp + 1)); if (!isFinite(val)) continue;
    const br = head.indexOf('{'), name = br < 0 ? head : head.slice(0, br); names.add(name);
    if (WANT.includes(name)) { const k = name.replace(/^node_(memory_|vmstat_|pressure_)?/, ''); if (!(k in out)) { out[k] = val; if (br >= 0 && !heads[name]) heads[name] = head.slice(br); } }
    else if (SUM[name] && !/device="(loop|ram|sr)/.test(head)) out[SUM[name]] = (out[SUM[name]] || 0) + val;
    else if (name === 'node_cpu_seconds_total') { const m = /mode="(\w+)"/.exec(head); if (m) out['cpu_' + m[1]] = (out['cpu_' + m[1]] || 0) + val; }
  }
  return { sample: out, names: [...names], heads };
}

// Metrics: the Management API's scrape endpoint (token needs Logs: Read), else the project's own endpoint with the secret key.
async function fetchMetrics(fetchFn, tok, k) {
  const tries = [[MGMT + '/v1/projects/' + REF + '/analytics/endpoints/metrics', { Authorization: 'Bearer ' + tok }]];
  if (k) tries.push([SB + '/customer/v1/privileged/metrics', { Authorization: 'Basic ' + btoa('service_role:' + k.key) }]);
  let last = 'no source';
  for (const [url, headers] of tries) {
    try {
      const r = await fetchFn(url, { headers, signal: AbortSignal.timeout(20000) });
      if (r.status === 200) return { text: await r.text(), via: url.startsWith(MGMT) ? 'mgmt' : 'project' };
      await r.text(); last = 'HTTP ' + r.status;
    } catch (e) { last = String(e && e.name || e).slice(0, 30); }
  }
  return { err: last };
}

async function recordMetrics(fetchFn, env, tok, k, now) {
  const f = await fetchMetrics(fetchFn, tok, k);
  if (!f.text) return 'metrics ' + f.err;
  const p = parseMetrics(f.text);
  if (!(await env.KV.get('metric_names'))) await env.KV.put('metric_names', JSON.stringify(p.names), { expirationTtl: 30 * 86400 });
  if (!(await env.KV.get('metric_heads'))) await env.KV.put('metric_heads', JSON.stringify(p.heads), { expirationTtl: 30 * 86400 });
  // One key per UTC hour (12 samples), so each run parses and rewrites a few kB, not a whole day.
  const hour = 'm:' + new Date(now).toISOString().slice(0, 13);
  const arr = JSON.parse((await env.KV.get(hour)) || '[]'); arr.push(Object.assign({ t: now }, p.sample));
  await env.KV.put(hour, JSON.stringify(arr), { expirationTtl: 14 * 86400 });
  return 'ok ' + Object.keys(p.sample).length + ' via ' + f.via;
}

// One-off Postgres config change (Dec 3 2026, Albert approved lowering shared_buffers): write KV pgcfg_req = {"get":true} to read the
// project's config overrides, or {"set":{"shared_buffers":"128MB"},"restart":true} to change one. Taken at the next healthy run, deleted
// at once (never retried), answer saved in KV pgcfg_res. Only these settings can be set from here. A restart it asks for is recorded as
// lastRestartAt, so the watchdog does not take the minute of downtime for a freeze and restart again.
const PGCFG_ALLOWED = ['shared_buffers', 'effective_cache_size', 'work_mem', 'maintenance_work_mem'];
export async function pgConfigRequest(fetchFn, env, tok, now, st) {
  const raw = await env.KV.get('pgcfg_req'); if (!raw) return null;
  await env.KV.delete('pgcfg_req');
  let req = null; try { req = JSON.parse(raw); } catch (e) { }
  const res = { at: now, req };
  if (req && typeof req === 'object') {
    const path = '/v1/projects/' + REF + '/config/database/postgres';
    const cur = await mgmt(fetchFn, tok, path);
    res.get = { status: cur.status, body: cur.json };
    const set = {}; if (req.set && typeof req.set === 'object') for (const k of Object.keys(req.set)) if (PGCFG_ALLOWED.includes(k)) set[k] = String(req.set[k]);
    if (Object.keys(set).length && cur.status === 200 && cur.json && typeof cur.json === 'object') {
      const body = {}; for (const [k, v] of Object.entries(cur.json)) if (v !== null && v !== undefined) body[k] = v;
      Object.assign(body, set, { restart_database: !!req.restart });
      const put = await mgmt(fetchFn, tok, path, 'PUT', body);
      res.put = { status: put.status, body: put.json, sent: body };
      if (put.status >= 200 && put.status < 300 && req.restart) st.lastRestartAt = now;
    }
  } else res.err = 'request is not JSON';
  await env.KV.put('pgcfg_res', JSON.stringify(res), { expirationTtl: 30 * 86400 });
  return res;
}

// One-time attempt to save the dashboard's own 24-hour charts (undocumented platform endpoint; harmless if refused).
async function saveHistory(fetchFn, env, tok, now) {
  const end = new Date(now).toISOString(), start = new Date(now - 24 * 3600e3).toISOString(), res = {};
  for (const a of ['disk_io_budget', 'disk_io_consumption', 'ram_usage', 'swap_usage', 'cpu_usage', 'disk_iops_read', 'disk_iops_write']) {
    const r = await mgmt(fetchFn, tok, '/platform/projects/' + REF + '/infra-monitoring?attribute=' + a + '&startDate=' + encodeURIComponent(start) + '&endDate=' + encodeURIComponent(end) + '&interval=5m');
    res[a] = { status: r.status, body: r.json ? JSON.stringify(r.json).slice(0, 60000) : null };
  }
  await env.KV.put('history', JSON.stringify({ at: now, res }), { expirationTtl: 30 * 86400 });
}

export async function run(env, now, fetchFn, sleepFn) {
  fetchFn = fetchFn || fetch; sleepFn = sleepFn || sleep; now = now || Date.now();
  const st = JSON.parse((await env.KV.get('state')) || '{"fails":0}');
  const tok = env.SUPABASE_ACCESS_TOKEN || null;
  let topic = env.NTFY_TOPIC || (await env.KV.get('ntfy'));
  let r = await probe(fetchFn);
  for (let i = 0; i < 2 && !r.ok && r.kind === 'down'; i++) { await sleepFn(25000); r = await probe(fetchFn); }
  st.lastCheckAt = now; st.lastResult = r.ok ? 'ok' : (r.kind + ' ' + (r.status || r.err || '')).trim(); st.armed = !!tok;
  if (r.ok) {
    if (st.down) await push(fetchFn, topic, 'AQA database is answering again', 'Back at ' + et(now) + ' ET after ' + mins(now - st.firstFailAt) + ' min' +
      (st.lastRestartAt && st.lastRestartAt >= st.firstFailAt ? ' (restarted automatically at ' + et(st.lastRestartAt) + ' ET).' : '.'), 3, ['white_check_mark']);
    Object.assign(st, { fails: 0, firstFailAt: null, down: false, pushedDown: false, escalated: false, pushedBad: false, lastOkAt: now });
    if (tok) {
      const k = await serviceKey(fetchFn, tok);
      st.keyOk = !!k;
      if (k) topic = await refreshTopic(fetchFn, env, k, topic);
      st.metrics = await recordMetrics(fetchFn, env, tok, k, now);
      const pc = await pgConfigRequest(fetchFn, env, tok, now, st);
      if (pc && pc.put) st.pgcfg = 'PUT ' + pc.put.status + ' ' + JSON.stringify(pc.put.sent).slice(0, 120);
      if (!st.armedPushed && topic) st.armedPushed = await push(fetchFn, topic, 'AQA watchdog armed', 'Checking the database every 5 minutes. If it freezes for 5+ minutes it is restarted automatically and you get a push.', 2, ['shield']);
      if (!st.historyTried) { await saveHistory(fetchFn, env, tok, now); st.historyTried = true; }
    }
  } else if (r.kind === 'bad') {
    if (!st.pushedBad) st.pushedBad = await push(fetchFn, topic, 'AQA watchdog: probe refused', 'HTTP ' + r.status + ' from the probe read (not a freeze). Check the watchdog.', 3, ['warning']);
  } else {
    st.fails = (st.fails || 0) + 1; if (!st.firstFailAt) st.firstFailAt = now;
    if (st.fails >= 2) {
      st.down = true;
      let status = null;
      if (tok) { const p = await mgmt(fetchFn, tok, '/v1/projects/' + REF); status = p.json && p.json.status || ('HTTP ' + p.status); }
      st.projectStatus = status;
      const sinceRestart = st.lastRestartAt ? now - st.lastRestartAt : Infinity;
      if (tok && status === 'ACTIVE_HEALTHY' && sinceRestart > RESTART_GAP_MS) {
        const rr = await mgmt(fetchFn, tok, '/v1/projects/' + REF + '/restart', 'POST');
        st.lastRestartAt = now; st.restartStatus = rr.status;
        await push(fetchFn, topic, 'AQA database frozen: restarting it', 'Not answering since ' + et(st.firstFailAt) + ' ET. ' +
          (rr.status >= 200 && rr.status < 300 ? 'Restart requested at ' + et(now) + ' ET; back in about 5 minutes.' : 'The automatic restart FAILED (HTTP ' + rr.status + '): restart it in the Supabase dashboard.'), 4, ['rotating_light']);
      } else if (tok && sinceRestart >= ESCALATE_AFTER_MS && sinceRestart <= RESTART_GAP_MS && !st.escalated) {
        st.escalated = await push(fetchFn, topic, 'AQA database still down after a restart', 'Not answering since ' + et(st.firstFailAt) + ' ET; restarted at ' + et(st.lastRestartAt) + ' ET and still down. Needs a look (status ' + status + ').', 5, ['sos']);
      } else if (!tok && !st.pushedDown) {
        st.pushedDown = await push(fetchFn, topic, 'AQA database not answering', 'Since ' + et(st.firstFailAt) + ' ET. Restart it from the Supabase dashboard (Settings > General).', 4, ['rotating_light']);
      }
    }
  }
  await env.KV.put('state', JSON.stringify(st));
  return st;
}

export default {
  async scheduled(event, env, ctx) { ctx.waitUntil(run(env, event.scheduledTime)); },
  async fetch(req, env) {
    const st = JSON.parse((await env.KV.get('state')) || '{}');
    const pick = ['lastCheckAt', 'lastResult', 'fails', 'down', 'lastOkAt', 'lastRestartAt', 'restartStatus', 'projectStatus', 'armed', 'keyOk', 'metrics', 'armedPushed', 'pgcfg'];
    const o = {}; pick.forEach(k => { if (st[k] !== undefined) o[k] = st[k]; });
    return new Response(JSON.stringify(o), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  }
};

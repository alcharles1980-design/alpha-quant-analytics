// earnings-crosscheck core (AQA v749, 30 Nov 2026). Checks the earnings dates Stock Selection shows (SEC EDGAR + Yahoo, ssEarn)
// against two more sources and stores what each says, for the page's check marks and for the job's alerts:
//   1. Finnhub's earnings calendar (free plan; key in app_config.finnhub_api_key). Measured 30 Nov 2026:
//      - a reply holds at most 1,500 entries and, when cut, keeps the LATEST dates (HTTP 200, no flag): windows are split
//        until each reply is under the cap;
//      - past reports are kept only from about the start of the previous month (2 Nov on 30 Nov); the future runs a year on;
//      - the range query leaves out some names (TSM, ASML, SAP, NVO, GOOG, BRK.B ...) that a per-symbol query has;
//      - far-off dates are projections, usually one day before Yahoo's (some on market holidays), and a date superseded by an
//        early report stays listed (CrowdStrike's 1 Dec after it reported on 23 Nov); past reports agreed with SEC 99 of 99.
//   2. The companies' own announcements of their next report day, from Alpaca's news feed (fiscal.ai digests of the press
//      releases: "NIKE, Inc. announced it will release its financial results ... on December 17, 2026").
// Pure logic plus fetches through ctx.fetch, so the same code runs in the Edge Function and in the local test.
import { ssEarn, ssEarnAnnOk, ssEarnCheck, cxEt, cxAddDays, ssEarnDd } from './ssearn.js';

export const FH_CAP = 1500;
const FH_BASE = 'https://finnhub.io/api/v1/calendar/earnings';
const NEWS = 'https://data.alpaca.markets/v1beta1/news';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- Finnhub
async function fhGet(ctx, params) {
  const u = new URL(FH_BASE);
  for (const k of Object.keys(params)) u.searchParams.set(k, params[k]);
  for (let attempt = 0; attempt < 4; attempt++) {
    ctx.stats.fhCalls++;
    let r;
    try { r = await ctx.fetch(u.toString(), { headers: { 'X-Finnhub-Token': ctx.fhKey } }); }
    catch (e) { if (attempt === 3) throw new Error('Finnhub: ' + e.message); await sleep(2000); continue; }
    const rem = Number(r.headers.get('x-ratelimit-remaining')), reset = Number(r.headers.get('x-ratelimit-reset'));
    const wait = () => Math.min(61000, Math.max(1000, isFinite(reset) && reset > 0 ? reset * 1000 - Date.now() + 500 : 5000));
    if (r.status === 429) { ctx.stats.fh429++; await sleep(wait()); continue; }
    if (r.status >= 500) { if (attempt === 3) throw new Error('Finnhub HTTP ' + r.status); await sleep(2000 * (attempt + 1)); continue; }
    if (!r.ok) throw new Error('Finnhub HTTP ' + r.status + ': ' + (await r.text()).slice(0, 120));
    const j = await r.json();
    if (isFinite(rem) && rem <= 2) await sleep(wait());
    return (j && Array.isArray(j.earningsCalendar)) ? j.earningsCalendar : [];
  }
  throw new Error('Finnhub refused the request 4 times (rate limit)');
}

// one window, split in halves while a reply reaches the cap (a cut reply keeps only the latest dates)
async function fhWindow(ctx, a, b, sink) {
  const rows = await fhGet(ctx, { from: a, to: b });
  if (rows.length >= FH_CAP) {
    if (a === b) { ctx.stats.fhCutDays.push(a); sink.push(...rows); return; }
    const span = ssEarnDd(b, a), mid = cxAddDays(a, Math.floor(span / 2));
    await fhWindow(ctx, a, mid, sink); await fhWindow(ctx, cxAddDays(mid, 1), b, sink); return;
  }
  sink.push(...rows);
}

// the whole calendar from `from` to `to` in weekly windows, then one call per list stock that no window named
export async function finnhubAll(ctx, from, to, tickers) {
  const all = [];
  for (let a = from; a <= to; a = cxAddDays(a, 7)) {
    const b = cxAddDays(a, 6) < to ? cxAddDays(a, 6) : to;
    await fhWindow(ctx, a, b, all);
  }
  const by = {};
  let start = null;
  for (const e of all) {
    if (!e || !e.symbol || !e.date) continue;
    if (!start || e.date < start) start = e.date;
    (by[e.symbol] = by[e.symbol] || {})[e.date] = e;
  }
  const want = new Set(tickers);
  const missing = tickers.filter((t) => !by[t]);
  for (const t of missing) {
    const rows = await fhGet(ctx, { symbol: t, from, to });
    ctx.stats.fhSymbolCalls++;
    for (const e of rows) if (e && e.date) (by[t] = by[t] || {})[e.date] = e;
  }
  const out = {};
  for (const t of Object.keys(by)) if (want.has(t)) out[t] = Object.values(by[t]).sort((x, y) => (x.date < y.date ? -1 : 1));
  return { by: out, start, entries: all.length, missing: missing.length, stillMissing: tickers.filter((t) => !out[t]) };
}

// Finnhub's view of one stock relative to the last report the page shows (lastDate). Happened: before today, or today once the
// results are in (EPS) or the session is past. Last = the latest happened entry WITH results; a happened entry without results is a
// day that never was (a superseded date). Future entries within 30 days after the page's last report are superseded dates too: a
// quarterly report cannot follow within a month (CrowdStrike and Zscaler reported early on 23 Nov 2026; Finnhub kept 1 and 2 Dec).
export function fhDerive(entries, nowMs, lastDate, start) {
  const et = cxEt(nowMs), today = et.date;
  const passMin = { bmo: 570, dmh: 720, amc: 990 };
  const happened = (e) => e.date < today || (e.date === today && (e.epsActual != null || (passMin[e.hour] != null && et.min >= passMin[e.hour])));
  let last = null, next = null, drop = null;
  for (const e of entries || []) {
    if (happened(e)) { if (e.epsActual != null) last = e; continue; }
    if (lastDate && ssEarnDd(e.date, lastDate) <= 30) { if (!drop) drop = e.date; continue; }
    if (!next) next = e;
  }
  return {
    fh_start: start || null, fh_n: (entries || []).length,
    fh_last: last ? last.date : null, fh_last_hour: last ? (last.hour || null) : null, fh_last_eps: last && last.epsActual != null ? Number(last.epsActual) : null,
    fh_next: next ? next.date : null, fh_next_hour: next ? (next.hour || null) : null, fh_drop: drop,
  };
}

// ---------------------------------------------------------------- announcements
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const DATE_RE = /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d\d)\b/gi;
const SLUG_RE = /\b(january|february|march|april|may|june|july|august|september|october|november|december)-(\d{1,2})-(20\d\d)\b/gi;
const ABOUT = /\b(results|earnings)\b/i;
const SCHED = /(schedul|announces? (the )?(date|timing)|to (announce|report|release|host|hold|present|issue)|will (release|report|announce|host|hold|issue|present)|release date|earnings date|reporting date|conference call|earnings call|webcast)/i;
const RESULTS_STORY = /\b(reports|reported|posts|posted|beats|misses|tops|delivers|delivered|surpasses|exceeds)\b/i;   // in the headline: the results themselves
const ENDED = /(ended|ending|end of|as of|through|for the (fiscal )?(quarter|year|period) ended)\s*$/i;
const AFTER = /(after (the )?(u\.s\. )?(stock )?markets? clos|after the (market )?close|following the (market )?close|after market hours|after-hours|after the bell|post-market)/i;
const BEFORE = /(before (the )?(u\.s\. )?(stock )?markets? open|before the (market )?open|prior to (the )?(market )?open|pre-market|premarket|before the bell|morning of)/i;
const WIRE = /(businesswire|globenewswire|prnewswire|accesswire|newsfilecorp|pr-newswire|press-release|bizwire)/i;
const PREVIEW_URL = /(vorschau|preview|calendar|mark-your-calendar|what-to-expect|earnings-scheduled|week-ahead|ahead-of|expected-to)/i;   // previews and calendars, not the company
const THIRD_PARTY = /(expected to (report|release|announce)|analysts? (expect|estimate)|consensus|options (traders|activity)|preview|what to expect)/i;
const GENERIC = new Set(['inc', 'corp', 'corporation', 'company', 'co', 'plc', 'ltd', 'limited', 'holdings', 'holding', 'group', 'the', 'and', 'of', 'class',
  'series', 'technologies', 'technology', 'international', 'industries', 'enterprises', 'sa', 'nv', 'ag', 'se', 'lp', 'llc', 'trust', 'com', 'new', 'ord', 'adr', 'shs']);
// the item must name the company (Alpaca tags COR on Corticeira Amorim's news and STX on Stalexport's): a distinctive word of its
// name, or its ticker when that has 3+ letters
export function namesCompany(text, name, ticker) {
  const low = String(text || '').toLowerCase();
  if (ticker && ticker.length >= 3 && new RegExp('(^|[^a-z0-9])' + ticker.toLowerCase().replace(/\./g, '\\.') + '([^a-z0-9]|$)').test(low)) return true;
  return String(name || '').toLowerCase().replace(/[^a-z0-9&]+/g, ' ').split(' ').filter((w) => w.length >= 3 && !GENERIC.has(w)).some((w) => low.indexOf(w) >= 0);
}

function datesIn(text, re) {
  const out = [];
  re.lastIndex = 0;
  let m;
  while ((m = re.exec(text))) {
    const mo = MON[m[1].toLowerCase().replace(/\.$/, '')] || MON[m[1].toLowerCase().slice(0, 3)];
    const d = +m[2], y = +m[3];
    if (!mo || d < 1 || d > 31) continue;
    if (ENDED.test(text.slice(Math.max(0, m.index - 40), m.index))) continue;   // "the quarter ended November 21, 2026"
    out.push(`${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
  }
  return out;
}

// one news item -> {date, sess, at, src, head, url} when it is the company announcing its report day, else null
export function parseAnnouncement(a, ticker, name) {
  if (!a || !a.headline || !a.created_at) return null;
  const syms = a.symbols || [];
  if (syms.indexOf(ticker) < 0 || syms.length > 3) return null;
  const head = String(a.headline), sum = String(a.summary || ''), text = head + ' ' + sum, url = String(a.url || '');
  if (!ABOUT.test(text) || !SCHED.test(text) || RESULTS_STORY.test(head) || THIRD_PARTY.test(text)) return null;
  if (String(a.source || '') !== 'fiscal.ai' && !WIRE.test(url)) return null;   // digests of press releases, not other stories
  if (PREVIEW_URL.test(url) || !namesCompany(text, name, ticker)) return null;
  const aDate = cxEt(Date.parse(a.created_at)).date;
  let ds = datesIn(text, DATE_RE);
  if (!ds.length) ds = datesIn(String(a.url || '').toLowerCase(), SLUG_RE);
  ds = [...new Set(ds)].filter((d) => ssEarnDd(d, aDate) >= 0 && ssEarnDd(d, aDate) <= 100);
  if (ds.length !== 1) return null;   // none, or more than one day named: not taken
  const af = AFTER.test(text), bf = BEFORE.test(text);
  return { date: ds[0], sess: af && !bf ? 'after close' : (bf && !af ? 'before open' : null), at: a.created_at, src: a.source || null, head: head.slice(0, 200), url: a.url || null };
}

async function newsFor(ctx, t, sinceIso, endIso) {
  const found = [];
  let token = null;
  for (let page = 0; page < 10; page++) {
    const u = new URL(NEWS);
    u.searchParams.set('symbols', t); u.searchParams.set('start', sinceIso); u.searchParams.set('end', endIso);
    u.searchParams.set('limit', '50'); u.searchParams.set('sort', 'desc'); u.searchParams.set('include_content', 'false');
    if (token) u.searchParams.set('page_token', token);
    let r = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      ctx.stats.newsCalls++;
      try { r = await ctx.fetch(u.toString(), { headers: { 'APCA-API-KEY-ID': ctx.alpKey, 'APCA-API-SECRET-KEY': ctx.alpSecret } }); } catch (_) { r = null; }
      if (r && r.ok) break;
      if (r && r.status < 500 && r.status !== 429) break;
      await sleep(1500 * (attempt + 1));
    }
    if (!r || !r.ok) throw new Error('Alpaca news HTTP ' + (r ? r.status : 'no reply'));
    const j = await r.json();
    for (const a of j.news || []) { const p = parseAnnouncement(a, t, ctx.names ? ctx.names[t] : null); if (p) found.push(p); }
    if (found.length || !j.next_page_token) break;   // newest first: the first announcement found is the latest
    token = j.next_page_token;
  }
  return found[0] || null;
}

// ---------------------------------------------------------------- the run
// ctx: {fetch, fhKey, alpKey, alpSecret, nowMs, tickers, names: {t: company name}, E: {t: cached_earnings row}, Y: {t: yahoo row},
//       prev: {t: earnings_crosscheck row}}
export async function run(ctx) {
  ctx.stats = { fhCalls: 0, fh429: 0, fhSymbolCalls: 0, fhCutDays: [], newsCalls: 0, newsScanned: 0, newsFailed: [] };
  const nowMs = ctx.nowMs, today = cxEt(nowMs).date, nowIso = new Date(nowMs).toISOString();
  const tickers = ctx.tickers;
  const base = {};   // the page's view without announcements: its last report (the anchor for Finnhub and the news)
  for (const t of tickers) base[t] = ssEarn(ctx.E[t] || null, ctx.Y[t] || null, nowMs, null);

  // 1. Finnhub: 62 days back (its free history starts about the 1st of the previous month) to 130 days ahead
  const fh = await finnhubAll(ctx, cxAddDays(today, -62), cxAddDays(today, 130), tickers);
  const F = {};
  for (const t of tickers) F[t] = fhDerive(fh.by[t] || [], nowMs, base[t].last ? base[t].last.date : null, fh.start);

  // 2. announcements, for stocks whose next report may be near (a date within 50 days from either source) or is unknown
  const scan = tickers.filter((t) => {
    const b = base[t], n = b.next ? ssEarnDd(b.next.date, today) : null, f = F[t].fh_next ? ssEarnDd(F[t].fh_next, today) : null;
    return !b.next || (n != null && n <= 50) || (f != null && f <= 50);
  });
  const A = {};
  const sinceOf = (t) => {
    const b = base[t], floor = nowMs - 60 * 864e5, lm = b.last && b.last.ms ? b.last.ms + 60000 : floor;
    return new Date(Math.max(floor, lm)).toISOString().replace(/\.\d{3}Z$/, 'Z');
  };
  const endIso = nowIso.replace(/\.\d{3}Z$/, 'Z');
  for (let i = 0; i < scan.length; i += 4) {
    await Promise.all(scan.slice(i, i + 4).map(async (t) => {
      try { A[t] = await newsFor(ctx, t, sinceOf(t), endIso); ctx.stats.newsScanned++; }
      catch (e) { ctx.stats.newsFailed.push(t); A[t] = undefined; }
    }));
  }
  // an announcement found on an earlier run stays while it is still about the coming report (not scanned now, or the scan failed)
  for (const t of tickers) {
    if (A[t] !== undefined) continue;
    const p = ctx.prev && ctx.prev[t];
    A[t] = p && p.ann_date ? { date: p.ann_date, sess: p.ann_sess, at: p.ann_at, src: p.ann_src, head: p.ann_head, url: p.ann_url } : null;
  }

  // 3. per stock: the page's dates with the announcement, then the check
  const rows = [], alerts = [], count = { last: {}, next: {} };
  for (const t of tickers) {
    const E = ctx.E[t] || null, Y = ctx.Y[t] || null;
    const a = ssEarnAnnOk(A[t], base[t].last, nowMs);   // only one about the coming report (the page's own rule)
    const R = ssEarn(E, Y, nowMs, a);
    const X = Object.assign({ checked_at: nowIso }, F[t], a ? { ann_date: a.date, ann_sess: a.sess, ann_at: a.at, ann_src: a.src, ann_head: a.head, ann_url: a.url } : {});
    const CK = ssEarnCheck(R, E, Y, X, nowMs);
    const lv = CK.last ? CK.last.v : 'none', nv = CK.next ? CK.next.v : 'none';
    count.last[lv] = (count.last[lv] || 0) + 1; count.next[nv] = (count.next[nv] || 0) + 1;
    if (CK.alert) alerts.push(t + ': ' + CK.alert);
    rows.push({
      ticker: t, checked_at: nowIso,
      fh_start: X.fh_start, fh_n: X.fh_n, fh_last: X.fh_last, fh_last_hour: X.fh_last_hour, fh_last_eps: X.fh_last_eps,
      fh_next: X.fh_next, fh_next_hour: X.fh_next_hour, fh_drop: X.fh_drop,
      ann_date: a ? a.date : null, ann_sess: a ? a.sess : null, ann_at: a ? a.at : null, ann_src: a ? a.src : null, ann_head: a ? a.head : null, ann_url: a ? a.url : null,
      page_last: R.last ? R.last.date : null, page_last_how: R.last ? R.last.how : null, last_v: lv, last_n: CK.last ? CK.last.n : 0,
      last_checks: CK.last ? CK.last.s : null,
      page_next: R.next ? R.next.date : null, page_next_ann: !!(R.next && R.next.ann), next_v: nv, next_n: CK.next ? CK.next.n : 0,
      next_checks: CK.next ? CK.next.s : null,
      alert: CK.alert || null,
    });
  }
  const annN = rows.filter((r) => r.ann_date).length, annUsed = rows.filter((r) => r.page_next_ann).length;
  const coDiff = rows.filter((r) => r.next_checks && r.next_checks.some((c) => c.src === 'Company' && c.st === 'differ')).map((r) => r.ticker);
  const summary = {
    at: nowIso, stocks: tickers.length, last: count.last, next: count.next, alerts,
    finnhub: { calls: ctx.stats.fhCalls, symbol_calls: ctx.stats.fhSymbolCalls, rate_limited: ctx.stats.fh429, entries: fh.entries, history_from: fh.start, no_data: fh.stillMissing, cut_days: ctx.stats.fhCutDays },
    news: { scanned: ctx.stats.newsScanned, calls: ctx.stats.newsCalls, failed: ctx.stats.newsFailed, announcements: annN, filled_missing: annUsed, company_differs: coDiff },
  };
  return { rows, summary };
}

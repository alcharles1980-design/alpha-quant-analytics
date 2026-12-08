// v759: the whole day so far (ssWdLive, the shipped source built with new Function) when runs cover different sets of names. A run
// over some of the names (the lists failed to load and only the Shortlist names were known, a name has a stored row, a name has no
// history yet) must not stop the other names' extended-hours minutes from being read later. Found 2 Dec 2026 on the live site: a page
// reopened after 8 pm with the device copy of the morning showed the morning's figure for 71 names. Synthetic minute bars and tape,
// a fake Alpaca, a fake clock; every run is compared with a run from scratch over all names at the same moment.
// node wdmarks.js [app.jsx]   (default: the newest app_vN.jsx; on v758 the subset cases fail: the positive control)
const fs = require('fs');
const SRC = fs.readFileSync(process.argv[2] || require('./lib').APP, 'utf8').split('\n');
const L = (a, b) => SRC.slice(a - 1, b).join('\n');
const find = re => SRC.findIndex(l => re.test(l)) + 1;
const ssStart = find(/^\/\/ ===== Stock Selection & Opportunities/), ssEnd = (find(/^function SsLiveLine\(p\)/) || find(/^function StockSelectionPage\(p\)/)) - 1;
const code = [L(find(/^function getETOffset\(/), find(/^function verifyFetchIntegrity\(/) - 1), L(find(/^var CX_MON=/), find(/^var CX_HR=/)), L(find(/^function cxEt\(ms\)/), find(/^function cxEt\(ms\)/) + 8),
  SRC[find(/^function cxDm\(/) - 1], SRC[find(/^var CX_WD=/) - 1], L(find(/^function cxCandleWhen\(/), find(/^function cxCandleWhen\(/) + 4), L(ssStart, ssEnd)].join('\n');
let NOW = 0; const RD = Date; class FD extends RD { constructor(...a) { if (a.length === 0) super(NOW); else super(...a); } static now() { return NOW; } }
const lib = new Function('Date', code + '\nreturn {ssWdLive:ssWdLive,etIso:etIso,pack:typeof ssWdlPack!=="undefined"?ssWdlPack:null,unpack:typeof ssWdlUnpack!=="undefined"?ssWdlUnpack:null};')(FD);
const { ssWdLive, etIso, pack, unpack } = lib;
const fails = []; let checks = 0; const ok = (c, m) => { checks++; if (!c) { fails.push(m); console.log('FAIL', m); } else if (process.env.V) console.log('ok  ', m); };
const D = '2026-12-02', et = (h, m) => Date.parse(etIso(D, h, m || 0, 0));
const CAL = { '2026-11-30': '16:00', '2026-12-01': '16:00', '2026-12-02': '16:00' };
// every name: previous close 100, regular session 99.5 to 101
const NAMES = ['AAA', 'BBB', 'CCC', 'DDD'];
const H = {}; NAMES.forEach(t => { H[t] = { d: ['2026-11-30', '2026-12-01'], o: [100, 100], h: [101, 101], l: [99, 99], c: [100, 100], v: [1, 1], dv: [1, 1], n: [1, 1] }; });
const live = {}; NAMES.forEach(t => { live[t] = { snap: { dailyBar: { t: D + 'T05:00:00Z', o: 100, h: 101, l: 99.5, c: 100.5 } } }; });
// extended-hours minutes (as traded) with their tape: AAA pre-market high, BBB after-hours high, CCC after-hours low, DDD pre-market low
const MIN = { AAA: [[et(8, 0), 102, 101, 102, 3]], BBB: [[et(18, 0), 103, 102.5, 103, 5], [et(17, 0), 100.6, 100.4, 100.6, 1]],
  CCC: [[et(19, 0), 98.5, 98, 98, 4]], DDD: [[et(7, 0), 99.8, 97, 97, 3], [et(16, 30), 101.5, 101.2, 101.5, 3]] };
let REQ = [];
async function alp(path) {
  REQ.push(path); const u = new URL('https://x' + path);
  if (/\/v2\/stocks\/bars/.test(u.pathname)) {
    const syms = u.searchParams.get('symbols').split(','), s = Date.parse(u.searchParams.get('start')), e = Date.parse(u.searchParams.get('end')), bars = {};
    syms.forEach(sy => { (MIN[sy] || []).forEach(m => { if (m[0] >= s && m[0] <= e && m[0] <= NOW - 60000) (bars[sy] = bars[sy] || []).push({ t: new RD(m[0]).toISOString(), h: m[1], l: m[2] }); }); });
    return { bars, next_page_token: null }; }
  const m0 = u.pathname.match(/\/v2\/stocks\/([^/]+)\/trades/);
  if (m0) { const sy = decodeURIComponent(m0[1]), s = Date.parse(u.searchParams.get('start')), e = Date.parse(u.searchParams.get('end')), trades = [];
    (MIN[sy] || []).forEach(m => { if (m[0] >= s && m[0] < e) for (let i = 0; i < m[4]; i++) trades.push({ t: new RD(m[0] + 1000 * (i + 1)).toISOString(), p: m[3], s: 100, c: ['@'] }); });
    return { trades, next_page_token: null }; }
  throw new Error('unexpected path ' + path);
}
const run = async (E, tickers, now) => { NOW = now; REQ = []; const r = await ssWdLive(E, { alp, tickers, H, CAL, WM: { rows: {} }, live, now }); return r; };
const sig = r => NAMES.filter(t => r.rows[t]).map(t => t + ':' + [r.rows[t].top, r.rows[t].bot, r.rows[t].topSrc, r.rows[t].botSrc].join('/')).join(' ');
const want = { AAA: [102, 99.5, 'pre', 'reg'], BBB: [103, 99.5, 'post', 'reg'], CCC: [101, 98, 'reg', 'post'], DDD: [101.5, 97, 'post', 'pre'] };
const isWant = (r, t) => { const x = r.rows[t]; return x && !x.err && x.top === want[t][0] && x.bot === want[t][1] && x.topSrc === want[t][2] && x.botSrc === want[t][3]; };
(async () => {
  // 0. from scratch at 20:06 ET, every name: the reference (hand-worked: want)
  const F = await run({}, NAMES, et(20, 6));
  NAMES.forEach(t => ok(isWant(F, t), 'scratch 20:06: ' + t + ' = ' + want[t].join('/') + ' (got ' + sig({ rows: { [t]: F.rows[t] } }) + ')'));
  // 1. the user's case: every name at 10:00 ET, then a run over AAA only after 8 pm (the lists had failed), then every name
  { const E = {}; await run(E, NAMES, et(10, 0)); const r2 = await run(E, ['AAA'], et(20, 5)); const r3 = await run(E, NAMES, et(20, 6));
    ok(isWant(r2, 'AAA'), 'subset run: AAA right');
    NAMES.forEach(t => ok(isWant(r3, t), 'after a subset run: ' + t + ' = ' + want[t].join('/') + ' (got ' + sig({ rows: { [t]: r3.rows[t] } }) + ')'));
    // and the device copy of that memory, reopened: same figures, no new 1-minute bars (every window is finished for every name)
    if (pack && unpack) { const E2 = unpack(JSON.parse(JSON.stringify(pack(E)))); const r4 = await run(E2, NAMES, et(20, 7));
      ok(sig(r4) === sig(F), 'reopened from the device copy: = scratch (' + sig(r4) + ')');
      ok(REQ.filter(p => /\/bars/.test(p)).length === 0, 'reopened after 8 pm: no 1-minute bars asked again (' + REQ.length + ' requests)'); } }
  // 2. a run over two names in after-hours (17:30), then every name at 20:06
  { const E = {}; await run(E, NAMES, et(9, 0)); await run(E, ['AAA', 'DDD'], et(17, 30)); const r3 = await run(E, NAMES, et(20, 6));
    NAMES.forEach(t => ok(isWant(r3, t), 'subset at 17:30, all at 20:06: ' + t + ' (got ' + sig({ rows: { [t]: r3.rows[t] } }) + ')')); }
  // 3. a name added after the pre-market (v757's case): CCC and DDD join at 12:00, DDD's 7:00 pre-market low must count
  { const E = {}; await run(E, ['AAA', 'BBB'], et(10, 0)); const r2 = await run(E, NAMES, et(12, 0));
    ok(r2.rows.DDD && r2.rows.DDD.bot === 97 && r2.rows.DDD.botSrc === 'pre', 'name added at noon: its pre-market low counts (' + sig({ rows: { DDD: r2.rows.DDD } }) + ')');
    const r3 = await run(E, NAMES, et(20, 6)); NAMES.forEach(t => ok(isWant(r3, t), 'added at noon, 20:06: ' + t)); }
  // 4. runs every 30 s through the after-hours with all names: = scratch, and each later run asks only from where the last one stopped
  { const E = {}; let r; for (let m = 16 * 60; m <= 20 * 60 + 2; m += 7) r = await run(E, NAMES, et(Math.floor(m / 60), m % 60));
    ok(sig(r) === sig(F), 'stepping through the after-hours: = scratch (' + sig(r) + ')');
    NOW = et(19, 30); const E5 = {}; await run(E5, NAMES, et(19, 30)); await run(E5, NAMES, et(19, 31));
    const starts = REQ.filter(p => /\/bars/.test(p)).map(p => new URL('https://x' + p).searchParams.get('start'));
    ok(starts.length > 0 && starts.every(s => Date.parse(s) >= et(19, 30)), 'a later run asks the bars only from where the last stopped (' + starts.join(',') + ')'); }
  // 5. v759: the names on screen first (env.first): the first hand-over holds them, worked out, before any request for the others; the
  // final result = scratch; with every name on screen there is one pass in the order shown
  { const parts = []; let atFirst = null; NOW = et(20, 6); REQ = [];
    const r = await ssWdLive({}, { alp, tickers: NAMES, H, CAL, WM: { rows: {} }, live, now: et(20, 6), first: ['CCC', 'BBB'], onPart: p => { const k = Object.keys(p.rows); parts.push(k); if (atFirst == null && k.includes('CCC') && k.includes('BBB')) atFirst = REQ.length; } });
    const iO = parts.findIndex(k => k.includes('AAA') || k.includes('DDD')), iB = parts.findIndex(k => k.includes('CCC') && k.includes('BBB'));
    ok(atFirst != null && iB >= 0 && (iO < 0 || iO > iB), 'the names on screen are handed over first, worked out (' + JSON.stringify(parts) + ')');
    const before = REQ.slice(0, atFirst || 0);
    ok(before.length > 0 && before.every(p => !/AAA|DDD/.test(p)), 'nothing asked for the other names before the first hand-over (' + before.length + ' requests)');
    ok(sig(r) === sig(F), 'with names on screen first: = scratch (' + sig(r) + ')');
    const r2 = await ssWdLive({}, { alp, tickers: NAMES, H, CAL, WM: { rows: {} }, live, now: et(20, 6), first: ['DDD', 'CCC', 'BBB', 'AAA'] });
    ok(sig(r2) === sig(F), 'every name on screen: = scratch'); }
  console.log(fails.length ? `\n${fails.length} of ${checks} checks FAILED` : `\nall ${checks} checks passed`);
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error('ERR', e.stack); process.exit(2); });

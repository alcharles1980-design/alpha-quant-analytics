// v766: the whole day so far with the night session (Nasdaq 23/5): from the session of Mon 7 Dec 2026 a session's whole day starts at
// 9 pm ET the evening before. Checks, on the shipped source (new Function) with a fake Alpaca and clock: which session is "so far" around
// 8 pm / 9 pm / weekends / the 23/5 start; night prices count with the 3-trades-or-$100k rule; the 9 pm minute's TRF prints (the 8-9 pm
// dark-venue report burst) are left out; a night extreme is labelled overnight. node wdnight.js [app.jsx]   (v765 fails: the control)
const fs = require('fs');
const SRC = fs.readFileSync(process.argv[2] || require('./lib').APP, 'utf8').split('\n');
const L = (a, b) => SRC.slice(a - 1, b).join('\n');
const find = re => SRC.findIndex(l => re.test(l)) + 1;
const ssStart = find(/^\/\/ ===== Stock Selection & Opportunities/), ssEnd = (find(/^function SsLiveLine\(p\)/) || find(/^function StockSelectionPage\(p\)/)) - 1;
const code = [L(find(/^function getETOffset\(/), find(/^function verifyFetchIntegrity\(/) - 1), L(find(/^var CX_MON=/), find(/^var CX_HR=/)), L(find(/^function cxEt\(ms\)/), find(/^function cxEt\(ms\)/) + 8),
  SRC[find(/^function cxAddDays\(/) - 1], SRC[find(/^function cxDm\(/) - 1], SRC[find(/^var CX_WD=/) - 1], L(find(/^function cxCandleWhen\(/), find(/^function cxCandleWhen\(/) + 4), L(ssStart, ssEnd)].join('\n');
let NOW = 0; const RD = Date; class FD extends RD { constructor(...a) { if (a.length === 0) super(NOW); else super(...a); } static now() { return NOW; } }
const lib = new Function('Date', code + '\nreturn {ssWdLive,ssWdSession,etIso,ssWdWhere:typeof ssWdWhere!=="undefined"?ssWdWhere:null};')(FD);
const { ssWdLive, ssWdSession, etIso, ssWdWhere } = lib;
const fails = []; let checks = 0; const ok = (c, m) => { checks++; if (!c) { fails.push(m); console.log('FAIL', m); } else if (process.env.V) console.log('ok  ', m); };
const at = (d, h, m) => Date.parse(etIso(d, h, m || 0, 0));
const CAL = { '2026-12-03': '16:00', '2026-12-04': '16:00', '2026-12-07': '16:00', '2026-12-08': '16:00' };
// 1. which session is "so far"
[[at('2026-12-03', 21, 30), '2026-12-03', false, 'Thu 3 Dec 21:30 (Fri 4 Dec is before 23/5: starts at 4 am)'],
 [at('2026-12-04', 3, 59), '2026-12-03', false, 'Fri 4 Dec 03:59'], [at('2026-12-04', 4, 0), '2026-12-04', true, 'Fri 4 Dec 04:00'],
 [at('2026-12-04', 22, 0), '2026-12-04', false, 'Fri 4 Dec 22:00 (Monday starts Sunday 21:00)'],
 [at('2026-12-06', 20, 59), '2026-12-04', false, 'Sun 6 Dec 20:59'], [at('2026-12-06', 21, 0), '2026-12-07', true, 'Sun 6 Dec 21:00: the first night'],
 [at('2026-12-07', 19, 59), '2026-12-07', true, 'Mon 19:59'], [at('2026-12-07', 20, 30), '2026-12-07', false, 'Mon 20:30 (finished, the night not begun)'],
 [at('2026-12-07', 21, 0), '2026-12-08', true, 'Mon 21:00: Tuesday so far']].forEach(([ms, d, prog, m]) => {
  const S = ssWdSession(CAL, ms); ok(S && S.d === d && S.prog === prog, m + ': ' + d + (prog ? ' so far' : '') + ' (got ' + JSON.stringify(S) + ')'); });
// 2. the night's prices: Tue 8 Dec session, now Mon 7 Dec 23:30 ET; previous close 100 (Monday), regular session not open
const D = '2026-12-08', P = '2026-12-07', NAMES = ['AAA', 'BBB', 'CCC', 'DDD'];
const H = {}; NAMES.forEach(t => { H[t] = { d: ['2026-12-04', P], o: [100, 100], h: [101, 101], l: [99, 99], c: [100, 100], v: [1, 1], dv: [1, 1], n: [1, 1] }; });
// minute: [ms, bar h, bar l, [[price, n, exch], ...]]   (n trades of 100 shares each)
const MIN = {
  AAA: [[at(P, 21, 0), 110, 99.9, [[110, 5, 'D'], [100.4, 3, 'Q']]], [at(P, 22, 30), 102, 100.2, [[102, 3, 'P']]]],   // burst high left out; 102 counts
  BBB: [[at(D, 2, 0), 99.6, 97, [[97, 3, 'D']]]],                                                                     // a night TRF low (not the 9 pm minute) counts
  CCC: [[at(P, 21, 0), 100.2, 95, [[95, 6, 'D'], [100.1, 2, 'Q']]]],                                                  // only the burst went below: none
  DDD: [[at(P, 23, 0), 101, 100.1, [[101, 1, 'Q']]]] };                                                               // one 100-share print: thin
async function alp(path) {
  const u = new URL('https://x' + path);
  if (/\/v2\/stocks\/bars/.test(u.pathname)) {
    const syms = u.searchParams.get('symbols').split(','), s = Date.parse(u.searchParams.get('start')), e = Date.parse(u.searchParams.get('end')), bars = {};
    syms.forEach(sy => (MIN[sy] || []).forEach(m => { if (m[0] >= s && m[0] <= e && m[0] <= NOW - 60000) (bars[sy] = bars[sy] || []).push({ t: new RD(m[0]).toISOString(), h: m[1], l: m[2] }); }));
    return { bars, next_page_token: null }; }
  const m0 = u.pathname.match(/\/v2\/stocks\/([^/]+)\/trades/);
  if (m0) { const sy = decodeURIComponent(m0[1]), s = Date.parse(u.searchParams.get('start')), e = Date.parse(u.searchParams.get('end')), trades = [];
    (MIN[sy] || []).forEach(m => { if (m[0] >= s && m[0] < e) { let k = 0; m[3].forEach(([p, n, x]) => { for (let i = 0; i < n; i++) trades.push({ t: new RD(m[0] + 1000 * (++k)).toISOString(), p, s: 100, x, c: ['@', 'T'] }); }); } });
    return { trades, next_page_token: null }; }
  throw new Error('unexpected path ' + path);
}
(async () => {
  NOW = at(D, 3, 0);
  const r = await ssWdLive({}, { alp, tickers: NAMES, H, CAL, WM: { rows: {} }, live: {}, now: NOW });
  ok(r.d === D && r.prog, 'session Tue 8 Dec so far at Tue 03:00 (got ' + r.d + ')');
  const R = r.rows;
  ok(R.AAA && R.AAA.top === 102 && R.AAA.topSrc === 'pre', 'AAA: night high 102 counts, the 9 pm burst print 110 does not (got ' + JSON.stringify(R.AAA) + ')');
  ok(R.BBB && R.BBB.bot === 97 && R.BBB.botSrc === 'pre', 'BBB: a 2 am night low counts (got ' + (R.BBB && R.BBB.bot) + ')');
  ok(R.CCC && R.CCC.bot === 100, 'CCC: a low seen only in the 9 pm burst is left out: low end = previous close 100 (got ' + (R.CCC && R.CCC.bot) + ')');
  ok(R.DDD && R.DDD.top === 100, 'DDD: one small night print does not count: high end = previous close (got ' + (R.DDD && R.DDD.top) + ')');
  ok(ssWdWhere && ssWdWhere('pre', R.AAA.topAt) === 'overnight' && ssWdWhere('pre', at(D, 8, 0)) === 'pre-market' && ssWdWhere('post', at(P, 17, 0)) === 'after-hours',
    'labels: night = overnight, 8 am = pre-market, 5 pm = after-hours');
  // 3. before 23/5 nothing changes: Fri 4 Dec session at 10:00, a Thursday-night minute is not read
  const MIN0 = { AAA: [[at('2026-12-03', 22, 0), 120, 100, [[120, 5, 'Q']]]] }; Object.assign(MIN, MIN0);
  NOW = at('2026-12-04', 10, 0);
  const H2 = {}; H2.AAA = { d: ['2026-12-02', '2026-12-03'], o: [100, 100], h: [101, 101], l: [99, 99], c: [100, 100], v: [1, 1], dv: [1, 1], n: [1, 1] };
  const r2 = await ssWdLive({}, { alp, tickers: ['AAA'], H: H2, CAL, WM: { rows: {} }, live: {}, now: NOW });
  ok(r2.d === '2026-12-04' && r2.rows.AAA && r2.rows.AAA.top === 100, 'Fri 4 Dec (before 23/5): the night is not part of the whole day (got ' + JSON.stringify(r2.rows.AAA) + ')');
  console.log(fails.length ? `\n${fails.length} of ${checks} checks FAILED` : `\nall ${checks} checks passed`);
  process.exit(fails.length ? 1 : 0);
})();

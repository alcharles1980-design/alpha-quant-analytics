// v786: stray prints in the whole day so far. Off-exchange trades reported late (FINRA TRF, exchange D) at the price of hours earlier
// must not set the whole day's high or low: a TRF print more than 0.2% outside the exchanges' range of its minute and the minutes either
// side is left out; at 21:00-21:09 ET with no exchange prints, against the name's own 21:10-21:39 bars (1%). Shipped source, fake Alpaca
// and clock, as wdnight.js. node wdstray.js [app.jsx]   (v785 fails: the control)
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
const D = '2026-12-08', P = '2026-12-07', NAMES = ['EEE', 'FFF', 'GGG', 'HHH', 'III'];
const H = {}; NAMES.forEach(t => { H[t] = { d: ['2026-12-04', P], o: [100, 100], h: [100, 100], l: [99, 99], c: [100, 100], v: [1, 1], dv: [1, 1], n: [1, 1] }; });
const MIN = {
  EEE: [[at(P, 21, 1), 105, 100.2, [[105, 5, 'D'], [100.3, 3, 'Q']]]],                                        // late TRF at 105, exchanges 100.3
  FFF: [[at(P, 21, 5), 106, 100.2, [[106, 5, 'D']]], [at(P, 21, 15), 100.5, 100.1, [[100.5, 3, 'D'], [100.1, 1, 'D']]]],   // no exchange prints
  GGG: [[at(D, 8, 9), 101, 100.5, [[101, 3, 'P']]], [at(D, 8, 10), 104, 100.6, [[104, 5, 'D'], [100.6, 1, 'P']]]],         // a morning late print
  HHH: [[at(D, 8, 30), 101.2, 100.8, [[101.2, 3, 'D'], [101.1, 3, 'Q']]]],                                        // TRF inside the range: counts
  III: [[at(D, 2, 0), 99.6, 96, [[96, 4, 'D'], [99.5, 3, 'K']]]] };                                               // a low TRF stray at 2 am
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
  NOW = at(D, 9, 0);
  const r = await ssWdLive({}, { alp, tickers: NAMES, H, CAL, WM: { rows: {} }, live: {}, now: NOW });
  const R = r.rows; ok(r.d === D, 'session Tue 8 Dec so far (got ' + r.d + ')');
  ok(R.EEE && Math.abs(R.EEE.top - 100.3) < 1e-9, 'EEE: the 21:01 late TRF print 105 is left out, the exchanges\' 100.3 is the high (got ' + (R.EEE && R.EEE.top) + ')');
  ok(R.FFF && Math.abs(R.FFF.top - 100.5) < 1e-9, 'FFF: no exchange prints at 21:05: 106 is >1% outside its 21:10-21:39 bars, left out; high 100.5 (got ' + (R.FFF && R.FFF.top) + ')');
  ok(R.GGG && Math.abs(R.GGG.top - 101) < 1e-9, 'GGG: the 08:10 late TRF print 104 is left out; high 101 from 08:09 (got ' + (R.GGG && R.GGG.top) + ')');
  ok(R.HHH && Math.abs(R.HHH.top - 101.2) < 1e-9, 'HHH: a TRF print inside the exchanges\' range (+0.2%) counts: high 101.2 (got ' + (R.HHH && R.HHH.top) + ')');
  ok(R.III && Math.abs(R.III.bot - 99.5) < 1e-9, 'III: a 2 am TRF low far below the exchanges is left out; low 99.5 (got ' + (R.III && R.III.bot) + ')');
  console.log(fails.length ? `\n${fails.length} of ${checks} checks FAILED` : `\nall ${checks} checks passed`);
  process.exit(fails.length ? 1 : 0);
})();

// v772: the Chop % group's logic in ssRow (the shipped source, built with new Function as unit.js and btunit.js do) on hand-made inputs, in
// every state of the current session and every case of the window columns, against values worked out here from the inputs:
//   windows: all 20 figures; a new listing (sessions with no bars, one thin session); one session that could not be read; no figure at all;
//   Last session / Previous day with their dollars; a thin last session; Relative = last ÷ 20 days;
//   current session: so far (with the usual by this time), so far but thin, so far with a read error, complete, half day, not started,
//   no session today (the latest full session), a row kept from an earlier run (its window one session older than the run's list);
//   a failed read, a read still loading, a run with no chop % yet.      node cppunit.js [app.jsx]   (default: the newest app_vN.jsx)
const fs = require('fs');
const SRC = fs.readFileSync(process.argv[2] || require('./lib').APP, 'utf8').split('\n');
const L = (a, b) => SRC.slice(a - 1, b).join('\n');
const find = re => SRC.findIndex(l => re.test(l)) + 1;
const ssStart = find(/^\/\/ ===== Stock Selection & Opportunities/), ssEnd = (find(/^function SsLiveLine\(p\)/) || find(/^function StockSelectionPage\(p\)/)) - 1;
const code = [L(find(/^function getETOffset\(/), find(/^function verifyFetchIntegrity\(/) - 1), L(find(/^var CX_MON=/), find(/^var CX_HR=/)), L(find(/^function cxEt\(ms\)/), find(/^function cxEt\(ms\)/) + 8),
  SRC[find(/^function cxDm\(/) - 1], SRC[find(/^var CX_WD=/) - 1], L(find(/^function cxCandleWhen\(/), find(/^function cxCandleWhen\(/) + 4), L(ssStart, ssEnd)].join('\n');
let NOW = Date.parse('2026-12-10T17:00:00Z'); const RD = Date; class FD extends RD { constructor(...a) { if (a.length === 0) super(NOW); else super(...a); } static now() { return NOW; } }
const { ssRow, ssOeRanks } = new Function('Date', code + '\nreturn {ssRow:ssRow,ssOeRanks:ssOeRanks};')(FD);
const fails = []; let checks = 0; const ok = (c, m) => { checks++; if (!c) { fails.push(m); console.log('FAIL', m); } else if (process.env.V) console.log('ok  ', m); };
const near = (a, b) => a != null && b != null && Math.abs(a - b) < 1e-9 * Math.max(1, Math.abs(b));
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
const base = { ticker: 'TST', name: 'Test Co', type: 'CS', typeL: 'Stock', toplistO: 3, toplist: '$1bn–5bn' };
const S = ['2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13', '2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-23', '2026-11-24', '2026-11-25',
  '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-07', '2026-12-08', '2026-12-09'];
const V = S.map((d, i) => +(20 + i * 1.5).toFixed(4));
const det = (d, pct, n) => pct == null ? { d, n: n || 0 } : { d, o: 100, tr: 100 * pct / 100 + 2, net: 2, pct, n: n || 390 };
const mkQ = o => Object.assign({ v: V.slice(), x: {}, l: det(S[19], V[19]), p: det(S[18], V[18]), c: { d: '2026-12-10', st: 'so far', k: 134, need: 104, n: 134, o: 100, tr: 24, net: 3, pct: 21, u: 15, un: 20 } }, o || {});
const lab = { symbol: 'TST', today: { date: '2026-12-10', status: 'in progress: 4 of 13 half-hours' }, yesterday: { date: '2026-12-09' }, last: {}, usual: { ovl: 3.2, eff: 0.3, sessions: 250 } };
const mkCP = (q, o) => { o = o || {}; const r = q === undefined ? Object.assign({}, lab) : Object.assign({}, lab, { aqa_cpct: q });
  return { meta: { made: o.made || '2026-12-10T16:45:00Z', bars: { min1: { s: o.S || S } } }, g: ['TST', '2026-12-10', o.asOf || '2026-12-10T16:45:00Z', o.err || null, null, r] }; };
const run = CP => ssRow(Object.assign({}, base), null, { snap: null, trade: null, quote: null }, null, null, null, null, null, null, null, null, null, null, CP, null);
// ---- windows, Last session, Previous day, Relative
{ const r = run(mkCP(mkQ()));
  for (const W of [20, 10, 5, 3]) ok(near(r['cpp' + W], mean(V.slice(-W))) && !r['cpp' + W + 'Short'], 'all figures: Chop % (' + W + ' days) = the average of the last ' + W + ' (' + r['cpp' + W] + ')');
  ok(/last 20 full sessions \(Tue 10 Nov to Wed 9 Dec\), 20 of 20 with a figure · least 20\.0% \(Tue 10 Nov\), most 48\.5% \(Wed 9 Dec\)/.test(r.cpp20Note), 'the 20-day hover: span, least, most (' + r.cpp20Note + ')');
  ok(near(r.cppls, V[19]) && r.cppLsDate === '2026-12-09' && near(r.cppprev, V[18]) && r.cppPrevDate === '2026-12-08', 'Last session and Previous day: the figure and the date');
  ok(/^Session of Wed 9 Dec: travelled \$50\.50 in 1-minute steps and ended \$2\.00 from the open of \$100\.00 \(390 one-minute bars, 9:30 am to 4 pm ET\): chop % = \(\$50\.50 − \$2\.00\) ÷ \$100\.00 = 48\.5%$/.test(r.cpplsNote), 'Last session hover: the dollars (' + r.cpplsNote + ')');
  ok(near(r.rcpp, V[19] / mean(V)) && /^Last session chop % 48\.5% ÷ Chop % \(20 days\) 34\.3% = 1\.42x$/.test(r.rcppNote), 'Relative = last ÷ 20 days (' + r.rcppNote + ')');
  ok(r.cppCsProg === true && r.cppCsDate === '2026-12-10' && r.cppcs === 21 && r.cppCsK === 134, 'so far: the figure, the date, the minutes');
  ok(/^Thu 10 Dec so far \(9:30 am to 11:43 am ET, 134 minutes\): travelled \$24\.00 in 1-minute steps and ended \$3\.00 from the open of \$100\.00 \(134 one-minute bars\): chop % = .* = 21\.0% · usual by this time of day: 15\.0% \(the same minutes over its last 20 full sessions\), so 1\.40× its usual$/.test(r.cppcsNote), 'so far hover (' + r.cppcsNote + ')');
  ok(!r.cppOld && /^Chop % \(the chop-percent skill\), worked out .* from 1-minute SIP bars$/.test(r.cppCtx), 'context line (' + r.cppCtx + ')'); }
// ---- a new listing: 7 sessions with no bars, 1 thin, 12 figures
{ const v = V.map((x, i) => i < 8 ? null : x), x = {}; for (let i = 0; i < 7; i++) x[String(i)] = 0; x['7'] = 120;
  const r = run(mkCP(mkQ({ v, x })));
  ok(near(r.cpp20, mean(V.slice(8))) && r.cpp20Short && r.cpp20N === 12, 'new listing: 20 days = the 12 figures, short');
  ok(/12 of 20 with a figure; 7 with no 1-minute bars \(before its listing, or no trading\); 1 with fewer than 300 one-minute bars \(thin trading\)/.test(r.cpp20Note), 'new listing hover (' + r.cpp20Note.slice(0, 200) + ')');
  ok(near(r.cpp10, mean(V.slice(10))) && !r.cpp10Short, 'new listing: 10 days complete, not short'); }
// ---- a session that could not be read
{ const v = V.slice(); v[17] = null; const r = run(mkCP(mkQ({ v, miss: [S[17]] })));
  ok(r.cpp3Short && near(r.cpp3, mean([V[18], V[19]])) && /2 of 3 with a figure; 1 that could not be read/.test(r.cpp3Note), 'a session not read: 3 days short (' + r.cpp3Note.slice(0, 120) + ')'); }
// ---- no figure in a window; a thin last session
{ const v = V.slice(); v[17] = v[18] = v[19] = null; const x = { 17: 0, 18: 0, 19: 200 };
  const r = run(mkCP(mkQ({ v, x, l: det(S[19], null, 200), p: det(S[18], null, 0) })));
  ok(r.cpp3 == null && /^No chop % in the last 3 full sessions \(Mon 7 Dec to Wed 9 Dec\): 2 with no 1-minute bars .*; 1 with fewer than 300/.test(r.cpp3Note), 'no figure in 3 days (' + r.cpp3Note + ')');
  ok(r.cppls == null && /^Only 200 one-minute bars in the session of Wed 9 Dec 2026: a session needs 300/.test(r.cpplsNote) && /^No one-minute bars in the session of Tue 8 Dec/.test(r.cppprevNote), 'thin last session, none the day before');
  ok(r.rcpp == null && /Last session chop % is blank/.test(r.rcppNote), 'Relative blank when Last session is'); }
// ---- current session states
{ const r = run(mkCP(mkQ({ c: { d: '2026-12-10', st: 'so far', k: 134, need: 104, n: 80 } })));
  ok(r.cppcs == null && /only 80 one-minute bars so far \(needs 104: the name is barely trading\)/.test(r.cppcsNote), 'so far, thin (' + r.cppcsNote + ')'); }
{ const r = run(mkCP(mkQ({ c: { d: '2026-12-10', st: 'so far', k: 134, need: 104, n: 0, err: 'RuntimeError(502)' } })));
  ok(r.cppcs == null && /could not read this name’s bars \(RuntimeError\(502\)\)/.test(r.cppcsNote), 'so far, read error'); }
{ const c = Object.assign(det('2026-12-10', 33.3), { st: 'complete', k: 390, u: 30, un: 20 }); const r = run(mkCP(mkQ({ c })));
  ok(r.cppcs === 33.3 && !r.cppCsProg && r.cppCsK === 390 && /^Session of Thu 10 Dec, complete: travelled/.test(r.cppcsNote), 'complete'); }
{ const r = run(mkCP(mkQ({ c: { d: '2026-11-27', st: 'half day' } })));
  ok(r.cppcs == null && r.cppCsDate === '2026-11-27' && /is a half day \(1 pm close\): left out/.test(r.cppcsNote), 'half day'); }
{ const r = run(mkCP(mkQ({ c: { d: '2026-12-10', st: 'not started' } })));
  ok(r.cppcs == null && /first figures come about 10:35 am ET/.test(r.cppcsNote), 'not started'); }
{ const r = run(mkCP(mkQ({ c: { d: '2026-12-12', st: 'no session today' } })));
  ok(near(r.cppcs, V[19]) && r.cppCsDate === '2026-12-09' && r.cppCsK === 390 && /^No session today: the latest full session\. Session of Wed 9 Dec/.test(r.cppcsNote), 'no session today: the latest full session'); }
// ---- a row kept from an earlier run: its window ends a session before the run's list
{ const S2 = S.slice(1).concat(['2026-12-10']), q = mkQ(), r = run(mkCP(q, { S: S2, asOf: '2026-12-10T15:15:00Z', err: 'no 30-minute bars from Alpaca' }));
  ok(r.cppOld && /latest run could not read this name/.test(r.cppCtx), 'kept row: greyed, the context says why');
  ok(/last 20 full sessions \(to Wed 9 Dec\)/.test(r.cpp20Note) && /last 3 full sessions \(Mon 7 Dec to Wed 9 Dec\)/.test(r.cpp3Note), 'kept row: dates aligned on its own last session (' + r.cpp20Note.slice(0, 70) + ' | ' + r.cpp3Note.slice(0, 70) + ')'); }
// ---- reads failed, loading, a run with no chop % yet
{ const r = run(false); ok(r.cpp20 == null && r.cppMiss === 'Chop % could not be loaded (↻ Refresh tries again)', 'failed read'); }
{ const r = run(null); ok(r.cppMiss === 'Loading chop %…', 'loading'); }
{ const r = run(mkCP(undefined)); ok(r.cpp20 == null && /^Chop % comes with the next choppiness run/.test(r.cppMiss), 'a run with no chop % yet'); }
// ---- ranks: highest first; bond fund and short window left out; the current session only against names at the same minute
{ const rows = { A: { cpp20: 50, cppcs: 10, cppCsK: 134 }, B: { cpp20: 40, cppcs: 30, cppCsK: 104 }, C: { cpp20: 40, cppcs: 20, cppCsK: 134 }, D: { cpp20: 90, oeBond: true }, E: { cpp20: 99, cpp20Short: true } };
  const R = ssOeRanks(rows);
  ok(R.A.cpp20Rk === 1 && R.B.cpp20Rk === 2 && R.C.cpp20Rk === 2 && R.A.cpp20Rn === 3 && !(R.D && R.D.cpp20Rk) && !(R.E && R.E.cpp20Rk), 'ranks: most first, ties shared, bond fund and short window left out');
  ok(R.C.cppcsRk === 1 && R.A.cppcsRk === 2 && R.A.cppcsRn === 2 && R.B.cppcsRn === 1, 'current session ranked against names at the same minute'); }
console.log(fails.length ? `\n${fails.length} of ${checks} checks FAILED` : `\nall ${checks} checks passed`);
process.exit(fails.length ? 1 : 0);

// v775: the Optimal profit taker group's logic in ssRow (the shipped source, built with new Function as btunit.js does) on hand-made inputs,
// against values worked out here from the inputs:
//   windows: all days with a best, days with none ('u' / 'z') left out, more than half without one, a day with no bars, a day not worked
//   out ('n', a row stored before v775), a missing day, too few stored days, no history;
//   single days: the best profit taker with its return and cycles, the Beta return at 1.5% in the hover, the edge flag (0.5% / 3%), a row
//   with opt_why 'u' / 'z', a row stored before v775 (no fields), an error row;
//   Relative = last session ÷ 20 days; the current day in every state Current day beta return has; a failed read and one still loading.
// node pounit.js [app.jsx]   (default: the newest app_vN.jsx; v774 fails it: the control)
const fs = require('fs');
const SRC = fs.readFileSync(process.argv[2] || require('./lib').APP, 'utf8').split('\n');
const L = (a, b) => SRC.slice(a - 1, b).join('\n');
const find = re => SRC.findIndex(l => re.test(l)) + 1;
const ssStart = find(/^\/\/ ===== Stock Selection & Opportunities/), ssEnd = (find(/^function SsLiveLine\(p\)/) || find(/^function StockSelectionPage\(p\)/)) - 1;
const code = [L(find(/^function getETOffset\(/), find(/^function verifyFetchIntegrity\(/) - 1), L(find(/^var CX_MON=/), find(/^var CX_HR=/)), L(find(/^function cxEt\(ms\)/), find(/^function cxEt\(ms\)/) + 8),
  SRC[find(/^function cxDm\(/) - 1], SRC[find(/^var CX_WD=/) - 1], L(find(/^function cxCandleWhen\(/), find(/^function cxCandleWhen\(/) + 4), L(ssStart, ssEnd)].join('\n');
let NOW = 0; const RD = Date; class FD extends RD { constructor(...a) { if (a.length === 0) super(NOW); else super(...a); } static now() { return NOW; } }
const { ssRow, etIso } = new Function('Date', code + '\nreturn {ssRow:ssRow,etIso:etIso};')(FD);
const fails = []; let checks = 0; const ok = (c, m) => { checks++; if (!c) { fails.push(m); console.log('FAIL', m); } else if (process.env.V) console.log('ok  ', m); };
const near = (a, b) => a != null && b != null && Math.abs(a - b) < 1e-9 * Math.max(1, Math.abs(b));
const et = (d, h, m) => Date.parse(etIso(d, h, m || 0, 0));
const base = { ticker: 'TST', name: 'Test Co', type: 'CS', typeL: 'Stock', toplistO: 3, toplist: '$1bn–5bn' };
const CAL = {}; ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-14', '2026-12-15',
  '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-28'].forEach(d => { CAL[d] = d === '2026-12-24' ? '13:00' : '16:00'; });
// a beta_read row: [sym, session, net, ret, cycles, profit, fees, exposure, peak, open_lots, open_cost, unreal, first, last, low, high, start_t, end_t,
// note, err, run_made, bars, upto (null on stored rows), opt_pt, opt_net, opt_cyc, opt_why, opt_exp]
const row = (d, net, cyc, o, upto) => ['TST', d, net, net == null ? null : net + 0.001, cyc, cyc * 8, cyc * 0.7, 2000, 3500, 2, 1000, -3.5, 100, 99, 97, 102, d + 'T20:00:00', d + 'T19:59:00', null, null,
  '2026-12-10T02:30:00Z', 900, upto || null].concat(o ? [o.pt == null ? null : o.pt, o.on == null ? null : o.on, o.oc == null ? null : o.oc, o.why || null, o.oe == null ? null : o.oe] : []);
const HS = ['2026-11-11', '2026-11-12', '2026-11-13', '2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-27',
  '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-07', '2026-12-08', '2026-12-09'];
const NETS = HS.map((d, i) => +(0.01 + 0.001 * i).toFixed(6)), CYC = HS.map((d, i) => 5 + i);
const OPT = HS.map((d, i) => +(0.5 + 0.1 * (i % 26)).toFixed(1)), ON = HS.map((d, i) => +(0.02 + 0.002 * i).toFixed(6)), OC = HS.map((d, i) => 30 - i);
const mkBT = (o) => Object.assign({ s: ['2026-12-08', '2026-12-09'],
  g: { '2026-12-08': row('2026-12-08', NETS[18], CYC[18], { pt: OPT[18], on: ON[18], oc: OC[18], oe: 1500 }), '2026-12-09': row('2026-12-09', NETS[19], CYC[19], { pt: OPT[19], on: ON[19], oc: OC[19], oe: 1600 }) },
  hs: HS, h: ['r'.repeat(20), NETS, CYC, 'r'.repeat(20), OPT, ON, OC], lm: { sessions: ['2026-12-10'], made: '2026-12-10T04:49:19Z', published_at: '2026-12-10T04:49:21Z' },
  l: row('2026-12-10', 0.0168, 7, { pt: 0.7, on: 0.0251, oc: 19, oe: 1200 }, '2026-12-09T23:48:00-05:00') }, o || {});
const run = (now, BT, cal) => { NOW = now; return ssRow(Object.assign({}, base), null, { snap: null, trade: null, quote: null }, null, null, null, null, cal === undefined ? CAL : cal, null, null, null, null, null, null, BT); };
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
// ---- windows, all days with a best
{ const r = run(et('2026-12-10', 12), mkBT());
  for (const W of [20, 10, 5, 3]) {
    ok(near(r['po' + W], mean(OPT.slice(-W))), 'all days: Optimal profit taker (' + W + ' days) = the average of the last ' + W + ' (' + r['po' + W] + ')');
    ok(near(r['po' + W + 'R'], mean(ON.slice(-W)) * 100) && near(r['po' + W + 'C'], mean(OC.slice(-W))), 'all days: its average return and cycles (' + W + ' days)'); }
  ok(/over the 20 bot days Wed 11 Nov to Wed 9 Dec/.test(r.po20Note) && /lowest 0\.5% \(Wed 11 Nov\), highest 2\.4% \(Wed 9 Dec\)/.test(r.po20Note), 'the 20-day hover: span, lowest and highest (' + r.po20Note.slice(0, 160) + ')');
  ok(near(r.pols, OPT[19]) && near(r.polsR, ON[19] * 100) && r.polsC === OC[19] && near(r.poprev, OPT[18]) && r.poprevC === OC[18], 'Last session and Previous day: the stored best');
  ok(/was 2\.4%: return 5\.80% after fees, 11 cycles, average capital in use \$1,600/.test(r.polsNote) && /at 1\.5% \(Beta return\): 2\.90%, 24 cycles/.test(r.polsNote), 'the last session hover: the best and the Beta return at 1.5% (' + r.polsNote.slice(0, 230) + ')');
  ok(near(r.rpo, OPT[19] / mean(OPT)) && /= \d\.\d\dx$/.test(r.rpoNote), 'Relative = last session ÷ 20 days (' + r.rpo + ')');
  ok(near(r.bt20, mean(NETS) * 100) && near(r.btls, NETS[19] * 100) && near(r.btcs, 1.68), 'Beta return unchanged with the longer hist'); }
// ---- days without a best left out; more than half -> blank
{ const st = 'r'.repeat(15) + 'rruzr', h = ['r'.repeat(20), NETS, CYC, st, OPT.map((x, i) => st[i] === 'r' ? x : null), ON.map((x, i) => st[i] === 'r' ? x : null), OC.map((x, i) => st[i] === 'r' ? x : null)];
  const r = run(et('2026-12-10', 12), mkBT({ h })), keep = (A, W) => A.slice(-W).filter((x, i) => st.slice(-W)[i] === 'r');
  ok(near(r.po20, mean(keep(OPT, 20))) && /\(2 without one, left out\)/.test(r.po20Note), 'u and z days: left out of the 20-day average');
  ok(near(r.po5, mean(keep(OPT, 5))) && near(r.po5C, mean(keep(OC, 5))), '5 days = the 3 days with a best');
  ok(r.po3 == null && /no optimal profit taker on 2 of them, more than half/.test(r.po3Note), '3 days, 2 without one: blank (' + r.po3Note.slice(0, 90) + ')'); }
// ---- no bars; not worked out; missing; too few days; no history
{ const r = run(et('2026-12-10', 12), mkBT({ h: ['r'.repeat(20), NETS, CYC, 'reerrrrrrrrrrrrrrrrr', OPT, ON, OC] }));
  ok(r.po20 == null && /No 1-minute bars for this name on 2 of the 20 bot days .* \(first: Thu 12 Nov\)/.test(r.po20Note) && near(r.po10, mean(OPT.slice(-10))), 'no bars on 2 of 20: blank; the 10-day stands');
  ok(r.rpo == null && /Optimal profit taker \(20 days\) is blank/.test(r.rpoNote), 'Relative blank when the 20-day figure is'); }
{ const r = run(et('2026-12-10', 12), mkBT({ h: ['r'.repeat(20), NETS, CYC, 'nnnnnnnnnnnnnnnnnrrr', OPT, ON, OC] }));
  ok(r.po20 == null && /not worked out yet for 17 of the 20 bot days/.test(r.po20Note) && near(r.po3, mean(OPT.slice(-3))), 'days stored before v775: windows that reach them blank, the 3-day stands'); }
{ const r = run(et('2026-12-10', 12), mkBT({ h: ['r'.repeat(20), NETS, CYC, 'rrrrrrrrrrrrrrrrr-rr', OPT, ON, OC] }));
  ok(r.po3 == null && /No Beta run stored for 1 of the 3 bot days/.test(r.po3Note), 'a missing day inside the 3: blank'); }
{ const r = run(et('2026-12-10', 12), mkBT({ hs: HS.slice(-4), h: ['rrrr', NETS.slice(-4), CYC.slice(-4), 'rrrr', OPT.slice(-4), ON.slice(-4), OC.slice(-4)] }));
  ok(r.po5 == null && r.po5Note === 'Needs 5 stored bot days (4 so far)' && near(r.po3, mean(OPT.slice(-3))), 'only 4 stored bot days: 5 days blank, 3 days shown'); }
{ const r = run(et('2026-12-10', 12), mkBT({ h: null }));
  ok(r.po20 == null && /^No optimal profit taker stored for this name/.test(r.po20Note), 'no history for the name'); }
// ---- single days: edge, u, z, before v775, an error
{ const g = { '2026-12-08': row('2026-12-08', 0.01, 3, { pt: 0.5, on: 0.04, oc: 40, oe: 900 }), '2026-12-09': row('2026-12-09', 0.01, 3, { pt: 3, on: 0.012, oc: 2, oe: 800 }) };
  const r = run(et('2026-12-10', 12), mkBT({ g }));
  ok(r.poprevE === true && /0\.5% is the lowest profit taker tried/.test(r.poprevNote) && r.polsE === true && /3% is the highest profit taker tried/.test(r.polsNote), 'edge: 0.5% and 3% flagged'); }
{ const g = { '2026-12-08': row('2026-12-08', null, 0, { why: 'u' }), '2026-12-09': row('2026-12-09', 0, 0, { why: 'z' }) };
  const r = run(et('2026-12-10', 12), mkBT({ g }));
  ok(r.poprev == null && /no profit taker from 0\.5% to 3% had \$250 in use/.test(r.poprevNote) && /at 1\.5% \(Beta return\): no return/.test(r.poprevNote), "opt_why u: blank with the reason");
  ok(r.pols == null && /no profit taker from 0\.5% to 3% earned anything/.test(r.polsNote), "opt_why z: blank with the reason");
  ok(r.rpo == null && /Last session optimal profit taker is blank/.test(r.rpoNote), 'Relative blank when the last session is'); }
{ const g = { '2026-12-09': row('2026-12-09', 0.02, 5).slice(0, 22) };
  const r = run(et('2026-12-10', 12), mkBT({ g }));
  ok(r.pols == null && /not worked out for this bot day/.test(r.polsNote) && near(r.btls, 2), 'a row stored before v775: blank, Beta return still shown'); }
{ const e = row('2026-12-09', null, null); e[19] = 'no 1-minute bars'; const r = run(et('2026-12-10', 12), mkBT({ g: { '2026-12-09': e } }));
  ok(r.pols == null && /no optimal profit taker: no 1-minute bars/.test(r.polsNote), 'an error row: blank with the error');
  const r2 = run(et('2026-12-10', 12), mkBT({ g: {} })); ok(r2.pols == null && /^No optimal profit taker for Wed 9 Dec for this name/.test(r2.polsNote), 'no row for the day'); }
// ---- current day (the same states as Current day beta return)
{ const r = run(et('2026-12-10', 0, 30), mkBT());
  ok(r.btCsDate === '2026-12-10' && near(r.pocs, 0.7) && near(r.pocsR, 2.51) && r.pocsC === 19 && /so far: up to Wed 23:48 ET/.test(r.pocsNote) && /2\.51% after fees so far/.test(r.pocsNote),
    'Thu 00:30: the bot day so far from the hourly row (' + r.pocsNote.slice(0, 150) + ')'); }
{ const r = run(et('2026-12-10', 3, 0), mkBT()); ok(r.btCsOld === true && near(r.pocs, 0.7) && /hourly run is late/.test(r.pocsNote), 'Thu 03:00: greyed with the late note'); }
{ const r = run(et('2026-12-10', 20, 10), mkBT()); ok(r.pocs == null && /in progress: no figures for it yet/.test(r.pocsNote), 'Thu 20:10: no figures yet'); }
{ const BT = mkBT({ s: ['2026-12-10', '2026-12-11'], g: { '2026-12-11': row('2026-12-11', 0.025, 11, { pt: 1.2, on: 0.03, oc: 14, oe: 2000 }) },
  lm: { sessions: ['2026-12-11'], made: '2026-12-12T00:27:00Z', published_at: '2026-12-12T00:27:30Z' }, l: row('2026-12-11', 0.021, 9, { pt: 0.9, on: 0.028, oc: 15, oe: 1900 }, '2026-12-11T19:25:00-05:00') });
  const r = run(et('2026-12-12', 12, 0), BT);
  ok(r.btCsDate === '2026-12-11' && near(r.pocs, 1.2) && /as in Last session optimal profit taker/.test(r.pocsNote), 'Saturday: the stored finished day (' + r.pocsNote.slice(0, 120) + ')');
  BT.s = ['2026-12-09', '2026-12-10']; BT.g = {};
  const r2 = run(et('2026-12-11', 21, 0), BT); ok(near(r2.pocs, 0.9) && /its last hourly run/.test(r2.pocsNote), 'Fri 21:00 before the nightly run: the last hourly row'); }
{ const BT = mkBT({ s: ['2026-12-09', '2026-12-10'], g: {}, lm: { sessions: ['2026-12-10'], made: '2026-12-11T00:26:00Z' }, l: null });
  const r = run(et('2026-12-12', 12, 0), BT); ok(r.pocs == null && /^No optimal profit taker for Thu 10 Dec for this name/.test(r.pocsNote), 'Saturday, no row for the name: blank with the reason (' + r.pocsNote + ')'); }
// ---- a failed read and a read still loading
{ const r = run(et('2026-12-10', 12), false);
  ok(['po20', 'po10', 'po5', 'po3', 'pols', 'poprev', 'pocs', 'rpo'].every(k => r[k] == null && /could not be loaded/.test(r[k + 'Note'])), 'read failed: every cell blank, "could not be loaded"');
  const r2 = run(et('2026-12-10', 12), null); ok(['po20', 'pocs', 'pols'].every(k => r2[k] == null && /^Loading the optimal profit taker/.test(r2[k + 'Note'])), 'still loading'); }
console.log(fails.length ? `\n${fails.length} of ${checks} checks FAILED` : `\nall ${checks} checks passed`);
process.exit(fails.length ? 1 : 0);

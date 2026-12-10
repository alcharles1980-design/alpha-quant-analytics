// v771: the Beta return group's logic in ssRow (the shipped source, built with new Function as unit.js does) on hand-made inputs, in every
// time state of Current day beta return and every case of the window columns, against values worked out here from the inputs:
//   current day: in progress with the hourly row (fresh, then over 2½ hours old), a new bot day not yet worked out (8:10 pm), Friday 9 pm
//   before the nightly run (the last hourly row), Saturday (the stored finished day), the night before Christmas, no calendar (weekdays);
//   windows: all returns, days under $250 left out, a day with no bars, a missing day, more than half under $250, too few stored days;
//   Relative = last session ÷ 20 days; a failed read. node btunit.js [app.jsx]   (default: the newest app_vN.jsx)
const fs = require('fs');
const SRC = fs.readFileSync(process.argv[2] || require('./lib').APP, 'utf8').split('\n');
const L = (a, b) => SRC.slice(a - 1, b).join('\n');
const find = re => SRC.findIndex(l => re.test(l)) + 1;
const ssStart = find(/^\/\/ ===== Stock Selection & Opportunities/), ssEnd = (find(/^function SsLiveLine\(p\)/) || find(/^function StockSelectionPage\(p\)/)) - 1;
const code = [L(find(/^function getETOffset\(/), find(/^function verifyFetchIntegrity\(/) - 1), L(find(/^var CX_MON=/), find(/^var CX_HR=/)), L(find(/^function cxEt\(ms\)/), find(/^function cxEt\(ms\)/) + 8),
  SRC[find(/^function cxDm\(/) - 1], SRC[find(/^var CX_WD=/) - 1], L(find(/^function cxCandleWhen\(/), find(/^function cxCandleWhen\(/) + 4), L(ssStart, ssEnd)].join('\n');
let NOW = 0; const RD = Date; class FD extends RD { constructor(...a) { if (a.length === 0) super(NOW); else super(...a); } static now() { return NOW; } }
const { ssRow, etIso, ssBotDay } = new Function('Date', code + '\nreturn {ssRow:ssRow,etIso:etIso,ssBotDay:typeof ssBotDay!=="undefined"?ssBotDay:null};')(FD);
const fails = []; let checks = 0; const ok = (c, m) => { checks++; if (!c) { fails.push(m); console.log('FAIL', m); } else if (process.env.V) console.log('ok  ', m); };
const near = (a, b) => a != null && b != null && Math.abs(a - b) < 1e-9 * Math.max(1, Math.abs(b));
const et = (d, h, m) => Date.parse(etIso(d, h, m || 0, 0));
const base = { ticker: 'TST', name: 'Test Co', type: 'CS', typeL: 'Stock', toplistO: 3, toplist: '$1bn–5bn' };
// trading days (the calendar the page loads): Christmas (Fri 25 Dec) left out, 24 Dec closes at 1 pm
const CAL = {}; ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-14', '2026-12-15',
  '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-28'].forEach(d => { CAL[d] = d === '2026-12-24' ? '13:00' : '16:00'; });
// a stored row: [sym, session, net, ret, cycles, profit, fees, exposure, peak, open_lots, open_cost, unreal, first, last, low, high, start_t, end_t, note, err, run_made, bars]
const row = (d, net, cyc, extra) => ['TST', d, net, net == null ? null : net + 0.001, cyc, cyc * 8, cyc * 0.7, 2000, 3500, 2, 1000, -3.5, 100, 99, 97, 102, d + 'T20:00:00', d + 'T19:59:00', null, null, '2026-12-10T02:30:00Z', 900].concat(extra || []);
const HS = ['2026-11-11', '2026-11-12', '2026-11-13', '2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-27',
  '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-07', '2026-12-08', '2026-12-09'];
const NETS = HS.map((d, i) => +(0.01 + 0.001 * i).toFixed(6)), CYC = HS.map((d, i) => 5 + i);
const mkBT = (o) => Object.assign({ s: ['2026-12-08', '2026-12-09'], g: { '2026-12-08': row('2026-12-08', NETS[18], CYC[18]), '2026-12-09': row('2026-12-09', NETS[19], CYC[19]) },
  hs: HS, h: ['r'.repeat(20), NETS, CYC], lm: { sessions: ['2026-12-10'], made: '2026-12-10T04:49:19Z', published_at: '2026-12-10T04:49:21Z' },
  l: row('2026-12-10', 0.0168, 7, ['2026-12-09T23:48:00-05:00']) }, o || {});
const run = (now, BT, cal) => { NOW = now; return ssRow(Object.assign({}, base), null, { snap: null, trade: null, quote: null }, null, null, null, null, cal === undefined ? CAL : cal, null, null, null, null, null, null, BT); };
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
ok(typeof ssBotDay === 'function', 'ssBotDay is in the page block');
// ---- windows and Relative, all returns
{ const r = run(et('2026-12-10', 12), mkBT());
  for (const W of [20, 10, 5, 3]) { ok(near(r['bt' + W], mean(NETS.slice(-W)) * 100), 'all returns: Beta return (' + W + ' days) = the average of the last ' + W + ' (' + r['bt' + W] + ')');
    ok(near(r['bt' + W + 'C'], mean(CYC.slice(-W))), 'all returns: cycles a day (' + W + ' days)'); }
  ok(/over the 20 bot days Wed 11 Nov to Wed 9 Dec/.test(r.bt20Note) && /best Wed 9 Dec 2\.90%, worst Wed 11 Nov 1\.00%/.test(r.bt20Note), 'the 20-day hover: span, best and worst (' + r.bt20Note.slice(0, 150) + ')');
  ok(near(r.btls, NETS[19] * 100) && r.btLsDate === '2026-12-09' && near(r.btprev, NETS[18] * 100) && r.btPrevDate === '2026-12-08', 'Last session and Previous day unchanged');
  ok(near(r.brt, NETS[19] * 100 / (mean(NETS) * 100)) && /= \d\.\d\dx$/.test(r.brtNote), 'Relative = last session ÷ 20 days (' + r.brt + ')'); }
// ---- days under $250 (no return) left out of the return, counted in the cycles; more than half -> blank with the cycles
{ const st = 'r'.repeat(15) + 'rruur', nets = NETS.map((x, i) => st[i] === 'u' ? null : x), r = run(et('2026-12-10', 12), mkBT({ h: [st, nets, CYC] }));
  const keep = W => NETS.slice(-W).filter((x, i) => st.slice(-W)[i] === 'r');
  ok(near(r.bt20, mean(keep(20)) * 100) && /\(2 with less than \$250 in use, left out of the average\)/.test(r.bt20Note), 'under $250: left out of the 20-day average');
  ok(near(r.bt5, mean(keep(5)) * 100) && near(r.bt5C, mean(CYC.slice(-5))), 'under $250: 5 days = the 3 returns; cycles over all 5');
  ok(r.bt3 == null && near(r.bt3C, mean(CYC.slice(-3))) && /no return on 2 of them, more than half/.test(r.bt3Note), '3 days, 2 under $250: blank return, cycles shown (' + r.bt3Note.slice(0, 90) + ')'); }
// ---- a day with no bars inside the 20 but not the 10; a missing day
{ const st = 'reerrrrrrrrrrrrrrrrr', r = run(et('2026-12-10', 12), mkBT({ h: [st, NETS, CYC] }));
  ok(r.bt20 == null && r.bt20C == null && /No 1-minute bars for this name on 2 of the 20 bot days .* \(first: Thu 12 Nov\)/.test(r.bt20Note), 'no bars on 2 of 20: blank (' + r.bt20Note.slice(0, 100) + ')');
  ok(near(r.bt10, mean(NETS.slice(-10)) * 100), 'no bars outside the 10: the 10-day figure stands');
  ok(r.brt == null && /Beta return \(20 days\) is blank/.test(r.brtNote), 'Relative blank when the 20-day figure is'); }
{ const st = 'rrrrrrrrrrrrrrrrr-rr', r = run(et('2026-12-10', 12), mkBT({ h: [st, NETS, CYC] }));
  ok(r.bt3 == null && /No Beta return stored for 1 of the 3 bot days/.test(r.bt3Note), 'a missing day inside the 3: blank (' + r.bt3Note.slice(0, 80) + ')'); }
{ const r = run(et('2026-12-10', 12), mkBT({ hs: HS.slice(-4), h: ['rrrr', NETS.slice(-4), CYC.slice(-4)] }));
  ok(r.bt5 == null && r.bt5Note === 'Needs 5 stored bot days (4 so far)' && near(r.bt3, mean(NETS.slice(-3)) * 100), 'only 4 stored bot days: 5 days blank, 3 days shown'); }
{ const r = run(et('2026-12-10', 12), mkBT({ h: null }));
  ok(r.bt20 == null && /^No Beta return stored for this name/.test(r.bt20Note), 'no history for the name'); }
// ---- current day
{ const r = run(et('2026-12-10', 0, 30), mkBT());
  ok(r.btCsDate === '2026-12-10' && r.btCsProg === true && near(r.btcs, 1.68) && r.btcsC === 7 && !r.btCsOld, 'Thu 00:30 ET: the bot day of Thu 10 Dec so far, from the hourly row');
  ok(/so far: up to Wed 23:48 ET/.test(r.btcsNote) && /7 cycles so far/.test(r.btcsNote) && /still open now/.test(r.btcsNote) && /average capital in use so far/.test(r.btcsNote), 'Thu 00:30: the hover says so far (' + r.btcsNote.slice(0, 120) + ')'); }
{ const r = run(et('2026-12-10', 3, 0), mkBT());
  ok(r.btCsOld === true && /over 2½ hours ago: the hourly run is late/.test(r.btcsNote), 'Thu 03:00 with the 23:48 row: greyed as late'); }
{ const r = run(et('2026-12-10', 20, 10), mkBT());
  ok(r.btCsDate === '2026-12-11' && r.btCsProg === true && r.btcs == null && /in progress: no figures for it yet/.test(r.btcsNote), 'Thu 20:10: the bot day of Fri 11 Dec, no figures yet (' + r.btcsNote + ')'); }
{ const BT = mkBT({ lm: { sessions: ['2026-12-10'], made: '2026-12-11T00:26:00Z', published_at: '2026-12-11T00:26:30Z' }, l: null });
  const r = run(et('2026-12-10', 19, 40), BT); ok(r.btcs == null && /no figures for this name in the run of/.test(r.btcsNote), 'in progress, the name not in the run: blank with the reason'); }
{ const BT = mkBT({ s: ['2026-12-09', '2026-12-10'], g: { '2026-12-10': row('2026-12-10', 0.03, 12) }, lm: { sessions: ['2026-12-11'], made: '2026-12-12T00:27:00Z', published_at: '2026-12-12T00:27:30Z' },
  l: row('2026-12-11', 0.021, 9, ['2026-12-11T19:25:00-05:00']) });
  const r = run(et('2026-12-11', 21, 0), BT);
  ok(r.btCsDate === '2026-12-11' && r.btCsProg === false && near(r.btcs, 2.1) && /its last hourly run/.test(r.btcsNote) && /still open then/.test(r.btcsNote), 'Fri 21:00 before the nightly run: the last hourly row of Fri 11 Dec, latest session (' + r.btcsNote.slice(0, 110) + ')');
  BT.s = ['2026-12-10', '2026-12-11']; BT.g = { '2026-12-11': row('2026-12-11', 0.025, 11) };
  const r2 = run(et('2026-12-12', 12, 0), BT);
  ok(r2.btCsDate === '2026-12-11' && r2.btCsProg === false && near(r2.btcs, 2.5) && r2.btcsC === 11 && /finished/.test(r2.btcsNote), 'Saturday: the stored finished Fri 11 Dec (' + r2.btcsNote.slice(0, 90) + ')');
  const r3 = run(et('2026-12-13', 20, 30), BT);
  ok(r3.btCsDate === '2026-12-14' && r3.btCsProg === true && r3.btcs == null, 'Sun 20:30: the bot day of Mon 14 Dec has begun, no figures yet'); }
{ const BT = mkBT({ s: ['2026-12-23', '2026-12-24'], g: { '2026-12-24': row('2026-12-24', 0.011, 4) }, lm: { sessions: ['2026-12-24'], made: '2026-12-25T00:26:00Z', published_at: '2026-12-25T00:26:30Z' },
  l: row('2026-12-24', 0.01, 3, ['2026-12-24T19:25:00-05:00']) });
  const r = run(et('2026-12-24', 21, 0), BT);
  ok(r.btCsDate === '2026-12-24' && r.btCsProg === false && near(r.btcs, 1.1), 'Thu 24 Dec 21:00 (Christmas next): no bot day in progress, the finished 24 Dec');
  const r2 = run(et('2026-12-27', 20, 30), BT); ok(r2.btCsDate === '2026-12-28' && r2.btCsProg === true, 'Sun 27 Dec 20:30: the bot day of Mon 28 Dec'); }
{ const r = run(et('2026-12-10', 0, 30), mkBT(), {});
  ok(r.btCsDate === '2026-12-10' && r.btCsProg === true && near(r.btcs, 1.68), 'no calendar loaded: weekdays (Thu 10 Dec in progress)');
  const r2 = run(et('2026-12-12', 10, 0), mkBT(), {}); ok(r2.btCsProg === false, 'no calendar loaded: Saturday has no bot day in progress'); }
// ---- a failed read and a read still loading
{ const r = run(et('2026-12-10', 12), false);
  ok(['bt20', 'bt10', 'bt5', 'bt3', 'btls', 'btprev', 'btcs', 'brt'].every(k => r[k] == null && /could not be loaded/.test(r[k + 'Note'])), 'read failed: every Beta cell blank, "could not be loaded"');
  const r2 = run(et('2026-12-10', 12), null); ok(['bt20', 'btcs', 'btls'].every(k => r2[k] == null && /^Loading Beta return/.test(r2[k + 'Note'])), 'still loading: "Loading Beta return…"'); }
console.log(fails.length ? `\n${fails.length} of ${checks} checks FAILED` : `\nall ${checks} checks passed`);
process.exit(fails.length ? 1 : 0);

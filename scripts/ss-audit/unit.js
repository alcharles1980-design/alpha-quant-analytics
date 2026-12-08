// v754 audit: ssRow (the shipped source, built with new Function) in every time state, on synthetic but realistic inputs: regular hours,
// after the close, an early close (1 pm) before and after, after 8 pm, a weekend, pre-market, and a name with a trade but no snapshot.
// Each case checks Close, Change since close, Daily return, the Last session return and its label, Today's / Previous day high-low dates,
// and the session dates, against values worked out here by hand from the inputs. node unit.js [app.jsx]   (default: the newest app_vN.jsx)
const fs = require('fs');
const SRC = fs.readFileSync(process.argv[2] || require('./lib').APP, 'utf8').split('\n');
const L = (a, b) => SRC.slice(a - 1, b).join('\n');
const find = re => SRC.findIndex(l => re.test(l)) + 1;
// v756: the block now holds two JSX components (SsLiveLine, SsHealthLine) before the page: the slice stops at the first of them
const ssStart = find(/^\/\/ ===== Stock Selection & Opportunities/), ssEnd = (find(/^function SsLiveLine\(p\)/) || find(/^function StockSelectionPage\(p\)/)) - 1;
const code = [L(find(/^function getETOffset\(/), find(/^function verifyFetchIntegrity\(/) - 1), L(find(/^var CX_MON=/), find(/^var CX_HR=/)), L(find(/^function cxEt\(ms\)/), find(/^function cxEt\(ms\)/) + 8),
  SRC[find(/^function cxDm\(/) - 1], SRC[find(/^var CX_WD=/) - 1], L(find(/^function cxCandleWhen\(/), find(/^function cxCandleWhen\(/) + 4), L(ssStart, ssEnd)].join('\n');
let NOW = 0; const RD = Date; class FD extends RD { constructor(...a) { if (a.length === 0) super(NOW); else super(...a); } static now() { return NOW; } }
const lib = new Function('Date', code + '\nreturn {ssRow:ssRow,cxEt:cxEt,etIso:etIso,ssMkt:typeof ssMkt!=="undefined"?ssMkt:null,ssBoWanted:typeof ssBoWanted!=="undefined"?ssBoWanted:null,' +
  'ssLiveView:typeof ssLiveView!=="undefined"?ssLiveView:null,ssBarsExpected:typeof ssBarsExpected!=="undefined"?ssBarsExpected:null};')(FD);
const { ssRow, etIso, ssMkt, ssBoWanted, ssLiveView, ssBarsExpected } = lib;
const fails = []; let checks = 0; const ok = (c, m) => { checks++; if (!c) { fails.push(m); console.log('FAIL', m); } else if (process.env.V) console.log('ok  ', m); };
const near = (a, b) => a != null && b != null && Math.abs(a - b) < 1e-9 * Math.max(1, Math.abs(b));
const et = (d, h, m) => Date.parse(etIso(d, h, m || 0, 0));
// a weekday history ending on `last` (inclusive), 300 sessions, closes 100 + small steps; Thanksgiving 26 Nov 2026 left out
function hist(last) {
  const ds = []; let t = Date.UTC(+last.slice(0, 4), +last.slice(5, 7) - 1, +last.slice(8, 10));
  while (ds.length < 300) { const d = new RD(t).toISOString().slice(0, 10), w = new RD(t).getUTCDay(); if (w > 0 && w < 6 && d !== '2026-11-26') ds.unshift(d); t -= 864e5; }
  const H = { d: ds, o: [], h: [], l: [], c: [], v: [], dv: [], n: [] };
  ds.forEach((d, i) => { const c = 100 + (i % 7) - 3 + i * 0.01; H.o.push(c - 0.2); H.h.push(c + 1); H.l.push(c - 1); H.c.push(c); H.v.push(1e6 + i); H.dv.push((1e6 + i) * c); H.n.push(5000 + i); });
  return H;
}
const bar = (d, o, h, l, c) => ({ t: d + 'T05:00:00Z', o, h, l, c, v: 2e6, vw: (h + l) / 2, n: 9000 });
const base = { ticker: 'TST', name: 'Test Co', type: 'CS', typeL: 'Stock', toplistO: 3, toplist: '$1bn–5bn' };
const CAL = { '2026-11-24': '16:00', '2026-11-25': '16:00', '2026-11-27': '13:00', '2026-11-30': '16:00', '2026-12-01': '16:00', '2026-12-02': '16:00' };
function run(name, now, H, snap, trade, chk) {
  NOW = now; const Lv = { snap, trade: trade || null, quote: null };
  const r = ssRow(Object.assign({}, base), H, Lv, null, null, null, null, CAL, null, null, null, null);
  chk(r, H); }
const ci = (H, d) => H.c[H.d.indexOf(d)];
// 1. regular hours, Tue 1 Dec 11:00: the live bar is today's, appended after Mon 30 Nov
{ const H = hist('2026-11-30'), n = H.d.length, dB = bar('2026-12-01', 104.0, 106.0, 103.5, 105.0);
  run('rth', et('2026-12-01', 11), H, { dailyBar: dB, prevDailyBar: bar('2026-11-30', 1, 1, 1, H.c[n - 1]) }, { p: 105.2, t: et('2026-12-01', 10, 59), feed: 'sip' }, (r) => {
    ok(near(r.close, H.c[n - 1]), 'rth: Close = Mon 30 Nov close'); ok(near(r.since, (105.2 / H.c[n - 1] - 1) * 100), 'rth: Change since close = the day so far');
    ok(near(r.dayret, (105 / H.c[n - 1] - 1) * 100), 'rth: Daily return = live bar vs Mon close'); ok(r.hlDate === '2026-12-01' && r.hi === 106 && r.lo === 103.5, "rth: Today's high / low = the live bar, dated Tue 1 Dec");
    ok(r.hlpDate === '2026-11-30' && near(r.hip, H.h[n - 1]), 'rth: Previous day = Mon 30 Nov'); ok(r.rlsDate === '2026-12-01' && near(r.rls, r.dayret), 'rth: Last session return = Daily return, dated Tue 1 Dec');
    ok(/^Price so far Tue 1 Dec/.test(r.rlsNote || ''), 'rth: the hover says "Price so far" (' + (r.rlsNote || '').slice(0, 40) + ')');
    ok(near(r.r5, (105 / H.c[n - 5] - 1) * 100), 'rth: 5-day return ends at the live price'); ok(r.rprevDate === '2026-11-30', 'rth: Previous day return = Mon 30 Nov');
    ok(r.lsDate === '2026-12-01' && near(r.rvol, 2e6 * (106 + 103.5) / 2 / (H.dv.slice(n - 20).reduce((a, b) => a + b) / 20)), 'rth: Relative $ volume = live $ volume ÷ the 20 finished sessions');
    ok(near(r.ma5, H.c.slice(n - 5).reduce((a, b) => a + b) / 5), 'rth: the moving averages use finished closes only'); }); }
// 2. after the close, before 8 pm, Tue 1 Dec 17:00: today's bar complete, an after-hours trade
{ const H = hist('2026-11-30'), n = H.d.length, dB = bar('2026-12-01', 104, 106.5, 103.5, 106);
  run('post', et('2026-12-01', 17), H, { dailyBar: dB, prevDailyBar: bar('2026-11-30', 1, 1, 1, H.c[n - 1]) }, { p: 106.5, t: et('2026-12-01', 16, 59), feed: 'sip' }, (r) => {
    ok(near(r.close, 106), 'post: Close = today\'s close'); ok(near(r.since, (106.5 / 106 - 1) * 100), 'post: Change since close = the after-hours move');
    ok(/^Close Tue 1 Dec/.test(r.rlsNote || ''), 'post: the hover says "Close" after 4 pm (' + (r.rlsNote || '').slice(0, 30) + ')'); }); }
// 3. early close, Fri 27 Nov (1 pm): at 14:00 an after-hours trade -> Close = Friday's; at 12:30 -> Wednesday's
{ const H = hist('2026-11-25'), n = H.d.length, dB = bar('2026-11-27', 103, 104.5, 102.5, 104);
  run('early-after', et('2026-11-27', 14), H, { dailyBar: dB, prevDailyBar: bar('2026-11-25', 1, 1, 1, H.c[n - 1]) }, { p: 104.3, t: et('2026-11-27', 13, 59), feed: 'sip' }, (r) => {
    ok(near(r.close, 104), 'early close, 2 pm: Close = Friday\'s 1 pm close'); ok(/^Close Fri 27 Nov/.test(r.rlsNote || ''), 'early close, 2 pm: "Close", not "Price so far" (' + (r.rlsNote || '').slice(0, 30) + ')'); });
  run('early-before', et('2026-11-27', 12, 30), H, { dailyBar: dB, prevDailyBar: bar('2026-11-25', 1, 1, 1, H.c[n - 1]) }, { p: 104.1, t: et('2026-11-27', 12, 29), feed: 'sip' }, (r) => {
    ok(near(r.close, H.c[n - 1]), 'early close, 12:30: Close = Wednesday\'s'); ok(/^Price so far Fri 27 Nov/.test(r.rlsNote || ''), 'early close, 12:30: "Price so far"'); }); }
// 4. after 8 pm, Tue 1 Dec 20:30: the history now holds Tue; an overnight trade
{ const H = hist('2026-12-01'), n = H.d.length, snapBar = bar('2026-12-01', 1, 999, 0.5, 1);   // the snapshot's own bar differs: the finished bar must win
  run('night', et('2026-12-01', 20, 30), H, { dailyBar: snapBar, prevDailyBar: bar('2026-11-30', 1, 1, 1, H.c[n - 2]) }, { p: H.c[n - 1] + 0.7, t: et('2026-12-01', 20, 15), feed: 'boats' }, (r) => {
    ok(near(r.close, H.c[n - 1]), 'after 8 pm: Close = Tue close'); ok(r.hi === H.h[n - 1] && r.lo === H.l[n - 1], "after 8 pm: Today's high / low from the finished bar, not the snapshot's");
    ok(r.hlpDate === '2026-11-30', 'after 8 pm: Previous day = Mon 30 Nov'); ok(near(r.rls, (H.c[n - 1] / H.c[n - 2] - 1) * 100) && r.rlsDate === '2026-12-01', 'after 8 pm: Last session return = Tue vs Mon');
    ok(r.lastFeed === 'boats' && near(r.since, 0.7 / H.c[n - 1] * 100), 'after 8 pm: Change since close = the overnight move'); }); }
// 5. weekend, Sat 28 Nov 12:00
{ const H = hist('2026-11-27'), n = H.d.length;
  run('weekend', et('2026-11-28', 12), H, { dailyBar: bar('2026-11-27', 1, 1, 1, H.c[n - 1]), prevDailyBar: bar('2026-11-25', 1, 1, 1, H.c[n - 2]) }, { p: H.c[n - 1] - 0.3, t: et('2026-11-27', 16, 59), feed: 'sip' }, (r) => {
    ok(near(r.close, H.c[n - 1]), 'weekend: Close = Friday'); ok(r.rprevDate === '2026-11-25' && r.rlsDate === '2026-11-27', 'weekend: Last session Fri, Previous day Wed (Thanksgiving skipped)'); }); }
// 6. pre-market, Tue 1 Dec 08:00: the snapshot still holds Mon (as observed live at 04:01 today)
{ const H = hist('2026-11-30'), n = H.d.length;
  run('pre', et('2026-12-01', 8), H, { dailyBar: bar('2026-11-30', 1, 1, 1, H.c[n - 1]), prevDailyBar: bar('2026-11-27', 1, 1, 1, H.c[n - 2]) }, { p: H.c[n - 1] + 1, t: et('2026-12-01', 7, 59), feed: 'sip' }, (r) => {
    ok(near(r.close, H.c[n - 1]), 'pre-market: Close = Mon close'); ok(near(r.since, 1 / H.c[n - 1] * 100), 'pre-market: Change since close = the pre-market move');
    ok(r.hlDate === '2026-11-30' && r.hlpDate === '2026-11-27', "pre-market: Today's = Mon 30 Nov, Previous day = Fri 27 Nov"); }); }
// 7. a live trade but no snapshot for the name (pre-market): Close must be Monday's (v753 took Friday's)
{ const H = hist('2026-11-30'), n = H.d.length;
  run('nosnap', et('2026-12-01', 8), H, null, { p: H.c[n - 1] + 1, t: et('2026-12-01', 7, 59), feed: 'sip' }, (r) => {
    ok(near(r.close, H.c[n - 1]), 'no snapshot, a pre-market trade: Close = Mon close (' + r.close + ' vs ' + H.c[n - 1] + ')'); }); }
// 8. no live trade at all: Last = the last close, marked
{ const H = hist('2026-11-30'), n = H.d.length;
  run('notrade', et('2026-12-01', 8), H, { dailyBar: bar('2026-11-30', 1, 1, 1, H.c[n - 1]), prevDailyBar: bar('2026-11-27', 1, 1, 1, H.c[n - 2]) }, null, (r) => {
    ok(near(r.last, H.c[n - 1]) && r.since == null, 'no trade: Last = Mon close, no Change since close'); ok(r.lastNoTrade === '2026-11-30', 'no trade: marked (lastNoTrade = Mon 30 Nov)'); }); }
// 9. the daily bars failed (H = false) / still loading (H = null): the history cells say so
{ NOW = et('2026-12-01', 8);
  const sn = { dailyBar: bar('2026-11-30', 99, 101, 98, 100), prevDailyBar: bar('2026-11-27', 1, 1, 1, 99) };   // the snapshot loads when the bars fail
  const r1 = ssRow(Object.assign({}, base), false, { snap: sn, trade: { p: 100, t: NOW - 6e4, feed: 'sip' } }, null, null, null, null, CAL, [], null, null, null);
  ok(/could not be loaded/.test(r1.r252Note || '') && /could not be loaded/.test(r1.histMiss || '') && /could not be loaded/.test(r1.wdMiss || ''), 'bars failed: the history cells say the daily bars could not be loaded (' + r1.r252Note + ' | ' + r1.wdMiss + ')');
  const r2 = ssRow(Object.assign({}, base), null, { snap: sn, trade: null }, null, null, null, null, CAL, null, null, null, null);
  ok(/Loading the daily bars/.test(r2.r252Note || ''), 'bars loading: the cells say so (' + r2.r252Note + ')'); }
// v756: market state, Blue Ocean hours, the Live line and the expected last session (skipped on a source before v756)
if (ssMkt) {
  const CS = { '2026-11-24': '20:00', '2026-11-25': '20:00', '2026-11-27': '17:00', '2026-11-30': '20:00', '2026-12-01': '20:00', '2026-12-02': '20:00' };
  const st = (d, h, m) => ssMkt(et(d, h, m), CAL, CS).st;
  ok(st('2026-12-02', 10, 30) === 'regular', 'market: Wed 10:30 regular'); ok(st('2026-12-02', 4, 30) === 'pre', 'market: Wed 4:30 pre-market');
  ok(st('2026-12-02', 3, 59) === 'overnight', 'market: Wed 3:59 overnight'); ok(st('2026-12-01', 17, 0) === 'after', 'market: Tue 5 pm after-hours');
  ok(st('2026-12-01', 21, 0) === 'overnight', 'market: Tue 9 pm overnight (Wed trades)'); ok(st('2026-11-28', 12, 0) === 'closed', 'market: Saturday closed');
  ok(st('2026-11-27', 14, 0) === 'after', 'market: Fri 27 Nov 2 pm after-hours (1 pm close)'); ok(st('2026-11-27', 17, 30) === 'closed', 'market: Fri 27 Nov 5:30 pm closed (session closes 5 pm, no overnight)');
  ok(st('2026-11-26', 10, 0) === 'closed', 'market: Thanksgiving closed'); ok(st('2026-11-25', 21, 0) === 'closed', 'market: the night before Thanksgiving closed (no overnight session)');
  ok(ssMkt(et('2026-12-01', 21, 0), CAL, CS).start === et('2026-12-01', 20, 0), 'market: the overnight stretch starts at 8 pm');
  ok(ssBoWanted(et('2026-12-01', 20, 30), CAL, CS) && ssBoWanted(et('2026-12-02', 3, 59), CAL, CS) && ssBoWanted(et('2026-12-01', 19, 58), CAL, CS) && ssBoWanted(et('2026-12-02', 4, 1), CAL, CS),
    'Blue Ocean asked 7:58 pm to 4:02 am'); ok(!ssBoWanted(et('2026-12-02', 10, 30), CAL, CS) && !ssBoWanted(et('2026-12-02', 4, 5), CAL, CS) && !ssBoWanted(et('2026-11-28', 21, 0), CAL, CS),
    'Blue Ocean not asked in regular hours, at 4:05 am or on a Saturday night');
  ok(ssBarsExpected(CAL, '2026-12-02') === '2026-12-01' && ssBarsExpected(CAL, '2026-11-30') === '2026-11-27' && ssBarsExpected({}, '2026-12-02') === null, 'expected last session from the calendar');
  const T0 = et('2026-12-02', 10, 30), mk = ssMkt(T0, CAL, CS), L = { A: { trade: { t: T0 - 5000 } }, B: { trade: { t: T0 - 60000 } } };
  const lv = (Lx, S, now, mkx) => ssLiveView(Lx, S, mkx || mk, now || T0, true, 336);
  ok(lv(L, { firstAt: T0 - 9e4, tryAt: T0 - 2000, okAt: T0 - 2000 }).lvl === 'green', 'live: green when a trade is 5 s old and the last update worked');
  const a = lv(L, { firstAt: T0 - 9e4, tryAt: T0 - 1000, okAt: T0 - 31000, failAt: T0 - 1000, msg: '4 of 4 requests failed: Alpaca 500', nextAt: T0 + 4000 });
  ok(a.lvl === 'amber' && /failed \(4 of 4 requests failed: Alpaca 500\)/.test(a.txt) && /trying again in 4 s/.test(a.txt), 'live: amber after a failed update, with the retry (' + a.txt + ')');
  const r = lv(L, { firstAt: T0 - 3e5, tryAt: T0 - 1000, okAt: T0 - 130000, failAt: T0 - 1000, msg: 'x' });
  ok(r.lvl === 'red' && /^Updates failing for 2 min/.test(r.txt), 'live: red after 2 min of failed updates (' + r.txt + ')');
  const s2 = lv({ A: { trade: { t: T0 - 125000 } } }, { firstAt: T0 - 3e5, tryAt: T0 - 1000, okAt: T0 - 1000 });
  ok(s2.lvl === 'red' && /^No fresh prices for 2 min/.test(s2.txt), 'live: red when the feed answers but nothing traded for 2 min (' + s2.txt + ')');
  const c = lv(L, { firstAt: T0 - 9e4, tryAt: T0 - 1000, okAt: T0 - 1000 }, et('2026-11-28', 12, 0), ssMkt(et('2026-11-28', 12, 0), CAL, CS));
  ok(c.lvl === 'closed' && /^Market closed/.test(c.txt), 'live: grey on a Saturday');
  const P0 = et('2026-12-02', 4, 1), pm = ssMkt(P0, CAL, CS), old = { A: { trade: { t: et('2026-12-02', 3, 59) } } };
  ok(lv(old, { firstAt: P0 - 5000, tryAt: P0 - 1000, okAt: P0 - 1000 }, P0, pm).lvl === 'wait', 'live: grey at 4:01 am before the first pre-market trade');
  const P1 = et('2026-12-02', 4, 15), w = lv(old, { firstAt: P1 - 5000, tryAt: P1 - 1000, okAt: P1 - 1000 }, P1, ssMkt(P1, CAL, CS));
  ok(w.lvl === 'red' && /No trade since 4 am ET/.test(w.txt), 'live: red at 4:15 am with no trade since 4 am (' + w.txt.slice(0, 60) + ')');
  ok(lv(L, {}, T0).lvl === 'wait' && ssLiveView(L, {}, mk, T0, false, 336).lvl === 'amber' && ssLiveView(L, { tryAt: T0 }, mk, T0, true, 0).lvl === 'wait', 'live: loading, no keys, no lists');
}
// v758: a source that has the name but no ratings or no target says so in the blank cells (BBW: TipRanks had no ratings over the 3 months
// and sent a placeholder Hold, which the loader now drops)
{ const H = hist('2026-11-30'), n = H.d.length, now = et('2026-12-02', 10, 30); NOW = now;
  const Lv = { snap: { dailyBar: bar('2026-12-02', 1, 1, 1, H.c[n - 1]), prevDailyBar: bar('2026-11-30', 1, 1, 1, H.c[n - 1]) }, trade: { p: 100, t: now - 5000, feed: 'sip' }, quote: null };
  const F = '2026-12-02T10:13:14.888+00:00';
  const Yfull = { rating: 'Strong Buy', mean: 1.5, n: 3, sb: 2, b: 1, h: 0, s: 0, ss: 0, nT: 3, target: 45, lo: 40, hi: 50, fetched: F };
  const Tnone = { rating: null, n: null, nB: 0, nH: 0, nS: 0, d: '2/12/26', target: null, lo: null, hi: null, fetched: F };
  const row = (Y, T) => ssRow(Object.assign({}, base), H, Lv, Y, T, null, null, CAL, null, null, null, null);
  let r = row(Yfull, Tnone);
  ok(r.trr == null && r.tpn == null && r.tpMiss === 'TipRanks has no analyst ratings over the last 3 months and no price target for this name (read 2026-12-02)',
    'analysts: TipRanks with no ratings and no target: no consensus, the blank cells say why (' + r.tpMiss + ')');
  ok(r.yr === 'Strong Buy' && r.yan === 3 && r.ytg === 45 && r.yaMiss == null, 'analysts: Yahoo complete: no blank-cell note');
  r = row(Object.assign({}, Yfull, { n: null, target: null, lo: null, hi: null }), Object.assign({}, Tnone, { rating: 'Hold', n: 4, nB: 1, nH: 3, target: 30, lo: 28, hi: 32 }));
  ok(r.yr === 'Strong Buy' && r.yaMiss === 'Yahoo has no analyst ratings this month and no price target for this name (snapshot 2026-12-02)', 'analysts: Yahoo label with no counts and no target (' + r.yaMiss + ')');
  ok(r.trr === 'Hold' && r.tpn === 4 && r.tpMiss == null, 'analysts: TipRanks complete: rating and counts, no note');
  r = row(Object.assign({}, Yfull, { target: null, lo: null, hi: null }), Object.assign({}, Tnone, { rating: 'Hold', n: 2, nH: 2 }));
  ok(r.yaMiss === 'Yahoo has no price target for this name (snapshot 2026-12-02)' && r.tpMiss === 'TipRanks has no price target for this name (read 2026-12-02)', 'analysts: counts but no target: the target cells say so');
  r = row(null, false);
  ok(r.yaMiss === 'Loading the analyst data…' && /could not be loaded/.test(r.tpMiss || ''), 'analysts: loading and failed reads keep their own words');
  r = row(undefined, undefined);
  ok(/^not in the app’s Yahoo snapshot/.test(r.yaMiss || '') && /^not in the app’s TipRanks cache/.test(r.tpMiss || ''), 'analysts: a name the sources do not have keeps its note'); }
console.log(JSON.stringify({ checks, fails: fails.length }));

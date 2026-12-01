// v754 audit: ssRow (the shipped source, built with new Function) in every time state, on synthetic but realistic inputs: regular hours,
// after the close, an early close (1 pm) before and after, after 8 pm, a weekend, pre-market, and a name with a trade but no snapshot.
// Each case checks Close, Change since close, Daily return, the Last session return and its label, Today's / Previous day high-low dates,
// and the session dates, against values worked out here by hand from the inputs. node unit.js [app.jsx]   (default: the newest app_vN.jsx)
const fs = require('fs');
const SRC = fs.readFileSync(process.argv[2] || require('./lib').APP, 'utf8').split('\n');
const L = (a, b) => SRC.slice(a - 1, b).join('\n');
const find = re => SRC.findIndex(l => re.test(l)) + 1;
const ssStart = find(/^\/\/ ===== Stock Selection & Opportunities/), ssEnd = find(/^function StockSelectionPage\(p\)/) - 1;
const code = [L(14, 34), L(find(/^var CX_MON=/), find(/^var CX_HR=/)), L(find(/^function cxEt\(ms\)/), find(/^function cxEt\(ms\)/) + 8),
  SRC[find(/^function cxDm\(/) - 1], SRC[find(/^var CX_WD=/) - 1], L(find(/^function cxCandleWhen\(/), find(/^function cxCandleWhen\(/) + 4), L(ssStart, ssEnd)].join('\n');
let NOW = 0; const RD = Date; class FD extends RD { constructor(...a) { if (a.length === 0) super(NOW); else super(...a); } static now() { return NOW; } }
const lib = new Function('Date', code + '\nreturn {ssRow:ssRow,cxEt:cxEt,etIso:etIso};')(FD);
const { ssRow, etIso } = lib;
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
console.log(JSON.stringify({ checks, fails: fails.length }));

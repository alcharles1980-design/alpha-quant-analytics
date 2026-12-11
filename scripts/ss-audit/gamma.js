// v760 (v761: call levels C1-C3 and put levels P1-P3): the GEX & gamma and Options implied volatility columns in ssRow (the shipped source, built with new Function), on rows shaped
// like the lab's summary_row: distances from Last (live, or the stored price without one), "flip crossed" both ways, an older run kept
// with its error, a name with no row, a failed and a loading read, a missing second expiry, and the formatting helpers.
// node gamma.js [app.jsx]   (default: the newest app_vN.jsx; on v759 there is no gamma block: the positive control)
const fs = require('fs');
const SRC = fs.readFileSync(process.argv[2] || require('./lib').APP, 'utf8').split('\n');
const L = (a, b) => SRC.slice(a - 1, b).join('\n');
const find = re => SRC.findIndex(l => re.test(l)) + 1;
const ssStart = find(/^\/\/ ===== Stock Selection & Opportunities/), ssEnd = (find(/^function SsLiveLine\(p\)/) || find(/^function StockSelectionPage\(p\)/)) - 1;
const code = [L(find(/^function getETOffset\(/), find(/^function verifyFetchIntegrity\(/) - 1), L(find(/^var CX_MON=/), find(/^var CX_HR=/)), L(find(/^function cxEt\(ms\)/), find(/^function cxEt\(ms\)/) + 8),
  SRC[find(/^function cxDm\(/) - 1], SRC[find(/^var CX_WD=/) - 1], L(find(/^function cxCandleWhen\(/), find(/^function cxCandleWhen\(/) + 4), L(ssStart, ssEnd)].join('\n');
let NOW = Date.parse('2026-12-03T15:30:00Z'); const RD = Date; class FD extends RD { constructor(...a) { if (a.length === 0) super(NOW); else super(...a); } static now() { return NOW; } }
const lib = new Function('Date', code + '\nreturn {ssRow:ssRow,ssStrike:typeof ssStrike!=="undefined"?ssStrike:null,ssGxM:typeof ssGxM!=="undefined"?ssGxM:null,ssGxWhen:typeof ssGxWhen!=="undefined"?ssGxWhen:null,ssSortVal:ssSortVal,SS_BYK:SS_BYK,SS_FOLD:SS_FOLD,SS_STD:SS_STD};')(FD);
const { ssRow, ssStrike, ssGxM, ssGxWhen, ssSortVal, SS_BYK, SS_FOLD, SS_STD } = lib;
const fails = []; let checks = 0; const ok = (c, m) => { checks++; if (!c) { fails.push(m); console.log('FAIL', m); } else if (process.env.V) console.log('ok  ', m); };
const near = (a, b) => a != null && b != null && Math.abs(a - b) < 1e-9 * Math.max(1, Math.abs(b));
const base = () => ({ ticker: 'TST', name: 'Test Co', type: 'CS', typeL: 'Stock', toplistO: 3, toplist: '$1bn–5bn' });
// a lab row: computed at 100.00; flip 98, levels 101 / 105 / 95, walls 95 / 105; call levels 105 / 101 / –, put levels 95 / 99 / 93 (v761, D-279);
// second expiry flip 102.5, call levels 110 / 100 / 106, put levels 90 / 97.5 / –
const R = () => ({ sym: 'TST', lists: 'lists', price: 100, gamma_state: 'positive', flip: 98, flip_pct: -2, G1: 101, G1_pct: 1, G2: 105, G2_pct: 5, G3: 95, G3_pct: -5,
  put_wall: 95, put_wall_pct: -5, call_wall: 105, call_wall_pct: 5, net_gamma_musd: 12.345, net_gamma_pct_adv: 0.85, total_gamma_musd: 40.2, nearest_expiry: '2026-12-04', odte: false,
  state_all: 'negative', flip_all: 103, flip_all_pct: 3, W_pct: 2.5, quotes: 'live (last 10 minutes)', oi_date: '2026-12-02', for_session: '2026-12-03', as_of: '2026-12-03 10:12:00-05:00',
  second_expiry: '2026-12-11', second_state: 'negative', second_flip: 102.5, second_flip_pct: 2.5, second_G1: 100, second_G2: 110, second_G3: null, second_put_wall: 90, second_call_wall: 110,
  C1: 105, C1_pct: 5, C2: 101, C2_pct: 1, C3: null, C3_pct: null, P1: 95, P1_pct: -5, P2: 99, P2_pct: -1, P3: 93, P3_pct: -7,
  second_C1: 110, second_C2: 100, second_C3: 106, second_P1: 90, second_P2: 97.5, second_P3: null,
  iv_near: 41.3, sd_move_near_pct: 2.9, sd_low_near: 97.1, sd_high_near: 102.9, straddle_move_near_pct: 2.3, straddle_low_near: 97.7, straddle_high_near: 102.3,
  iv_second: 38.1, sd_move_second_pct: 4.4, sd_low_second: 95.6, sd_high_second: 104.4, straddle_move_second_pct: 3.5, straddle_low_second: 96.5, straddle_high_second: 103.5,
  aqa_iv_expiry_near: '2026-12-04', aqa_iv_expiry_second: '2026-12-11', aqa_iv_sessions_near: 1.62, aqa_iv_sessions_second: 6.6, aqa_iv_source_near: '9 out-of-the-money quotes' });
const META = { made: '2026-12-03T15:12:00Z', session: '2026-12-03', quotes: 'live (last 10 minutes)', oi_date: '2026-12-02', published_at: '2026-12-03T15:17:00Z' };
const rec = (r, err) => ['TST', '2026-12-03T15:12:00Z', '2026-12-03', err || null, err ? '2026-12-03T15:42:00Z' : null, r];
const live = p => ({ snap: null, trade: p == null ? null : { p, t: NOW - 5000, feed: 'sip' }, quote: null });
const row = (GX, p) => ssRow(base(), null, live(p), null, null, null, null, {}, null, null, null, null, GX);
// 1. Last 104 (crossed nothing on the nearest: flip 98 below both 100 and 104; the second expiry's flip 102.5 is crossed: 100 below, 104 above)
{ const r = row({ meta: META, g: rec(R()) }, 104);
  ok(r.gxs === 'positive' && r.g2s === 'negative' && r.gxa === 'negative', 'states copied');
  ok(near(r.gxf, (98 / 104 - 1) * 100) && r.gxfP === 98, 'flip: distance from Last 104, price 98');
  ok(near(r.gx1, (101 / 104 - 1) * 100) && near(r.gx2, (105 / 104 - 1) * 100) && near(r.gx3, (95 / 104 - 1) * 100), 'levels: distances from Last');
  ok(r.gxpP === 95 && r.gxcP === 105 && near(r.gxp, (95 / 104 - 1) * 100), 'walls');
  ok(r.g23 == null && r.g23P == null && r.g21P === 100, 'second expiry: a missing level stays blank');
  ok(r.gxc1P === 105 && r.gxc2P === 101 && r.gxc3P == null && r.gxc3 == null && r.gxp1P === 95 && r.gxp2P === 99 && r.gxp3P === 93, 'call and put levels, nearest');
  ok(near(r.gxc1, (105 / 104 - 1) * 100) && near(r.gxp3, (93 / 104 - 1) * 100), 'call and put levels: distances from Last');
  ok(r.g2c1P === 110 && r.g2c3P === 106 && r.g2p2P === 97.5 && r.g2p3P == null && near(r.g2p2, (97.5 / 104 - 1) * 100), 'call and put levels, second expiry');
  ok(r.gxNoCP === false, 'a v3 row has the call and put fields');
  ok(r.gxsX === false && r.g2sX === true && r.gxaX === true, 'flip crossed: the second expiry’s 102.5 and the all-expiry 103 (100 -> 104), not the nearest 98');
  ok(r.gxn === 12.345 && r.gxnV === 0.85 && r.gxt === 40.2 && r.gxW === 2.5, 'net, % of ADV, total, day range');
  ok(r.ivn === 41.3 && r.ivsd === 2.9 && r.ivsdL === 97.1 && r.ivsdH === 102.9 && r.ivst === 2.3 && r.iv2st === 3.5 && r.iv2stH === 103.5, 'implied vol and moves copied');
  ok(r.gxExp === '2026-12-04' && r.g2Exp === '2026-12-11' && r.ivExp === '2026-12-04' && r.iv2Exp === '2026-12-11', 'expiry dates for the headers');
  ok(!r.gxOld && !r.gxMiss && /Computed .* at \$100\.00 for the session of Thu 3 Dec/.test(r.gxCtx), 'context line: ' + r.gxCtx);
  ok(ssSortVal(r, 'gxs') === 1 && ssSortVal(r, 'g2s') === 0, 'state sorts positive above negative'); }
// 1b. a row stored before D-279 (no C / P fields at all): blank, and the page knows why
{ const x = R(); ['C1','C2','C3','P1','P2','P3'].forEach(k => { delete x[k]; delete x[k + '_pct']; delete x['second_' + k]; });
  const r = row({ meta: META, g: rec(x) }, 104); ok(r.gxNoCP === true && r.gxc1 == null && r.g2p1P == null && r.gx1P === 101, 'old row: no call / put levels, G levels intact'); }
// 2. Last 97 (below the nearest flip 98): nearest crossed, second not (both below 102.5)
{ const r = row({ meta: META, g: rec(R()) }, 97); ok(r.gxsX === true && r.g2sX === false, 'Last 97: nearest crossed, second not'); }
// 3. no live trade: distances from the stored price (= the lab's own *_pct)
{ const r = row({ meta: META, g: rec(R()) }, null); const x = R();
  ok(near(r.gxf, x.flip_pct) && near(r.gx2, x.G2_pct) && near(r.gxc, x.call_wall_pct), 'no Last: distances = the lab’s own'); ok(!r.gxsX, 'no Last: nothing crossed'); }
// 4. the latest run could not read the name: the earlier figures, greyed, with the error
{ const r = row({ meta: Object.assign({}, META, { made: '2026-12-03T15:42:00Z' }), g: rec(R(), 'RuntimeError("timeout")') }, 104);
  ok(r.gxOld === true && /could not read this name \(RuntimeError\("timeout"\)\)/.test(r.gxCtx) && r.gxs === 'positive', 'older figures kept, greyed, error in the hover'); }
// 4b. an earlier run's row (no error, e.g. a name dropped from one run): greyed
{ const r = row({ meta: Object.assign({}, META, { made: '2026-12-03T16:12:00Z' }), g: rec(R()) }, 104); ok(r.gxOld === true, 'row older than the latest run: greyed'); }
// 5. no figures at all: error only
{ const r = row({ meta: META, g: rec(null, 'RuntimeError("TST: no price")') }, 104); ok(r.gxs == null && /could not read this name: RuntimeError/.test(r.gxMiss), 'error only: blank, reason'); }
// 6. no row, list name and a name just added; failed and loading reads
{ ok(/No gamma levels for this name yet$/.test(row({ meta: META, g: null }, 104).gxMiss), 'no row: reason');
  const b = base(); b.extra = true; ok(/a name just added gets them at the next run/.test(ssRow(b, null, live(104), null, null, null, null, {}, null, null, null, null, { meta: META, g: null }).gxMiss), 'no row, name just added');
  ok(/could not be loaded/.test(row(false, 104).gxMiss), 'failed read'); ok(/Loading the gamma levels/.test(row(null, 104).gxMiss), 'loading'); }
// 7. formatting helpers (the schema's formats)
ok(ssStrike(185) === '$185' && ssStrike(182.5) === '$182.5' && ssStrike(1234.25) === '$1,234.25' && ssStrike(0.5) === '$0.5' && ssStrike(null) === '–', 'strikes without trailing zeros: ' + [ssStrike(185), ssStrike(182.5), ssStrike(1234.25)].join(' '));
ok(ssGxM(12.345) === '+$12.3m' && ssGxM(-4.46) === '−$4.5m' && ssGxM(0.04) === '$0.0m' && ssGxM(1234.56) === '+$1,234.6m', '$m signed: ' + [ssGxM(12.345), ssGxM(-4.46), ssGxM(0.04), ssGxM(1234.56)].join(' '));
ok(ssGxWhen('2026-12-03T15:12:00Z') === 'Thu 3 Dec 10:12 ET' && ssGxWhen('2026-07-01T13:42:00Z') === 'Wed 1 Jul 09:42 ET', 'ET time, both seasons: ' + ssGxWhen('2026-12-03T15:12:00Z'));
// 8. catalogue: every column of the two groups is in the chooser, in a fold group, and the Standard view has the 21 shown by default
const gx = Object.keys(SS_BYK).filter(k => /^(GEX & gamma|Options implied volatility)$/.test(SS_BYK[k].g));
const fold = {}; SS_FOLD.forEach(f => f.ks.forEach(k => { fold[k] = f.id; }));
ok(gx.length === 37 && gx.every(k => fold[k] === (SS_BYK[k].g === 'GEX & gamma' ? 'gx' : 'iv')), gx.length + ' columns, each in its fold group');
const std = SS_STD.cols.map(c => typeof c === 'string' ? c : c.k), i0 = std.indexOf('gxs');
ok(i0 > std.indexOf('wrxl') && std.indexOf('enext') === i0 + 29 && std.indexOf('imxi') === std.indexOf('rpo') + 1 && std.slice(i0, i0 + 29).every(k => fold[k]), 'Standard: 29 gamma columns after Current regime × usual, then Next earnings; the 15 implied moves after Relative optimal profit taker (v782)');
ok(JSON.stringify(std.slice(i0, i0 + 23)) === JSON.stringify(['gxs','gxf','gx1','gx2','gx3','gxc1','gxc2','gxc3','gxp1','gxp2','gxp3','gxn','g2s','g2f','g21','g22','g23','g2c1','g2c2','g2c3','g2p1','g2p2','g2p3']), 'Standard: call / put levels after each expiry’s gamma levels, walls out of Standard (= level 1)');
ok(['gxp','gxc','g2p','g2c'].every(k => SS_BYK[k] && fold[k] === 'gx' && std.indexOf(k) < 0), 'walls still in the chooser');
ok(SS_BYK.gxc1 && SS_BYK.gxc1.h === 'Call level 1' && SS_BYK.gxp3 && SS_BYK.gxp3.h === 'Put level 3' && SS_BYK.g2c1 && SS_BYK.g2c1.h === 'Call level 1, second expiry' && SS_BYK.g2p2 && SS_BYK.g2p2.h === 'Put level 2, second expiry', 'headers = the lab schema v3 labels');
console.log(fails.length ? `\n${fails.length} of ${checks} checks FAILED` : `\nall ${checks} checks passed`);
process.exit(fails.length ? 1 : 0);

// v779: segment order. Moves whole segments from the chooser (top / up / down / bottom) and from the table's own headings (◂ ▸),
// and adds a column from the chooser; after each step the table's header order must equal the order this script works out itself
// from the order before (segments = runs of adjacent columns under one group heading, read from the band row's colSpans).
// Usage: node seg.js [dist] [1280|390]. Live v778 is the control (no segment controls: fails). All writes blocked.
const { URL, serveDist, chromium } = require('./lib');
const USE_DIST = process.argv.includes('dist'), W = +(process.argv.find(a => /^\d+$/.test(a)) || 1280);
let fails = 0, n = 0; const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } };
(async () => {
  const br = await chromium.launch({ args: ['--no-sandbox', '--disable-gpu'] });
  const page = await br.newPage({ viewport: { width: W, height: W < 600 ? 844 : 900 }, isMobile: W < 600, hasTouch: W < 600 });
  const errs = [], blocked = []; page.on('pageerror', e => errs.push(String(e)));
  if (USE_DIST) await serveDist(page);
  await page.route('https://haeqzegdlwryvaecanrn.supabase.co/**', r => { const q = r.request();
    if (['GET', 'HEAD', 'OPTIONS'].includes(q.method()) || /rpc\/(get_app_client_keys|wholeday_recent2?|wholeday_usual|data_freshness|gamma_read|chop_read|beta_read)\b/.test(q.url())) return r.continue();
    blocked.push(q.method() + ' ' + q.url().slice(0, 100)); return r.abort(); });
  await page.addInitScript(() => { try { ['ss_fold', 'ss_view', 'ss_views', 'ss_views_pend', 'ss_views_gone'].forEach(k => localStorage.removeItem(k)); localStorage.setItem('ss_list', '5'); } catch (e) {} });
  await page.goto(URL, { waitUntil: 'load' });
  if (await page.$('text=ENTER')) { await page.fill('input', 'BT'); await page.click('text=ENTER'); await page.waitForTimeout(2500); }
  await page.evaluate(() => { window.location.hash = '#stockselection'; });
  await page.waitForFunction(() => window.__ssRows && Object.keys(window.__ssRows).length > 270 && document.querySelector('[data-ss-h]'), null, { timeout: 240000 });
  await page.waitForTimeout(1500);
  // expand every folded group so every column is a header (a phone folds them by default)
  for (let i = 0; i < 40; i++) { const f = await page.$('th[data-ss-folded="1"]'); if (!f) break; await f.click(); await page.waitForTimeout(150); }
  // the table as segments: [{g: group id or null, ks: [header keys]}], one per run (a column in no group = its own segment)
  const table = () => page.evaluate(() => {
    const hk = [...document.querySelectorAll('tr[data-ss-hrow] [data-ss-h]')].map(h => h.getAttribute('data-ss-h'));
    const band = [...document.querySelectorAll('tr[data-ss-band] th')].slice(1); const segs = []; let i = 0;
    band.forEach(th => { const span = +th.colSpan || 1, g = th.getAttribute('data-ss-group'), ks = hk.slice(i, i + span); i += span;
      if (g) segs.push({ g, ks }); else ks.forEach(k => segs.push({ g: null, ks: [k] })); });
    if (!band.length) hk.forEach(k => segs.push({ g: null, ks: [k] }));
    return { hk, segs, cnt: i }; });
  const flat = s => s.flatMap(x => x.ks);
  const move = (s, i, j) => { const a = s.slice(); const x = a.splice(i, 1)[0]; a.splice(j, 0, x); return flat(a); };
  const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  let T = await table();
  ok(T.cnt === T.hk.length, `band covers ${T.cnt} of ${T.hk.length} headers`);
  ok(T.segs.filter(s => s.g).length >= 15, `${T.segs.filter(s => s.g).length} group segments in the Standard view`);
  // chooser
  await page.click('[data-testid="ss-cols-btn"]'); await page.waitForTimeout(500);
  const heads = await page.$$eval('[data-ss-seghead]', a => a.map(e => e.getAttribute('data-ss-seghead')));
  ok(heads.length > 0, 'chooser shows segment rows');
  ok(same(heads, T.segs.filter(s => s.g).map(s => s.g)), 'chooser segment order = table: ' + heads.join(','));
  const segIdx = g => T.segs.findIndex(s => s.g === g);
  const chk = async (want, what) => { await page.waitForTimeout(400); const T2 = await table(); ok(same(T2.hk, want), what + (same(T2.hk, want) ? '' : ' got ' + T2.hk.slice(0, 12).join(','))); T = T2; };
  // 1. Beta to the top
  let i = segIdx('bt'); await page.click(`[data-testid="ss-segtop-${i}"]`); await chk(move(T.segs, i, 0), 'Beta to the top');
  ok(T.segs[0].g === 'bt' && T.segs[0].ks[0] === 'bt20', 'Beta first, its columns in their order');
  // 2. Beta to the bottom
  i = segIdx('bt'); await page.click(`[data-testid="ss-segbot-${i}"]`); await chk(move(T.segs, i, T.segs.length - 1), 'Beta to the bottom');
  // 3. Whole-day ATR down one, then up one
  i = segIdx('wd'); await page.click(`[data-testid="ss-segdn-${i}"]`); await chk(move(T.segs, i, i + 1), 'Whole-day ATR down one');
  i = segIdx('wd'); await page.click(`[data-testid="ss-segup-${i}"]`); await chk(move(T.segs, i, i - 1), 'Whole-day ATR up one');
  // 4. disabled ends: top of the first, bottom of the last do nothing
  //    (Beta is the last segment after step 2; Whole-day ATR is moved to the top and its ⤒ pressed again)
  let before = T.hk.slice(); await page.click(`[data-testid="ss-segbot-${T.segs.length - 1}"]`); await chk(before, 'bottom of the last does nothing');
  i = segIdx('wd'); await page.click(`[data-testid="ss-segtop-${i}"]`); await chk(move(T.segs, i, 0), 'Whole-day ATR to the top (above Market cap)');
  before = T.hk.slice(); await page.click('[data-testid="ss-segtop-0"]'); await chk(before, 'top of the first does nothing');
  // 5. a column added from the chooser joins its segment (Whole-day ATR14 after the last Whole-day ATR column)
  if (await page.$('[data-testid="ss-add-watr14"]')) {
    const wd = T.segs.find(s => s.g === 'wd'), last = wd.ks[wd.ks.length - 1], want = T.hk.slice(); want.splice(want.indexOf(last) + 1, 0, 'watr14');
    await page.click('[data-testid="ss-add-watr14"]'); await chk(want, 'added Whole-day ATR14 sits at the end of its segment');
  } else ok(false, 'no add button for watr14');
  // 6. one column still moves on its own (▲ of the second column of Price range)
  await page.click('[data-testid="ss-cols-btn"]'); await page.waitForTimeout(300);
  // 7. from the table: ◂ on Optimal profit taker, ▸ on Returns
  for (const [g, dir] of [['po', -1], ['ret', 1]]) {
    i = segIdx(g); const want = move(T.segs, i, i + dir); const el = await page.$(`[data-ss-seg${dir < 0 ? 'l' : 'r'}="${g}"]`);
    ok(!!el, `table ${dir < 0 ? '◂' : '▸'} on ${g}`); if (!el) continue; await el.click(); await chk(want, `table moved ${g} ${dir < 0 ? 'left' : 'right'}`);
    ok((await page.$(`th[data-ss-group="${g}"][data-ss-folded="0"]`)) !== null, `${g} still open (the arrow did not fold it)`);
  }
  // 8. the view says it has unsaved changes; nothing was written
  const txt = await page.innerText('body'); ok(/unsaved/i.test(txt), 'view marked as changed');
  ok(blocked.length === 0, 'writes attempted ' + blocked.length);
  const sw = await page.evaluate(() => document.documentElement.scrollWidth); ok(sw <= W + 1, `no sideways scroll (${sw})`);
  ok(errs.length === 0, 'page errors ' + errs.join(' | '));
  await page.screenshot({ path: `/tmp/seg_${USE_DIST ? 'dist' : 'live'}_${W}.png` });
  console.log(`${USE_DIST ? 'dist' : 'live'} ${W}px: checks ${n}, fails ${fails}`); await br.close(); process.exit(fails ? 1 : 0);
})().catch(e => { console.log('ERROR', e.message); process.exit(2); });

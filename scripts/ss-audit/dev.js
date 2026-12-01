// Audit (v754): the page on every device size and orientation. Per device: no sideways page scroll, fold default (phone folded, others
// open), Market cap first after Stock, the two header rows and the two frozen columns stay put while the table scrolls both ways, the
// heading row keeps its height, row heights, font sizes, and a screenshot. node dev.js [dist]
const { chromium, URL, DIST } = require('./lib'); const fs = require('fs');
const USE_DIST = process.argv[2] === 'dist', ONLY = process.env.ONLY || '';
const DEV = [
  { id: 'se320', w: 320, h: 568, m: true, dpr: 2 }, { id: 'and360', w: 360, h: 800, m: true, dpr: 3 }, { id: 'ip390', w: 390, h: 844, m: true, dpr: 3 },
  { id: 'max430', w: 430, h: 932, m: true, dpr: 3 }, { id: 'land844', w: 844, h: 390, m: true, dpr: 3 }, { id: 'ipad820', w: 820, h: 1180, m: true, dpr: 2 },
  { id: 'ipad1180', w: 1180, h: 820, m: true, dpr: 2 }, { id: 'lap1280', w: 1280, h: 800, m: false, dpr: 1 }, { id: 'desk1920', w: 1920, h: 1080, m: false, dpr: 1 }];
const fails = []; let checks = 0; const ok = (c, m) => { checks++; if (!c) { fails.push(m); console.log('FAIL', m); } else if (process.env.V) console.log('ok  ', m); };
(async () => {
  for (const d of DEV) {
    if (ONLY && !ONLY.split(',').includes(d.id)) continue;
    const br = await chromium.launch({ args: ['--no-sandbox', '--disable-gpu'] });
    const ctx = await br.newContext({ viewport: { width: d.w, height: d.h }, screen: { width: d.w, height: d.h }, isMobile: d.m, hasTouch: d.m, deviceScaleFactor: d.dpr });
    const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e)));
    if (USE_DIST) await page.route(URL, r => r.fulfill({ status: 200, contentType: 'text/html', body: fs.readFileSync(DIST) }));
    await page.route('https://haeqzegdlwryvaecanrn.supabase.co/**', r => { const q = r.request();
      if (['GET', 'HEAD', 'OPTIONS'].includes(q.method()) || /rpc\/(get_app_client_keys|wholeday_recent2?|wholeday_usual)\b/.test(q.url())) return r.continue(); return r.abort(); });
    await page.addInitScript(() => { try { ['ss_fold', 'ss_view'].forEach(k => localStorage.removeItem(k)); localStorage.setItem('ss_list', '5'); } catch (e) {} });
    await page.goto(URL, { waitUntil: 'load' }); await page.fill('input', 'BT'); await page.click('text=ENTER'); await page.waitForTimeout(2500);
    await page.evaluate(() => { window.location.hash = '#stockselection'; });
    await page.waitForFunction(() => { const R = window.__ssRows ? Object.values(window.__ssRows) : []; return R.length > 300 && R.filter(r => r.watr20 != null).length > 300 && R.filter(r => r.yr).length > 200 && R.filter(r => r.mcap != null).length > 300; }, null, { timeout: 240000 });
    await page.waitForTimeout(2500);
    const M = await page.evaluate(() => {
      const de = document.documentElement, tbl = document.querySelector('[data-testid="ss-table"]'), wrap = tbl.parentElement;
      const band = document.querySelector('tr[data-ss-band]'), hrow = document.querySelector('tr[data-ss-hrow]');
      const hk = [...document.querySelectorAll('[data-ss-h]')].map(h => h.getAttribute('data-ss-h'));
      const groups = [...document.querySelectorAll('[data-ss-group]')].map(g => g.getAttribute('data-ss-folded'));
      const rows = [...document.querySelectorAll('tr[data-ss-row]')].slice(0, 30).map(r => r.getBoundingClientRect().height);
      const fs = getComputedStyle(document.querySelector('tr[data-ss-row] td:nth-child(3)')).fontSize;
      const wr = wrap.getBoundingClientRect();
      const visCols = hk.filter(k => { const r = document.querySelector(`[data-ss-h="${k}"]`).getBoundingClientRect(); return r.left >= wr.left && r.right <= wr.right; }).length;
      return { sw: de.scrollWidth, cw: de.clientWidth, bodySW: document.body.scrollWidth, hk: hk.slice(0, 3), nh: hk.length, groups, bandH: band ? band.getBoundingClientRect().height : null,
        hrowTop: hrow.getBoundingClientRect().top, bandBottom: band ? band.getBoundingClientRect().bottom : null, rowH: rows, fs, wrapW: wr.width, wrapH: wr.height, tblW: tbl.getBoundingClientRect().width, visCols };
    });
    // scroll the table both ways: the two header rows stay on top, # and Stock stay at the left
    const S = await page.evaluate(async () => {
      const tbl = document.querySelector('[data-testid="ss-table"]'), wrap = tbl.parentElement; wrap.scrollIntoView({ block: 'start' }); wrap.scrollTop = 1500; wrap.scrollLeft = 600;
      await new Promise(r => setTimeout(r, 300));
      const wr = wrap.getBoundingClientRect(), band = document.querySelector('tr[data-ss-band] th'), h0 = document.querySelector('tr[data-ss-hrow] th'), h1 = document.querySelector('tr[data-ss-hrow] th:nth-child(2)');
      const firstVisRow = [...document.querySelectorAll('tr[data-ss-row]')].find(r => r.getBoundingClientRect().bottom > wr.top + 80);
      const c0 = firstVisRow.children[0].getBoundingClientRect(), c1 = firstVisRow.children[1].getBoundingClientRect();
      // is a body cell under the header? the element at a point just below the header row, inside the first frozen column
      const hb = h0.getBoundingClientRect();
      const under = document.elementFromPoint(c1.left + 10, hb.bottom + 3);
      const r = { sl: wrap.scrollLeft, st: wrap.scrollTop, wrapTop: wr.top, wrapLeft: wr.left, bandTop: band ? band.getBoundingClientRect().top : null, h0Top: hb.top, h0Left: hb.left, h1Left: h1.getBoundingClientRect().left,
        c0Left: c0.left, c1Left: c1.left, c1Right: c1.right, underTag: under && under.tagName, underInFrozen: !!(under && under.closest('td') && [...under.closest('tr').children].indexOf(under.closest('td')) <= 1) };
      wrap.scrollTop = 0; wrap.scrollLeft = 0; return r; });
    ok(M.sw <= M.cw + 1, `${d.id}: no sideways page scroll (${M.sw} vs ${M.cw})`);
    const phone = Math.min(d.w, d.h) < 600;
    ok(M.groups.length > 0 && M.groups.every(g => g === (phone ? '1' : '0')), `${d.id}: groups ${phone ? 'folded' : 'open'} by default (${M.groups.join('')})`);
    ok(M.hk[0] === 'mcap' && M.hk[1] === 'watr20', `${d.id}: Market cap then Whole-day ATR20 (${M.hk})`);
    ok(Math.abs(M.bandH - 40) < 0.6, `${d.id}: heading row 40 px (${M.bandH})`);
    ok(Math.abs(M.hrowTop - M.bandBottom) < 1.1, `${d.id}: header row right under the heading row (${M.hrowTop} vs ${M.bandBottom})`);
    ok(Math.abs(S.bandTop - S.wrapTop - 1) < 2 && Math.abs(S.h0Top - S.wrapTop - 41) < 2, `${d.id}: scrolled 1500 down: heading row ${S.bandTop - S.wrapTop}, header row ${S.h0Top - S.wrapTop} px from the top of the table`);
    ok(Math.abs(S.h0Left - S.wrapLeft - 1) < 2 && Math.abs(S.c0Left - S.wrapLeft - 1) < 2 && Math.abs(S.c1Left - S.wrapLeft - 31) < 2, `${d.id}: scrolled 600 right: # at ${S.c0Left - S.wrapLeft}, Stock at ${S.c1Left - S.wrapLeft}`);
    ok(S.sl > 0 || M.tblW <= M.wrapW + 1, `${d.id}: the table scrolls sideways inside its box (${S.sl})`);
    ok(S.underInFrozen || S.underTag === 'TH', `${d.id}: just under the header row is a frozen cell (${S.underTag})`);
    ok(errs.length === 0, `${d.id}: page errors ${errs.length} ${errs.slice(0, 1)}`);
    console.log(`${d.id}: ${M.nh} columns, ${M.visCols} fully visible, table ${Math.round(M.tblW)} px in a ${Math.round(M.wrapW)}×${Math.round(M.wrapH)} box, rows ${Math.min(...M.rowH).toFixed(1)}-${Math.max(...M.rowH).toFixed(1)} px, font ${M.fs}`);
    await page.screenshot({ path: `dev_${d.id}${USE_DIST ? '_dist' : ''}.png` });
    await br.close();
  }
  console.log(JSON.stringify({ checks, fails: fails.length }));
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

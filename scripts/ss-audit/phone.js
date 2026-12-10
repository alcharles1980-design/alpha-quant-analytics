// Audit: the page's controls on a phone (320 and 390 px, touch): the view bar, the column chooser open, the explainer open (every group too), the
// Save as new name box. Each must fit the screen (no sideways page scroll, every button inside the viewport and at least 24 px tall
// to tap), and a screenshot of each is saved. Supabase writes blocked (nothing is saved). node phone.js [dist]
const { chromium, URL, DIST, serveDist } = require('./lib'); const fs = require('fs');
const USE_DIST = process.argv[2] === 'dist';
const fails = []; let checks = 0; const ok = (c, m) => { checks++; if (!c) { fails.push(m); console.log('FAIL', m); } else if (process.env.V) console.log('ok  ', m); };
(async () => {
  for (const W of [320, 390]) {
    const br = await chromium.launch({ args: ['--no-sandbox', '--disable-gpu'] });
    const ctx = await br.newContext({ viewport: { width: W, height: W === 320 ? 568 : 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
    const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e)));
    if (USE_DIST) await serveDist(page);
    await page.route('https://haeqzegdlwryvaecanrn.supabase.co/**', r => { const q = r.request();
      if (['GET', 'HEAD', 'OPTIONS'].includes(q.method()) || /rpc\/(get_app_client_keys|wholeday_recent2?|wholeday_usual|data_freshness|gamma_read|chop_read|beta_read)\b/.test(q.url())) return r.continue(); return r.abort(); });
    await page.addInitScript(() => { try { ['ss_fold', 'ss_view'].forEach(k => localStorage.removeItem(k)); localStorage.setItem('ss_list', '5'); } catch (e) {} });
    await page.goto(URL, { waitUntil: 'load' }); await page.fill('input', 'BT'); await page.click('text=ENTER'); await page.waitForTimeout(2500);
    await page.evaluate(() => { window.location.hash = '#stockselection'; });
    await page.waitForFunction(() => { const R = window.__ssRows ? Object.values(window.__ssRows) : []; return R.length > 270 && R.filter(r => r.watr20 != null).length > 270; }, null, { timeout: 240000 });
    await page.waitForTimeout(1500);
    // every visible button / input / select in the region: inside the viewport, tappable height, and the page does not scroll sideways
    const fit = async (sel, what) => { const r = await page.evaluate(({ sel, W }) => { const root = document.querySelector(sel); if (!root) return null;
      const de = document.documentElement, bad = [], small = [];
      root.querySelectorAll('button, input, select, a').forEach(e => { const b = e.getBoundingClientRect(); if (!b.width || !b.height) return;
        if (b.left < -0.5 || b.right > W + 0.5) bad.push((e.innerText || e.value || e.placeholder || e.tagName).slice(0, 20) + ' ' + Math.round(b.left) + '..' + Math.round(b.right));
        if (b.height < 24 && e.tagName !== 'A') small.push((e.innerText || e.value || e.placeholder || e.tagName).slice(0, 20) + ' ' + Math.round(b.height)); });
      const rb = root.getBoundingClientRect(); return { sw: de.scrollWidth, cw: de.clientWidth, bad, small, w: Math.round(rb.width), l: Math.round(rb.left), r: Math.round(rb.right) }; }, { sel, W });
      ok(r, `${W}: ${what} present`); if (!r) return;
      ok(r.sw <= r.cw + 1, `${W}: ${what}: no sideways page scroll (${r.sw} vs ${r.cw})`);
      ok(r.l >= -0.5 && r.r <= W + 0.5, `${W}: ${what} inside the screen (${r.l}..${r.r})`);
      ok(!r.bad.length, `${W}: ${what}: every control inside the screen ${JSON.stringify(r.bad.slice(0, 4))}`);
      ok(!r.small.length, `${W}: ${what}: every control at least 24 px tall ${JSON.stringify(r.small.slice(0, 6))}`); };
    await fit('[data-testid="ss-views"]', 'view bar');
    await page.screenshot({ path: `phone${W}_bar.png` });
    await page.click('[data-testid="ss-cols-btn"]'); await page.waitForTimeout(600);
    await fit('[data-testid="ss-chooser"]', 'column chooser');
    await page.locator('[data-testid="ss-chooser"]').screenshot({ path: `phone${W}_chooser.png` });
    await page.click('[data-testid="ss-cols-btn"]'); await page.waitForTimeout(400);
    await page.click('[data-testid="ss-saveas"]'); await page.waitForTimeout(400);
    await fit('[data-testid="ss-views"]', 'Save as new name box');
    await page.screenshot({ path: `phone${W}_saveas.png` });
    await page.keyboard.press('Escape').catch(() => {});
    await page.click('[data-testid="ss-defs-btn"]'); await page.waitForTimeout(600);
    await fit('[data-testid="ss-defs"]', 'explainer');
    await page.click('[data-testid="ss-xp-all"]'); await page.waitForTimeout(800);   // v770: every group open
    await fit('[data-testid="ss-defs"]', 'explainer, every group open');
    ok(errs.length === 0, `${W}: page errors ${errs.length} ${errs.slice(0, 1)}`);
    await br.close();
  }
  console.log(JSON.stringify({ checks, fails: fails.length }));
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

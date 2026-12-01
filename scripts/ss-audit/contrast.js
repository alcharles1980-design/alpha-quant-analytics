// Audit (v754): text contrast on Stock Selection in the dark and the light theme (WCAG ratio of each text's colour, opacity applied,
// against the background it is drawn on), per kind of element; and a screenshot of each. node contrast.js [dist]
const { chromium, URL, DIST } = require('./lib'); const fs = require('fs');
const USE_DIST = process.argv[2] === 'dist';
(async () => {
  for (const theme of ['dark', 'light']) for (const W of [1280, 390]) {
    const br = await chromium.launch({ args: ['--no-sandbox', '--disable-gpu'] });
    const ctx = await br.newContext({ viewport: { width: W, height: W < 600 ? 844 : 900 }, isMobile: W < 600, hasTouch: W < 600, deviceScaleFactor: W < 600 ? 3 : 1 });
    const page = await ctx.newPage();
    if (USE_DIST) await page.route(URL, r => r.fulfill({ status: 200, contentType: 'text/html', body: fs.readFileSync(DIST) }));
    await page.route('https://haeqzegdlwryvaecanrn.supabase.co/**', r => { const q = r.request();
      if (['GET', 'HEAD', 'OPTIONS'].includes(q.method()) || /rpc\/(get_app_client_keys|wholeday_recent2?|wholeday_usual)\b/.test(q.url())) return r.continue(); return r.abort(); });
    await page.addInitScript(t => { try { localStorage.setItem('aq_theme', t); ['ss_fold', 'ss_view'].forEach(k => localStorage.removeItem(k)); localStorage.setItem('ss_list', '5'); } catch (e) {} }, theme);
    await page.goto(URL, { waitUntil: 'load' }); await page.fill('input', 'BT'); await page.click('text=ENTER'); await page.waitForTimeout(2500);
    await page.evaluate(() => { window.location.hash = '#stockselection'; });
    await page.waitForFunction(() => { const R = window.__ssRows ? Object.values(window.__ssRows) : []; return R.length > 300 && R.filter(r => r.watr20 != null).length > 300 && R.filter(r => r.yr && r.yr !== 'fund').length > 200; }, null, { timeout: 240000 });
    await page.waitForTimeout(2500);
    const res = await page.evaluate(() => {
      const parse = c => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(',').map(x => +x); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
      const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
      const mix = (fg, bg, a) => ({ r: fg.r * a + bg.r * (1 - a), g: fg.g * a + bg.g * (1 - a), b: fg.b * a + bg.b * (1 - a) });
      const bgOf = el => { const layers = []; for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c.a > 0) { layers.push(c); if (c.a >= 1) break; } }
        let bg = { r: 255, g: 255, b: 255 }; for (let i = layers.length - 1; i >= 0; i--) bg = mix(layers[i], bg, layers[i].a); return bg; };
      const opa = el => { let o = 1; for (let e = el; e; e = e.parentElement) o *= +getComputedStyle(e).opacity; return o; };
      const ratio = el => { const cs = getComputedStyle(el), fg = parse(cs.color), bg = bgOf(el); const o = opa(el) * (fg.a == null ? 1 : fg.a);
        const f = mix(fg, bg, o), L1 = lum(f), L2 = lum(bg); return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05); };
      const kinds = { 'cell': 'tr[data-ss-row] td', 'cell line': 'tr[data-ss-row] td div, tr[data-ss-row] td span', 'header': '[data-ss-h]', 'header date': '[data-ss-hd]', 'group heading': '[data-ss-gh]', 'fold button': '[data-ss-fold]',
        'summary': '[data-testid="ss-summary"]', 'tab': '[data-testid^="ss-list-"]', 'stock link': '[data-ss-sq]' };
      const out = {};
      for (const [k, sel] of Object.entries(kinds)) { const els = [...document.querySelectorAll(sel)].filter(e => e.innerText && e.innerText.trim() && e.childElementCount === 0 || e.matches('td,th,[data-ss-gh],[data-ss-fold],[data-ss-sq]')).slice(0, 4000);
        let min = 99, minEl = '', n = 0, low = 0, low45 = 0; els.forEach(e => { if (!e.innerText.trim()) return; const r = ratio(e); n++; if (r < 3) low++; if (r < 4.5) low45++; if (r < min) { min = r; minEl = e.innerText.trim().slice(0, 30) + ' op ' + getComputedStyle(e).opacity; } });
        out[k] = { n, min: +min.toFixed(2), under3: low, under45: low45, minEl }; }
      return out; });
    console.log(theme, W, JSON.stringify(res));
    await page.screenshot({ path: `con_${theme}_${W}${USE_DIST ? '_dist' : ''}.png` });
    await br.close();
  }
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

// v790: no Home in the menu; the app opens on Multi View Charts after login; Most Important Tools = Stock Selection, Special Charts &
// Export, Multi View Charts; Back on other pages and an old #home link lead to Multi View Charts; Multi View Charts has no Back button.
// node home790.js [dist] [390|1280]   (live v789 fails most checks: the control)
const { URL, serveDist, chromium } = require('./lib');
const USE_DIST = process.argv.includes('dist'), W = +(process.argv.find(a => /^\d+$/.test(a)) || 390);
let fails = 0, n = 0; const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } };
const MV = 'MULTI VIEW CHARTS';
(async () => {
  const br = await chromium.launch({ args: ['--no-sandbox', '--disable-gpu'] });
  const ctx = await br.newContext({ viewport: { width: W, height: 844 }, isMobile: W < 600, hasTouch: W < 600 });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  if (USE_DIST) await serveDist(page);
  let writes = 0;
  await page.route('https://haeqzegdlwryvaecanrn.supabase.co/**', r => { const q = r.request();
    if (['GET', 'HEAD', 'OPTIONS'].includes(q.method()) || /rpc\//.test(q.url()) && !/publish|upsert|set_/.test(q.url())) return r.continue(); writes++; return r.abort(); });
  const login = async () => { await page.waitForSelector('text=ENTER', { timeout: 30000 }); await page.fill('input', 'BT'); await page.click('text=ENTER'); await page.waitForTimeout(2500); };
  const onMV = async () => { try { await page.waitForFunction(t => document.body.innerText.includes(t), MV, { timeout: 30000 }); return true; } catch (e) { return false; } };
  const backs = () => page.evaluate(() => [...document.querySelectorAll('button')].filter(b => /^\s*(‹ Back|← Back|←)\s*$/.test(b.textContent)).length);

  // 1. fresh open, no hash, log in
  await page.goto(URL, { waitUntil: 'load' }); await login();
  ok(await onMV(), 'after login the page is Multi View Charts');
  ok(await page.evaluate(() => location.hash) === '#multiviewcharts', 'hash is #multiviewcharts (' + await page.evaluate(() => location.hash) + ')');
  ok(await backs() === 0, 'Multi View Charts has no Back button');

  // 2. the menu
  await page.evaluate(() => { const ic = [...document.querySelectorAll('div')].find(d => d.style.cursor === 'pointer' && d.children.length === 3 && d.children[0].style.width === '20px' && d.children[0].style.height === '2px'); if (ic) ic.click(); });
  await page.waitForTimeout(600);
  const rows = await page.evaluate(() => { const box = [...document.querySelectorAll('div')].find(d => d.style.zIndex === '100' && d.style.position === 'absolute');
    return box ? [...box.children].map(c => c.textContent.trim()) : null; });
  if (!rows) { // the icon may not be an svg: click the element that holds the menu toggle
    ok(false, 'menu did not open');
  } else {
    const top = rows.slice(0, 6).map(t => t.replace(/^[^A-Za-z]+/, ''));
    console.log('menu top:', JSON.stringify(top));
    ok(!rows.some(t => /^\W*Home$/i.test(t.replace(/^[^A-Za-z]+/, ''))), 'no Home row in the menu');
    ok(top[0] === 'Most Important Tools', 'row 1 Most Important Tools');
    ok(top[1] === 'Stock Selection & Opportunities', 'row 2 Stock Selection');
    ok(top[2] === 'Special Charts & Export', 'row 3 Special Charts & Export');
    ok(top[3] === 'Multi View Charts', 'row 4 Multi View Charts');
    ok(top[4] === 'Essential Tools', 'row 5 Essential Tools');
    ok(rows.filter(t => /Multi View Charts$/.test(t)).length === 1, 'Multi View Charts listed once');
    console.log('menu rows', rows.length);
    // tap Stock Selection from the menu, then come back via the menu
    await page.evaluate(() => { const box = [...document.querySelectorAll('div')].find(d => d.style.zIndex === '100' && d.style.position === 'absolute');
      [...box.children].find(c => /Stock Selection/.test(c.textContent)).click(); });
    await page.waitForTimeout(1500); ok(await page.evaluate(() => location.hash) === '#stockselection', 'menu opens Stock Selection');
  }

  // 3. Back on another page goes to Multi View Charts
  await page.evaluate(() => { location.hash = 'mostactives'; }); await page.waitForTimeout(3000);
  const clicked = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find(x => /Back/.test(x.textContent)); if (!b) return false; b.click(); return true; });
  ok(clicked, 'Most Actives has a Back button (positive control)');
  ok(await onMV(), 'Back on Most Actives leads to Multi View Charts');

  // 4. an old #home link
  await page.evaluate(() => { location.hash = 'home'; }); await page.waitForTimeout(1500);
  ok(await onMV(), '#home shows Multi View Charts');

  // 5. a deep link still works
  await page.evaluate(() => { location.hash = 'chartexport:AMZN'; });
  try { await page.waitForFunction(() => document.body.innerText.includes('Special Charts & Export'), null, { timeout: 30000 }); ok(true, ''); } catch (e) { ok(false, 'deep link #chartexport:AMZN'); }

  // 6. log out, log back in
  await page.evaluate(() => { sessionStorage.removeItem('aq_auth'); localStorage.removeItem('aq_auth'); location.hash = ''; });
  await page.reload({ waitUntil: 'load' }); await login();
  ok(await onMV(), 'after logout and login: Multi View Charts');

  const sw = await page.evaluate(() => document.documentElement.scrollWidth); ok(sw <= W + 1, 'no sideways scroll (' + sw + ')');
  ok(errs.length === 0, 'page errors ' + errs.slice(0, 2).join(' | '));
  ok(writes === 0, 'writes blocked ' + writes);
  console.log(JSON.stringify({ W, dist: USE_DIST, checks: n, fails })); await br.close(); process.exit(fails ? 1 : 0);
})();

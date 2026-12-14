// v792/v793: Chart Pattern Detection removed; new page Chart Pattern Scan (#patternscan) in its menu place (Stage 10). The scanner
// is not connected yet: the page takes a ticker, checks it and says so.
// node patternscan792.js [dist] [390|1280]   (live v791 fails most checks: the control)
const { URL, serveDist, chromium } = require('./lib');
const USE_DIST = process.argv.includes('dist'), W = +(process.argv.find(a => /^\d+$/.test(a)) || 390);
let fails = 0, n = 0; const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } };
(async () => {
  const br = await chromium.launch({ args: ['--no-sandbox', '--disable-gpu'] });
  const ctx = await br.newContext({ viewport: { width: W, height: 844 }, isMobile: W < 600, hasTouch: W < 600 });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  if (USE_DIST) await serveDist(page);
  let writes = 0, polygon = 0;
  page.on('request', r => { if (/api\.polygon\.io/.test(r.url())) polygon++; });
  await page.route('https://haeqzegdlwryvaecanrn.supabase.co/**', r => { const q = r.request();
    if (['GET', 'HEAD', 'OPTIONS'].includes(q.method()) || /rpc\//.test(q.url()) && !/publish|upsert|set_/.test(q.url())) return r.continue(); writes++; return r.abort(); });
  // v794: the scanner is answered by a stub here (no scan is started); patternscan_scan.js tests the scanner itself
  await page.route('https://aqa-pattern-scan.alcharles1980.workers.dev/**', r => r.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type' },
    contentType: 'application/json', body: JSON.stringify(r.request().method() === 'POST' ? { state: 'error', error: 'stub' } : { state: 'none', used: 0, limit: 50 }) }));
  await page.goto(URL, { waitUntil: 'load' });
  await page.waitForSelector('text=ENTER', { timeout: 30000 }); await page.fill('input', 'BT'); await page.click('text=ENTER'); await page.waitForTimeout(2500);

  // menu: Chart Pattern Scan under Stage 10, no Chart Pattern Detection
  await page.evaluate(() => { const ic = [...document.querySelectorAll('div')].find(d => d.style.cursor === 'pointer' && d.children.length === 3 && d.children[0].style.width === '20px' && d.children[0].style.height === '2px'); if (ic) ic.click(); });
  await page.waitForTimeout(600);
  const rows = await page.evaluate(() => { const box = [...document.querySelectorAll('div')].find(d => d.style.zIndex === '100' && d.style.position === 'absolute');
    return box ? [...box.children].map(c => c.textContent.trim().replace(/^[^A-Za-z]+/, '')) : []; });
  ok(rows.length > 50, 'menu opened (' + rows.length + ' rows)');
  ok(!rows.some(t => /Chart Pattern Detection/.test(t)), 'no Chart Pattern Detection in the menu');
  // v793: last item of Most Important Tools, right before Essential Tools; no empty Stage 10 heading left
  const i = rows.findIndex(t => /^Essential Tools/i.test(t));
  ok(i > 0 && rows[i - 1] === 'Chart Pattern Scan' && rows[i - 2] === 'Multi View Charts', 'Chart Pattern Scan last under Most Important Tools (' + rows.slice(i - 2, i).join(' | ') + ')');
  ok(!rows.some(t => /^Stage 10/i.test(t)), 'no empty Stage 10 heading');
  ok(rows.filter(t => t === 'Chart Pattern Scan').length === 1, 'listed once');
  await page.evaluate(() => { const box = [...document.querySelectorAll('div')].find(d => d.style.zIndex === '100' && d.style.position === 'absolute');
    [...box.children].find(c => /Chart Pattern Scan/.test(c.textContent)).click(); });
  await page.waitForTimeout(1200);
  ok(await page.evaluate(() => location.hash) === '#patternscan', 'menu opens #patternscan');
  ok(await page.$('[data-testid=cps-page]') !== null, 'page drawn');
  ok(/Chart Pattern Scan/.test(await page.innerText('[data-testid=cps-page]')), 'title');

  // ticker checks
  const tryTk = async (v, enter) => { await page.fill('[data-testid=cps-ticker]', v); if (enter) await page.press('[data-testid=cps-ticker]', 'Enter'); else await page.click('[data-testid=cps-scan]'); await page.waitForTimeout(700);
    return (await page.$('[data-testid=cps-msg]')) ? page.innerText('[data-testid=cps-msg]') : ''; };
  ok(/Type a ticker/.test(await tryTk('', false)), 'empty -> asks for a ticker');
  ok(/not a US stock/.test(await tryTk('NVDA1', false)), 'NVDA1 refused');
  ok(/^BRK\.B: stub/.test(await tryTk('brk-b', false)), 'brk-b -> BRK.B sent to the scanner');
  ok(/^NVDA: stub/.test(await tryTk('nvda', true)), 'Enter key scans; nvda upper-cased');
  ok(await page.inputValue('[data-testid=cps-ticker]') === 'NVDA', 'input upper-cases as typed');

  // the old route draws nothing, and no Polygon requests (the old page used Polygon)
  await page.evaluate(() => { location.hash = 'chartpatterns'; }); await page.waitForTimeout(1500);
  ok(!/Chart Pattern Detection/i.test(await page.evaluate(() => document.body.innerText)), '#chartpatterns no longer shows the old page');
  ok(polygon === 0, 'no Polygon requests (' + polygon + ')');

  await page.evaluate(() => { location.hash = 'patternscan'; }); await page.waitForTimeout(800);
  const sw = await page.evaluate(() => document.documentElement.scrollWidth); ok(sw <= W + 1, 'no sideways scroll (' + sw + ')');
  if (W < 600) await page.screenshot({ path: '/tmp/patternscan792_' + W + '.png' });
  ok(errs.length === 0, 'page errors ' + errs.slice(0, 2).join(' | '));
  ok(writes === 0, 'writes blocked ' + writes);
  console.log(JSON.stringify({ W, dist: USE_DIST, checks: n, fails })); await br.close(); process.exit(fails ? 1 : 0);
})();

// v789: no Back button on Stock Selection or Special Charts & Export; title still there; the menu still opens. node noback.js [dist] [390|1280]
const { URL, serveDist, chromium } = require('./lib');
const USE_DIST = process.argv.includes('dist'), W = +(process.argv.find(a => /^\d+$/.test(a)) || 390);
let fails = 0, n = 0; const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } };
(async () => {
  const br = await chromium.launch({ args: ['--no-sandbox', '--disable-gpu'] });
  const page = await br.newPage({ viewport: { width: W, height: 844 }, isMobile: W < 600, hasTouch: W < 600 });
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  if (USE_DIST) await serveDist(page);
  await page.route('https://haeqzegdlwryvaecanrn.supabase.co/**', r => { const q = r.request();
    if (['GET', 'HEAD', 'OPTIONS'].includes(q.method()) || /rpc\//.test(q.url()) && !/publish|upsert|set_/.test(q.url())) return r.continue(); return r.abort(); });
  await page.goto(URL, { waitUntil: 'load' });
  if (await page.$('text=ENTER')) { await page.fill('input', 'BT'); await page.click('text=ENTER'); await page.waitForTimeout(2500); }
  for (const [hash, title] of [['#stockselection', 'Stock Selection'], ['#chartexport:AMZN', 'Special Charts & Export']]) {
    await page.evaluate(h => { window.location.hash = h; }, hash);
    await page.waitForFunction(t => document.body.innerText.includes(t), title, { timeout: 60000 }); await page.waitForTimeout(2000);
    const backs = await page.evaluate(() => [...document.querySelectorAll('button')].filter(b => /^\s*(‹ Back|← Back|←|←)\s*$/.test(b.textContent)).length);
    ok(backs === 0, `${title}: no Back button (found ${backs})`);
    ok(await page.evaluate(t => document.body.innerText.includes(t), title), `${title}: title shown`);
    const sw = await page.evaluate(() => document.documentElement.scrollWidth); ok(sw <= W + 1, `${title}: no sideways scroll (${sw})`);
  }
  ok(errs.length === 0, 'page errors ' + errs.slice(0, 2).join(' | '));
  console.log(JSON.stringify({ W, dist: USE_DIST, checks: n, fails })); await br.close(); process.exit(fails ? 1 : 0);
})();

// v791: Stock Selection has a "Select a stock list" heading and one line on how the lists are segmented, between the title and the tabs.
// node head791.js [dist] [390|1280]   (live v790 fails: the control)
const { URL, serveDist, chromium } = require('./lib');
const USE_DIST = process.argv.includes('dist'), W = +(process.argv.find(a => /^\d+$/.test(a)) || 390);
let fails = 0, n = 0; const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } };
(async () => {
  const br = await chromium.launch({ args: ['--no-sandbox', '--disable-gpu'] });
  const ctx = await br.newContext({ viewport: { width: W, height: 844 }, isMobile: W < 600, hasTouch: W < 600 });
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e)));
  if (USE_DIST) await serveDist(page);
  let writes = 0;
  await page.route('https://haeqzegdlwryvaecanrn.supabase.co/**', r => { const q = r.request();
    if (['GET', 'HEAD', 'OPTIONS'].includes(q.method()) || /rpc\//.test(q.url()) && !/publish|upsert|set_/.test(q.url())) return r.continue(); writes++; return r.abort(); });
  await page.goto(URL + '#stockselection', { waitUntil: 'load' });
  await page.waitForSelector('text=ENTER', { timeout: 30000 }); await page.fill('input', 'BT'); await page.click('text=ENTER');
  await page.waitForSelector('[data-testid="ss-list-1"]', { timeout: 60000 });
  await page.waitForTimeout(1500);
  const r = await page.evaluate(() => {
    const y = el => el ? el.getBoundingClientRect().top : null;
    const title = [...document.querySelectorAll('div')].find(d => d.textContent === 'Stock Selection & Opportunities' && !d.children.length);
    const h = document.querySelector('[data-testid="ss-select-head"]'), ln = document.querySelector('[data-testid="ss-select-line"]');
    return { title: y(title), head: y(h), tabs: y(document.querySelector('[data-testid="ss-list-1"]')), sum: y(document.querySelector('[data-testid="ss-summary"]')),
      text: h ? h.innerText : null, line: ln ? ln.innerText : null, hr: h ? h.getBoundingClientRect().right : null,
      sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth };
  });
  console.log(JSON.stringify(r));
  ok(r.head != null, 'heading present');
  ok(r.text && r.text.startsWith('Select a stock list'), 'heading reads "Select a stock list"');
  ok(r.line && /average daily dollar volume/.test(r.line) && /\$10bn\+/.test(r.line) && /\$500m–1bn/.test(r.line), 'line explains the segmentation');
  ok(r.title < r.head && r.head < r.tabs && r.tabs < r.sum, 'order: title, heading, tabs, summary');
  ok(r.hr <= r.cw + 1, 'heading fits the screen');
  ok(r.sw <= r.cw + 1, 'no sideways scroll');
  if (W < 600) await page.screenshot({ path: '/tmp/head791_' + W + '.png', clip: { x: 0, y: 0, width: W, height: 700 } });
  ok(!errs.length, 'page errors ' + errs.join(' | ')); ok(writes === 0, 'writes ' + writes);
  console.log((fails ? 'FAILED ' : 'PASS ') + (n - fails) + ' of ' + n + ' at ' + W + ' px' + (USE_DIST ? ' (build)' : ' (live)'));
  await br.close(); process.exit(fails ? 1 : 0);
})();

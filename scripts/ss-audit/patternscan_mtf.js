// v795: Chart Pattern Scan, seven time frames (30-minute to yearly), chart first in each.
//   node patternscan_mtf.js dist mock [390|1280]   local build; the Worker played from a real result (MOCK=/tmp/mock: result.json, img/KIND.webp)
//   node patternscan_mtf.js [dist] real [390|1280] the real Worker: scans SYM (default NVDA; one scan of the day's limit)
// Checks: seven frames in order 30m 1h 4h 1D 1W 1M 1Y; in each the chart comes before any text; every chart loads; trend state,
// Finviz label and trendline values equal the result; the time-frame bar jumps to its frame; the libraries chart switch; the yearly
// table; full-size view; the old-format message (mock); no sideways scroll; 0 page errors; 0 database writes.
const fs = require('fs');
const { URL, serveDist, chromium } = require('./lib');
const USE_DIST = process.argv.includes('dist'), REAL = process.argv.includes('real'), W = +(process.argv.find(a => /^\d+$/.test(a)) || 390);
const SYM = process.env.SYM || 'NVDA', API = 'https://aqa-pattern-scan.alcharles1980.workers.dev', MOCK = process.env.MOCK || '/tmp/mock';
const ORDER = ['30m', '1h', '4h', '1D', '1W', '1M', '1Y'];
let fails = 0, n = 0; const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } };
(async () => {
  const br = await chromium.launch({ args: ['--no-sandbox', '--disable-gpu'] });
  const ctx = await br.newContext({ viewport: { width: W, height: 844 }, isMobile: W < 600, hasTouch: W < 600 });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  if (USE_DIST) await serveDist(page);
  let writes = 0;
  await page.route('https://haeqzegdlwryvaecanrn.supabase.co/**', r => { const q = r.request();
    if (['GET', 'HEAD', 'OPTIONS'].includes(q.method()) || /rpc\//.test(q.url()) && !/publish|upsert|set_/.test(q.url())) return r.continue(); writes++; return r.abort(); });
  let RES = null; const seen = {};
  if (!REAL) {
    RES = JSON.parse(fs.readFileSync(MOCK + '/result.json', 'utf8'));
    const st = { polls: 0, done: false };
    await page.route(API + '/**', async r => {
      const q = r.request(), u = new globalThis.URL(q.url()), h = { 'Access-Control-Allow-Origin': '*' };
      const js = (o, s = 200) => r.fulfill({ status: s, headers: h, contentType: 'application/json', body: JSON.stringify(o) });
      if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { ...h, 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET,POST' } });
      if (u.pathname === '/api/usage') return js({ day: RES.day, used: 4, limit: 50 });
      const im = u.pathname.match(/^\/api\/img\/[^/]+\/([^/]+)\/(\w+)$/);
      if (im) { seen[im[2]] = 1; return r.fulfill({ status: 200, headers: h, contentType: 'image/webp', body: fs.readFileSync(`${MOCK}/img/${im[2]}.webp`) }); }
      const s = u.searchParams.get('sym');
      if (u.pathname === '/api/scan' && q.method() === 'POST') { const b = JSON.parse(q.postData() || '{}');
        if (b.sym === 'OLDF') return js({ state: 'done', day: RES.day, sym: 'OLDF', made_at: RES.made_at, images: [], result: { run: { x: 1 }, md: '' } });
        st.polls = 0; st.running = b.sym; return js({ state: 'running', phase: 'queued', elapsed_s: 0, used: 5, limit: 50 }, 202); }
      if (u.pathname === '/api/scan') {
        if (st.running === s) { if (++st.polls < 2) return js({ state: 'running', phase: 'scanning', elapsed_s: 30 }); st.running = null; st.done = true; }
        if (st.done && s === SYM) return js({ ...RES, sym: SYM });
        return js({ state: 'none', day: RES.day, used: 4, limit: 50 });
      }
      return js({ error: 'not found' }, 404);
    });
  } else page.on('response', async rs => { const u = rs.url();
    if (u.startsWith(API + '/api/scan')) { try { const j = await rs.json(); if (j.state === 'done') RES = j; } catch (e) {} }
    const im = u.match(/\/api\/img\/[^/]+\/[^/]+\/(\w+)$/); if (im && rs.status() === 200) seen[im[1]] = 1; });

  await page.goto(URL, { waitUntil: 'load' });
  await page.waitForSelector('text=ENTER', { timeout: 30000 }); await page.fill('input', 'BT'); await page.click('text=ENTER'); await page.waitForTimeout(2500);
  await page.evaluate(() => { try { localStorage.removeItem('ps_last'); } catch (e) {} location.hash = 'patternscan'; }); await page.waitForTimeout(1500);
  await page.fill('[data-testid=cps-ticker]', SYM.toLowerCase()); await page.click('[data-testid=cps-scan]');
  await page.waitForTimeout(800);
  if (await page.$('[data-testid=cps-running]')) ok(/seven time frames/.test(await page.innerText('[data-testid=cps-running]')), 'running line names seven time frames');  // a kept result shows at once, with no running line
  if (REAL) { await page.waitForTimeout(2500); if (await page.$('[data-testid=cps-old]')) { console.log('kept result is from the previous version: tapping Scan again'); await page.click('[data-testid=cps-old] [data-testid=cps-again]'); } }
  await page.waitForSelector('[data-testid=cps-frame]', { timeout: REAL ? 420000 : 30000 });
  await page.waitForTimeout(1000);
  ok(RES && RES.result && RES.result.mtf, 'got a multi-time-frame result');
  const FR = {}; for (const f of RES.result.mtf.frames) FR[f.key] = f;
  const order = await page.$$eval('[data-testid=cps-frame]', es => es.map(e => e.getAttribute('data-cps-tf')));
  ok(JSON.stringify(order) === JSON.stringify(ORDER.filter(k => FR[k])), 'frames in order ' + order.join(' '));
  ok(order.length === 7, 'seven frames');
  // the first frame's chart starts in the top half of the first screen (the intro text is hidden once a result shows)
  ok(await page.$('[data-testid=cps-intro]') === null, 'intro text hidden once a result shows');
  const top = await page.evaluate(() => { window.scrollTo(0, 0); return document.querySelector('[data-cps-tf="30m"] img').getBoundingClientRect().top; });
  ok(top < 844 * 0.5, `30-minute chart starts ${Math.round(top)} px from the top of the screen`);
  for (const k of order) {
    const f = FR[k];
    const info = await page.$eval(`[data-cps-tf="${k}"]`, el => {
      const img = el.querySelector('img'), blocks = [...el.querySelectorAll('[data-cps-block]')];
      return { img: !!img, imgBeforeText: img && blocks.length ? !!(img.compareDocumentPosition(blocks[0]) & Node.DOCUMENT_POSITION_FOLLOWING) : !!img,
        src: img && img.getAttribute('src'), text: el.innerText, blocks: blocks.map(b => b.getAttribute('data-cps-block')) }; });
    ok(info.img && info.imgBeforeText, `${k}: chart before the text`);
    ok(info.src && info.src.endsWith('/' + k + '_lab'), `${k}: chart is ${k}_lab (${info.src})`);
    const st = f.trend && f.trend.state;
    if (st && st !== 'n/a') ok(info.text.includes(st) && info.text.includes('for ' + f.trend.bars_in_state + ' bar'), `${k}: trend ${st}`);
    if (f.lab) {
      ok(info.text.includes((f.lab.finviz || []).join(', ') || 'none'), `${k}: Finviz label`);
      const tl = f.lab.trendlines || {};
      for (const s of ['support', 'resistance']) if (tl[s]) ok(info.text.includes(tl[s].value_at_end.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })), `${k}: ${s} line value`);
      ok(info.blocks.includes('pat') && info.blocks.includes('levels'), `${k}: patterns and levels blocks`);
    } else ok(info.blocks.includes('years') && info.blocks.includes('range'), `${k}: yearly table and range`);
    // load the chart: scroll to it and check it decoded
    await page.$eval(`[data-cps-tf="${k}"] img`, e => e.scrollIntoView());
    await page.waitForFunction(k2 => { const i = document.querySelector(`[data-cps-tf="${k2}"] img`); return i && i.complete && i.naturalWidth > 0; }, k, { timeout: 20000 }).catch(() => {});
    ok(await page.$eval(`[data-cps-tf="${k}"] img`, i => i.naturalWidth > 0), `${k}: chart loaded`);
  }
  // time-frame bar jumps
  await page.evaluate(() => window.scrollTo(0, 0));
  ok((await page.$$('[data-cps-jump]')).length === 7, 'seven time-frame buttons');
  await page.click('[data-cps-jump="1W"]'); await page.waitForTimeout(1200);
  const y1w = await page.$eval('[data-cps-tf="1W"]', e => e.getBoundingClientRect().top);
  ok(y1w >= -2 && y1w < 60, `1W button scrolls to the weekly frame (top at ${Math.round(y1w)})`);
  // libraries chart switch
  await page.click('[data-cps-tf="1h"] [data-cps-chart-btn="libs"]'); await page.waitForTimeout(600);
  ok((await page.$eval('[data-cps-tf="1h"] img', i => i.getAttribute('src'))).endsWith('/1h_libs'), '1h switches to its libraries chart');
  await page.waitForFunction(() => { const i = document.querySelector('[data-cps-tf="1h"] img'); return i.complete && i.naturalWidth > 0; }, null, { timeout: 20000 }).catch(() => {});
  ok(await page.$eval('[data-cps-tf="1h"] img', i => i.naturalWidth > 0), '1h libraries chart loaded');
  ok(!(await page.$('[data-cps-tf="1Y"] [data-cps-chart-btn]')), 'no chart switch on the yearly frame');
  // full size
  await page.click('[data-cps-tf="4h"] img'); await page.waitForTimeout(500);
  ok(await page.$('[data-testid=cps-zoom]') !== null && /4-hour/.test(await page.innerText('[data-testid=cps-zoom]')), 'full-size view (4-hour)');
  await page.click('[data-testid=cps-zoom] >> text=Close'); await page.waitForTimeout(300);
  ok(await page.$('[data-testid=cps-zoom]') === null, 'full-size view closes');
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'no sideways scroll');
  await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(300);
  await page.screenshot({ path: `/tmp/cps_mtf_${W}.png` });
  if (!REAL) {
    await page.fill('[data-testid=cps-ticker]', 'OLDF'); await page.click('[data-testid=cps-scan]'); await page.waitForTimeout(900);
    ok(await page.$('[data-testid=cps-old]') !== null, 'a result from the previous version says to scan again');
  }
  ok(errs.length === 0, 'page errors: ' + errs.join(' | ').slice(0, 300));
  ok(writes === 0, 'database writes ' + writes);
  console.log(JSON.stringify({ W, dist: USE_DIST, real: REAL, checks: n, fails, images_seen: Object.keys(seen).length }));
  await br.close(); process.exit(fails ? 1 : 0);
})();

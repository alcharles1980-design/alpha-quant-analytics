// v794: Chart Pattern Scan connected to the scanner (patternscan/). Two modes:
//   node patternscan_scan.js dist mock [390|1280]   the local build, the Worker answered by this script from a real container result
//                                                   (RESULT=/tmp/amzn_result.json, the container's /status 'done' body for AMZN)
//   node patternscan_scan.js [dist] real [390|1280] the real Worker: scans SYM (default AMZN; one scan of the day's limit)
// Checks: running line, result cards against the result, charts load, full-size view opens and closes, Scan again, a refused ticker,
// the limit message, deep link #patternscan:SYM shows the kept result without starting a scan, no sideways scroll, 0 page errors.
const fs = require('fs');
const { URL, serveDist, chromium } = require('./lib');
const USE_DIST = process.argv.includes('dist'), REAL = process.argv.includes('real'), W = +(process.argv.find(a => /^\d+$/.test(a)) || 390);
const SYM = process.env.SYM || 'AMZN', API = 'https://aqa-pattern-scan.alcharles1980.workers.dev';
let fails = 0, n = 0; const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } };
(async () => {
  const br = await chromium.launch({ args: ['--no-sandbox', '--disable-gpu'] });
  const ctx = await br.newContext({ viewport: { width: W, height: 844 }, isMobile: W < 600, hasTouch: W < 600 });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  if (USE_DIST) await serveDist(page);
  let writes = 0, posts = 0;
  await page.route('https://haeqzegdlwryvaecanrn.supabase.co/**', r => { const q = r.request();
    if (['GET', 'HEAD', 'OPTIONS'].includes(q.method()) || /rpc\//.test(q.url()) && !/publish|upsert|set_/.test(q.url())) return r.continue(); writes++; return r.abort(); });
  let C = null;
  if (!REAL) {                                              // the Worker, played from a real container result
    C = JSON.parse(fs.readFileSync(process.env.RESULT || '/tmp/amzn_result.json', 'utf8'));
    const day = '2026-12-13', st = { polls: 0, done: {}, used: 3 };
    const doneBody = (sym) => ({ state: 'done', day, sym, made_at: new Date().toISOString(), seconds: C.seconds, expires: 0,
      images: Object.entries(C.images).map(([k, v]) => ({ kind: k, w: v.w, h: v.h })), result: C.result });
    await page.route(API + '/**', async r => {
      const q = r.request(), u = new globalThis.URL(q.url()), h = { 'Access-Control-Allow-Origin': '*' };
      const js = (o, s = 200) => r.fulfill({ status: s, headers: h, contentType: 'application/json', body: JSON.stringify(o) });
      if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { ...h, 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET,POST' } });
      if (u.pathname === '/api/usage') return js({ day, used: st.used, limit: 50 });
      const im = u.pathname.match(/^\/api\/img\/[^/]+\/([^/]+)\/(\w+)$/);
      if (im) return r.fulfill({ status: 200, headers: h, contentType: 'image/webp', body: Buffer.from(C.images[im[2]].b64, 'base64') });
      if (u.pathname === '/api/scan' && q.method() === 'POST') {
        posts++; const b = JSON.parse(q.postData() || '{}');
        if (b.sym === 'ZZZZQ') { st.err = true; st.used++; return js({ state: 'running', phase: 'queued', elapsed_s: 0, used: st.used, limit: 50 }, 202); }
        if (b.sym === 'LIMT') return js({ state: 'limit', error: "today's limit of 50 scans is used up; it resets at 4 am ET", used: 50, limit: 50 }, 429);
        if (st.done[b.sym] && !b.again) return js(doneBody(b.sym));
        st.polls = 0; st.used++; st.running = b.sym; return js({ state: 'running', phase: 'queued', elapsed_s: 0, used: st.used, limit: 50 }, 202);
      }
      if (u.pathname === '/api/scan') {
        const s = u.searchParams.get('sym');
        if (s === 'ZZZZQ' && st.err) { st.err = false; return js({ state: 'error', error: 'no daily bars for ZZZZQ (unknown, too new, or not traded on a US exchange)', day }); }
        if (st.running === s) { if (++st.polls < 3) return js({ state: 'running', phase: 'scanning', elapsed_s: st.polls * 3 }); st.running = null; st.done[s] = 1; return js(doneBody(s)); }
        if (st.done[s]) return js(doneBody(s));
        return js({ state: 'none', day, used: st.used, limit: 50 });
      }
      return js({ error: 'not found' }, 404);
    });
  } else page.on('request', q => { if (q.url().startsWith(API + '/api/scan') && q.method() === 'POST') posts++; });

  await page.goto(URL, { waitUntil: 'load' });
  await page.waitForSelector('text=ENTER', { timeout: 30000 }); await page.fill('input', 'BT'); await page.click('text=ENTER'); await page.waitForTimeout(2500);
  await page.evaluate(() => { location.hash = 'patternscan'; }); await page.waitForTimeout(1500);
  ok(await page.$('[data-testid=cps-page]') !== null, 'page drawn');
  ok(/scans used today/.test(await page.innerText('[data-testid=cps-page]')), 'usage line');

  // a scan
  await page.fill('[data-testid=cps-ticker]', SYM.toLowerCase()); await page.click('[data-testid=cps-scan]');
  await page.waitForTimeout(800);
  const running = await page.$('[data-testid=cps-running]');
  if (!running) ok(!!(await page.$('[data-testid=cps-result]')), 'running line or a kept result');
  else ok(/Scanning/.test(await running.innerText()), 'running line');
  ok(await page.evaluate(() => location.hash) === '#patternscan:' + SYM, 'hash carries the ticker');
  await page.waitForSelector('[data-testid=cps-result]', { timeout: REAL ? 420000 : 30000 });
  const R = await page.evaluate(() => null); // placeholder
  const txt = await page.innerText('[data-testid=cps-result]');
  ok(new RegExp('^' + SYM.replace('.', '\\.')).test(txt.trim()), 'result for ' + SYM);
  for (const t of ['cps-head', 'cps-trend', 'cps-agree', 'cps-tl', 'cps-pat', 'cps-libs', 'cps-week', 'cps-charts', 'cps-caveat'])
    ok(!!(await page.$('[data-testid=' + t + ']')), 'card ' + t);
  ok((await page.$$('[data-cps-tf]')).length === 3, 'three trend-state boxes');
  if (C) {                                                  // the cards say what the result says
    const run = C.result.run, lab = run.lab_daily;
    ok(txt.includes('Close ' + lab.close.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })), 'headline close');
    ok(txt.includes((lab.finviz || [])[0] || 'none'), 'Finviz label');
    for (const k of ['D', 'W', 'M']) { const t = run.trend_states.timeframes[k];
      ok((await page.innerText(`[data-cps-tf=${k}]`)).includes(t.state), 'trend state ' + k + ' ' + t.state); }
    const sup = lab.trendlines.support, res = lab.trendlines.resistance;
    const tl = await page.innerText('[data-testid=cps-tl]');
    if (sup) ok(tl.includes(sup.value_at_end.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })), 'support line value');
    if (res) ok(tl.includes(res.value_at_end.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })), 'resistance line value');
    const libs = await page.innerText('[data-testid=cps-libs]');
    ok(['smc', 'trendln', 'candlekit', 'stumpy', 'trendlib'].every(k => libs.includes(k + ':') || libs.includes(k + ' (')), 'library lines present');
    ok(!/stock_pattern/.test(libs), 'no stock_pattern');
    if ((run.confluence || []).length) ok((await page.$$('[data-testid=cps-conf] > div')).length >= 3, 'clusters listed');
  }
  // charts load
  await page.evaluate(() => document.querySelector('[data-testid=cps-charts]').scrollIntoView());
  await page.waitForTimeout(REAL ? 4000 : 1500);
  const imgs = await page.$$eval('[data-cps-img]', a => a.map(i => ({ k: i.dataset.cpsImg, w: i.naturalWidth, cw: i.clientWidth })));
  ok(imgs.length === 5 && imgs.every(i => i.w > 1000), 'five charts loaded ' + JSON.stringify(imgs.map(i => i.k + ':' + i.w)));
  ok(imgs.every(i => i.cw <= W), 'charts fit the screen');
  await page.click('[data-cps-img=patterns]'); await page.waitForTimeout(600);
  ok(!!(await page.$('[data-testid=cps-zoom]')), 'full-size view opens');
  const zw = await page.$eval('[data-testid=cps-zoom] img', i => i.clientWidth);
  ok(W < 600 ? zw > W * 2 : zw > 900, 'full-size view is bigger (' + zw + ')');
  await page.click('[data-testid=cps-zoom] span:last-child'); await page.waitForTimeout(400);
  ok(!(await page.$('[data-testid=cps-zoom]')), 'full-size view closes');
  const sw = await page.evaluate(() => document.documentElement.scrollWidth); ok(sw <= W + 1, 'no sideways scroll (' + sw + ')');
  if (W < 600) { await page.screenshot({ path: '/tmp/cps_' + (REAL ? 'real' : 'mock') + '_' + W + '.png', fullPage: false }); await page.evaluate(() => document.querySelector('[data-testid=cps-result]').scrollIntoView()); await page.screenshot({ path: '/tmp/cps_' + (REAL ? 'real' : 'mock') + '_' + W + '_top.png' }); await page.evaluate(() => document.querySelector('[data-testid=cps-agree]').scrollIntoView()); await page.screenshot({ path: '/tmp/cps_' + (REAL ? 'real' : 'mock') + '_' + W + '_mid.png' }); }

  // a kept result: deep link shows it without starting a scan
  const before = posts;
  await page.evaluate((s) => { location.hash = 'multiviewcharts'; setTimeout(() => { location.hash = 'patternscan:' + s; }, 300); }, SYM);
  await page.waitForTimeout(3000);
  ok(!!(await page.$('[data-testid=cps-result]')), 'deep link shows the kept result');
  ok(posts === before, 'deep link started no scan');
  if (!REAL) {
    await page.click('[data-testid=cps-again]'); await page.waitForTimeout(600);
    ok(!!(await page.$('[data-testid=cps-running]')), 'Scan again starts a scan');
    await page.waitForSelector('[data-testid=cps-result]', { timeout: 30000 });
    await page.fill('[data-testid=cps-ticker]', 'ZZZZQ'); await page.click('[data-testid=cps-scan]');
    await page.waitForSelector('[data-testid=cps-msg]', { timeout: 20000 });
    ok(/no daily bars for ZZZZQ/.test(await page.innerText('[data-testid=cps-msg]')), 'unknown ticker message');
    await page.fill('[data-testid=cps-ticker]', 'LIMT'); await page.click('[data-testid=cps-scan]'); await page.waitForTimeout(1500);
    ok(/limit of 50 scans/.test(await page.innerText('[data-testid=cps-msg]')), 'limit message');
    await page.fill('[data-testid=cps-ticker]', 'NVDA1'); await page.click('[data-testid=cps-scan]'); await page.waitForTimeout(300);
    ok(/not a US stock/.test(await page.innerText('[data-testid=cps-msg]')), 'bad ticker refused on the page');
  }
  ok(errs.length === 0, 'page errors ' + errs.slice(0, 2).join(' | '));
  ok(writes === 0, 'database writes blocked ' + writes);
  console.log(JSON.stringify({ W, dist: USE_DIST, real: REAL, checks: n, fails })); await br.close(); process.exit(fails ? 1 : 0);
})();

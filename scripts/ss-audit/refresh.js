// v754: what one click on Refresh reads, counted per source over 45 s (the analysts were never read again in v753: the lists reload
// built a new ticker array, every load started twice, and the analysts' second start took the 6-hour device copy). node refresh.js [dist]
const { chromium, URL, DIST, serveDist } = require('./lib'); const fs = require('fs');
const USE_DIST = process.argv[2] === 'dist';
(async () => {
  const br = await chromium.launch({ args: ['--no-sandbox', '--disable-gpu'] });
  const ctx = await br.newContext({ viewport: { width: 1280, height: 900 } }); const page = await ctx.newPage(); const req = [];
  page.on('request', q => req.push({ u: q.url(), p: q.headers()['x-alpaca-path'] || '', t: Date.now() }));
  if (USE_DIST) await serveDist(page);
  await page.route('https://haeqzegdlwryvaecanrn.supabase.co/**', r => { const q = r.request();
    if (['GET', 'HEAD', 'OPTIONS'].includes(q.method()) || /rpc\/(get_app_client_keys|wholeday_recent2?|wholeday_usual|data_freshness|gamma_read|chop_read|beta_read)\b/.test(q.url())) return r.continue(); return r.abort(); });
  await page.addInitScript(() => { try { localStorage.setItem('ss_list', '5'); } catch (e) {} });
  await page.goto(URL, { waitUntil: 'load' }); await page.fill('input', 'BT'); await page.click('text=ENTER'); await page.waitForTimeout(2500);
  await page.evaluate(() => { window.location.hash = '#stockselection'; });
  await page.waitForFunction(() => { const R = window.__ssRows ? Object.values(window.__ssRows) : []; return R.length > 270 && R.filter(r => r.watr20 != null).length > 270 && R.filter(r => r.yr && r.yr !== 'fund').length > 200 && R.filter(r => r.elastD).length > 200; }, null, { timeout: 240000 });
  await page.waitForTimeout(20000);   // the first load done (analysts kept on the device for 6 hours from here)
  const SRC = { lists: /segmented_lists/, bars: /timeframe=1Day/, mu: /market_universe_full/, regime: /cached_regime_labels/, wd: /wholeday_recent2/, wdu: /wholeday_usual/,
    yahoo: /yahoo_ratings\?select=ticker,reco_key/, tipranks: /tipranks_cache/, sec: /cached_earnings/, yahooEarn: /yahoo_ratings\?select=ticker,earn_next/, xcheck: /earnings_crosscheck/, cal: /\/v2\/calendar/, gamma: /rpc\/gamma_read/, chop: /rpc\/chop_read/, beta: /rpc\/beta_read/, fresh: /rpc\/data_freshness/ };
  const count = (a, b) => { const o = {}; for (const [k, re] of Object.entries(SRC)) o[k] = req.filter(x => x.t >= a && x.t < b && re.test(x.u + ' ' + x.p)).length; return o; };
  const t0 = Date.now(); await page.click('text=↻ Refresh'); await page.waitForTimeout(45000);
  console.log((USE_DIST ? 'build' : 'deployed') + ' Refresh, requests in 45 s:', JSON.stringify(count(t0, Date.now())));
  await br.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

// Audit (v754): each data source failing on purpose, one scenario per fresh browser. For each: the status lines, the footer, the page
// errors, and what the affected cells show (text and hover) for a few names. node fail.js [dist] [scenario,...]
// v756: the live prices have no status line any more: the Live line above the table (data-testid ss-live, level in data-ss-live) and
// the data-health line (ss-health; a source that could not be loaded is red there) say what failed. Both are printed for every scenario.
// The timed cases (a request that hangs, retries at 5 s / 15 s / 30 s, a frozen feed, the Blue Ocean hours, reloads of a newer stored
// copy, the version notice) are in forced.js.
const { chromium, URL, DIST, serveDist } = require('./lib'); const fs = require('fs');
const USE_DIST = process.argv[2] === 'dist', ONLY = (process.argv[3] || '').split(',').filter(Boolean);
const SB = 'https://haeqzegdlwryvaecanrn.supabase.co/**', PX = 'https://alpaca-proxy.alcharles1980.workers.dev/**';
// fail(r, info) returns true to answer 500; info = {url, path, n (how many of this kind so far)}
const SC = {
  lists: { sb: u => /segmented_lists/.test(u) },
  bars_once: { px: (p, n) => /timeframe=1Day/.test(p) && n.bars++ === 0 },           // one transient error on the first bars page
  bars: { px: p => /timeframe=1Day/.test(p) },
  snaps_2nd: { px: (p, n) => /\/v2\/stocks\/snapshots/.test(p) && (n.snap++ >= 4) },   // the first pull fine, every later snapshot request fails
  boats: { px: p => /trades\/latest|quotes\/latest/.test(p) },
  live_all: { px: p => /snapshots|trades\/latest|quotes\/latest/.test(p) },
  cal: { px: p => /\/v2\/calendar/.test(p) },
  mu: { sb: u => /market_universe_full/.test(u) },
  regime: { sb: u => /cached_regime_labels|cached_regime_meta/.test(u) },
  yahoo: { sb: u => /yahoo_ratings\?select=ticker,reco_key/.test(u) },
  tipranks: { sb: u => /tipranks_cache/.test(u) },
  earn: { sb: u => /cached_earnings|earnings_crosscheck/.test(u) || /yahoo_ratings\?select=ticker,earn_next/.test(u) },
  xcheck: { sb: u => /earnings_crosscheck/.test(u) },
  wd: { sb: u => /rpc\/wholeday_recent2/.test(u) },
  wdu: { sb: u => /rpc\/wholeday_usual/.test(u) },
  gamma: { sb: u => /rpc\/gamma_read/.test(u) },   // v760
  chop: { sb: u => /rpc\/chop_read/.test(u) },   // v762
  beta: { sb: u => /rpc\/beta_read/.test(u) },   // v767
  tape: { px: p => /\/trades\?start=/.test(p) },
};
const CELLS = ['mcap', 'watr20', 'wtr', 'wcs', 'last', 'rgt', 'mv200', 'r252', 'reg', 'wrx1', 'wrxl', 'gxs', 'gxf', 'ivn', 'ivsd', 'ov20', 'ovls', 'ovcs', 'ef20', 'efls', 'cpp20', 'cpp3', 'cppls', 'cppcs', 'rcpp', 'imxi', 'imx', 'imxr', 'iw1i', 'iw1', 'iw4r', 'po20', 'poprev', 'pols', 'pocs', 'rpo', 'bt20', 'bt3', 'btprev', 'btls', 'btcs', 'brt', 'enext', 'elast', 'yr', 'yup', 'trr', 'trup', 'adv20', 'rvol'];
(async () => {
  const out = {};
  for (const name of Object.keys(SC)) {
    if (ONLY.length && !ONLY.includes(name)) continue;
    const sc = SC[name], n = { bars: 0, snap: 0 }, hits = { n: 0 };
    const br = await chromium.launch({ args: ['--no-sandbox', '--disable-gpu'] });
    const ctx = await br.newContext({ viewport: { width: 1280, height: 900 } }); const page = await ctx.newPage(); const errs = [];
    page.on('pageerror', e => errs.push(String(e)));
    if (USE_DIST) await serveDist(page);
    await page.route(SB, r => { const q = r.request(), u = q.url();
      if (sc.sb && sc.sb(u)) { hits.n++; return r.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"audit"}' }); }
      if (['GET', 'HEAD', 'OPTIONS'].includes(q.method()) || /rpc\/(get_app_client_keys|wholeday_recent2?|wholeday_usual|data_freshness|gamma_read|chop_read|beta_read)\b/.test(u)) return r.continue();
      return r.abort(); });
    await page.route(PX, r => { const q = r.request(), p = q.headers()['x-alpaca-path'] || '';
      if (q.method() !== 'OPTIONS' && sc.px && sc.px(p, n)) { hits.n++; return r.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"audit"}', headers: { 'access-control-allow-origin': '*' } }); }
      return r.continue(); });
    await page.addInitScript(() => { try { ['ss_fold', 'ss_view', 'ss_anl2'].forEach(k => localStorage.removeItem(k)); localStorage.setItem('ss_list', '5'); } catch (e) {} });
    const t0 = Date.now();
    await page.goto(URL, { waitUntil: 'load' }); await page.fill('input', 'BT'); await page.click('text=ENTER'); await page.waitForTimeout(2500);
    await page.evaluate(() => { window.location.hash = '#stockselection'; });
    // settle: wait until nothing is still "loading" (or 150 s), plus one live pull more for the live scenarios
    await page.waitForFunction(() => { const t = document.body.innerText, R = Object.values(window.__ssRows || {});
      return !/Loading the lists|Daily bars: \d+ of|Analysts: TipRanks \d+ of|Loading the earnings/.test(t) && document.querySelector('[data-testid="ss-summary"]') &&
        (R.some(r => r.yr && r.yr !== 'fund') || /Analyst data: could not|lists could not/.test(t)); }, null, { timeout: 150000 }).catch(() => {});
    await page.waitForTimeout(name === 'snaps_2nd' || name === 'live_all' || name === 'boats' ? 70000 : (name === 'tape' || name === 'wd' ? 45000 : 12000));
    const D = await page.evaluate((CELLS) => {
      const st = [...document.querySelectorAll('[data-testid="ss-summary"] ~ div')].filter(d => d.style && d.style.fontSize === '9px').map(d => d.innerText).slice(0, 12);
      const tbl = document.querySelector('[data-testid="ss-table"]'); const foot = tbl ? tbl.parentElement.nextElementSibling && tbl.parentElement.parentElement.innerText.split('Lists: snapshot')[1] : document.body.innerText.split('Lists: snapshot')[1];
      const hk = [...document.querySelectorAll('[data-ss-h]')].map(h => h.getAttribute('data-ss-h'));
      const pick = ['NVDA', 'AAPL', 'SPY', 'SNXX'], cells = {};
      pick.forEach(t => { const tr = document.querySelector(`tr[data-ss-row="${t}"]`); if (!tr) return; cells[t] = {};
        CELLS.forEach(k => { const i = hk.indexOf(k); if (i < 0) return; const td = tr.children[2 + i]; cells[t][k] = { x: td.innerText.replace(/\n/g, ' ¶ '), ti: td.getAttribute('title'), op: getComputedStyle(td).opacity }; }); });
      const R = window.__ssRows ? Object.values(window.__ssRows) : [];
      const cnt = k => R.filter(r => r[k] != null).length;
      const lv = document.querySelector('[data-testid="ss-live"]'), he = document.querySelector('[data-testid="ss-health"]');
      const live = lv ? { l: lv.getAttribute('data-ss-live'), t: lv.innerText } : null;
      const health = he ? { l: he.getAttribute('data-ss-health'), head: (he.querySelector('[data-testid="ss-health-head"]') || {}).innerText,
        bad: [...he.querySelectorAll('[data-ss-src]')].filter(e => /amber|red/.test(e.getAttribute('data-ss-level'))).map(e => e.innerText) } : null;
      return { rows: document.querySelectorAll('tr[data-ss-row]').length, st, live, health, foot: (foot || '').slice(0, 1600), cells, counts: { last: cnt('last'), lastMs: cnt('lastMs'), close: cnt('close'), watr20: cnt('watr20'), wcs: cnt('wcs'), mcap: cnt('mcap'), reg: cnt('reg'), yr: cnt('yr'), elastD: cnt('elastD'), r252: cnt('r252') },
        feeds: R.reduce((a, r) => { a[r.lastFeed || 'none'] = (a[r.lastFeed || 'none'] || 0) + 1; return a; }, {}) };
    }, CELLS);
    D.errs = errs; D.hits = hits.n; D.secs = Math.round((Date.now() - t0) / 1000);
    out[name] = D;
    console.log('\n=== ' + name + ' (' + D.secs + ' s, ' + hits.n + ' failed on purpose, page errors ' + errs.length + ', rows ' + D.rows + ')');
    console.log('status:', JSON.stringify(D.st)); console.log('live line:', JSON.stringify(D.live)); console.log('health:', JSON.stringify(D.health));
    console.log('counts:', JSON.stringify(D.counts), 'feeds', JSON.stringify(D.feeds));
    const c = D.cells.NVDA || {}; console.log('NVDA:', Object.entries(c).map(([k, v]) => k + '=' + v.x + (v.ti ? ' [' + v.ti.slice(0, 70) + ']' : '') + (v.op !== '1' ? ' (op ' + v.op + ')' : '')).join(' | '));
    await br.close();
  }
  fs.writeFileSync('fail_' + (USE_DIST ? 'dist' : 'live') + '.json', JSON.stringify(out));
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

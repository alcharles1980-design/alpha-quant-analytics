// Audit capture (v754 audit of Stock Selection): load the page, wait for every source (incl. the whole day so far), then dump in one
// go, ~1.5 s after a live pull landed: every row field (__ssRows), the page's history (__ssHist), the whole-day-so-far result (__ssWdl),
// the live payloads of that pull (snapshots, Blue Ocean trades / quotes), and the rendered table (Standard view, All tab): headers with
// date lines, every cell's text / hover / colour / opacity, the group headings, the summary, status lines and footer.
// node cap.js <width> <out.json> [dist]   dist = serve dist/index.html at the live origin. Supabase writes are blocked.
// v757: OWN_OTHER=AFRM,RGTI OWN_SHORT=NVDA,BBW (env) play the stock_selector_names table with those names (GET only), and
// SS_LIST=7 opens that tab (default 5 = All), so check.py and fmtcheck.py cover names off the lists too.
const { chromium, URL, DIST, serveDist } = require('./lib'); const fs = require('fs');
const W = +(process.argv[2] || 1280), OUT = process.argv[3] || 'cap.json', USE_DIST = process.argv[4] === 'dist', phone = W < 600;
(async () => {
  const br = await chromium.launch({ args: ['--no-sandbox', '--disable-gpu'] });
  const ctx = await br.newContext({ viewport: { width: W, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone });
  const page = await ctx.newPage(); const errs = [], blocked = [], rec = [];
  page.on('pageerror', e => errs.push(String(e)));
  if (USE_DIST) await serveDist(page);
  await page.route('https://haeqzegdlwryvaecanrn.supabase.co/**', r => { const q = r.request();
    if (['GET', 'HEAD', 'OPTIONS'].includes(q.method()) || /rpc\/(get_app_client_keys|wholeday_recent2?|wholeday_usual|data_freshness|gamma_read|chop_read|beta_read)\b/.test(q.url())) return r.continue();
    blocked.push(q.method() + ' ' + q.url().slice(0, 100)); return r.abort(); });
  const own = { other: (process.env.OWN_OTHER || '').split(',').filter(Boolean), shortlist: (process.env.OWN_SHORT || '').split(',').filter(Boolean) };
  if (own.other.length || own.shortlist.length) await page.route('https://haeqzegdlwryvaecanrn.supabase.co/rest/v1/stock_selector_names**', r => {
    if (r.request().method() !== 'GET') { blocked.push(r.request().method() + ' stock_selector_names'); return r.abort(); }
    let i = 0; const rows = []; for (const k of ['other', 'shortlist']) own[k].forEach(t => rows.push({ list: k, ticker: t, name: null, added_at: new Date(Date.UTC(2026, 11, 1, 0, 0, i++)).toISOString() }));
    return r.fulfill({ status: 200, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: JSON.stringify(rows) }); });
  await page.route('https://alpaca-proxy.alcharles1980.workers.dev/**', async r => { const q = r.request(), h = q.headers();
    if (q.method() === 'OPTIONS') return r.continue();
    const path = h['x-alpaca-path'] || '';
    try { const resp = await r.fetch(); const body = await resp.body();
      if (/\/v2\/stocks\/(snapshots|trades\/latest|quotes\/latest)/.test(path) || /\/v2\/calendar/.test(path)) rec.push({ path, at: Date.now(), status: resp.status(), body: body.toString('utf8') });
      return r.fulfill({ status: resp.status(), headers: resp.headers(), body }); } catch (e) { return r.abort(); } });
  const LIST = process.env.SS_LIST || '5';
  await page.addInitScript((LIST) => { try { localStorage.removeItem('ss_fold'); localStorage.setItem('ss_list', LIST); localStorage.removeItem('ss_view'); localStorage.removeItem('ss_names'); } catch (e) {} }, LIST);
  const t0 = Date.now();
  await page.goto(URL, { waitUntil: 'load' }); await page.fill('input', 'BT'); await page.click('text=ENTER'); await page.waitForTimeout(2500);
  await page.evaluate(() => { window.location.hash = '#stockselection'; });
  await page.waitForFunction(() => { const R = window.__ssRows ? Object.values(window.__ssRows) : [];
    return R.length > 270 && R.filter(r => r.watr20 != null).length > 270 && R.filter(r => r.r252 != null).length > 270 &&
      R.filter(r => r.elastD).length > 200 && R.filter(r => r.yr).length > 200 && R.filter(r => r.reg).length > 200 &&
      R.filter(r => r.wusual != null).length > 250 && R.filter(r => r.mcap != null).length > 270 && window.__ssWdl && window.__ssWdl.rows &&
      !R.some(r => r.cpMiss === 'Loading overlap and efficiency…') && !R.some(r => r.gxMiss === 'Loading the gamma levels…'); }, null, { timeout: 300000 });
  const loadS = (Date.now() - t0) / 1000;
  // wait for the next live pull to land, then dump within ~1.5 s (nothing newer can arrive for ~28 s)
  const la0 = await page.evaluate(() => window.__ssLiveAt);
  // v782 audit: the rows are rebuilt (in slices, committed in a transition) twice after a pull, at ~0.3-0.8 s and ~1.2-1.6 s
  // (measured 11 Dec 2026); a fixed 1.5 s wait read the previous pull's prices on 45 names. Wait until the rows object has stopped
  // changing for 1.5 s instead (at most 12 s; the next pull is ~28 s away).
  await page.evaluate(() => { window.__capRows = window.__ssRows; window.__capChg = Date.now();
    window.__capT = setInterval(() => { if (window.__ssRows !== window.__capRows) { window.__capRows = window.__ssRows; window.__capChg = Date.now(); } }, 50); });
  await page.waitForFunction((a) => window.__ssLiveAt && window.__ssLiveAt !== a, la0, { timeout: 60000 });
  await page.waitForFunction(() => window.__capChg > window.__ssLiveAt && Date.now() - window.__capChg > 1500 || Date.now() - window.__ssLiveAt > 12000, null, { timeout: 20000, polling: 100 });
  const D = await page.evaluate(() => {
    const strip = o => JSON.parse(JSON.stringify(o, (k, v) => (v === Infinity || v === -Infinity) ? null : v));
    const hs = [...document.querySelectorAll('[data-ss-h]')].map(h => ({ k: h.getAttribute('data-ss-h'), t: h.innerText.replace(/\n/g, ' | '), title: h.getAttribute('title') }));
    const cells = {};
    [...document.querySelectorAll('tr[data-ss-row]')].forEach((tr, ri) => { const o = { i: ri, c: {} };
      o.stock = { t: tr.children[1].innerText, links: [...tr.children[1].querySelectorAll('a')].map(a => ({ h: a.getAttribute('href'), t: a.innerText, tg: a.getAttribute('target') })) };
      hs.forEach((h, i) => { const td = tr.children[2 + i]; if (!td) { o.c[h.k] = null; return; }
        const attrs = {}; td.querySelectorAll('*').forEach(e => { for (const a of e.attributes) if (a.name.startsWith('data-ss-')) attrs[a.name] = a.value; });
        o.c[h.k] = { x: td.innerText.replace(/\n/g, ' ¶ '), ti: td.getAttribute('title'), col: getComputedStyle(td).color, op: getComputedStyle(td).opacity, a: attrs }; });
      cells[tr.getAttribute('data-ss-row')] = o; });
    const groups = [...document.querySelectorAll('[data-ss-group]')].map(g => ({ id: g.getAttribute('data-ss-group'), span: +g.getAttribute('colspan'), folded: g.getAttribute('data-ss-folded'), t: g.innerText.replace(/\n/g, ' ') }));
    const sum = (document.querySelector('[data-testid="ss-summary"]') || {}).innerText;
    const tabs = [1, 2, 3, 4, 5, 6, 7].map(i => (document.querySelector('[data-testid="ss-list-' + i + '"]') || {}).innerText);
    const tbl = document.querySelector('[data-testid="ss-table"]'); const wrap = tbl && tbl.parentElement;
    const foot = wrap ? (wrap.nextElementSibling && wrap.nextElementSibling.innerText) : null;
    const all = document.body.innerText;
    return { liveAt: window.__ssLiveAt, now: Date.now(), rows: strip(window.__ssRows), hist: strip(window.__ssHist), wdl: strip(window.__ssWdl || null),
      hs, cells, groups, sum, tabs, all: all.slice(0, 200000), sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth };
  });
  D.rec = rec.filter(x => x.at <= D.liveAt + 50);   // the payloads up to the pull the rows were built from
  D.errs = errs; D.blocked = blocked; D.loadS = loadS; D.W = W; D.own = own; D.list = LIST;
  fs.writeFileSync(OUT, JSON.stringify(D));
  console.log(JSON.stringify({ out: OUT, loadS, rows: Object.keys(D.rows).length, cells: Object.keys(D.cells).length, hs: D.hs.length, rec: D.rec.length, errs: errs.length, blocked: blocked.length, sw: D.sw, cw: D.cw, wdl: D.wdl && { d: D.wdl.d, prog: D.wdl.prog, names: D.wdl.names, fails: D.wdl.fails, req: D.wdl.req } }));
  await br.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

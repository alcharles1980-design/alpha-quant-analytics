// v756 forced failures: node forced.js <scenario> [live]   (default: the build in dist at the live origin)
const { chromium, URL, serveDist } = require('./lib');
const SC = process.argv[2], LIVE = process.argv[3] === 'live';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const out = { sc: SC, checks: [], fails: 0 };
const ok = (name, cond, info) => { out.checks.push({ name, pass: !!cond, info }); if (!cond) out.fails++; console.log((cond ? 'PASS ' : 'FAIL ') + name + (info !== undefined ? ' :: ' + JSON.stringify(info).slice(0, 400) : '')); };
async function setup(o) {
  o = o || {};
  const br = await chromium.launch({ args: ['--no-sandbox', '--disable-gpu'] });
  const ctx = await br.newContext({ viewport: { width: o.W || 1280, height: 900 } });
  const page = await ctx.newPage(); const S = { errs: [], blocked: [], sb: [], alp: [], held: [] };
  page.on('pageerror', e => S.errs.push(String(e)));
  if (!LIVE) await serveDist(page);
  if (o.version) await page.route(URL + 'version.json*', o.version);
  await page.route('https://haeqzegdlwryvaecanrn.supabase.co/**', async r => { const q = r.request(), u = q.url();
    S.sb.push({ u: u.replace(/^https:\/\/[^/]+/, ''), at: Date.now() });
    if (o.sb) { const h = await o.sb(r, u); if (h) return; }
    if (['GET', 'HEAD', 'OPTIONS'].includes(q.method()) || /rpc\/(get_app_client_keys|wholeday_recent2?|wholeday_usual|data_freshness|gamma_read|chop_read|beta_read)\b/.test(u)) return r.continue();
    S.blocked.push(q.method() + ' ' + u.slice(0, 100)); return r.abort(); });
  await page.route('https://alpaca-proxy.alcharles1980.workers.dev/**', async r => { const q = r.request(), p0 = q.headers()['x-alpaca-path'] || '';
    if (q.method() === 'OPTIONS') return r.continue();
    S.alp.push({ p: p0, at: Date.now() });
    if (o.alp) { const h = await o.alp(r, p0); if (h) return; }
    return r.continue(); });
  await page.addInitScript(off => { const RD = Date; window.__fakeOff = off;
    class FD extends RD { constructor(...a) { if (!a.length) super(RD.now() + window.__fakeOff); else super(...a); } static now() { return RD.now() + window.__fakeOff; } }
    window.Date = FD; try { localStorage.setItem('ss_list', '5'); sessionStorage.setItem('aq_auth', '1'); } catch (e) {} }, o.off || 0);
  await page.goto(URL + '#stockselection', { waitUntil: 'load' });
  return { br, ctx, page, S };
}
const liveLine = page => page.evaluate(() => { const e = document.querySelector('[data-testid="ss-live"]'); return e ? { l: e.getAttribute('data-ss-live'), t: e.innerText } : null; });
const waitRows = page => page.waitForFunction(() => window.__ssRows && Object.keys(window.__ssRows).length > 270 && window.__ssLivePull, null, { timeout: 300000 });
const pullStarts = (S, re) => { const t = S.alp.filter(x => re.test(x.p)).map(x => x.at), g = []; t.forEach(x => { if (!g.length || x - g[g.length - 1] > 1500) g.push(x); }); return g; };
// the line folds to "All data current" when everything is green: open it before reading its rows
const healthOpen = async page => { if (!(await page.$('[data-ss-src]'))) { await page.click('[data-testid="ss-health-head"]'); await page.waitForTimeout(300); } return health(page); };
const health = page => page.evaluate(() => { const h = document.querySelector('[data-testid="ss-health"]'); if (!h) return null;
  return { l: h.getAttribute('data-ss-health'), head: (h.querySelector('[data-testid="ss-health-head"]') || {}).innerText, rows: [...h.querySelectorAll('[data-ss-src]')].map(e => ({ k: e.getAttribute('data-ss-src'), l: e.getAttribute('data-ss-level'), t: e.innerText })) }; });

(async () => {
  if (SC === 'hang' || SC === 'err500') {
    let mode = 'ok'; const SNAP = /\/v2\/stocks\/snapshots/;
    const { br, page, S } = await setup({ alp: async (r, p0) => { if (mode !== 'ok' && SNAP.test(p0)) { if (mode === 'hang') { S.held.push(r); return true; } await r.fulfill({ status: 500, body: 'test 500' }); return true; } return false; } });
    await waitRows(page); await page.waitForFunction(() => window.__ssLivePull && window.__ssLivePull.fails === 0, null, { timeout: 60000 });
    const okAt = await page.evaluate(() => window.__ssLivePull.at);
    mode = SC === 'hang' ? 'hang' : 'err'; const tOn = Date.now(); const seen = [], lines = [];
    if (SC === 'hang') {   // while a pull hangs, ask for more (the page becoming visible calls a pull): the busy guard must hold them back
      const tH = Date.now(); while (!S.held.length && Date.now() - tH < 40000) await sleep(200);
      for (let i = 0; i < 3; i++) { await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await sleep(1000); } }
    let last = null;
    while (Date.now() - tOn < 190000) { const pl = await page.evaluate(() => window.__ssLivePull); if (pl && pl.at !== last) { last = pl.at; seen.push(Object.assign({ rel: Math.round((Date.now() - tOn) / 100) / 10 }, pl)); }
      const ll = await liveLine(page); if (ll && (!lines.length || lines[lines.length - 1].l !== ll.l)) lines.push(Object.assign({ rel: Math.round((Date.now() - tOn) / 1000) }, ll)); await sleep(500); }
    const amberTxt = lines.find(x => x.l === 'amber'), redTxt = lines.find(x => x.l === 'red');
    mode = 'ok'; const tOff = Date.now();
    await page.waitForFunction(a => window.__ssLivePull && window.__ssLivePull.fails === 0 && window.__ssLivePull.at > a, tOff, { timeout: 70000 });
    await sleep(1200); const after = await liveLine(page), pl2 = await page.evaluate(() => window.__ssLivePull);
    const st = pullStarts(S, SNAP).filter(t => t >= tOn - 31000), gaps = []; for (let i = 1; i < st.length; i++) gaps.push(Math.round((st[i] - st[i - 1]) / 100) / 10);
    const fails = seen.filter(x => x.fails > 0);
    console.log(JSON.stringify({ seen: seen.map(x => [x.rel, x.req, x.fails, x.wait, (x.errs || []).join('|').slice(0, 60)]), lines, gaps }));
    ok('failed pulls flagged', fails.length >= 3, fails.length);
    if (SC === 'hang') ok('a hung request fails at the 10 s limit', fails.length && /no answer in 10 s/.test(fails[0].errs.join(' ')), fails[0] && fails[0].errs);
    else ok('a 500 is reported', fails.length && /Alpaca 500/.test(fails[0].errs.join(' ')), fails[0] && fails[0].errs);
    ok('retry waits 5 s, then 15 s, then 30 s', fails.length >= 3 && fails[0].wait === 5000 && fails[1].wait === 15000 && fails[2].wait === 30000, fails.map(x => x.wait));
    // measured gaps between pull starts after the first failure: the failed pull's own length + the wait
    ok('amber line after a failure, says when it tries again', amberTxt && /failed/.test(amberTxt.t) && /trying again in \d+ s/.test(amberTxt.t), amberTxt);
    ok('red once 2 min pass without a good update', redTxt && /Updates failing for 2 min/.test(redTxt.t) && /requests failed/.test(redTxt.t) && redTxt.rel >= 115 && redTxt.rel <= 135, redTxt);
    ok('green again once the feed answers', after && after.l === 'green' && pl2.fails === 0 && pl2.wait === 30000, { after, pl2 });
    // every pull sends 4 snapshot requests at once (a hung one is not retried): groups of exactly 4, at least 5 s apart = one pull at a time
    const snapT = S.alp.filter(x => SNAP.test(x.p) && x.at >= tOn - 31000).map(x => x.at), grp = [];
    snapT.forEach(t => { if (!grp.length || t - grp[grp.length - 1].t > 1500) grp.push({ t, n: 1 }); else grp[grp.length - 1].n++; });
    if (SC === 'hang') ok('one pull at a time, also when asked again while one hangs (groups of 4 requests, at least 5 s apart)', grp.length >= 4 && grp.every(g => g.n === 4) &&
      grp.every((g, i) => !i || g.t - grp[i - 1].t >= 5000), grp.map(g => g.n + '@' + Math.round((g.t - tOn) / 1000)));
    ok('page errors 0', S.errs.length === 0, S.errs);
    await br.close();
  }
  else if (SC === 'stall') {
    const rec = {}; let freeze = false; const LIVE_RE = /\/v2\/stocks\/(snapshots|trades\/latest|quotes\/latest)/;
    const { br, page, S } = await setup({ alp: async (r, p0) => { if (!LIVE_RE.test(p0)) return false;
      if (freeze && rec[p0]) { await r.fulfill({ status: 200, contentType: 'application/json', body: rec[p0] }); return true; }
      const resp = await r.fetch(); const body = await resp.text(); if (!freeze) rec[p0] = body; await r.fulfill({ status: resp.status(), contentType: 'application/json', body }); return true; } });
    await waitRows(page); await page.waitForFunction(() => window.__ssLivePull && window.__ssLivePull.fails === 0, null, { timeout: 60000 });
    freeze = true; const tF = Date.now();
    const nw = await page.evaluate(() => { let m = 0; Object.values(window.__ssRows).forEach(r => { if (r.lastMs && r.lastMs > m) m = r.lastMs; }); return m; });
    const lines = []; while (Date.now() - tF < 170000) { const ll = await liveLine(page); if (ll && (!lines.length || lines[lines.length - 1].l !== ll.l)) lines.push(Object.assign({ rel: Math.round((Date.now() - tF) / 1000), age: Math.round((Date.now() - nw) / 1000) }, ll)); if (ll && ll.l === 'red') break; await sleep(1000); }
    console.log(JSON.stringify({ newestTradeAgeAtFreeze: Math.round((tF - nw) / 1000), lines }));
    const red = lines.find(x => x.l === 'red');
    ok('frozen feed turns red at ~2 min after the newest trade', red && red.age >= 120 && red.age <= 128 && /the feed answers, but no name has traded since/.test(red.t), red);
    ok('green before that', lines[0] && lines[0].l === 'green', lines[0]);
    ok('page errors 0', S.errs.length === 0, S.errs);
    await br.close();
  }
  else if (SC === 'bowin') {
    for (const [label, iso, expectLater] of [['regular 10:30 ET', '2026-12-02T15:30:00Z', 4], ['overnight 20:30 ET', '2026-12-03T01:30:00Z', 12], ['pre-market 05:00 ET', '2026-12-02T10:00:00Z', 4]]) {
      const { br, page, S } = await setup({ off: Date.parse(iso) - Date.now() });
      await waitRows(page); const p1 = await page.evaluate(() => window.__ssLivePull);
      await page.waitForFunction(a => window.__ssLivePull && window.__ssLivePull.at > a, p1.at, { timeout: 60000 }); const p2 = await page.evaluate(() => window.__ssLivePull);
      const bo = S.alp.filter(x => /feed=boats/.test(x.p)).length;
      ok(label + ': first pull asks Blue Ocean (12 requests)', p1.req === 12 && p1.bo === true, p1);
      ok(label + ': second pull ' + (expectLater === 12 ? 'asks it again' : 'skips it') + ' (' + expectLater + ' requests)', p2.req === expectLater, { p2, boRequests: bo });
      ok(label + ': page errors 0', S.errs.length === 0, S.errs);
      await br.close();
    }
  }
  else if (SC === 'version') {
    let calls = 0; const { br, page, S } = await setup({ version: r => { calls++; return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ v: '757', h: 'deadbeef0000', built: 'Dec 2, 2026 9:00 AM EST' }) }); } });
    await page.waitForSelector('[data-testid="app-update"]', { timeout: 30000 });
    const t = await page.evaluate(() => document.querySelector('[data-testid="app-update"]').innerText);
    ok('notice shown when the live app file differs', /Newer version \(v757\): tap to update/.test(t), t);
    let navs = 0; page.on('framenavigated', f => { if (f === page.mainFrame()) navs++; });
    await page.click('[data-testid="app-update"]'); await page.waitForTimeout(4000);
    ok('a tap reloads the page', navs >= 1, navs);
    ok('version.json read with no cache, at open', calls >= 1, calls);
    await br.close();
    const s2 = await setup({}); await s2.page.waitForTimeout(6000);
    ok('no notice when it is the same version', !(await s2.page.$('[data-testid="app-update"]')));
    await s2.br.close();
  }
  else if (SC === 'health' || SC === 'healthdown') {
    const { br, page, S } = await setup({ sb: async (r, u) => { if (!/rpc\/data_freshness/.test(u)) return false;
      if (SC === 'healthdown') { await r.fulfill({ status: 500, body: 'test' }); return true; }
      const resp = await r.fetch(); const rows = await resp.json();
      rows.forEach(x => { if (x.src === 'regime') { x.state = 'late'; x.level = 'amber'; x.note = 'the research lab has not published Wed 2 Dec (due by 6:00 pm ET)'; x.rerun = 'checked every 15 minutes'; }
        if (x.src === 'tipranks') { x.state = 'late'; x.level = 'red'; x.note = 'the run due by 2:30 pm ET has not written them'; x.rerun = 'the automatic re-run (dispatched) did not fix it'; } });
      await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) }); return true; } });
    await waitRows(page); await page.waitForFunction(() => window.__ssHist && window.__ssHist.__meta, null, { timeout: 120000 });
    await page.waitForTimeout(SC === 'healthdown' ? 12000 : 3000);
    const h = await health(page); console.log(JSON.stringify(h));
    if (SC === 'health') {
      ok('line red, two sources need a look, opened by itself', h.l === 'red' && /2 of 12 data sources need a look/.test(h.head) && h.rows.length === 12, h.head);
      const rg = h.rows.find(x => x.k === 'regime'), tr = h.rows.find(x => x.k === 'tipranks');
      ok('regime amber with the note', rg.l === 'amber' && /has not published/.test(rg.t) && /checked every 15 minutes/.test(rg.t), rg);
      ok('tipranks red with the re-run result', tr.l === 'red' && /did not fix it/.test(tr.t), tr);
      ok('the other 10 green', h.rows.filter(x => x.l === 'green').length === 10, h.rows.map(x => x.k + ':' + x.l));
    } else {
      ok('line amber: could not be checked, tried again every 10 minutes', h.l === 'amber' && /Data health could not be checked \(HTTP 500\); tried again every 10 minutes/.test(h.head), h.head);
      ok('rows still listed with the page\'s own state', h.rows.length === 12 && h.rows.filter(x => /not checked against the database yet|loading here/.test(x.t)).length === 10 && h.rows.filter(x => x.l === 'green').length === 2, h.rows.map(x => x.k + ':' + x.l));
      ok('data_freshness tried 3 times (1.5 s, 4 s)', S.sb.filter(x => /data_freshness/.test(x.u)).length === 3, S.sb.filter(x => /data_freshness/.test(x.u)).length);
    }
    ok('page errors 0', S.errs.length === 0, S.errs);
    await br.close();
  }
  else if (SC === 'newer' || SC === 'busy') {
    const { br, page, S } = await setup({ sb: async (r, u) => { if (!/rpc\/data_freshness/.test(u)) return false;
      const resp = await r.fetch(); const rows = await resp.json();
      rows.forEach(x => { if (x.src === 'regime' || x.src === 'earnings') { x.ver = String(+x.ver + 1000); if (SC === 'busy') x.busy = true; } });
      await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) }); return true; } });
    await waitRows(page); await page.waitForFunction(() => { const R = Object.values(window.__ssRows); return R.filter(r => r.reg).length > 200 && R.filter(r => r.elastD).length > 200; }, null, { timeout: 120000 });
    const cnt = () => ({ regime: S.sb.filter(x => /cached_regime_labels/.test(x.u)).length, earn: S.sb.filter(x => /cached_earnings/.test(x.u)).length, fresh: S.sb.filter(x => /data_freshness/.test(x.u)).length, mu: S.sb.filter(x => /market_universe_full/.test(x.u)).length });
    const c0 = cnt();
    await page.evaluate(() => { window.__fakeOff += 600000; });
    await page.waitForFunction(n => (window.__ssFresh && window.__ssFresh.at) && performance.now() > 0 && true, null);
    const tW = Date.now(); while (Date.now() - tW < 75000 && cnt().fresh === c0.fresh) await sleep(1000);
    await sleep(6000); const c1 = cnt(); const h1 = await health(page);
    await page.evaluate(() => { window.__fakeOff += 600000; });
    const tW2 = Date.now(); while (Date.now() - tW2 < 75000 && cnt().fresh === c1.fresh) await sleep(1000);
    await sleep(6000); const c2 = cnt(); const h2 = await health(page);
    const rl = await page.evaluate(() => window.__ssReloads || []); console.log(JSON.stringify({ c0, c1, c2, reloads: rl }));
    const h3 = await healthOpen(page), rg2 = h3.rows.find(x => x.k === 'regime');
    const nk = k => rl.filter(x => x.k.includes(k)).length;
    if (SC === 'newer') {
      // a source already loaded when the newer version is first seen is read again at once (regime, at open); one still loading then is
      // read again at the next check (earnings); each once for the same stored version, and nothing else
      ok('each newer source read again exactly once (regime 1, earnings 1), nothing else', nk('regime') === 1 && nk('earn') === 1 && rl.every(x => x.k.every(k => ['regime', 'earn'].includes(k))) && c2.regime === c0.regime && c2.earn === c0.earn + 4 && c2.mu === c0.mu, { rl, c0, c1, c2 });
      ok('the row turns amber: still behind after reading again (the test keeps the stored version ahead)', rg2 && rg2.l === 'amber' && /the copy on screen is older than the stored one, after reading it again/.test(rg2.t), rg2);
    } else {
      ok('a copy still being written is not read yet', c1.regime === c0.regime && c1.earn === c0.earn && c2.regime === c0.regime, { c0, c1, c2 });
      ok('the row says so', rg2 && /a newer copy is being written: read here when its job finishes/.test(rg2.t), rg2);
    }
    ok('page errors 0', S.errs.length === 0, S.errs);
    await br.close();
  }
  else if (SC === 'usualver') {
    // v757: the server gives the usual day's version as 'date/count' (a catch-up refresh that adds a name moves the count): the page
    // must read the same version as unchanged and a moved count as newer, once
    let U = null, bump = 0;
    const { br, page, S } = await setup({ sb: async (r, u) => {
      if (/rpc\/wholeday_usual\b/.test(u)) { const resp = await r.fetch(); const rows = await resp.json();
        U = { n: rows.length, last: rows.reduce((a, x) => (!a || x.last_d > a ? x.last_d : a), null) };
        await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) }); return true; }
      if (!/rpc\/data_freshness/.test(u)) return false;
      const resp = await r.fetch(); const rows = await resp.json();
      rows.forEach(x => { if (x.src === 'usual' && U) x.ver = U.last + '/' + (U.n + bump); });
      await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) }); return true; } });
    await waitRows(page); await page.waitForFunction(() => Object.values(window.__ssRows).filter(r => r.wusual != null).length > 250, null, { timeout: 120000 });
    const cnt = () => ({ usual: S.sb.filter(x => /rpc\/wholeday_usual\b/.test(x.u)).length, fresh: S.sb.filter(x => /data_freshness/.test(x.u)).length });
    const step = async () => { const f0 = cnt().fresh; await page.evaluate(() => { window.__fakeOff += 600000; });
      const tW = Date.now(); while (Date.now() - tW < 75000 && cnt().fresh === f0) await sleep(1000); await sleep(6000); return cnt(); };
    const c0 = cnt(); const c1 = await step(); const h1 = await healthOpen(page), ur1 = h1.rows.find(x => x.k === 'usual');
    ok('the same version in the date/count form (' + (U && U.last + '/' + U.n) + '): the usual day read once at open and not again', c0.usual === 1 && c1.fresh > c0.fresh && c1.usual === c0.usual, { c0, c1 });
    ok('and its row is green (the copy on screen is the stored one)', ur1 && ur1.l === 'green', ur1);
    bump = 1; const c2 = await step();
    ok('the count moved (a name added by the catch-up): read again once', c2.usual === c1.usual + 1, { c1, c2 });
    const c3 = await step();
    ok('not again for the same stored version', c3.usual === c2.usual, { c2, c3 });
    const h = await healthOpen(page), ur = h.rows.find(x => x.k === 'usual');
    ok('its row is amber: the copy on screen is still behind (the test keeps the stored count ahead)', ur && ur.l === 'amber', ur);
    ok('page errors 0', S.errs.length === 0, S.errs);
    await br.close();
  }
  else if (SC === 'retryload') {
    let block = true;
    const { br, page, S } = await setup({ sb: async (r, u) => { if (block && /market_universe_full/.test(u)) { await r.fulfill({ status: 500, body: 'test' }); return true; } return false; } });
    await waitRows(page); await page.waitForFunction(() => { const e = document.querySelector('[data-ss-src="shares"]'); return !!document.querySelector('[data-testid="ss-health"]'); }, null, { timeout: 60000 });
    await page.waitForTimeout(8000);
    const h0 = await health(page), r0 = h0.rows.find(x => x.k === 'shares'); const mc0 = await page.evaluate(() => Object.values(window.__ssRows).filter(r => r.mcap != null).length);
    ok('failed share counts: row red, says it is tried again', r0 && r0.l === 'red' && /could not be loaded here/.test(r0.t) && /tried again at each check/.test(r0.t), r0);
    ok('market cap blank', mc0 === 0, mc0);
    block = false; const f0 = S.sb.filter(x => /data_freshness/.test(x.u)).length;
    await page.evaluate(() => { window.__fakeOff += 600000; });
    const tW = Date.now(); while (Date.now() - tW < 75000 && S.sb.filter(x => /data_freshness/.test(x.u)).length === f0) await sleep(1000);
    await page.waitForFunction(() => Object.values(window.__ssRows).filter(r => r.mcap != null).length > 270, null, { timeout: 60000 }).catch(() => {});
    const h1 = await healthOpen(page), r1 = h1.rows.find(x => x.k === 'shares'); const mc1 = await page.evaluate(() => Object.values(window.__ssRows).filter(r => r.mcap != null).length);
    ok('at the next check it is read again: row green, market cap filled', r1 && r1.l === 'green' && mc1 > 270, { r1, mc1 });
    ok('page errors 0', S.errs.length === 0, S.errs);
    await br.close();
  }
  else if (SC === 'barsmissing') {
    const { br, page, S } = await setup({ alp: async (r, p0) => { if (!/timeframe=1Day/.test(p0)) return false;
      const resp = await r.fetch(); const j = await resp.json();
      Object.keys(j.bars || {}).forEach(k => { j.bars[k] = j.bars[k].filter(b => !b.t.startsWith('2026-12-01')); });
      await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(j) }); return true; } });
    await waitRows(page); await page.waitForTimeout(15000);
    const n1 = S.alp.filter(x => /timeframe=1Day/.test(x.p)).length; const h = await health(page), rb = h.rows.find(x => x.k === 'bars');
    console.log(JSON.stringify({ n1, rb }));
    // the second read is 7 requests when the first read's copy is already on the device (from the 5th-last stored session on), else 14
    ok('missing last session: read again once at once (bars requests 14, then 7 from the device copy or 14 in full)', n1 === 21 || n1 === 28, n1);
    ok('row amber: still missing after reading again', rb && rb.l === 'amber' && /Tue 1 Dec/.test(rb.t) && /still missing after reading again/.test(rb.t), rb);
    ok('page errors 0', S.errs.length === 0, S.errs);
    await br.close();
  }
  else if (SC === 'states') {
    // the Live line by market state, with a fake clock (the prices are the real ones of now): a Saturday is closed (grey); 4:00:40 am on a
    // trading day with only older trades is pre-market "no trade yet" (grey); 4:15 am with still nothing newer is red
    const D0 = new Date(), ymd = d => d.toISOString().slice(0, 10);
    const sat = new Date(D0); sat.setUTCDate(sat.getUTCDate() + ((6 - sat.getUTCDay() + 7) % 7 || 7));
    const nextWd = new Date(D0); do { nextWd.setUTCDate(nextWd.getUTCDate() + 1); } while ([0, 6].includes(nextWd.getUTCDay()));
    const et = (d, hm) => { const probe = Date.parse(ymd(d) + 'T' + hm + ':00Z'); const off = new Date(probe).toLocaleString('en-US', { timeZone: 'America/New_York', hour12: false, hour: '2-digit' });
      return probe + ((+hm.slice(0, 2) - (+off % 24) + 24) % 24) * 3600000; };   // that ET wall-clock time as epoch ms
    for (const [label, at, lvl, re] of [['Saturday noon: closed', et(sat, '12:00'), 'closed', /Market closed/], ['4:00:40 am: pre-market, no trade yet', et(nextWd, '04:00') + 40000, 'wait', /Pre-market open · no trade yet since 4 am ET/],
      ['4:15 am, still nothing: red', et(nextWd, '04:15'), 'red', /No trade since 4 am ET among the \d+ names/]]) {
      const { br, page, S } = await setup({ off: at - Date.now() });
      await waitRows(page); await page.waitForTimeout(6000); const ll = await liveLine(page);
      ok(label, ll && ll.l === lvl && re.test(ll.t), ll);
      ok(label + ': page errors 0', S.errs.length === 0, S.errs);
      await br.close();
    }
  }
  else if (SC === 'appfile') {
    // the app file failing to load: once (the page tries again 1.5 s later and starts), and every time (a plain message, no blank page)
    for (const [label, failN] of [['once', 1], ['always', 99]]) {
      let n = 0; const br = await chromium.launch({ args: ['--no-sandbox', '--disable-gpu'] }); const page = await (await br.newContext()).newPage(); const errs = [];
      page.on('pageerror', e => errs.push(String(e)));
      if (!LIVE) await serveDist(page);
      await page.route(URL + 'assets/**', async r => { if (n++ < failN) return r.fulfill({ status: 503, body: 'test' }); return LIVE ? r.continue() : r.fallback(); });
      await page.goto(URL, { waitUntil: 'load' }); await page.waitForTimeout(6000);
      const t = await page.evaluate(() => document.getElementById('root').innerText.slice(0, 200));
      if (failN === 1) ok('app file failed once: tried again and started (' + n + ' requests)', n === 2 && /BT|ENTER|ALPHA/i.test(t), t.slice(0, 80));
      else ok('app file always failing: a message, not a blank page (' + n + ' requests)', n === 2 && /The app could not be loaded/.test(t), t);
      await br.close();
    }
  }
  console.log(JSON.stringify({ sc: SC, fails: out.fails, checks: out.checks.length }));
  require('fs').writeFileSync('forced_' + SC + (LIVE ? '_live' : '') + '.json', JSON.stringify(out));
  process.exit(out.fails ? 1 : 0);
})().catch(e => { console.error('ERR', e.stack || e.message); process.exit(2); });

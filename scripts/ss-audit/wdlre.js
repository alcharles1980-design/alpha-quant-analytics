// v756: the whole day so far kept on the device. Fake clock at Tue 1 Dec 2026 18:00 ET (after hours), Tue's stored whole-day rows hidden so
// the page works it out from the tape. Open 1 (empty profile, T), open 2 (same profile, T + 3 min: restored), open 3 (new profile, T + 3 min:
// from scratch). Open 2 must equal open 3 on every name, with far fewer requests.
const { chromium, URL, serveDist } = require('./lib');
const fs = require('fs'), os = require('os'), path = require('path');
// node wdlre.js [YYYY-MM-DD]: a finished session (default 2026-12-01); the fake clock is that day 23:00 UTC (6 pm EST / 7 pm EDT)
const D = process.argv[2] || '2026-12-01', T = Date.parse(D + 'T23:00:00Z');
async function open(prof, target, tag) {
  const ctx = await chromium.launchPersistentContext(prof, { args: ['--no-sandbox', '--disable-gpu'], viewport: { width: 1280, height: 900 } });
  const page = ctx.pages()[0] || await ctx.newPage(); const errs = [], kinds = {};
  page.on('pageerror', e => errs.push(String(e)));
  await serveDist(page);
  await page.route('https://haeqzegdlwryvaecanrn.supabase.co/**', async r => { const q = r.request(), u = q.url();
    if (/rpc\/wholeday_recent2/.test(u)) { const resp = await r.fetch(); const rows = await resp.json();
      rows.forEach(x => { const keep = (x.d || []).map(d => d !== D); Object.keys(x).forEach(k => { if (Array.isArray(x[k])) x[k] = x[k].filter((_, i) => keep[i]); }); });
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) }); }
    if (['GET', 'HEAD', 'OPTIONS'].includes(q.method()) || /rpc\/(get_app_client_keys|wholeday_usual|data_freshness|gamma_read|chop_read|beta_read)\b/.test(u)) return r.continue(); return r.abort(); });
  await page.route('https://alpaca-proxy.alcharles1980.workers.dev/**', r => { const q = r.request(), p0 = q.headers()['x-alpaca-path'] || '';
    if (q.method() !== 'OPTIONS') { const k = /timeframe=1Min/.test(p0) ? '1Min' : (/\/trades\?/.test(p0) ? 'tape' : (/timeframe=1Day/.test(p0) ? '1Day' : 'other')); kinds[k] = (kinds[k] || 0) + 1; }
    return r.continue(); });
  await page.addInitScript(off => { const RD = Date; class FD extends RD { constructor(...a) { if (!a.length) super(RD.now() + off); else super(...a); } static now() { return RD.now() + off; } }
    window.Date = FD; try { localStorage.setItem('ss_list', '5'); sessionStorage.setItem('aq_auth', '1'); } catch (e) {} }, target - Date.now());
  await page.goto(URL + '#stockselection', { waitUntil: 'load' });
  await page.waitForFunction(d => window.__ssWdl && window.__ssWdl.d === d && window.__ssWdl.names > 300, D, { timeout: 600000 });
  const r = await page.evaluate(() => ({ w: window.__ssWdl, rest: window.__ssWdlRestored || null }));
  await page.waitForTimeout(500);
  await ctx.close();
  const res = {}; Object.keys(r.w.rows).forEach(t => { const x = r.w.rows[t]; res[t] = x.err ? 'err' : [x.top, x.bot, x.topSrc, x.botSrc, x.topAt, x.botAt].join('|'); });
  return { tag, errs, kinds, req: r.w.req, names: r.w.names, fails: r.w.fails, at: new Date(r.w.at).toISOString(), rest: r.rest, res };
}
(async () => {
  const p1 = fs.mkdtempSync(path.join(os.tmpdir(), 'wdl1-')), p3 = fs.mkdtempSync(path.join(os.tmpdir(), 'wdl3-'));
  const o1 = await open(p1, T, '1 empty'); console.log(JSON.stringify({ tag: o1.tag, errs: o1.errs, kinds: o1.kinds, req: o1.req, names: o1.names, fails: o1.fails, at: o1.at }));
  const o2 = await open(p1, T + 180000, '2 restored'); console.log(JSON.stringify({ tag: o2.tag, errs: o2.errs, kinds: o2.kinds, req: o2.req, names: o2.names, fails: o2.fails, at: o2.at, rest: o2.rest }));
  const o3 = await open(p3, T + 180000, '3 from scratch'); console.log(JSON.stringify({ tag: o3.tag, errs: o3.errs, kinds: o3.kinds, req: o3.req, names: o3.names, fails: o3.fails, at: o3.at }));
  let diff = 0, ex = []; Object.keys(o3.res).forEach(t => { if (o2.res[t] !== o3.res[t]) { diff++; if (ex.length < 5) ex.push([t, o2.res[t], o3.res[t]]); } });
  let diff13 = 0; Object.keys(o3.res).forEach(t => { if (o1.res[t] !== o3.res[t]) diff13++; });
  console.log(JSON.stringify({ compared: Object.keys(o3.res).length, restored_vs_scratch_diff: diff, ex, control_open1_vs_open3_diff: diff13 }));
  fs.rmSync(p1, { recursive: true, force: true }); fs.rmSync(p3, { recursive: true, force: true });
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

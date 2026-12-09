// v756: the daily bars kept on the device. Three opens with one browser profile: 1 = empty (all fetched), 2 = from the copy (topped up),
// 3 = after tampering AAPL's stored prices on the overlap (a split seen by the copy): AAPL fetched again in full. History must equal open 1.
const { chromium, URL, serveDist } = require('./lib');
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'ssprof-'));
const hashH = H => { const o = {}; Object.keys(H).filter(k => k !== '__meta').sort().forEach(k => o[k] = H[k]); return crypto.createHash('sha256').update(JSON.stringify(o)).digest('hex').slice(0, 16); };
async function open(tag, before) {
  const ctx = await chromium.launchPersistentContext(prof, { args: ['--no-sandbox', '--disable-gpu'], viewport: { width: 1280, height: 900 } });
  const page = ctx.pages()[0] || await ctx.newPage(); const errs = [], bars = [], bytes = { n: 0 };
  page.on('pageerror', e => errs.push(String(e)));
  await serveDist(page);
  await page.route('https://haeqzegdlwryvaecanrn.supabase.co/**', r => { const q = r.request();
    if (['GET', 'HEAD', 'OPTIONS'].includes(q.method()) || /rpc\/(get_app_client_keys|wholeday_recent2?|wholeday_usual|data_freshness|gamma_read|chop_read|beta_read)\b/.test(q.url())) return r.continue(); return r.abort(); });
  await page.route('https://alpaca-proxy.alcharles1980.workers.dev/**', async r => { const q = r.request(); const p0 = q.headers()['x-alpaca-path'] || '';
    if (q.method() === 'OPTIONS' || !/timeframe=1Day/.test(p0)) return r.continue();
    const resp = await r.fetch(); const body = await resp.body(); bars.push(p0.replace(/symbols=[^&]+/, 'symbols=…').slice(0, 120)); bytes.n += body.length;
    return r.fulfill({ status: resp.status(), headers: resp.headers(), body }); });
  await page.addInitScript(() => { try { localStorage.setItem('ss_list', '5'); sessionStorage.setItem('aq_auth', '1'); } catch (e) {} });
  await page.goto(URL + '#stockselection', { waitUntil: 'load' });
  if (before) await before(page);
  const t0 = Date.now();
  await page.waitForFunction(() => window.__ssHist && window.__ssHist.__meta && Object.keys(window.__ssHist).length > 300, null, { timeout: 300000 });
  const s = (Date.now() - t0) / 1000;
  const r = await page.evaluate(() => ({ meta: window.__ssHist.__meta, H: window.__ssHist }));
  await page.waitForTimeout(1500);   // the save to IndexedDB
  const sz = await page.evaluate(() => new Promise(res => { const rq = indexedDB.open('aqa_ss', 1); rq.onsuccess = () => { const g = rq.result.transaction('kv').objectStore('kv').get('ss_bars');
    g.onsuccess = () => res(g.result ? { names: Object.keys(g.result.bars).length, start: g.result.start, bytes: JSON.stringify(g.result).length } : null); }; rq.onerror = () => res('err'); }));
  await ctx.close();
  return { tag, s, errs, nBarsReq: bars.length, barKB: Math.round(bytes.n / 1024), cache: r.meta.cache, lastD: r.meta.lastD, nBars: r.meta.bars, hash: hashH(r.H), aapl: r.H.AAPL && r.H.AAPL.c.slice(-3), idb: sz, sample: bars.slice(0, 2) };
}
(async () => {
  const o1 = await open('1 empty');
  console.log(JSON.stringify(o1));
  const o2 = await open('2 from the copy');
  console.log(JSON.stringify(o2));
  // tamper: AAPL's last 5 stored closes x2 (what a copy from before a 2:1 split would look like against Alpaca's re-adjusted prices)
  const o3 = await open('3 AAPL tampered', async page => {
    await page.evaluate(() => new Promise(res => { const rq = indexedDB.open('aqa_ss', 1); rq.onsuccess = () => { const db = rq.result, tx = db.transaction('kv', 'readwrite'), st = tx.objectStore('kv'), g = st.get('ss_bars');
      g.onsuccess = () => { const v = g.result; const a = v.bars.AAPL; for (let i = a.length - 5; i < a.length; i++) { a[i][4] = a[i][4] * 2; a[i][2] = a[i][2] * 2; } st.put(v, 'ss_bars'); }; tx.oncomplete = () => res(true); }; }));
    await page.reload({ waitUntil: 'load' });
  });
  console.log(JSON.stringify(o3));
  console.log(JSON.stringify({ same12: o1.hash === o2.hash, same13: o1.hash === o3.hash }));
  fs.rmSync(prof, { recursive: true, force: true });
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

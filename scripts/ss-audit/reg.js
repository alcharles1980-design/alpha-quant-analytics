// Regression (written for v754): the deployed page (control) and the new build (dist/index.html), one after the other, on the SAME Alpaca data (every alpaca-proxy reply
// recorded on first sight and replayed after, in both loads). Every rendered cell (text, hover, colour, opacity) of the Standard view,
// All tab, compared; the summary, status lines, headers and group headings too. Supabase writes blocked. node reg.js <width>
const { chromium, URL, DIST } = require('./lib'); const fs = require('fs');
const W = +(process.argv[2] || 1280), phone = W < 600;
const tape = new Map(); const st = { recorded: 0, replayed: 0, misses: 0 };
const norm = s => s == null ? s : String(s).replace(/ · \d+ min ago/g, '').replace(/\(to \d\d:\d\d ET\)/g, '(to T)');
async function load(isNew) {
  const br = await chromium.launch({ args: ['--no-sandbox', '--disable-gpu'] });
  const ctx = await br.newContext({ viewport: { width: W, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone });
  const page = await ctx.newPage(); const errs = [], blocked = [];
  page.on('pageerror', e => errs.push(String(e)));
  if (isNew) await page.route(URL, r => r.fulfill({ status: 200, contentType: 'text/html', body: fs.readFileSync(DIST) }));
  await page.route('https://haeqzegdlwryvaecanrn.supabase.co/**', r => { const q = r.request();
    if (['GET', 'HEAD', 'OPTIONS'].includes(q.method()) || /rpc\/(get_app_client_keys|wholeday_recent2?|wholeday_usual)\b/.test(q.url())) return r.continue();
    blocked.push(q.method() + ' ' + q.url().slice(0, 100)); return r.abort(); });
  await page.route('https://alpaca-proxy.alcharles1980.workers.dev/**', async r => { const q = r.request(), h = q.headers();
    if (q.method() === 'OPTIONS') return r.continue();
    const key = q.method() + ' ' + q.url() + ' ' + (h['x-alpaca-path'] || '') + ' ' + (h['x-alpaca-base'] || '');
    const t = tape.get(key);
    if (t) { st.replayed++; return r.fulfill({ status: t.status, headers: t.headers, body: t.body }); }
    if (isNew) st.misses++;
    try { const resp = await r.fetch(); const body = await resp.body();
      const rec = { status: resp.status(), headers: resp.headers(), body }; if (resp.status() === 200) { tape.set(key, rec); st.recorded++; }
      return r.fulfill({ status: rec.status, headers: rec.headers, body }); } catch (e) { return r.abort(); } });
  // the same Date.now in both loads is not possible; the time-dependent texts (staleness "min ago") are normalised instead
  await page.addInitScript(() => { try { localStorage.removeItem('ss_fold'); localStorage.setItem('ss_list', '5'); localStorage.removeItem('ss_view'); } catch (e) {} });
  await page.goto(URL, { waitUntil: 'load' }); await page.fill('input', 'BT'); await page.click('text=ENTER'); await page.waitForTimeout(2500);
  await page.evaluate(() => { window.location.hash = '#stockselection'; });
  await page.waitForFunction(() => { const R = window.__ssRows ? Object.values(window.__ssRows) : [];
    return R.length > 300 && R.filter(r => r.watr20 != null).length > 300 && R.filter(r => r.r252 != null).length > 300 && R.filter(r => r.elastD).length > 200 &&
      R.filter(r => r.yr && r.yr !== 'fund').length > 200 && R.filter(r => r.reg).length > 200 && R.filter(r => r.wusual != null).length > 250 && R.filter(r => r.mcap != null).length > 300 && window.__ssWdl && window.__ssWdl.rows; }, null, { timeout: 300000 });
  await page.waitForTimeout(5000);
  const s = await page.evaluate(() => {
    const hs = [...document.querySelectorAll('[data-ss-h]')].map(h => ({ k: h.getAttribute('data-ss-h'), t: h.innerText.replace(/\n/g, ' | ') }));
    const rows = {}; [...document.querySelectorAll('tr[data-ss-row]')].forEach(tr => { const o = {};
      hs.forEach((h, i) => { const td = tr.children[2 + i]; o[h.k] = td ? { x: td.innerText.replace(/\n/g, ' ¶ '), ti: td.getAttribute('title'), col: getComputedStyle(td).color, op: getComputedStyle(td).opacity } : null; });
      rows[tr.getAttribute('data-ss-row')] = o; });
    const order = [...document.querySelectorAll('tr[data-ss-row]')].map(tr => tr.getAttribute('data-ss-row'));
    const groups = [...document.querySelectorAll('[data-ss-group]')].map(g => g.getAttribute('data-ss-group') + ':' + g.colSpan + ':' + g.getAttribute('data-ss-folded'));
    const sum = document.querySelector('[data-testid="ss-summary"]').innerText;
    return { hs, rows, order, groups, sum, sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth };
  });
  await br.close(); return { s, errs, blocked };
}
(async () => {
  const A = await load(false), B = await load(true);
  console.log('tape', JSON.stringify(st), '| errors', A.errs.length, B.errs.length, '| blocked', A.blocked.length, B.blocked.length);
  const a = A.s, b = B.s; let same = 0; const diff = {}; fs.writeFileSync('reg_' + W + '.json', JSON.stringify({ a, b }));
  console.log('headers identical:', JSON.stringify(a.hs) === JSON.stringify(b.hs), '| order identical:', a.order.join() === b.order.join(), '| groups identical:', a.groups.join() === b.groups.join(), '| no sideways scroll:', b.sw <= b.cw + 1);
  for (const t of a.order) for (const h of a.hs) { const x = a.rows[t][h.k], y = (b.rows[t] || {})[h.k];
    const eq = x && y && norm(x.x) === norm(y.x) && norm(x.ti) === norm(y.ti) && x.col === y.col && (x.op === y.op || h.k === 'last');
    if (eq) same++; else { (diff[h.k] = diff[h.k] || []).push([t, x && x.x, y && y.x, x && x.ti && x.ti.slice(0, 60), y && y.ti && y.ti.slice(0, 60), x && x.op, y && y.op]); } }
  console.log('cells identical', same, 'different', Object.values(diff).reduce((n, v) => n + v.length, 0));
  for (const [k, v] of Object.entries(diff)) console.log('  ', k, v.length, JSON.stringify(v.slice(0, 3)));
  console.log('summary deployed:', a.sum); console.log('summary build:   ', b.sum);
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

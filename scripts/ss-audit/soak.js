// Audit (v754): Stock Selection left open for a while (a phone tab left on the page). Every minute: JS heap after a forced GC, DOM
// nodes, requests in that minute by kind, page errors, the whole-day-so-far run time, how many Last values moved, the status lines.
// Flags: heap or DOM growing, requests per minute growing (a leaked interval), the whole day so far or Last stuck, any page error.
// node soak.js [minutes=20] [dist]
const { chromium, URL, DIST } = require('./lib'); const fs = require('fs');
const MIN = +(process.argv[2] || 20), USE_DIST = process.argv[3] === 'dist';
const KIND = [['snap', /\/v2\/stocks\/snapshots/], ['trade', /trades\/latest/], ['quote', /quotes\/latest/], ['bars1m', /timeframe=1Min/], ['tape', /\/trades\?start=/],
  ['bars1d', /timeframe=1Day/], ['cal', /\/v2\/calendar/], ['sb', /supabase\.co/]];
(async () => {
  const br = await chromium.launch({ args: ['--no-sandbox', '--disable-gpu', '--js-flags=--expose-gc', '--enable-precise-memory-info'] });
  const ctx = await br.newContext({ viewport: { width: 1280, height: 900 } }); const page = await ctx.newPage();
  const errs = [], req = [];
  page.on('pageerror', e => errs.push({ t: Date.now(), e: String(e).slice(0, 200) }));
  page.on('request', q => { const s = q.url() + ' ' + (q.headers()['x-alpaca-path'] || ''); if (q.method() === 'OPTIONS') return;
    const k = (KIND.find(([, re]) => re.test(s)) || ['other'])[0]; req.push({ t: Date.now(), k }); });
  if (USE_DIST) await page.route(URL, r => r.fulfill({ status: 200, contentType: 'text/html', body: fs.readFileSync(DIST) }));
  await page.route('https://haeqzegdlwryvaecanrn.supabase.co/**', r => { const q = r.request();
    if (['GET', 'HEAD', 'OPTIONS'].includes(q.method()) || /rpc\/(get_app_client_keys|wholeday_recent2?|wholeday_usual)\b/.test(q.url())) return r.continue(); return r.abort(); });
  await page.addInitScript(() => { try { localStorage.setItem('ss_list', '5'); } catch (e) {} });
  await page.goto(URL, { waitUntil: 'load' }); await page.fill('input', 'BT'); await page.click('text=ENTER'); await page.waitForTimeout(2500);
  await page.evaluate(() => { window.location.hash = '#stockselection'; });
  await page.waitForFunction(() => { const R = window.__ssRows ? Object.values(window.__ssRows) : []; return R.length > 300 && R.filter(r => r.watr20 != null).length > 300 &&
    R.filter(r => r.yr && r.yr !== 'fund').length > 200 && R.filter(r => r.elastD).length > 200 && window.__ssWdl; }, null, { timeout: 300000 });
  const snap = () => page.evaluate(() => { if (window.gc) { window.gc(); window.gc(); }
    const R = window.__ssRows || {}, last = {}; Object.keys(R).forEach(k => { last[k] = R[k].last; });
    const st = [...document.querySelectorAll('[data-testid="ss-summary"] ~ div')].filter(d => d.style && d.style.fontSize === '9px').map(d => d.innerText.slice(0, 160)).filter(s => !/^Lists: snapshot/.test(s));
    return { heap: performance.memory ? performance.memory.usedJSHeapSize : null, dom: document.getElementsByTagName('*').length, wdlAt: window.__ssWdl && window.__ssWdl.at, last, st,
      rows: document.querySelectorAll('tr[data-ss-row]').length }; });
  const S = [], t0 = Date.now(); let prev = await snap();
  for (let m = 1; m <= MIN; m++) {
    await page.waitForTimeout(t0 + m * 60000 - Date.now());
    const s = await snap(), a = t0 + (m - 1) * 60000, b = t0 + m * 60000, cnt = {};
    req.filter(x => x.t >= a && x.t < b).forEach(x => { cnt[x.k] = (cnt[x.k] || 0) + 1; });
    const moved = Object.keys(s.last).filter(k => s.last[k] !== prev.last[k]).length;
    const row = { m, heapMB: s.heap && +(s.heap / 1048576).toFixed(1), dom: s.dom, rows: s.rows, wdlAt: s.wdlAt ? new Date(s.wdlAt).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour12: false }) : null,
      moved, req: cnt, errs: errs.length, st: s.st };
    S.push(row); console.log(JSON.stringify(row)); prev = s;
  }
  const h = S.map(x => x.heapMB).filter(x => x != null), d = S.map(x => x.dom), tot = S.map(x => Object.values(x.req).reduce((p, q) => p + q, 0));
  const half = Math.floor(S.length / 2), avg = a => a.reduce((p, q) => p + q, 0) / Math.max(1, a.length);
  const res = { minutes: S.length, heapFirst: h[1], heapLast: h[h.length - 1], heapMax: Math.max(...h), domFirst: d[1], domLast: d[d.length - 1],
    reqPerMinFirstHalf: +avg(tot.slice(1, half)).toFixed(1), reqPerMinSecondHalf: +avg(tot.slice(half)).toFixed(1), wdlRuns: new Set(S.map(x => x.wdlAt)).size,
    minutesWithLastMoving: S.filter(x => x.moved > 0).length, pageErrors: errs.length, statusLinesSeen: [...new Set(S.flatMap(x => x.st))] };
  console.log('SUMMARY ' + JSON.stringify(res));
  fs.writeFileSync('soak' + (USE_DIST ? '_dist' : '') + '.json', JSON.stringify({ S, res, errs }));
  await br.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

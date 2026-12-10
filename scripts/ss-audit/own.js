// v757: the page's own lists, Other and Shortlist, on the build served at the live origin (real Alpaca and Supabase reads), with
// stock_selector_names played by an in-memory table in this script (GET / POST / DELETE, the database's answers for a refusal and a
// duplicate), so nothing is written to the real table. Every other Supabase write is blocked.
//   node own.js [width]          (default 1280; 390 = a phone)
// Checks: the empty tab; adding with every kind of refusal (not a ticker, on the lists, unknown to Alpaca, over the counter, inverse, bond fund (v773),
// a duplicate in the box, a database refusal) and two good names; the rows worked out like list names (daily bars, live price, market
// cap, 20-day $ volume, the regime label where the research lab has one, the notes where a stored source has nothing yet); only the
// new names' daily bars read and the band rows kept on screen meanwhile; the whole day so far of a name added during the session read
// from 4 am; the Shortlist with a list name, an Other name and a name off both; remove, Undo; a reload (the names come back from the
// table); the table failing (this device's copy shown, with a status line); no sideways scroll; page errors 0.
const { chromium, URL, serveDist } = require('./lib');
const W = +(process.argv[2] || 1280), phone = W < 600;
const SB = 'https://haeqzegdlwryvaecanrn.supabase.co';
const store = [];            // the table: {list, ticker, name, added_at}
let failGet = false;         // the table read answers 500
const log = { posts: [], deletes: [], blocked: [], bars: [], min1: [] };
const fails = []; const ok = (c, m) => { if (!c) fails.push(m); console.log((c ? 'ok   ' : 'FAIL ') + m); };

async function open(ctx) {
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await serveDist(page);
  await page.route(SB + '/rest/v1/stock_selector_names**', async r => { const q = r.request(), u = new (require('url').URL)(q.url()), m = q.method();
    if (m === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    const hdr = { 'content-type': 'application/json', 'access-control-allow-origin': '*' };
    if (m === 'GET') { if (failGet) return r.fulfill({ status: 500, headers: hdr, body: JSON.stringify({ message: 'stub: refused' }) });
      return r.fulfill({ status: 200, headers: hdr, body: JSON.stringify(store.slice().sort((a, b) => a.added_at < b.added_at ? -1 : 1)) }); }
    if (m === 'POST') { const b = JSON.parse(q.postData() || '{}'); log.posts.push(b.list + ':' + b.ticker);
      if (b.ticker === 'QUBT') return r.fulfill({ status: 400, headers: hdr, body: JSON.stringify({ code: '23514', message: 'Not added: QUBT is refused by the database (test).' }) });
      if (store.some(x => x.list === b.list && x.ticker === b.ticker)) return r.fulfill({ status: 409, headers: hdr, body: JSON.stringify({ code: '23505', message: 'duplicate key value violates unique constraint "stock_selector_names_pkey"' }) });
      const row = { list: b.list, ticker: b.ticker, name: b.name || null, added_at: b.added_at || new Date().toISOString() }; store.push(row);
      return r.fulfill({ status: 201, headers: hdr, body: JSON.stringify([row]) }); }
    if (m === 'DELETE') { const L = (u.searchParams.get('list') || '').replace(/^eq\./, ''), T = (u.searchParams.get('ticker') || '').replace(/^eq\./, '');
      log.deletes.push(L + ':' + T); const gone = []; for (let i = store.length - 1; i >= 0; i--) if (store[i].list === L && store[i].ticker === T) gone.push(...store.splice(i, 1));
      return r.fulfill({ status: 200, headers: hdr, body: JSON.stringify(gone) }); }
    return r.abort(); });
  await page.route(SB + '/**', r => { const q = r.request();
    if (/stock_selector_names/.test(q.url())) return r.fallback();
    if (['GET', 'HEAD', 'OPTIONS'].includes(q.method()) || /rpc\/(get_app_client_keys|wholeday_recent2?|wholeday_usual|data_freshness|gamma_read|chop_read|beta_read)\b/.test(q.url())) return r.continue();
    log.blocked.push(q.method() + ' ' + q.url().slice(0, 100)); return r.abort(); });
  page.on('request', q => { if (!/alpaca-proxy/.test(q.url())) return; const p0 = q.headers()['x-alpaca-path'] || '';
    if (/timeframe=1Day/.test(p0)) log.bars.push(decodeURIComponent(p0)); if (/timeframe=1Min/.test(p0)) log.min1.push(decodeURIComponent(p0)); });
  await page.goto(URL, { waitUntil: 'load' }); await page.waitForTimeout(1200);
  if (await page.locator('text=ENTER').count()) { await page.fill('input', 'BT'); await page.click('text=ENTER'); await page.waitForTimeout(2500); }
  await page.evaluate(() => { window.location.hash = '#stockselection'; });
  await page.waitForFunction(() => { const R = window.__ssRows ? Object.values(window.__ssRows) : []; return R.length > 270 && R.filter(r => r.watr20 != null).length > 270 && window.__ssLiveAt; }, null, { timeout: 240000 });
  return { page, errs };
}
const rowsWithHist = page => page.evaluate(() => Object.values(window.__ssRows || {}).filter(r => r.adv20 != null).length);
const tab = async (page, o) => { await page.click('[data-testid="ss-list-' + o + '"]'); await page.waitForTimeout(400); };
const add = async (page, txt) => { await page.evaluate(() => { window.__ssOwnLast = null; }); await page.fill('[data-testid="ss-own-add"]', txt); await page.click('[data-testid="ss-own-add-btn"]');
  await page.waitForFunction(() => !!window.__ssOwnLast, null, { timeout: 120000 }); await page.waitForTimeout(300);
  return page.evaluate(() => [...document.querySelectorAll('[data-testid="ss-own-msg"] [data-ss-ok]')].map(d => ({ ok: d.getAttribute('data-ss-ok') === '1', t: d.innerText }))); };
const tableTk = page => page.evaluate(() => [...document.querySelectorAll('tr[data-ss-row]')].map(tr => tr.getAttribute('data-ss-row')));

(async () => {
  const dir = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'own757-'));
  const ctx = await chromium.launchPersistentContext(dir, { args: ['--no-sandbox', '--disable-gpu'], viewport: { width: W, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone });
  let { page, errs } = await open(ctx);
  await page.evaluate(() => { try { localStorage.removeItem('ss_names'); } catch (e) {} });
  // 1. the empty Other tab
  await tab(page, 6);
  const t0 = await page.evaluate(() => ({ pill: document.querySelector('[data-testid="ss-list-6"]').innerText, panel: !!document.querySelector('[data-testid="ss-own"]'),
    empty: document.body.innerText.includes('No names yet: add tickers above.'), sum: document.querySelector('[data-testid="ss-summary"]').innerText }));
  ok(t0.pill === 'Other' && t0.panel && t0.empty && /^Other shortlisted stocks/.test(t0.sum), 'empty Other tab: pill "' + t0.pill + '", panel, empty note, summary "' + t0.sum.slice(0, 40) + '"');
  // 2. add, with every refusal
  const bars0 = log.bars.length, min0 = log.min1.length, h0 = await rowsWithHist(page);
  let watch = true, minSeen = 1e9; (async () => { while (watch) { const n = await rowsWithHist(page).catch(() => 1e9); minSeen = Math.min(minSeen, n); await page.waitForTimeout(250); } })();
  const res = await add(page, 'afrm, rgti; NVDA ZZZZZQ TCEHY SOXS TLT BRK-B brk.b @@ QUBT afrm');
  const txt = res.map(x => (x.ok ? '+ ' : '- ') + x.t);
  console.log('  ' + txt.join('\n  '));
  const has = (re, good) => res.some(x => x.ok === good && re.test(x.t));
  ok(has(/^Added AFRM/, true) && has(/^Added RGTI/, true), 'AFRM and RGTI added');
  ok(has(/NVDA is on the lists already \(the \$10bn\+ band\)/, false), 'NVDA refused: on the lists');
  ok(has(/ZZZZZQ: Alpaca does not know this ticker/, false), 'ZZZZZQ refused: unknown to Alpaca');
  ok(has(/TCEHY trades over the counter/, false), 'TCEHY refused: over the counter');
  ok(has(/SOXS is an inverse fund/, false), 'SOXS refused: inverse fund');
  ok(has(/TLT is a bond fund, and bond funds are left out/, false), 'TLT refused: bond fund (v773)');
  ok(has(/BRK\.B is on the lists already/, false) && res.filter(x => /^BRK/.test(x.t)).length === 1, 'BRK-B and brk.b: one line, BRK.B on the lists');
  ok(has(/“@@” is not a ticker/, false), '@@ refused: not a ticker');
  ok(has(/^Not added: QUBT is refused by the database \(test\)\.$/, false), 'QUBT: the database\'s own reason shown');
  ok(res.length === 10, 'one line per distinct ticker (10): ' + res.length);
  ok(JSON.stringify(log.posts) === JSON.stringify(['other:AFRM', 'other:RGTI', 'other:QUBT']), 'only the names that passed every check were sent: ' + log.posts.join(' '));
  // 3. the rows, worked out like list names
  await page.waitForFunction(() => { const R = window.__ssRows || {}; return ['AFRM', 'RGTI'].every(t => R[t] && R[t].adv20 != null && R[t].last != null && R[t].mcap != null &&
    !/Loading/.test(R[t].yaMiss || '') && !/Loading/.test(R[t].tpMiss || '') && !/Loading/.test(R[t].elastMiss || '')); }, null, { timeout: 180000 });
  await page.waitForTimeout(2500); watch = false;
  const R = await page.evaluate(() => { const g = t => { const r = window.__ssRows[t]; return r && { last: r.last, adv20: r.adv20, mcap: r.mcap, r252: r.r252, mv200: r.mv200, reg: r.reg, regMiss: r.regMiss, wdMiss: r.wdMiss,
      watr20: r.watr20, band: r.toplist, type: r.typeL, name: r.name, yr: r.yr, trr: r.trr, ya: r.yaMiss, tp: r.tpMiss, el: r.elastMiss, eld: r.elastD, eln: (r.elastNote || '').slice(0, 90), extra: r.extra }; };
    return { AFRM: g('AFRM'), RGTI: g('RGTI'), added: (window.__ssHist.__meta || {}).added, hist: ['AFRM', 'RGTI'].map(t => (window.__ssHist[t] || { d: [] }).d.length),
      tk: [...document.querySelectorAll('tr[data-ss-row]')].map(tr => tr.getAttribute('data-ss-row')), pill: document.querySelector('[data-testid="ss-list-6"]').innerText,
      chips: [...document.querySelectorAll('[data-ss-chip]')].map(c => c.getAttribute('data-ss-chip')) }; });
  console.log('  AFRM', JSON.stringify(R.AFRM)); console.log('  RGTI', JSON.stringify(R.RGTI));
  ok(R.pill === 'Other (2)' && JSON.stringify(R.chips) === '["AFRM","RGTI"]', 'pill "' + R.pill + '", chips ' + R.chips.join(','));
  ok(R.tk.length === 2 && R.tk.every(t => ['AFRM', 'RGTI'].includes(t)), 'table rows ' + R.tk.join(','));
  ok(R.hist[0] > 200 && R.hist[1] > 200, 'daily history read for both (' + R.hist.join(', ') + ' sessions)');
  ok(JSON.stringify((R.added || []).slice().sort()) === '["AFRM","RGTI"]', 'the daily-bars load read only the names added: ' + JSON.stringify(R.added));
  const newBars = log.bars.slice(bars0);
  ok(newBars.length > 0 && newBars.every(p0 => /symbols=([A-Z.,]+)/.test(p0) && p0.match(/symbols=([A-Z.,]+)/)[1].split(',').every(t => t === 'AFRM' || t === 'RGTI')), 'daily-bar requests after the add: ' + newBars.length + ', only AFRM / RGTI');
  ok(minSeen >= h0, 'the band rows stayed on screen while the new names loaded (rows with history: at least ' + minSeen + ' of ' + h0 + ')');
  for (const t of ['AFRM', 'RGTI']) { const x = R[t];
    ok(x && x.extra && x.last > 0 && x.adv20 > 0 && x.mcap > 0 && x.r252 != null && x.mv200 != null && x.band === 'Other' && x.type === 'Stock', t + ': last, 20-day $ volume, market cap, 12-month return, 200-day average, band Other, type Stock');
    ok(x && x.watr20 == null && /a name just added is filled in within about an hour/.test(x.wdMiss || ''), t + ': no whole-day ranges yet, and its note says when they come');
    // no SEC row yet: the last report comes from Yahoo's past date when Yahoo has one, else the note says the table has no row yet
    ok(x && ((x.eld && /Yahoo/.test(x.eln)) || /Not in the earnings table yet/.test(x.el || '')), t + ': no SEC row yet: ' + (x.eld ? 'last report ' + x.eld + ' from Yahoo' : 'the note says so')); }
  ok(R.AFRM.reg === 'compression', 'AFRM: the research lab\'s label (compression)');
  ok(R.RGTI.reg == null && /labels the names on its own ADV lists \(\$250m and up\)/.test(R.RGTI.regMiss || ''), 'RGTI: no label, and the note says why');
  // 4. the whole day so far: a name added during the session is read from 4 am (pre-market) or the window start
  const sess = await page.evaluate(() => window.__ssWdl && window.__ssWdl.d);
  const nowEt = await page.evaluate(() => new Date().toLocaleString('en-US', { timeZone: 'America/New_York', hour12: false }));
  const minAfter = log.min1.slice(min0).filter(p0 => /AFRM|RGTI/.test(p0));
  console.log('  1-minute bar requests with the new names: ' + minAfter.length + (minAfter[0] ? ' e.g. ' + minAfter[0].slice(0, 160) : '') + ' | session ' + sess + ' | now ' + nowEt);
  // in the session or, before 4 am, the latest session (its stored rows win for list names; the new names have none, so the page works
  // them out from the tape): either way a name added is read from the start of the window, on its own
  await page.waitForFunction(() => window.__ssWdl && window.__ssWdl.rows && window.__ssWdl.rows.AFRM && window.__ssWdl.rows.RGTI, null, { timeout: 120000 }).catch(() => {});
  const wl = await page.evaluate(() => ({ a: window.__ssWdl && window.__ssWdl.rows.AFRM, r: window.__ssWdl && window.__ssWdl.rows.RGTI, d: window.__ssWdl && window.__ssWdl.d }));
  // counted after the wait (the page starts on the new names a little after they are added); the window starts at 4 am ET (08 / 09 UTC)
  // or, since v766, for a session's night at 9 pm ET the evening before (01 / 02 UTC)
  const minAll = log.min1.slice(min0).filter(p0 => /AFRM|RGTI/.test(p0));
  const fromStart = minAll.filter(p0 => /start=\d{4}-\d\d-\d\dT(08|09|01|02):00:00Z/.test(p0));
  ok(fromStart.length > 0 && fromStart.every(p0 => p0.match(/symbols=([A-Z.,]+)/)[1].split(',').every(t => t === 'AFRM' || t === 'RGTI')), 'whole day so far: the new names read from the window start (4 am ET, or 9 pm ET the evening before) of ' + wl.d + ', on their own (' + fromStart.length + ' requests)');
  ok(wl.a && !wl.a.err && wl.r && !wl.r.err && wl.a.top > 0 && wl.a.bot > 0, 'whole day so far worked out for AFRM and RGTI (AFRM ' + (wl.a && wl.a.bot) + ' to ' + (wl.a && wl.a.top) + ')');
  // 5. the Shortlist: a list name, an Other name and a name off both
  await tab(page, 7);
  const bars1 = log.bars.length;
  const res2 = await add(page, 'NVDA, RGTI, BBW');
  ok(res2.filter(x => x.ok).length === 3, 'Shortlist: NVDA, RGTI, BBW added (' + res2.map(x => x.t).join(' | ') + ')');
  await page.waitForFunction(() => { const R = window.__ssRows || {}; return R.BBW && R.BBW.adv20 != null && R.BBW.typeL && R.BBW.mcap != null && !/Loading/.test(R.BBW.yaMiss || '') && !/Loading/.test(R.BBW.tpMiss || ''); }, null, { timeout: 180000 });
  await page.waitForTimeout(1500);
  const S = await page.evaluate(() => ({ tk: [...document.querySelectorAll('tr[data-ss-row]')].map(tr => tr.getAttribute('data-ss-row')),
    chips: [...document.querySelectorAll('[data-ss-chip]')].map(c => c.innerText.replace(/\n/g, ' ').replace(/×/, '').trim()), pill: document.querySelector('[data-testid="ss-list-7"]').innerText,
    bbw: (({ toplist, typeL, yaMiss, tpMiss, reg, regMiss }) => ({ toplist, typeL, yaMiss, tpMiss, reg, regMiss }))(window.__ssRows.BBW), nvdaBand: window.__ssRows.NVDA.toplist, added: (window.__ssHist.__meta || {}).added }));
  console.log('  chips: ' + S.chips.join(' | ') + ' · BBW ' + JSON.stringify(S.bbw));
  ok(S.pill === '★ Shortlist (3)' && S.tk.length === 3 && ['NVDA', 'RGTI', 'BBW'].every(t => S.tk.includes(t)), 'Shortlist tab: pill "' + S.pill + '", rows ' + S.tk.join(','));
  ok(S.chips.some(c => /^NVDA \$10bn\+$/.test(c)) && S.chips.some(c => /^RGTI Other$/.test(c)) && S.chips.some(c => /^BBW not on a list$/.test(c)), 'chips tagged with where each name is');
  ok(S.bbw.toplist === 'Not on a list' && S.bbw.typeL === 'Stock' && /a name just added is read within about an hour/.test(S.bbw.yaMiss || '') && /a name just added within about an hour/.test(S.bbw.tpMiss || ''), 'BBW: band "Not on a list", type Stock (from the market table), analyst notes say when they come');
  ok(JSON.stringify(S.added) === '["BBW"]' && log.bars.slice(bars1).every(p0 => p0.match(/symbols=([A-Z.,]+)/)[1] === 'BBW'), 'only BBW\'s daily bars read (NVDA and RGTI were loaded)');
  // 6. remove from Other, Undo, remove for good
  await tab(page, 6);
  await page.click('[data-ss-chip-x="RGTI"]'); await page.waitForSelector('[data-testid="ss-own-undo"]');
  const r1 = await page.evaluate(() => ({ pill: document.querySelector('[data-testid="ss-list-6"]').innerText, tk: [...document.querySelectorAll('tr[data-ss-row]')].map(tr => tr.getAttribute('data-ss-row')) }));
  ok(r1.pill === 'Other (1)' && JSON.stringify(r1.tk) === '["AFRM"]' && log.deletes.slice(-1)[0] === 'other:RGTI', 'RGTI removed from Other (it stays on the Shortlist): ' + r1.pill);
  const addedAt = store.length;
  await page.click('[data-testid="ss-own-undo"]'); await page.waitForTimeout(800);
  const r2 = await page.evaluate(() => ({ pill: document.querySelector('[data-testid="ss-list-6"]').innerText, msg: document.querySelector('[data-testid="ss-own-msg"]').innerText,
    chips: [...document.querySelectorAll('[data-ss-chip]')].map(c => c.getAttribute('data-ss-chip')) }));
  ok(r2.pill === 'Other (2)' && /Put RGTI back/.test(r2.msg) && JSON.stringify(r2.chips) === '["AFRM","RGTI"]', 'Undo put RGTI back in its place: ' + r2.chips.join(','));
  ok(store.filter(x => x.list === 'other').map(x => x.ticker).join() === 'AFRM,RGTI' || store.some(x => x.list === 'other' && x.ticker === 'RGTI'), 'the table has RGTI again (' + addedAt + ' rows)');
  const bars2 = log.bars.length;
  await page.click('[data-ss-chip-x="AFRM"]'); await page.waitForSelector('[data-testid="ss-own-undo"]'); await page.waitForTimeout(2500);
  const r3 = await page.evaluate(() => ({ inRows: !!(window.__ssRows || {}).AFRM, histHas: !!(window.__ssHist || {}).AFRM, pill: document.querySelector('[data-testid="ss-list-6"]').innerText }));
  ok(!r3.inRows && !r3.histHas && r3.pill === 'Other (1)' && log.bars.length === bars2, 'AFRM removed for good: no longer worked out, and no daily bars read for it (' + (log.bars.length - bars2) + ' requests)');
  // 7. phone / laptop layout
  const lay = await page.evaluate(() => { const x = document.querySelector('[data-ss-chip-x]'); const b = x && x.getBoundingClientRect();
    return { sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, xw: b && b.width, xh: b && b.height }; });
  ok(lay.sw <= lay.cw + 1, 'no sideways scroll (' + lay.sw + ' / ' + lay.cw + ')');
  ok(lay.xw >= 22 && lay.xh >= 22, 'the remove target is at least 22 px (' + lay.xw + ' × ' + lay.xh + ')');
  await page.screenshot({ path: 'own_' + W + '.png', fullPage: false });
  const errs1 = errs.length; await page.close();
  // 8. a new open: the names come back from the table; then the table failing: this device's copy, and a status line
  ({ page, errs } = await open(ctx)); await tab(page, 6);
  await page.waitForFunction(() => document.querySelectorAll('[data-ss-chip]').length > 0, null, { timeout: 30000 }).catch(() => {});
  const o2 = await page.evaluate(() => ({ chips: [...document.querySelectorAll('[data-ss-chip]')].map(c => c.getAttribute('data-ss-chip')), pill7: document.querySelector('[data-testid="ss-list-7"]').innerText }));
  ok(JSON.stringify(o2.chips) === '["RGTI"]' && o2.pill7 === '★ Shortlist (3)', 'reopened: Other ' + o2.chips.join(',') + ', ' + o2.pill7);
  const errs2 = errs.length; await page.close();
  failGet = true; ({ page, errs } = await open(ctx)); await tab(page, 7);
  await page.waitForFunction(() => /Other and Shortlist names could not be loaded/.test(document.body.innerText), null, { timeout: 30000 }).catch(() => {});
  const o3 = await page.evaluate(() => ({ chips: [...document.querySelectorAll('[data-ss-chip]')].map(c => c.getAttribute('data-ss-chip')), st: document.body.innerText.match(/Other and Shortlist names could not be loaded[^\n]*/), foot: document.body.innerText.match(/Shortlist: \d+ names?[^\n.]*/) }));
  ok(o3.chips.length === 3 && o3.st && /this device’s last copy is shown/.test(o3.st[0]) && o3.foot && /last copy/.test(o3.foot[0]), 'table failing: this device\'s copy (' + o3.chips.join(',') + '), status line and footer say so');
  ok(errs1 + errs2 + errs.length === 0, 'page errors ' + (errs1 + errs2 + errs.length));
  ok(log.blocked.length === 0, 'other Supabase writes blocked: ' + log.blocked.length + (log.blocked.length ? ' ' + log.blocked.slice(0, 3).join(' | ') : ''));
  await ctx.close();
  console.log(fails.length ? '\nFAILS ' + fails.length + '\n  ' + fails.join('\n  ') : '\nall ' + 'checks passed');
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error('ERR', e.message); process.exit(1); });

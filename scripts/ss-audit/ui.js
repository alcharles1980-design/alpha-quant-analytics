// Audit (v754) of Stock Selection's controls, at laptop size: tabs, sorting on every column (three clicks each), fold groups and their
// memory, the column chooser (remove, move, rename, add, undo), saved views (save as new, reload, rename, save, delete; writes to
// stock_selector_views only, every test row removed at the end), the filter, Refresh, the definitions box, hidden tab / visible again,
// the 30 s live pull, no Back button. node ui.js [dist]   (dist = serve dist/index.html at the live origin)
const { chromium, URL, DIST, serveDist } = require('./lib'); const fs = require('fs');
const USE_DIST = process.argv[2] === 'dist', ONLY = process.env.ONLY || '';
const fails = []; let checks = 0; const ok = (c, m) => { checks++; if (!c) { fails.push(m); console.log('FAIL', m); } else if (process.env.V) console.log('ok  ', m); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const br = await chromium.launch({ args: ['--no-sandbox', '--disable-gpu'] });
  const ctx = await br.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage(); const errs = [], blocked = [], viewWrites = [], req = [];
  page.on('pageerror', e => errs.push(String(e)));
  page.on('request', q => req.push({ u: q.url(), m: q.method(), p: q.headers()['x-alpaca-path'] || '', t: Date.now() }));
  if (USE_DIST) await serveDist(page);
  await page.route('https://haeqzegdlwryvaecanrn.supabase.co/**', r => { const q = r.request();
    if (['GET', 'HEAD', 'OPTIONS'].includes(q.method()) || /rpc\/(get_app_client_keys|wholeday_recent2?|wholeday_usual|data_freshness|gamma_read|chop_read|beta_read)\b/.test(q.url())) return r.continue();
    if (/\/rest\/v1\/stock_selector_views/.test(q.url())) { viewWrites.push(q.method() + ' ' + q.url().slice(0, 140)); return r.continue(); }
    blocked.push(q.method() + ' ' + q.url().slice(0, 100)); return r.abort(); });
  await page.addInitScript(() => { try { if (!sessionStorage.getItem('audit_init')) { sessionStorage.setItem('audit_init', '1');
    ['ss_fold', 'ss_view', 'ss_views', 'ss_views_pend', 'ss_views_gone'].forEach(k => localStorage.removeItem(k)); localStorage.setItem('ss_list', '5'); } } catch (e) {} });
  const open = async () => {
    await page.goto(URL, { waitUntil: 'load' });
    if (await page.$('input')) { const pw = await page.$('text=ENTER'); if (pw) { await page.fill('input', 'BT'); await page.click('text=ENTER'); await page.waitForTimeout(2500); } }
    await page.evaluate(() => { window.location.hash = '#stockselection'; });
    await page.waitForFunction(() => { const R = window.__ssRows ? Object.values(window.__ssRows) : [];
      return R.length > 270 && R.filter(r => r.watr20 != null).length > 270 && R.filter(r => r.r252 != null).length > 270 && R.filter(r => r.elastD).length > 200 &&
        R.filter(r => r.yr).length > 200 && R.filter(r => r.reg).length > 200 && R.filter(r => r.wusual != null).length > 250 && R.filter(r => r.mcap != null).length > 270; }, null, { timeout: 300000 });
    await page.waitForTimeout(1500); };
  await open();
  const reopen = async () => { await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(1500);
    if (await page.$('text=ENTER')) { await page.fill('input', 'BT'); await page.click('text=ENTER'); await page.waitForTimeout(2500); }
    await page.evaluate(() => { window.location.hash = '#stockselection'; });
    await page.waitForFunction(() => window.__ssRows && Object.keys(window.__ssRows).length > 270 && document.querySelector('[data-ss-h]'), null, { timeout: 180000 }); };
  const rowsOrder = () => page.evaluate(() => [...document.querySelectorAll('tr[data-ss-row]')].map(tr => tr.getAttribute('data-ss-row')));
  const hdrKeys = () => page.evaluate(() => [...document.querySelectorAll('[data-ss-h]')].map(h => h.getAttribute('data-ss-h')));
  const R = () => page.evaluate(() => { const o = {}; Object.values(window.__ssRows).forEach(r => { o[r.ticker] = r; }); return JSON.parse(JSON.stringify(o, (k, v) => (k.endsWith('Note') || k === 'regRow' || k.endsWith('Ck')) ? undefined : v)); });
  // ---------- A. tabs ----------
  if (!ONLY || ONLY.includes('A')) {
    const rows = await R(); const want = { 1: 0, 2: 0, 3: 0, 4: 0 }; Object.values(rows).forEach(r => want[r.toplistO]++);
    for (const o of [1, 2, 3, 4, 5]) {
      await page.click(`[data-testid="ss-list-${o}"]`); await page.waitForTimeout(700);
      const ord = await rowsOrder(); const lab = await page.innerText(`[data-testid="ss-list-${o}"]`); const sum = await page.innerText('[data-testid="ss-summary"]');
      const n = o === 5 ? Object.keys(rows).length : want[o];
      ok(ord.length === n, `tab ${o}: ${ord.length} rows, want ${n}`);
      ok(o === 5 || ord.every(t => rows[t].toplistO === o), `tab ${o}: every row in its band`);
      ok(lab.includes('(' + n + ')'), `tab ${o} label ${lab} shows ${n}`);
      ok(sum.includes(n + ' names'), `tab ${o} summary counts ${n}: ${sum.slice(0, 80)}`);
      const adv = ord.map(t => rows[t].adv20l || 0); ok(adv.every((a, i) => i === 0 || adv[i - 1] >= a), `tab ${o}: list order = snapshot ADV descending`);
      ok((await page.evaluate(() => localStorage.getItem('ss_list'))) === String(o), `tab ${o} remembered`);
    }
  }
  // ---------- B. sorting on every column of the view (All tab) ----------
  if (!ONLY || ONLY.includes('B')) {
    await page.click('[data-testid="ss-list-5"]'); await page.waitForTimeout(500);
    const rows = await R(); const base = await rowsOrder(); const keys = await hdrKeys();
    const REG = { compression: 0, normal: 1, elevated: 2, extreme: 3 }, RATE = { 'Strong Buy': 5, 'Buy': 4, 'Moderate Buy': 4, 'Hold': 3, 'Underperform': 2, 'Moderate Sell': 2, 'Sell': 1, 'Strong Sell': 0 };
    const HK = { rg252: 'hi252', rg126: 'hi126', rg63: 'hi63', rg20: 'hi20', rg5: 'hi5', rg3: 'hi3', rgp: 'hip', rgt: 'hi' };
    const sv = (r, k) => { if (k === 'reg') return r.reg in REG ? REG[r.reg] : null; if (k === 'regs') return r.regs === 'up' ? 2 : r.regs === 'steady' ? 1 : r.regs === 'down' ? 0 : null;
      if (k === 'yr' || k === 'trr') return r[k] in RATE ? RATE[r[k]] * 1000 + (+r[k + 'n'] || 0) : null; if (HK[k]) return r[HK[k]] == null ? null : r[HK[k]]; if (/^(ov|ef)(\d+|prev|ls|cs|u|a\d+)$/.test(k)) return r.oeBond || r[k] == null ? null : r[k]; /* v768: bond and cash funds sort last */ const v = r[k]; return v === undefined ? null : v; };
    const rank = {}; base.forEach((t, i) => rank[t] = i);
    const exp = (k, dir) => base.slice().sort((a, b) => { const x = sv(rows[a], k), y = sv(rows[b], k);
      if (x == null && y == null) return rank[a] - rank[b]; if (x == null) return 1; if (y == null) return -1;
      if (typeof x === 'string') { const c = dir === 'asc' ? x.localeCompare(y) : y.localeCompare(x); return c || rank[a] - rank[b]; }
      return (dir === 'asc' ? x - y : y - x) || rank[a] - rank[b]; });
    let nb = 0;
    for (const k of keys.concat(['__stock'])) {
      const first = (k === 'enext' || k === '__stock' || /^ef(\d+|prev|ls|cs|u|a\d+)$/.test(k)) ? 'asc' : 'desc', second = first === 'asc' ? 'desc' : 'asc';
      const sel = k === '__stock' ? 'tr[data-ss-hrow] th:nth-child(2)' : `[data-ss-h="${k}"]`, kk = k === '__stock' ? 'ticker' : k;
      const snap = () => page.evaluate(() => { const o = {}; Object.values(window.__ssRows).forEach(r => { o[r.ticker] = JSON.parse(JSON.stringify(r, (k, v) => (k.endsWith('Note') || k === 'regRow' || k.endsWith('Ck')) ? undefined : v)); });
        return { o, ord: [...document.querySelectorAll('tr[data-ss-row]')].map(tr => tr.getAttribute('data-ss-row')) }; });
      await page.click(sel); await page.waitForTimeout(250); const s1 = await snap(); const o1 = s1.ord; Object.assign(rows, s1.o); const e1 = exp(kk, first);
      await page.click(sel); await page.waitForTimeout(250); const s2 = await snap(); const o2 = s2.ord; Object.assign(rows, s2.o); const e2 = exp(kk, second);
      await page.click(sel); await page.waitForTimeout(250); const o3 = await rowsOrder();
      const b1 = o1.join() === e1.join(), b2 = o2.join() === e2.join(), b3 = o3.join() === base.join();
      if (!(b1 && b2 && b3)) { nb++; const i1 = o1.findIndex((t, i) => t !== e1[i]); console.log('  sort', k, b1, b2, b3, 'first diff at', i1, o1[i1], e1[i1], sv(rows[o1[i1]] || {}, kk), sv(rows[e1[i1]] || {}, kk)); }
      checks++; if (!(b1 && b2 && b3)) fails.push('sort ' + k);
    }
    console.log('sort: columns', keys.length + 1, 'failing', nb);
    // the arrow on a sorted header, then on the fold heading when that group is folded
    await page.click('[data-ss-h="watr5"]'); await page.waitForTimeout(300);
    ok((await page.innerText('[data-ss-h="watr5"]')).includes('▾'), 'sorted header shows ▾');
    await page.click('[data-ss-group="wd"]'); await page.waitForTimeout(500);
    ok((await page.innerText('[data-ss-group="wd"]')).includes('▾'), 'folded group heading shows the sort arrow when the sorted column is folded away');
    const o = await rowsOrder(); ok(o.join() === exp('watr5', 'desc').join(), 'folded-away sort keeps the order');
    await page.click('[data-ss-group="wd"]'); await page.waitForTimeout(400); await page.click('[data-ss-h="watr5"]'); await page.click('[data-ss-h="watr5"]'); await page.waitForTimeout(300);
  }
  // ---------- C. fold groups and their memory ----------
  if (!ONLY || ONLY.includes('C')) {
    const groups = await page.evaluate(() => [...document.querySelectorAll('[data-ss-group]')].map(g => ({ id: g.getAttribute('data-ss-group'), span: g.colSpan, fo: g.getAttribute('data-ss-folded') })));
    ok(groups.length >= 10 && groups.every(g => g.fo === '0'), 'laptop: every group open by default (' + groups.map(g => g.id + g.span).join(' ') + ')');
    for (const g of groups) {
      const before = (await hdrKeys()).length;
      await page.click(`[data-ss-group="${g.id}"]`); await page.waitForTimeout(350);
      const after = (await hdrKeys()).length, st = await page.evaluate(id => { const e = document.querySelector(`[data-ss-group="${id}"]`); return { fo: e.getAttribute('data-ss-folded'), span: e.colSpan, t: e.innerText }; }, g.id);
      ok(st.fo === '1' && st.span === 1 && after === before - (g.span - 1), `fold ${g.id}: folded to 1 column (${before} -> ${after})`);
      ok(/Expand/.test(st.t), `fold ${g.id}: heading says Expand`);
    }
    const lsF = await page.evaluate(() => JSON.parse(localStorage.getItem('ss_fold') || '{}'));
    ok(groups.every(g => lsF[g.id] === true), 'every fold remembered in ss_fold');
    await reopen(); await page.waitForTimeout(1500);
    const g2 = await page.evaluate(() => [...document.querySelectorAll('[data-ss-group]')].map(g => g.getAttribute('data-ss-folded')));
    ok(g2.length && g2.every(x => x === '1'), 'after a reload every group is still folded');
    for (const g of groups) { await page.click(`[data-ss-group="${g.id}"]`); await page.waitForTimeout(250); }
    const g3 = await page.evaluate(() => [...document.querySelectorAll('[data-ss-group]')].map(g => g.getAttribute('data-ss-folded')));
    ok(g3.every(x => x === '0'), 'every group open again');
  }
  // ---------- D. the column chooser ----------
  if (!ONLY || ONLY.includes('D')) {
    await page.click('[data-testid="ss-cols-btn"]'); await page.waitForTimeout(500);
    const k0 = await hdrKeys();
    ok(!(await page.$('text=unsaved changes')), 'no unsaved changes at the start');
    await page.click('[data-testid="ss-rm-adv5"]'); await page.waitForTimeout(400);
    let k1 = await hdrKeys(); ok(!k1.includes('adv5') && k1.length === k0.length - 1, 'remove: Avg daily $ volume (5 days) gone');
    ok(!!(await page.$('text=unsaved changes')), 'remove: unsaved changes shown');
    // move: the second shown column up -> it becomes first (v783: read from the view; Beta return (20 days) since v781, Whole-day ATR20 before)
    const k2 = k1[1]; await (await page.$(`[data-cx-col="${k2}"] span`)).click(); await page.waitForTimeout(400);
    k1 = await hdrKeys(); ok(k1[0] === k2 && k1[1] === 'mcap', 'move up: ' + k2 + ' first, Market cap second (' + k1.slice(0, 3) + ')');
    await page.fill('[data-testid="ss-hdr-watr20"]', 'My ATR'); await page.waitForTimeout(400);
    ok((await page.innerText('[data-ss-h="watr20"]')).startsWith('My ATR'), 'rename: the header reads My ATR');
    await page.fill('[data-testid="ss-hdr-watr20"]', ''); await page.waitForTimeout(400);
    ok((await page.innerText('[data-ss-h="watr20"]')).startsWith('Whole-day ATR20'), 'rename cleared: the default header is back');
    await page.click('[data-testid="ss-add-since"]'); await page.waitForTimeout(400);
    k1 = await hdrKeys(); ok(k1[k1.length - 1] === 'since', 'add: Change since close at the end');
    // remove the sorted column: the sort is dropped
    await page.click('[data-ss-h="since"]'); await page.waitForTimeout(300); await page.click('[data-testid="ss-rm-since"]'); await page.waitForTimeout(400);
    const o = await rowsOrder(), rows = await R(); const adv = o.map(t => rows[t].adv20l || 0);
    ok(adv.every((a, i) => i === 0 || adv[i - 1] >= a), 'removing the sorted column puts the list back in its order');
    await page.click('text=Undo changes'); await page.waitForTimeout(500);
    ok((await hdrKeys()).join() === k0.join(), 'Undo changes: the Standard view is back');
    ok(!(await page.$('text=unsaved changes')), 'Undo changes: no unsaved changes');
  }
  // ---------- E. saved views ----------
  if (!ONLY || ONLY.includes('E')) {
    if (!(await page.$('[data-testid="ss-chooser"]'))) { await page.click('[data-testid="ss-cols-btn"]'); await page.waitForTimeout(400); }
    await page.click('[data-testid="ss-rm-rvol"]'); await page.fill('[data-testid="ss-hdr-watr20"]', 'Audit ATR'); await page.click('[data-ss-h="watr5"]'); await page.waitForTimeout(400);
    await page.click('[data-testid="ss-saveas"]'); await page.fill('[data-testid="ss-name"]', 'Audit test view'); await page.click('[data-testid="ss-name-ok"]'); await page.waitForTimeout(1500);
    const msg = await page.innerText('[data-testid="ss-view-msg"]').catch(() => ''); ok(/Saved “Audit test view”/.test(msg) && !/device/.test(msg), 'save as new: ' + msg);
    const sel = await page.evaluate(() => { const s = document.querySelector('[data-testid="ss-view-pick"]'); return s.options[s.selectedIndex].text; });
    ok(sel === 'Audit test view', 'the new view is selected');
    ok(!(await page.$('text=unsaved changes')), 'after saving: no unsaved changes');
    await reopen(); await page.waitForTimeout(2500);
    const sel2 = await page.evaluate(() => { const s = document.querySelector('[data-testid="ss-view-pick"]'); return s.options[s.selectedIndex].text; });
    ok(sel2 === 'Audit test view', 'after a reload the view comes back selected (' + sel2 + ')');
    const k2 = await hdrKeys(); ok(!k2.includes('rvol'), 'its columns came back (no Relative $ volume)');
    ok((await page.innerText('[data-ss-h="watr20"]')).startsWith('Audit ATR'), 'its renamed header came back');
    ok((await page.innerText('[data-ss-h="watr5"]')).includes('▾'), 'its sort came back');
    ok(!(await page.$('text=unsaved changes')), 'after a reload: no unsaved changes (saved and loaded copies compare equal)');
    // sort round trip: two clicks back to the saved sort must not leave "unsaved changes"
    await page.click('[data-ss-h="watr5"]'); await page.waitForTimeout(300); await page.click('[data-ss-h="watr5"]'); await page.waitForTimeout(300); await page.click('[data-ss-h="watr5"]'); await page.waitForTimeout(300);
    ok((await page.innerText('[data-ss-h="watr5"]')).includes('▾'), 'three clicks bring the sort back to descending');
    ok(!(await page.$('text=unsaved changes')), 'sort back where it was saved: no unsaved changes');
    // rename
    await page.click('[data-testid="ss-rename"]'); await page.fill('[data-testid="ss-name"]', 'Audit test view 2'); await page.click('[data-testid="ss-name-ok"]'); await page.waitForTimeout(1500);
    const sel3 = await page.evaluate(() => { const s = document.querySelector('[data-testid="ss-view-pick"]'); return s.options[s.selectedIndex].text; });
    ok(sel3 === 'Audit test view 2', 'rename: ' + sel3);
    // edit and save
    if (!(await page.$('[data-testid="ss-chooser"]'))) { await page.click('[data-testid="ss-cols-btn"]'); await page.waitForTimeout(400); }
    await page.click('[data-testid="ss-rm-adv3"]'); await page.waitForTimeout(300); await page.click('[data-testid="ss-save"]'); await page.waitForTimeout(1500);
    ok(!(await page.$('text=unsaved changes')), 'save: no unsaved changes after saving');
    // switch to Standard and back
    await page.selectOption('[data-testid="ss-view-pick"]', 'std'); await page.waitForTimeout(500);
    ok((await hdrKeys()).includes('adv3'), 'Standard view picked: Avg daily $ volume (3 days) is back');
    const vid = await page.evaluate(() => { const s = document.querySelector('[data-testid="ss-view-pick"]'); return [...s.options].filter(o => o.text === 'Audit test view 2').map(o => o.value)[0]; });
    await page.selectOption('[data-testid="ss-view-pick"]', vid); await page.waitForTimeout(500);
    ok(!(await hdrKeys()).includes('adv3'), 'the saved view picked again: its columns');
    // delete
    await page.click('[data-testid="ss-del"]'); await page.click('[data-testid="ss-del-yes"]'); await page.waitForTimeout(1500);
    const opts = await page.evaluate(() => [...document.querySelector('[data-testid="ss-view-pick"]').options].map(o => o.text));
    ok(!opts.includes('Audit test view 2') && opts[0].startsWith('Standard'), 'delete: the view is gone, Standard selected');
    console.log('view writes', viewWrites.length, viewWrites.map(x => x.split('?')[0].slice(0, 70)).join(' | '));
  }
  // ---------- F. filter ----------
  if (!ONLY || ONLY.includes('F')) {
    const inp = await page.$('input[placeholder="filter ticker / name"]');
    await inp.fill('nv'); await page.waitForTimeout(400);
    const rows = await R(); let o = await rowsOrder();
    ok(o.length > 0 && o.every(t => t.startsWith('NV') || (rows[t].name || '').toUpperCase().includes('NV')), 'filter nv: ' + o.join(','));
    await inp.fill('zzzz'); await page.waitForTimeout(400);
    ok((await rowsOrder()).length === 0 && !!(await page.$('text=No name on this list matches “zzzz”.')), 'filter zzzz: no rows, message');
    await inp.fill(''); await page.waitForTimeout(400); ok((await rowsOrder()).length === Object.keys(rows).length, 'filter cleared');
  }
  // ---------- G. the explainer (v770: every column, closed by default; scripts/ss-audit/xp.js checks its text word for word) ----------
  if (!ONLY || ONLY.includes('G')) {
    ok(!(await page.$('[data-testid="ss-defs"]')), 'explainer closed by default');
    await page.click('[data-testid="ss-defs-btn"]'); await page.waitForTimeout(400);
    await page.click('[data-testid="ss-xp-all"]'); await page.waitForTimeout(800);
    const all = await page.evaluate(() => [...document.querySelectorAll('[data-ss-def]')].length);
    ok(all > 190, 'explainer, Open all: every column (' + all + ')');
    await page.click('[data-testid="ss-xp-scr"]'); await page.waitForTimeout(500);
    const dk = await page.evaluate(() => [...document.querySelectorAll('[data-ss-def]')].map(e => e.getAttribute('data-ss-def'))), hk = await hdrKeys();
    ok(JSON.stringify([...dk].sort()) === JSON.stringify([...hk].sort()), 'Only this view = the columns on screen (' + dk.length + ')');
    await page.click('[data-testid="ss-xp-scr"]'); await page.waitForTimeout(400);
    const ex = await page.evaluate(() => ['ss-tr-explain', 'ss-wd-explain', 'ss-ch-explain', 'ss-oe-explain', 'ss-earn-explain', 'ss-an-explain', 'ss-ret-explain', 'ss-bt-explain', 'ss-gx-explain', 'ss-iv-explain'].filter(id => document.querySelector(`[data-testid="${id}"]`)));
    ok(ex.length === 10, 'plain-words texts: ' + ex.join(','));
    await page.click('[data-testid="ss-defs-btn"]'); await page.waitForTimeout(300); ok(!(await page.$('[data-ss-def]')), 'explainer closes again');
  }
  // ---------- H. the 30 s pull, hidden tab, visible again, Refresh ----------
  if (!ONLY || ONLY.includes('H')) {
    const cnt = (a, b) => req.filter(x => x.t >= a && x.t < b && /\/v2\/stocks\/snapshots/.test(x.p)).length;
    const t0 = Date.now(); await sleep(65000); const n1 = cnt(t0, Date.now());
    ok(n1 >= 3 * 2 && n1 <= 4 * 3, '65 s visible: ' + n1 + ' snapshot requests (one per 100 names, every 30 s)');   // v783: 292 names = 3 groups (4 when 336)
    await page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
    const t1 = Date.now(); await sleep(65000); const n2 = cnt(t1, Date.now());
    ok(n2 === 0, 'hidden for 65 s: ' + n2 + ' snapshot requests');
    await page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: false, configurable: true }); Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
    const t2 = Date.now(); await sleep(8000); const n3 = cnt(t2, Date.now()); const fst = req.filter(x => x.t >= t2 && /\/v2\/stocks\/snapshots/.test(x.p)).map(x => x.t - t2);
    ok(n3 >= Math.ceil(n1 / 3) && fst.length && fst[0] < 1500, 'visible again: an immediate pull (' + n3 + ' requests, first after ' + fst[0] + ' ms: ' + fst.join(',') + ')');
    const t3 = Date.now(); await page.click('text=↻ Refresh');
    await page.waitForFunction(() => { const R = window.__ssRows ? Object.values(window.__ssRows) : []; return R.length > 270 && R.filter(r => r.watr20 != null).length > 270 && R.filter(r => r.r252 != null).length > 270 && R.filter(r => r.yr).length > 200; }, null, { timeout: 180000 });
    // v764: the earnings loader reads SEC, Yahoo and then the cross-check one after another; on a slow database the cross-check came
    // after the 3 s this waited, so wait (up to 30 s) until every source has been asked for again
    const rq = () => req.filter(x => x.t >= t3);
    const has = re => rq().some(x => re.test(x.u + ' ' + x.p));
    const SRC = { lists: /segmented_lists/, bars: /timeframe=1Day/, wd: /wholeday_recent2/, wdu: /wholeday_usual/, regime: /cached_regime_labels/, yahoo: /yahoo_ratings/, tipranks: /tipranks_cache/, sec: /cached_earnings/, xcheck: /earnings_crosscheck/, mu: /market_universe_full/, cal: /\/v2\/calendar/ };
    for (let w = 0; w < 30 && Object.keys(SRC).some(k => !has(SRC[k])); w++) await sleep(1000);
    const missing = Object.keys(SRC).filter(k => !has(SRC[k])); ok(!missing.length, 'Refresh reads every source again' + (missing.length ? ' (not re-read: ' + missing.join(', ') + ')' : ''));
  }
  // ---------- I. Back ----------
  if (!ONLY || ONLY.includes('I')) {
    // v789: the Back button was removed (Albert: not needed)
    ok((await page.$$('text=‹ Back')).length === 0, 'no Back button (removed in v789)');
  }
  console.log(JSON.stringify({ checks, fails: fails.length, errs: errs.slice(0, 3), blocked: blocked.length, viewWrites: viewWrites.length }));
  await br.close();
})().catch(e => { console.error('ERR', e.message); console.log(JSON.stringify({ checks, fails: fails.length })); process.exit(1); });

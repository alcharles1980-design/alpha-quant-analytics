// v772: the Chop % group on the page (Albert's chop-percent skill). Loads Stock Selection (All tab), keeps the rpc chop_read reply the page
// used, reads every row's Chop % cells (text, rank attribute, hover, colour, greying) in one evaluate, and checks each against this script's
// own work from the reply's r.aqa_cpct and meta.bars.min1 (written from the column definitions, not from the page): the 20 / 10 / 5 / 3-day
// averages (the mean of the window's sessions with a figure; greyed and unranked when fewer than the window), Previous day and Last session,
// the current session (so far / complete / latest), Relative chop % (last ÷ 20 days, gold from 1.50x), the ranks among all the names on the
// page (most chop % first; bond and cash funds left out; the current session only against names at the same minute), red for the top tenth
// and blue for the bottom, the 8 Standard columns between Usual efficiency and Beta return (20 days), the date lines, the fold heading, the
// plain-words box, the footer, the sorts (most first; bond funds and blanks last), no sideways scroll.
//   node cpppage.js [dist] [out.json]     W=390 for a phone (folded: Chop % (20 days)). CPREPLY=file serves chop_read from a file (a reply with
//   aqa_cpct before the first published run). CONTROL=flip ranks lowest-first (the rank / colour check must fail).
const { chromium, URL, serveDist, APP } = require('./lib'); const fs = require('fs');
const USE_DIST = process.argv[2] === 'dist', OUT = process.argv[3] || '/tmp/cpppage.json', W = +(process.env.W || 1280), PHONE = W < 600;
const fails = []; let checks = 0; const ok = (c, m) => { checks++; if (!c) { fails.push(m); console.log('FAIL', m); } else if (process.env.V) console.log('ok  ', m); };
const STD = ['cpp20', 'cpp10', 'cpp5', 'cpp3', 'cppprev', 'cppls', 'cppcs', 'rcpp'], RKK = STD.slice(0, 7);
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = d => { const x = new Date(d + 'T12:00:00Z'); return DOW[x.getUTCDay()] + ' ' + x.getUTCDate() + ' ' + MON[x.getUTCMonth()]; };
const BOND = /(^|[^a-z])(i?bonds?|treasur(y|ies)|t-?bills?|munis?|municipal|tax-exempt|fixed income|floating rate|mortgage-backed|mbs|tips|inflation-protected|short maturity|ultra-short|(short|low|limited|intermediate|extended) duration|money market|clo|senior loan|bank loan|high yield)([^a-z]|$)/i, FUND = { ETF: 1, ETV: 1, ETN: 1, ETS: 1 };   // v773: the page's SS_BOND
const money = (x, o) => { const dp = o < 1 ? 4 : 2; return '$' + Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp }); };   // to the cent (4 decimals under $1), by the open
// this script's mapping: each column's value, date, whether it is short (fewer figures than sessions), the current session's minutes
function expect(q) {
  const E = {}, v = q.v, n = v.length;
  for (const w of [20, 10, 5, 3]) { const a = v.slice(n - w).filter(x => x != null); E['cpp' + w] = a.length ? { v: a.reduce((s, x) => s + x, 0) / a.length, short: a.length < w } : { v: null }; }
  E.cppls = { v: q.l ? q.l.pct : null, d: q.l && q.l.d, o: q.l }; E.cppprev = { v: q.p ? q.p.pct : null, d: q.p && q.p.d, o: q.p };
  const c = q.c || {};
  if (c.st === 'no session today') E.cppcs = { v: E.cppls.v, d: q.l.d, k: 390 };
  else if (c.st === 'complete') E.cppcs = { v: c.pct != null ? c.pct : null, d: c.d, k: 390 };
  else if (c.st === 'so far') E.cppcs = { v: c.pct != null ? c.pct : null, d: c.d, k: c.k, prog: true, u: c.u, o: c };
  else E.cppcs = { v: null, d: c.d };
  E.rcpp = { v: E.cppls.v != null && E.cpp20.v > 0 ? E.cppls.v / E.cpp20.v : null, d: q.l && q.l.d };
  return E;
}
(async () => {
  const key = (fs.readFileSync(APP, 'utf8').match(/var SB_KEY='([^']+)'/) || [])[1];
  const nmR = await fetch('https://haeqzegdlwryvaecanrn.supabase.co/rest/v1/stock_selection_names?select=ticker,asset_type,name', { headers: { apikey: key, Authorization: 'Bearer ' + key, Range: '0-999' } });
  const NM = {}; (await nmR.json()).forEach(x => { NM[x.ticker] = x; });
  const br = await chromium.launch({ args: ['--no-sandbox', '--disable-gpu'] });
  const ctx = await br.newContext(PHONE ? { viewport: { width: W, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : { viewport: { width: W, height: 900 } });
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e)));
  if (USE_DIST) await serveDist(page);
  let reply = null, writes = 0;
  await page.route('https://haeqzegdlwryvaecanrn.supabase.co/**', async r => { const q = r.request();
    if (/rpc\/chop_read\b/.test(q.url())) { if (process.env.CPREPLY) { reply = fs.readFileSync(process.env.CPREPLY, 'utf8'); return r.fulfill({ status: 200, contentType: 'application/json', body: reply }); }
      const resp = await r.fetch(); const b = await resp.text(); reply = b; return r.fulfill({ response: resp, body: b }); }
    if (['GET', 'HEAD', 'OPTIONS'].includes(q.method()) || /rpc\/(get_app_client_keys|wholeday_recent2?|wholeday_usual|data_freshness|gamma_read|chop_read|beta_read)\b/.test(q.url())) return r.continue();
    writes++; return r.abort(); });
  await page.addInitScript(() => { try { ['ss_fold', 'ss_view'].forEach(k => localStorage.removeItem(k)); localStorage.setItem('ss_list', '5'); sessionStorage.setItem('aq_auth', '1'); } catch (e) {} });
  await page.goto(URL + '#stockselection', { waitUntil: 'load' });
  await page.waitForFunction(() => { const R = window.__ssRows ? Object.values(window.__ssRows) : []; return R.length > 250 && R.filter(r => r.cpp20 != null).length > 250; }, null, { timeout: 180000 });
  await page.waitForTimeout(2500);
  const cap = await page.evaluate(() => {
    const hk = [...document.querySelectorAll('tr[data-ss-hrow] th')].map(th => th.getAttribute('data-ss-h'));
    const hd = {}; document.querySelectorAll('[data-ss-hd]').forEach(x => { hd[x.getAttribute('data-ss-hd')] = x.textContent; });
    const rows = {}; document.querySelectorAll('tr[data-ss-row]').forEach(tr => { const t = tr.getAttribute('data-ss-row'), cells = {};
      [...tr.children].forEach((td, i) => { const k = hk[i]; if (!k || !/^(cpp|rcpp)/.test(k)) return; const sp = td.querySelector('[data-ss-cpp]');
        cells[k] = { text: td.textContent, rk: sp ? sp.getAttribute('data-ss-cppr') : null, title: td.getAttribute('title') || '', op: getComputedStyle(td).opacity,
          col: sp ? getComputedStyle(sp).color : getComputedStyle(td).color }; });
      rows[t] = { cells }; });
    const band = [...document.querySelectorAll('[data-ss-gh]')].map(x => x.textContent);
    const de = document.documentElement;
    return { hk: hk.filter(Boolean), hd, rows, band, sw: de.scrollWidth, cw: de.clientWidth, names: Object.keys(window.__ssRows),
      foot: (document.body.innerText.match(/Chop %: [^\n]*/) || [''])[0], gold: getComputedStyle(document.body).getPropertyValue('--x') || '',
      todayEt: new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date()) };
  });
  let ex = { cpp: false, defs: '' };
  if (!PHONE) { await page.click('[data-testid="ss-defs-btn"]'); await page.waitForTimeout(300); await page.click('[data-testid="ss-xp-all"]'); await page.waitForTimeout(600);
    ex = await page.evaluate(() => ({ cpp: !!document.querySelector('[data-testid="ss-cpp-explain"]'), defs: (document.querySelector('[data-testid="ss-defs"]') || {}).innerText || '' })); }
  const J = JSON.parse(reply || 'null'); const RR = {}; ((J && J.rows) || []).forEach(a => { RR[a[0]] = a; });
  const S = J && J.meta && J.meta.bars && J.meta.bars.min1 && J.meta.bars.min1.s;
  ok(J && J.rows && J.rows.length > 250 && S && S.length === 20, 'chop_read answered: ' + (J ? J.rows.length + ' rows, run ' + (J.meta && J.meta.made) + ', window ' + (S ? S[0] + ' to ' + S[S.length - 1] : 'none') : 'nothing'));
  const bond = {}, EX = {};
  cap.names.forEach(t => { const a = RR[t], r = a && a[5]; const n = NM[t] || {}; bond[t] = !!((FUND[n.asset_type] && BOND.test(n.name || '') && !/equity/i.test(n.name || '')) || (r && r.usual && r.usual.ovl != null && r.usual.ovl >= 8)); if (r && r.aqa_cpct) EX[t] = expect(r.aqa_cpct); });
  const RK = {};
  for (const k of RKK) { const hi = process.env.CONTROL !== 'flip', cs = k === 'cppcs', grp = {};
    for (const t of cap.names) { const e = EX[t] && EX[t][k]; if (!e || e.v == null || bond[t] || e.short) continue; const g = cs ? String(e.k) : '_'; (grp[g] = grp[g] || []).push([t, +e.v]); }
    for (const g of Object.keys(grp)) { const a = grp[g], n = a.length; for (const [t, v] of a) { let more = 0, less = 0; for (const [, w] of a) { if (w > v) more++; else if (w < v) less++; }
      (RK[t] = RK[t] || {})[k] = { rk: 1 + (hi ? more : less), rc: 1 + (hi ? less : more), n }; } } }
  const shown = cap.hk.filter(k => /^(cpp|rcpp)/.test(k));
  if (PHONE) ok(JSON.stringify(shown) === JSON.stringify(['cpp20']), 'phone: folded to Chop % (20 days) (' + shown.join(',') + ')');
  else { ok(JSON.stringify(shown) === JSON.stringify(STD), 'Standard: the ' + STD.length + ' columns in order (' + shown.join(',') + ')');
    const i0 = cap.hk.indexOf('cpp20'); ok(cap.hk[i0 - 1] === 'efu' && cap.hk[i0 + STD.length] === 'bt20', 'between Usual efficiency and Beta return (20 days) (' + cap.hk[i0 - 1] + ', ' + cap.hk[i0 + STD.length] + ')'); }
  ok(cap.band.some(b => /^Chop % \(8\)/i.test(b)), 'fold heading: ' + cap.band.filter(b => /Chop/i.test(b)).join(' | '));
  if (!PHONE) {
    const common = k => { const c = {}; Object.keys(cap.rows).forEach(t => { const e = EX[t] && EX[t][k]; if (e && e.d) c[e.d] = (c[e.d] || 0) + 1; }); return Object.keys(c).sort((a, b) => c[b] - c[a])[0]; };
    for (const k of ['cppprev', 'cppls', 'cppcs', 'rcpp']) { const d = common(k), cs = k === 'cppcs';
      const want = day(d) + (cs ? (d !== cap.todayEt ? ' · latest session' : (Object.keys(cap.rows).some(t => EX[t] && EX[t][k].d === d && EX[t][k].prog) ? ' · so far' : '')) : '');
      ok((cap.hd[k] || '') === want, 'date line ' + k + ': "' + cap.hd[k] + '" (want "' + want + '")'); }
  }
  // every cell
  let n = 0, coloured = 0, gold = 0; const bad = [], colByClass = {};
  for (const [t, row] of Object.entries(cap.rows)) {
    const a = RR[t], E = EX[t] || {};
    for (const [k, c] of Object.entries(row.cells)) { n++;
      const e = E[k], v = e ? e.v : null;
      if (v == null) { if (c.text.trim() !== '–') bad.push([t, k, 'want –', c.text]); else if (!c.title) bad.push([t, k, 'blank with no reason']); continue; }
      if (k === 'rcpp') { if (c.text !== v.toFixed(2) + 'x') bad.push([t, k, 'text', c.text, v.toFixed(2) + 'x']);
        if (!c.title.includes('= ' + v.toFixed(2) + 'x')) bad.push([t, k, 'hover', c.title.slice(0, 120)]); if (v >= 1.5) gold++; continue; }
      const own = e.d && cap.hd[k] && !cap.hd[k].startsWith(day(e.d)) ? ' ' + day(e.d) : '';
      if (c.text !== (+v).toFixed(1) + '%' + own) bad.push([t, k, 'text', c.text, (+v).toFixed(1) + '%' + own]);
      const old = !!(a[3] || (J.meta && Date.parse(a[2]) < Date.parse(J.meta.made) - 60000)), grey = bond[t] || old || !!e.short;
      if ((c.op === '0.55') !== grey) bad.push([t, k, 'greying ' + c.op, String(grey)]);
      if (e.o && e.o.pct != null && k !== 'cppcs' && !c.title.includes('travelled ' + money(e.o.tr, e.o.o) + ' in 1-minute steps and ended ' + money(e.o.net, e.o.o) + ' from the open of ' + money(e.o.o, e.o.o))) bad.push([t, k, 'hover dollars', c.title.slice(0, 160)]);
      if (k === 'cppcs' && e.prog && e.u != null && !c.title.includes('usual by this time of day: ' + (+e.u).toFixed(1) + '%')) bad.push([t, k, 'hover usual so far', c.title.slice(0, 200)]);
      if (bond[t]) { if (c.rk) bad.push([t, k, 'bond fund ranked', c.rk]); if (!c.title.includes('its day spans only a cent or two: greyed and left out of the page ranks')) bad.push([t, k, 'bond hover']); continue; }
      if (e.short) { if (c.rk) bad.push([t, k, 'short window ranked', c.rk]); continue; }
      const R = RK[t] && RK[t][k]; if (!R) { bad.push([t, k, 'no rank here']); continue; }
      if (c.rk !== R.rk + '/' + R.rc + '/' + R.n) bad.push([t, k, 'rank', c.rk, R.rk + '/' + R.rc + '/' + R.n]);
      const cut = Math.max(1, Math.round(R.n / 10)), cls = old ? 'plain' : (R.rk <= cut ? 'red' : (R.rc <= cut ? 'blue' : 'plain'));
      (colByClass[cls] = colByClass[cls] || {})[c.col] = ((colByClass[cls] || {})[c.col] || 0) + 1; if (cls !== 'plain') coloured++;
      if (!c.title.includes('#' + R.rk + ' of ' + R.n + ' names on the page by chop %')) bad.push([t, k, 'hover rank', c.title.slice(0, 140)]); } }
  ok(bad.length === 0, n + ' cells against this script’s own values and ranks: ' + bad.length + ' mismatches' + (bad.length ? ' e.g. ' + JSON.stringify(bad.slice(0, 4)) : ''));
  const cls = Object.keys(colByClass), oneEach = cls.every(b => Object.keys(colByClass[b]).length === 1), distinct = new Set(cls.map(b => Object.keys(colByClass[b])[0])).size === cls.length;
  ok(PHONE || (oneEach && distinct && cls.includes('red') && cls.includes('blue')), 'colours: red, blue and plain each one colour, all distinct (' + coloured + ' coloured cells) ' + JSON.stringify(colByClass));
  if (!PHONE) { const gc = new Set(Object.entries(cap.rows).filter(([t]) => EX[t] && EX[t].rcpp.v >= 1.5).map(([, r]) => r.cells.rcpp && r.cells.rcpp.col));
    ok(gold > 0 && gc.size === 1, 'Relative chop % gold from 1.50x: ' + gold + ' cells, ' + [...gc].join(',')); }
  if (!PHONE) ok(ex.cpp && /Chop % \(20 days\)/.test(ex.defs), 'plain-words box for Chop % and its definitions in the explainer');
  ok(/^Chop %: Albert’s chop-percent skill, run by this app with the choppiness run /.test(cap.foot), 'footer: ' + cap.foot.slice(0, 200));
  ok(cap.sw <= cap.cw + 1, 'no sideways page scroll (' + cap.sw + ' / ' + cap.cw + ')');
  if (!PHONE) {
    for (const [k, dir] of [['cpp20', 'desc'], ['cppls', 'desc'], ['cppcs', 'desc'], ['rcpp', 'desc']]) {
      await page.click('th[data-ss-h="' + k + '"]'); await page.waitForTimeout(900);
      const ord = await page.evaluate(k => [...document.querySelectorAll('tr[data-ss-row]')].map(tr => { const t = tr.getAttribute('data-ss-row'), R = window.__ssRows[t]; return [t, R ? R[k] : null, R ? !!R.oeBond : false]; }), k);
      const out = x => x[1] == null || (k !== 'rcpp' && x[2]);
      const live = ord.filter(x => !out(x)), firstOut = ord.findIndex(out);
      if (!live.length && k === 'cppcs') { console.log('note: cppcs has no values (the session has not started): its sort is not checked'); await page.click('th[data-ss-h="' + k + '"]'); await page.waitForTimeout(400); await page.click('th[data-ss-h="' + k + '"]'); await page.waitForTimeout(400); continue; }
      const sorted = live.every((x, i) => i === 0 || live[i - 1][1] >= x[1]);
      const lastOk = firstOut < 0 || ord.slice(firstOut).every(out);
      ok(live.length > 250 && sorted && lastOk, k + ' sorts highest first on the first click' + (k !== 'rcpp' ? ', bond funds and blanks last' : ', blanks last') + ' (' + live.slice(0, 3).map(x => x[0] + ' ' + (+x[1]).toFixed(2)).join(', ') + ' …)');
      await page.click('th[data-ss-h="' + k + '"]'); await page.waitForTimeout(400); await page.click('th[data-ss-h="' + k + '"]'); await page.waitForTimeout(400); } }
  ok(writes === 0 && errs.length === 0, 'writes blocked ' + writes + ', page errors ' + errs.length + (errs[0] ? ': ' + errs[0] : ''));
  fs.writeFileSync(OUT, JSON.stringify({ cap, W, RK, bond }));
  console.log(fails.length ? `\n${fails.length} of ${checks} checks FAILED` : `\nall ${checks} checks passed`, '(' + Object.keys(cap.rows).length + ' rows, ' + n + ' cells)');
  await br.close(); process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error('ERR', e.stack); process.exit(2); });

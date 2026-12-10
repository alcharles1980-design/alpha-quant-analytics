// v768: the Overlap and Efficiency groups on the page (in place of v762's Choppiness). Loads Stock Selection (All tab), keeps the rpc
// chop_read reply the page used, reads every row's Overlap / Efficiency cells (text, rank attribute, hover, colour, greying) in one evaluate,
// and checks each against this script's own work from the reply (written from the column definitions, not from the page): the value shown,
// its rank among all the names on the page for the same window (bond and cash funds left out, read here from stock_selection_names; the
// current session only against names with the same half-hours done), red for the choppiest tenth and blue for the cleanest, greying, the
// 16 Standard columns in order between Relative close → high and the Beta return group, the date lines, the fold headings, the plain-words
// box, the footer, the sorts (Overlap most first, Efficiency lowest first; bond funds and blanks last), no sideways scroll.
//   node oepage.js [dist] [out.json]        W=390 for a phone (folded: Overlap (20 days) and Efficiency (20 days)). CPREPLY=file serves chop_read
//   from a file. CONTROL=flip ranks efficiency highest-first (the rank / colour check must fail).
const { chromium, URL, serveDist, APP } = require('./lib'); const fs = require('fs');
const USE_DIST = process.argv[2] === 'dist', OUT = process.argv[3] || '/tmp/oepage.json', W = +(process.env.W || 1280), PHONE = W < 600;
const fails = []; let checks = 0; const ok = (c, m) => { checks++; if (!c) { fails.push(m); console.log('FAIL', m); } else if (process.env.V) console.log('ok  ', m); };
const STD = ['ov20', 'ov10', 'ov5', 'ov3', 'ovprev', 'ovls', 'ovcs', 'ovu', 'ef20', 'ef10', 'ef5', 'ef3', 'efprev', 'efls', 'efcs', 'efu'];
const ALL = STD.concat(['ova20', 'ova10', 'ova5', 'ova3', 'efa20', 'efa10', 'efa5', 'efa3']);
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = d => { const x = new Date(d + 'T12:00:00Z'); return DOW[x.getUTCDay()] + ' ' + x.getUTCDate() + ' ' + MON[x.getUTCMonth()]; };
const BOND = /(^|[^a-z])(i?bonds?|treasur(y|ies)|t-?bills?|munis?|municipal|tax-exempt|fixed income|floating rate|mortgage-backed|mbs|tips|inflation-protected|short maturity|ultra-short|(short|low|limited|intermediate|extended) duration|money market|clo|senior loan|bank loan|high yield)([^a-z]|$)/i, FUND = { ETF: 1, ETV: 1, ETN: 1, ETS: 1 };   // v773: the page's SS_BOND
// this script's mapping: the stored object behind each column, its date, and (current session) the half-hours done
function expect(r) {
  const T = r.today, Y = r.yesterday, P = r.aqa_prev, done = T.status === 'complete', E = {};
  const put = (k, o, d, extra) => { E['ov' + k] = Object.assign({ v: o ? o.ovl : null, d, pct: o ? o.ovl_pct : null }, extra || {}); E['ef' + k] = Object.assign({ v: o ? o.eff : null, d, pct: o ? o.eff_pct : null }, extra || {}); };
  put('ls', done ? T : Y, done ? T.date : Y.date);
  const pv = done ? Y : P; if (pv) put('prev', pv, pv.date);
  if (T.status === 'no session today') put('cs', Y, Y.date, { k: 13 });
  else { const m = /in progress: (\d+)/.exec(T.status || ''); put('cs', (T.chop != null || T.eff != null) ? T : null, T.date, { k: done ? 13 : (m ? +m[1] : null), prog: !done }); }
  for (const w of [20, 10, 5, 3]) { const o = r.last[String(w)]; if (o) { put(String(w), o); put('a' + w, o.across_days); } }
  E.ovu = { v: r.usual ? r.usual.ovl : null }; E.efu = { v: r.usual ? r.usual.eff : null };
  return E;
}
(async () => {
  const key = (fs.readFileSync(APP, 'utf8').match(/var SB_KEY='([^']+)'/) || [])[1];
  // the names' types and names, read here (the bond and cash fund rule)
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
  await page.waitForFunction(() => { const R = window.__ssRows ? Object.values(window.__ssRows) : []; return R.length > 250 && R.filter(r => r.ov20 != null).length > 250; }, null, { timeout: 180000 });
  await page.waitForTimeout(2500);
  const cap = await page.evaluate(() => {
    const hk = [...document.querySelectorAll('tr[data-ss-hrow] th')].map(th => th.getAttribute('data-ss-h'));
    const hd = {}; document.querySelectorAll('[data-ss-hd]').forEach(x => { hd[x.getAttribute('data-ss-hd')] = x.textContent; });
    const rows = {}; document.querySelectorAll('tr[data-ss-row]').forEach(tr => { const t = tr.getAttribute('data-ss-row'), cells = {};
      [...tr.children].forEach((td, i) => { const k = hk[i]; if (!k || !/^(ov|ef)/.test(k)) return; const sp = td.querySelector('[data-ss-oe]');
        cells[k] = { text: td.textContent, v: sp ? sp.getAttribute('data-ss-oe') : null, rk: sp ? sp.getAttribute('data-ss-oer') : null, title: td.getAttribute('title') || '', op: getComputedStyle(td).opacity,
          col: sp ? getComputedStyle(sp).color : null, fw: sp ? getComputedStyle(sp).fontWeight : null }; });
      rows[t] = { cells }; });
    const band = [...document.querySelectorAll('[data-ss-gh]')].map(x => x.textContent);
    const de = document.documentElement;
    return { hk: hk.filter(Boolean), hd, rows, band, sw: de.scrollWidth, cw: de.clientWidth, names: Object.keys(window.__ssRows),
      foot: (document.body.innerText.match(/Overlap and efficiency: [^\n]*/) || [''])[0],
      todayEt: new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date()) };
  });
  await page.click('[data-testid="ss-defs-btn"]'); await page.waitForTimeout(300); await page.click('[data-testid="ss-xp-all"]'); await page.waitForTimeout(600);   // v770: the explainer, every group open
  const ex = await page.evaluate(() => ({ oe: !!document.querySelector('[data-testid="ss-oe-explain"]'), cp: !!document.querySelector('[data-testid="ss-cp-explain"]'),
    defs: (document.querySelector('[data-testid="ss-defs"]') || {}).innerText || '' }));
  const J = JSON.parse(reply || 'null'); const RR = {}; ((J && J.rows) || []).forEach(a => { RR[a[0]] = a; });
  ok(J && J.meta && J.rows && J.rows.length > 250, 'chop_read answered: ' + (J ? J.rows.length + ' rows, run ' + (J.meta && J.meta.made) : 'nothing'));
  // this script's ranks over every name on the page
  const bond = {}, EX = {};
  cap.names.forEach(t => { const a = RR[t], r = a && a[5]; const n = NM[t] || {}; bond[t] = !!((FUND[n.asset_type] && BOND.test(n.name || '') && !/equity/i.test(n.name || '')) || (r && r.usual && r.usual.ovl != null && r.usual.ovl >= 8)); if (r) EX[t] = expect(r); });
  const RK = {};
  for (const k of ALL) { const hi = (k.slice(0, 2) === 'ov') !== (process.env.CONTROL === 'flip'), cs = k === 'ovcs' || k === 'efcs', grp = {};
    for (const t of cap.names) { const e = EX[t] && EX[t][k]; if (!e || e.v == null || bond[t]) continue; const g = cs ? String(e.k) : '_'; (grp[g] = grp[g] || []).push([t, +e.v]); }
    for (const g of Object.keys(grp)) { const a = grp[g], n = a.length; for (const [t, v] of a) { let more = 0, less = 0; for (const [, w] of a) { if (w > v) more++; else if (w < v) less++; }
      (RK[t] = RK[t] || {})[k] = { rk: 1 + (hi ? more : less), rc: 1 + (hi ? less : more), n }; } } }
  const shown = cap.hk.filter(k => /^(ov|ef)/.test(k));
  ok(!cap.hk.some(k => /^cp(?!p)/.test(k)), 'no Choppiness (chop score) column on screen');   // v772: cpp* are Chop %
  if (PHONE) ok(JSON.stringify(shown) === JSON.stringify(['ov20', 'ef20']), 'phone: folded to Overlap (20 days) and Efficiency (20 days) (' + shown.join(',') + ')');
  else { ok(JSON.stringify(shown) === JSON.stringify(STD), 'Standard: the ' + STD.length + ' columns in order (' + shown.join(',') + ')');
    const i0 = cap.hk.indexOf('ov20'); ok(cap.hk[i0 - 1] === 'wrch' && cap.hk[i0 + STD.length] === 'cpp20', 'between Relative close → high and the Chop % group (' + cap.hk[i0 - 1] + ', ' + cap.hk[i0 + STD.length] + ')'); }
  ok(cap.band.some(b => /^(Overlap|OVERLAP) \(8\)/i.test(b)) && cap.band.some(b => /^(Efficiency|Effic\.) \(8\)/i.test(b)) && !cap.band.some(b => /Choppiness/i.test(b)), 'fold headings: ' + cap.band.filter(b => /Overlap|Effic|Chop/i.test(b)).join(' | '));   // v772: Chop % (8) is its own group
  if (!PHONE) {
    const common = k => { const c = {}; Object.keys(cap.rows).forEach(t => { const e = EX[t] && EX[t][k]; if (e && e.d) c[e.d] = (c[e.d] || 0) + 1; }); return Object.keys(c).sort((a, b) => c[b] - c[a])[0]; };
    for (const k of ['ovprev', 'ovls', 'ovcs', 'efprev', 'efls', 'efcs']) { const d = common(k), cs = /cs$/.test(k);
      const want = day(d) + (cs ? (d !== cap.todayEt ? ' · latest session' : (Object.keys(cap.rows).some(t => EX[t] && EX[t][k].d === d && EX[t][k].prog) ? ' · so far' : '')) : '');
      ok((cap.hd[k] || '') === want, 'date line ' + k + ': "' + cap.hd[k] + '" (want "' + want + '")'); }
  }
  // every cell
  let n = 0, coloured = 0; const bad = [], colByClass = {};
  for (const [t, row] of Object.entries(cap.rows)) {
    const a = RR[t], r = a && a[5], E = EX[t] || {};
    for (const [k, c] of Object.entries(row.cells)) { n++;
      const e = E[k], v = e ? e.v : null;
      if (v == null) { if (c.text.trim() !== '–') bad.push([t, k, 'want –', c.text]); continue; }
      const own = e.d && cap.hd[k] && !cap.hd[k].startsWith(day(e.d)) ? ' ' + day(e.d) : '';
      if (c.text !== (+v).toFixed(2) + own) bad.push([t, k, 'text', c.text, (+v).toFixed(2) + own]);
      const old = !!(a[3] || (J.meta && Date.parse(a[2]) < Date.parse(J.meta.made) - 60000)), grey = bond[t] || old;
      if ((c.op === '0.55') !== grey) bad.push([t, k, 'greying ' + c.op, String(grey)]);
      if (bond[t]) { if (c.rk) bad.push([t, k, 'bond fund ranked', c.rk]); if (!c.title.includes('its day spans only a cent or two: greyed and left out of the page ranks')) bad.push([t, k, 'bond hover']); continue; }
      const R = RK[t] && RK[t][k]; if (!R) { bad.push([t, k, 'no rank here']); continue; }
      if (c.rk !== R.rk + '/' + R.rc + '/' + R.n) bad.push([t, k, 'rank', c.rk, R.rk + '/' + R.rc + '/' + R.n]);
      const cut = Math.max(1, Math.round(R.n / 10)), cls = old ? 'plain' : (R.rk <= cut ? 'red' : (R.rc <= cut ? 'blue' : 'plain'));
      (colByClass[cls] = colByClass[cls] || {})[c.col] = ((colByClass[cls] || {})[c.col] || 0) + 1; if (cls !== 'plain') coloured++;
      const isO = k.slice(0, 2) === 'ov';
      if (!c.title.includes('#' + R.rk + ' of ' + R.n + ' names on the page ' + (isO ? 'by overlap' : 'by efficiency, lowest first'))) bad.push([t, k, 'hover rank', c.title.slice(0, 140)]);
      const us = isO ? r.usual.ovl : r.usual.eff;
      if (!/u$/.test(k) && !/^(ov|ef)a\d/.test(k) && us != null && us > 0 && !c.title.includes('this stock’s usual ' + (isO ? 'overlap' : 'efficiency') + ' ' + (+us).toFixed(2) + ' (' + (v / us).toFixed(2) + '× its usual')) bad.push([t, k, 'hover usual', c.title.slice(0, 200)]); } }
  ok(bad.length === 0, n + ' cells against this script’s own values and ranks: ' + bad.length + ' mismatches' + (bad.length ? ' e.g. ' + JSON.stringify(bad.slice(0, 4)) : ''));
  const cls = Object.keys(colByClass), oneEach = cls.every(b => Object.keys(colByClass[b]).length === 1), distinct = new Set(cls.map(b => Object.keys(colByClass[b])[0])).size === cls.length;
  ok(oneEach && distinct && cls.includes('red') && cls.includes('blue'), 'colours: red, blue and plain each one colour, all distinct (' + coloured + ' coloured cells) ' + JSON.stringify(colByClass));
  // v773: bond funds are off the page; the greying now covers only a name whose day spans a cent or two (none on the lists today)
  const bondByName = cap.names.filter(t => { const n = NM[t] || {}; return FUND[n.asset_type] && BOND.test(n.name || '') && !/equity/i.test(n.name || ''); });
  ok(bondByName.length === 0 && !cap.names.some(t => ['AGG','BIL','BND','EMB','GOVT','HYG','IEF','LQD','MUB','SGOV','TLT','USHY','VCIT','VTEB'].includes(t)), 'no bond fund on the page (v773): ' + (bondByName.join(' ') || 'none') + '; greyed (a day of a cent or two): ' + (Object.keys(bond).filter(t => bond[t]).sort().join(' ') || 'none'));
  if (!PHONE) ok(ex.oe && !ex.cp, 'plain-words box for Overlap and Efficiency, none for the chop score');
  ok(!/chop score/i.test(ex.defs) || PHONE, 'definitions do not mention the chop score');
  ok(/Overlap and efficiency: the research lab’s choppiness code \(v1\) run by this app, /.test(cap.foot), 'footer: ' + cap.foot.slice(0, 160));
  ok(cap.sw <= cap.cw + 1, 'no sideways page scroll (' + cap.sw + ' / ' + cap.cw + ')');
  if (!PHONE) {   // the sorts: the order read with the values, in one evaluate; bond funds and blanks last
    for (const [k, dir] of [['ov20', 'desc'], ['ef20', 'asc'], ['ovu', 'desc'], ['efls', 'asc']]) {
      await page.click('th[data-ss-h="' + k + '"]'); await page.waitForTimeout(900);
      const ord = await page.evaluate(k => [...document.querySelectorAll('tr[data-ss-row]')].map(tr => { const t = tr.getAttribute('data-ss-row'), R = window.__ssRows[t]; return [t, R ? R[k] : null, R ? !!R.oeBond : false]; }), k);
      const live = ord.filter(x => x[1] != null && !x[2]), firstOut = ord.findIndex(x => x[1] == null || x[2]);
      const sorted = live.every((x, i) => i === 0 || (dir === 'desc' ? live[i - 1][1] >= x[1] : live[i - 1][1] <= x[1]));
      const lastOk = firstOut < 0 || ord.slice(firstOut).every(x => x[1] == null || x[2]);
      ok(live.length > 250 && sorted && lastOk, k + ' sorts ' + (dir === 'desc' ? 'highest' : 'lowest') + ' first on the first click, bond funds and blanks last (' + live.slice(0, 3).map(x => x[0] + ' ' + x[1]).join(', ') + ' …)');
      await page.click('th[data-ss-h="' + k + '"]'); await page.waitForTimeout(400); await page.click('th[data-ss-h="' + k + '"]'); await page.waitForTimeout(400); } }
  ok(writes === 0 && errs.length === 0, 'writes blocked ' + writes + ', page errors ' + errs.length + (errs[0] ? ': ' + errs[0] : ''));
  fs.writeFileSync(OUT, JSON.stringify({ cap, chop: J, W, RK, bond }));
  console.log(fails.length ? `\n${fails.length} of ${checks} checks FAILED` : `\nall ${checks} checks passed`, '(' + Object.keys(cap.rows).length + ' rows, ' + n + ' cells)');
  await br.close(); process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error('ERR', e.stack); process.exit(2); });

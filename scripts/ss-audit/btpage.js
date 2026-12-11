// v767: the Beta return group on the page. Loads Stock Selection (All tab), keeps the rpc beta_read reply the page used, then reads every
// row's Beta return cells (text of both lines, hover, the top line's colour) in one evaluate and checks each against this script's own
// mapping of the reply (written from the column definitions, not from the page): the Standard columns in order between Usual
// choppiness and Last, the date lines, the fold heading, the plain-words box, the footer line, sorting by the return (blanks last), no
// sideways scroll, nothing written.
// v771: the window columns (20 / 10 / 5 / 3 bot days: the average of the daily returns, from hsessions / hist), Current day beta return
// (the bot day in progress so far, from live; when none is in progress the last one) and Relative beta return (last session ÷ 20 days).
//   node btpage.js [dist] [out.json]        W=390 for a phone (folded: Beta return (20 days) only). BTREPLY=file serves beta_read from a file.
//   CONTROL=swap maps Last session and Previous day the wrong way round; CONTROL=win averages one bot day too many: the cell check must fail.
const { chromium, URL, serveDist } = require('./lib'); const fs = require('fs');
const USE_DIST = process.argv[2] === 'dist', OUT = process.argv[3] || '/tmp/btpage.json', W = +(process.env.W || 1280), PHONE = W < 600;
const fails = []; let checks = 0; const ok = (c, m) => { checks++; if (!c) { fails.push(m); console.log('FAIL', m); } else if (process.env.V) console.log('ok  ', m); };
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = d => { const x = new Date(d + 'T12:00:00Z'); return DOW[x.getUTCDay()] + ' ' + x.getUTCDate() + ' ' + MON[x.getUTCMonth()]; };
const usd = v => (v < 0 ? '-' : '') + '$' + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: Math.abs(v) < 1 ? 4 : 2, maximumFractionDigits: Math.abs(v) < 1 ? 4 : 2 });
const STD = ['bt20', 'bt10', 'bt5', 'bt3', 'btprev', 'btls', 'btcs', 'brt'], WIN = { bt20: 20, bt10: 10, bt5: 5, bt3: 3 };
// the ET date and minute of a moment, by Intl (independent of the page's cxEt)
const etNow = ms => { const p = {}; new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
  .formatToParts(new Date(ms)).forEach(x => { p[x.type] = x.value; }); return { date: p.year + '-' + p.month + '-' + p.day, min: (+p.hour % 24) * 60 + +p.minute }; };
const addDay = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
(async () => {
  const br = await chromium.launch({ args: ['--no-sandbox', '--disable-gpu'] });
  const ctx = await br.newContext(PHONE ? { viewport: { width: W, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : { viewport: { width: W, height: 900 } });
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e)));
  if (USE_DIST) await serveDist(page);
  let reply = null, writes = 0, cal = null;
  await page.route('https://haeqzegdlwryvaecanrn.supabase.co/**', async r => { const q = r.request();
    if (/rpc\/beta_read\b/.test(q.url())) { if (process.env.BTREPLY) { reply = fs.readFileSync(process.env.BTREPLY, 'utf8'); return r.fulfill({ status: 200, contentType: 'application/json', body: reply }); }
      const resp = await r.fetch(); const b = await resp.text(); reply = b; return r.fulfill({ response: resp, body: b }); }
    if (['GET', 'HEAD', 'OPTIONS'].includes(q.method()) || /rpc\/(get_app_client_keys|wholeday_recent2?|wholeday_usual|data_freshness|gamma_read|chop_read|beta_read)\b/.test(q.url())) return r.continue();
    writes++; return r.abort(); });
  page.on('response', async resp => { try { if ((resp.request().headers()['x-alpaca-path'] || '').indexOf('/v2/calendar') === 0) cal = await resp.json(); } catch (e) {} });
  await page.addInitScript(() => { try { ['ss_fold', 'ss_view'].forEach(k => localStorage.removeItem(k)); localStorage.setItem('ss_list', '5'); } catch (e) {} });
  await page.goto(URL, { waitUntil: 'load' }); await page.fill('input', 'BT'); await page.click('text=ENTER'); await page.waitForTimeout(2500);
  await page.evaluate(() => { window.location.hash = '#stockselection'; });
  await page.waitForFunction(() => { const R = window.__ssRows ? Object.values(window.__ssRows) : []; const ld = n => n && n.indexOf('Loading Beta') < 0; return R.length > 250 && window.__ssBt && R.filter(r => ld(r.btlsNote) && ld(r.btcsNote) && ld(r.bt20Note)).length > 250; }, null, { timeout: 120000 });
  await page.waitForTimeout(1500);
  const cap = await page.evaluate(STD => {
    const hk = [...document.querySelectorAll('tr[data-ss-hrow] th')].map(th => th.getAttribute('data-ss-h'));
    const hd = {}; document.querySelectorAll('[data-ss-hd]').forEach(x => { hd[x.getAttribute('data-ss-hd')] = x.textContent; });
    const rows = {}; document.querySelectorAll('tr[data-ss-row]').forEach(tr => { const t = tr.getAttribute('data-ss-row'), cells = {};
      [...tr.children].forEach((td, i) => { const k = hk[i]; if (STD.indexOf(k) < 0) return;
        const divs = [...td.children].filter(x => x.tagName === 'DIV');
        cells[k] = { lines: divs.map(x => x.textContent), text: td.textContent, title: td.getAttribute('title') || '', col: divs[0] ? getComputedStyle(divs[0]).color : getComputedStyle(td).color, op: getComputedStyle(td).opacity }; });
      rows[t] = { extra: !!(window.__ssRows[t] || {}).extra, cells }; });
    const band = [...document.querySelectorAll('[data-ss-gh]')].map(x => x.textContent);
    const de = document.documentElement;
    return { hk: hk.filter(Boolean), hd, rows, band, sw: de.scrollWidth, cw: de.clientWidth, foot: (document.body.innerText.match(/Beta return: [^\n]*/) || [''])[0], at: Date.now(), gold: (window.__ssGold || null) };
  }, STD);
  await page.click('[data-testid="ss-defs-btn"]'); await page.waitForTimeout(300); await page.click('[data-testid="ss-xp-all"]'); await page.waitForTimeout(600);   // v770: the explainer, every group open
  const ex = await page.evaluate(() => ({ bt: !!document.querySelector('[data-testid="ss-bt-explain"]'), btText: (document.querySelector('[data-testid="ss-bt-explain"]') || {}).innerText || '', defs: (document.querySelector('[data-testid="ss-defs"]') || {}).innerText || '' }));
  const J = JSON.parse(reply || 'null'); const S = J ? J.sessions : []; const RR = {}, HS = (J && J.hsessions) || [], HI = {}, LV = (J && J.live) || {}, LR = {};
  ((J && J.rows) || []).forEach(a => { (RR[a[0]] = RR[a[0]] || {})[a[1]] = a; });
  ((J && J.hist) || []).forEach(a => { HI[a[0]] = a; });
  (LV.rows || []).forEach(a => { LR[a[0]] = a; });
  ok(J && J.rows && J.rows.length > 0, 'beta_read answered: ' + (J ? J.rows.length + ' rows, bot days ' + S.join(', ') + '; ' + HS.length + ' window bot days ' + HS[0] + ' to ' + HS[HS.length - 1] + '; ' + (LV.rows || []).length + ' live rows for ' + ((LV.meta && LV.meta.sessions) || []).join(',') : 'nothing'));
  const shown = cap.hk.filter(k => STD.indexOf(k) >= 0);
  const ss = S.length === 1 ? [null, S[0]] : S, swap = process.env.CONTROL === 'swap', winX = process.env.CONTROL === 'win' ? 1 : 0;
  // the bot day in progress at the capture: the trading day whose 8 pm-to-8 pm bot day holds the moment (calendar from the page's own read)
  const tdays = {}; (Array.isArray(cal) ? cal : []).forEach(c => { tdays[c.date] = 1; });
  const e0 = etNow(cap.at), bdC = e0.min >= 1200 ? addDay(e0.date, 1) : e0.date;
  const isTd = d => Object.keys(tdays).length ? !!tdays[d] : [1, 2, 3, 4, 5].indexOf(new Date(d + 'T12:00:00Z').getUTCDay()) >= 0;
  const BD = isTd(bdC) ? bdC : null, LD = LV.meta && LV.meta.sessions ? LV.meta.sessions[0] : null;
  const csDay = BD || (LD && (!ss[1] || LD >= ss[1]) ? LD : (ss[1] || LD));
  if (PHONE) ok(JSON.stringify(shown) === JSON.stringify(['bt20']), 'phone: folded to Beta return (20 days) (' + shown.join(',') + ')');
  else { ok(JSON.stringify(shown) === JSON.stringify(STD), 'Standard: ' + STD.join(', ') + ' (' + shown.join(',') + ')');
    const i0 = cap.hk.indexOf('bt20'); ok(cap.hk[i0 - 1] === 'mcap' && cap.hk[i0 + STD.length] === 'po20', 'between Market cap and Optimal profit taker (20 days) (v781: v775) (' + cap.hk[i0 - 1] + ', ' + cap.hk[i0 + STD.length] + ')');
    ok((cap.hd.btls || '') === day(ss[1]) && (ss[0] ? (cap.hd.btprev || '') === day(ss[0]) : !cap.hd.btprev) && (cap.hd.brt || '') === day(ss[1]), 'date lines: "' + cap.hd.btprev + '", "' + cap.hd.btls + '", relative "' + cap.hd.brt + '" (bot days ' + ss.join(', ') + ')');
    ok(!cap.hd.bt20 && !cap.hd.bt10 && !cap.hd.bt5 && !cap.hd.bt3, 'the window columns carry no date line');
    ok((cap.hd.btcs || '') === day(csDay) + (BD ? ' · so far' : ' · latest session'), 'current day date line "' + cap.hd.btcs + '" (bot day ' + csDay + (BD ? ' in progress' : ', none in progress') + ')'); }
  ok(cap.band.some(b => (PHONE ? /^Beta return \(8\)|^Beta \(8\)/ : /^Beta return \(8\)|^Beta \(8\)/).test(b)), 'fold heading: ' + cap.band.filter(b => /Beta/.test(b)).join(' | '));
  // one stored or live row's two lines and hover
  const dayWant = (a, d, sf) => { const net = a[2], cyc = a[4];
    const want = { lines: [net == null ? '–' : (net * 100).toFixed(2) + '%', cyc + ' cycle' + (cyc === 1 ? '' : 's')] };
    const hov = [cyc + ' cycle' + (cyc === 1 ? '' : 's') + (sf ? ' so far' : '') + ', profit ' + usd(a[5]) + ', fees ' + usd(a[6]) + ' ($0.70 a cycle)', 'fee $0.70 a cycle', 'average capital in use ' + (sf ? 'so far ' : '') + usd(a[7]) + ' (most at once ' + usd(a[8]) + ')',
      net == null ? 'no return' + (sf ? ' yet' : '') + ': less than $250 in use on average' : 'return ' + (a[3] * 100).toFixed(2) + '% before fees, ' + (net * 100).toFixed(2) + '% after',
      a[9] ? a[9] + ' lot' + (a[9] === 1 ? '' : 's') + ' still open ' : 'no lots open ', 'Bot day 8 pm ', ' → 8 pm ' + day(d) + ' ET'];
    if (a[18]) hov.push(a[18]); return { want, hov, net }; };
  const win20 = {};   // the 20-day average per name, for Relative
  const want = (k, t) => {
    if (k === 'btls' || k === 'btprev') { const d = ss[(k === 'btls') !== swap ? 1 : 0], a = d && RR[t] ? RR[t][d] : null;
      if (!d) return { want: { text: '–' }, hov: ['No Beta return stored yet'] };
      if (!a) return { want: { text: '–' }, hov: ['No Beta return for ' + day(d) + ' for this name'] };
      if (a[19]) return { want: { text: '–' }, hov: ['no Beta return: ' + a[19]] };
      return dayWant(a, d, false); }
    if (WIN[k]) { const w = WIN[k] + winX;
      if (HS.length < w) return { want: { text: '–' }, hov: ['Needs ' + WIN[k] + ' stored bot days'] };
      const ds = HS.slice(-w), span = WIN[k] + ' bot days ' + day(ds[0]) + ' to ' + day(ds[ds.length - 1]), h = HI[t];
      if (!h) return { want: { text: '–' }, hov: ['No Beta return stored for this name'] };
      const st = String(h[1]).slice(-w), nets = h[2].slice(-w), cyc = h[3].slice(-w);
      if (/-/.test(st)) return { want: { text: '–' }, hov: ['No Beta return stored for ' + (st.match(/-/g) || []).length + ' of the ' + span] };
      if (/e/.test(st)) return { want: { text: '–' }, hov: ['No 1-minute bars for this name on ' + (st.match(/e/g) || []).length + ' of the ' + span] };
      let cs = 0; const rs = []; let nu = 0;
      for (let i = 0; i < w; i++) { cs += +cyc[i]; if (st[i] === 'u') nu++; else rs.push(+nets[i] * 100); }
      const cpd = (cs / w).toFixed(1) + ' cycles a day';
      if (nu * 2 > w || !rs.length) return { want: { lines: ['–', cpd] }, hov: ['no return on ' + nu + ' of them, more than half', cpd + ' (' + cs + ' in all)'] };
      const avg = rs.reduce((a0, x) => a0 + x, 0) / rs.length; if (k === 'bt20') win20[t] = avg;
      return { want: { lines: [avg.toFixed(2) + '%', cpd] }, hov: ['Average of the daily Beta returns (after fees) over the ' + span, cpd + ' (' + cs + ' in all)', 'best ', 'worst '], net: avg / 100 }; }
    if (k === 'brt') { const d = ss[1], a = d && RR[t] ? RR[t][d] : null, ls = a && !a[19] && a[2] != null ? a[2] * 100 : null, w20 = win20[t];
      if (ls == null || w20 == null || !(w20 > 0)) return { want: { text: '–' }, hov: [] };
      const r = ls / w20; return { want: { text: r.toFixed(2) + 'x' }, hov: ['Last session beta return ' + ls.toFixed(2) + '% ÷ Beta return (20 days) ' + w20.toFixed(2) + '%'], gold: r >= 1.5 }; }
    if (k === 'btcs') {
      if (BD) { if (LD !== BD) return { want: { text: '–' }, hov: ['in progress: no figures for it yet'] };
        const a = LR[t]; if (!a) return { want: { text: '–' }, hov: ['in progress: no figures for this name in the run of'] };
        if (a[19]) return { want: { text: '–' }, hov: ['no Beta return: ' + a[19]] };
        const x = dayWant(a, BD, true); x.hov.push(', so far: up to '); x.old = cap.at - Date.parse(a[22]) > 2.5 * 3600e3; return x; }
      const a = RR[t] && RR[t][csDay];
      if (a) { if (a[19]) return { want: { text: '–' }, hov: ['no Beta return: ' + a[19]] }; const x = dayWant(a, csDay, false); x.hov.push(', finished'); return x; }
      const b = LD === csDay ? LR[t] : null;
      if (b) { if (b[19]) return { want: { text: '–' }, hov: ['no Beta return: ' + b[19]] }; const x = dayWant(b, csDay, false); x.hov.push('its last hourly run'); return x; }
      return { want: { text: '–' }, hov: ['No Beta return for ' + day(csDay)] }; }
  };
  let n = 0, bad = [], col = { pos: {}, zero: {} }, perK = {}, gold = { want: 0, got: 0, bad: 0 }, oldN = 0;
  for (const k of STD) for (const [t, row] of Object.entries(cap.rows)) { const c = row.cells[k]; if (!c) continue; n++; perK[k] = (perK[k] || 0) + 1;
    const x = want(k, t);
    const got = x.want.lines ? JSON.stringify(c.lines) : c.text.trim();
    if (got !== (x.want.lines ? JSON.stringify(x.want.lines) : x.want.text)) bad.push([t, k, got, x.want.lines || x.want.text]);
    for (const h of x.hov) if (!c.title.includes(h)) { bad.push([t, k, 'hover lacks: ' + h, c.title.slice(0, 160)]); break; }
    if (k === 'brt' && x.gold != null) { const g = /rgb\(\s*(\d+)/.test(c.col) ? c.col : ''; if (x.gold) gold.want++; gold[x.gold ? 'gc' : 'nc'] = gold[x.gold ? 'gc' : 'nc'] || {}; gold[x.gold ? 'gc' : 'nc'][c.col] = 1; }
    if (k === 'btcs' && x.old != null) { if (x.old) oldN++; if ((+c.op < 0.9) !== !!x.old) bad.push([t, k, 'opacity ' + c.op, 'old ' + x.old]); }
    if (k !== 'brt' && x.net !== undefined && c.col && x.want.lines && x.want.lines[0] !== '–') (x.net > 0 ? col.pos : col.zero)[c.col] = 1; }
  // v769: the stored fee is $0.70 a completed cycle (cycles/beta_rank.py v2); rows of the v1 run ($0.005 a share sold) fail here
  const fv = ((J && J.rows) || []).concat(LV.rows || []).filter(a => !a[19] && a[4] != null && Math.abs(+a[6] - 0.70 * a[4]) > 0.006);
  ok(fv.length === 0, 'stored and live fees = $0.70 x cycles: ' + fv.length + ' rows differ' + (fv.length ? ' e.g. ' + fv.slice(0, 3).map(a => a[0] + ' ' + a[1] + ' fees ' + a[6] + ' cycles ' + a[4]).join('; ') : ''));
  // the window history agrees with the stored rows of the two newest bot days (the same table, two reads)
  let hv = 0, hb = 0; for (const [t, h] of Object.entries(HI)) [ss[0], ss[1]].forEach(d => { if (!d) return; const i = HS.indexOf(d), a = RR[t] && RR[t][d]; if (i < 0) return; hv++;
    const s0 = h[1][i], want0 = !a ? '-' : (a[19] ? 'e' : (a[2] == null ? 'u' : 'r')); if (s0 !== want0 || (s0 === 'r' && Math.abs(+h[2][i] - +a[2]) > 6e-7) || (a && !a[19] && +h[3][i] !== +a[4])) hb++; });
  ok(hv > 0 && hb === 0, 'hist = the stored rows on the two newest bot days: ' + hb + ' of ' + hv + ' differ');
  ok(/less a fee of \$0\.70 for each cycle/.test(ex.defs) && (PHONE || /less a fee of \$0\.70 for each cycle/.test(ex.bt ? ex.btText : '')), 'definitions and plain words say $0.70 a cycle');
  ok(/Beta return \(20 days\)/.test(ex.defs) && /Current day beta return/.test(ex.defs) && /Relative beta return/.test(ex.defs) && (PHONE || /window columns \(20, 10, 5 and 3 bot days\)/.test(ex.btText)), 'definitions and plain words cover the windows, the current day and Relative');
  ok(bad.length === 0, n + ' cells against the mapping of the reply (' + JSON.stringify(perK) + '): ' + bad.length + ' mismatches' + (bad.length ? ' e.g. ' + JSON.stringify(bad.slice(0, 3)) : ''));
  ok(Object.keys(col.pos).length <= 1 && Object.keys(col.zero).length <= 1 && Object.keys(col.pos)[0] !== Object.keys(col.zero)[0], 'colours: one for a return above 0, another for none ' + JSON.stringify(col));
  if (!PHONE) ok(Object.keys(gold.gc || {}).length <= 1 && (!gold.gc || !gold.nc || Object.keys(gold.gc)[0] !== Object.keys(gold.nc)[0]), 'Relative: one colour from 1.50x (' + gold.want + ' names), another below ' + JSON.stringify({ gold: gold.gc, other: gold.nc }));
  if (!PHONE) ok(true, 'current day: ' + oldN + ' rows greyed as late (hourly run over 2½ hours old)');
  if (!PHONE) ok(ex.bt, 'plain-words box for Beta return');
  ok(/Beta return: the cycles bot simulator \(a level every 0\.5% down from 5% above the previous day’s high, sold 1\.5% above, \$500 a level, 8 pm to 8 pm ET\) run by this app /.test(cap.foot) || !J.meta, 'footer: ' + cap.foot.slice(0, 200));
  ok(cap.sw <= cap.cw + 1, 'no sideways page scroll (' + cap.sw + ' / ' + cap.cw + ')');
  if (!PHONE) for (const k of ['btls', 'bt20', 'btcs', 'brt']) {   // sorting by the value, highest first, blanks last; the order read with the values in one evaluate
    await page.click('th[data-ss-h="' + k + '"]'); await page.waitForTimeout(600);
    const ord = await page.evaluate(k => [...document.querySelectorAll('tr[data-ss-row]')].map(tr => { const R = window.__ssRows[tr.getAttribute('data-ss-row')]; return R ? (R[k] == null ? null : R[k]) : null; }), k);
    const vals = ord.filter(v => v != null), sorted = vals.every((v, i) => i === 0 || vals[i - 1] >= v), blanksLast = ord.indexOf(null) < 0 || ord.slice(ord.indexOf(null)).every(v => v == null);
    ok(vals.length > 0 && sorted && blanksLast, k + ' sorts by its value, highest first (' + vals.slice(0, 3).map(v => v.toFixed(2)).join(', ') + ' …; ' + (ord.length - vals.length) + ' blank)');
    await page.click('th[data-ss-h="' + k + '"]'); await page.waitForTimeout(300); await page.click('th[data-ss-h="' + k + '"]'); await page.waitForTimeout(300); }
  ok(writes === 0 && errs.length === 0, 'writes blocked ' + writes + ', page errors ' + errs.length + (errs[0] ? ': ' + errs[0] : ''));
  fs.writeFileSync(OUT, JSON.stringify({ cap, beta: J, W, BD, LD, csDay }));
  console.log(fails.length ? `\n${fails.length} of ${checks} checks FAILED` : `\nall ${checks} checks passed`, '(' + Object.keys(cap.rows).length + ' rows, ' + n + ' cells)');
  await br.close(); process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error('ERR', e.stack); process.exit(2); });

// v775: the Optimal profit taker group on the page. Loads Stock Selection (All tab), keeps the rpc beta_read reply the page used, then reads
// every row's cells (both lines, hover, the top line's colour) in one evaluate and checks each against this script's own mapping of the reply
// (written from the column definitions, not from the page): the Standard columns in order between Relative beta return and Last, the date
// lines, the fold heading and its settings line, the plain words, the footer line, sorting by the profit taker (blanks last), no sideways
// scroll, nothing written. Also: every stored best is the first highest of its sweep (read straight from beta_returns) and its 1.5% entry
// equals the Beta row.
//   node popage.js [dist] [out.json]     W=390 for a phone (folded: Optimal profit taker (20 days) only). BTREPLY=file serves beta_read from a file.
//   CONTROL=swap maps Last session and Previous day the wrong way round; CONTROL=win averages one bot day too many: the cell check must fail.
const { chromium, URL, serveDist } = require('./lib'); const fs = require('fs');
const USE_DIST = process.argv[2] === 'dist', OUT = process.argv[3] || '/tmp/popage.json', W = +(process.env.W || 1280), PHONE = W < 600;
const fails = []; let checks = 0; const ok = (c, m) => { checks++; if (!c) { fails.push(m); console.log('FAIL', m); } else if (process.env.V) console.log('ok  ', m); };
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = d => { const x = new Date(d + 'T12:00:00Z'); return DOW[x.getUTCDay()] + ' ' + x.getUTCDate() + ' ' + MON[x.getUTCMonth()]; };
const STD = ['po20', 'po10', 'po5', 'po3', 'poprev', 'pols', 'pocs', 'rpo'], WIN = { po20: 20, po10: 10, po5: 5, po3: 3 };
const etNow = ms => { const p = {}; new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
  .formatToParts(new Date(ms)).forEach(x => { p[x.type] = x.value; }); return { date: p.year + '-' + p.month + '-' + p.day, min: (+p.hour % 24) * 60 + +p.minute }; };
const addDay = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const cyc = n => n + ' cycle' + (n === 1 ? '' : 's');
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
  await page.waitForFunction(() => { const R = window.__ssRows ? Object.values(window.__ssRows) : []; const ld = n => n && n.indexOf('Loading the optimal') < 0;
    return R.length > 250 && window.__ssBt && R.filter(r => ld(r.polsNote) && ld(r.pocsNote) && ld(r.po20Note)).length > 250; }, null, { timeout: 120000 });
  let folded = null;
  if (PHONE) { folded = await page.evaluate(() => ({ hk: [...document.querySelectorAll('tr[data-ss-hrow] th')].map(th => th.getAttribute('data-ss-h')).filter(Boolean), note: !!document.querySelector('[data-ss-gnote="po"]') }));
    await page.click('[data-ss-gh="po"]'); await page.waitForTimeout(800); }   // open the group on a phone to check the settings line
  await page.waitForTimeout(1500);
  const cap = await page.evaluate(STD => {
    const hk = [...document.querySelectorAll('tr[data-ss-hrow] th')].map(th => th.getAttribute('data-ss-h'));
    const hd = {}; document.querySelectorAll('[data-ss-hd]').forEach(x => { hd[x.getAttribute('data-ss-hd')] = x.textContent; });
    const rows = {}; document.querySelectorAll('tr[data-ss-row]').forEach(tr => { const t = tr.getAttribute('data-ss-row'), cells = {};
      [...tr.children].forEach((td, i) => { const k = hk[i]; if (STD.indexOf(k) < 0) return;
        const divs = [...td.children].filter(x => x.tagName === 'DIV'), sp = divs[1] ? divs[1].querySelector('span') : null;
        cells[k] = { lines: divs.map(x => x.textContent), text: td.textContent, title: td.getAttribute('title') || '', col: divs[0] ? getComputedStyle(divs[0]).color : getComputedStyle(td).color,
          rcol: sp ? getComputedStyle(sp).color : '', op: getComputedStyle(td).opacity, edge: divs[0] ? divs[0].getAttribute('data-ss-poe') : null }; });
      rows[t] = { cells }; });
    const g = document.querySelector('[data-ss-group="po"]'), nt = document.querySelector('[data-ss-gnote="po"]');
    const gr = g ? g.getBoundingClientRect() : null, nr = nt ? nt.getBoundingClientRect() : null;
    const de = document.documentElement;
    return { hk: hk.filter(Boolean), hd, rows, band: [...document.querySelectorAll('[data-ss-gh]')].map(x => x.textContent),
      note: nt ? { text: nt.textContent, title: nt.getAttribute('title'), sw: nt.scrollWidth, cw: nt.clientWidth, inside: !!(gr && nr.left >= gr.left - 1 && nr.right <= gr.right + 1) } : null,
      sw: de.scrollWidth, cw: de.clientWidth, foot: (document.body.innerText.match(/Optimal profit taker: [^\n]*/) || [''])[0], at: Date.now() };
  }, STD);
  await page.click('[data-testid="ss-defs-btn"]'); await page.waitForTimeout(300); await page.click('[data-testid="ss-xp-all"]'); await page.waitForTimeout(600);
  const ex = await page.evaluate(() => ({ po: !!document.querySelector('[data-testid="ss-po-explain"]'), poText: (document.querySelector('[data-testid="ss-po-explain"]') || {}).innerText || '', defs: (document.querySelector('[data-testid="ss-defs"]') || {}).innerText || '' }));
  const J = JSON.parse(reply || 'null'); const S = J ? J.sessions : []; const RR = {}, HS = (J && J.hsessions) || [], HI = {}, LV = (J && J.live) || {}, LR = {};
  ((J && J.rows) || []).forEach(a => { (RR[a[0]] = RR[a[0]] || {})[a[1]] = a; });
  ((J && J.hist) || []).forEach(a => { HI[a[0]] = a; });
  (LV.rows || []).forEach(a => { LR[a[0]] = a; });
  const nOpt = ((J && J.rows) || []).filter(a => a[23] != null).length;
  ok(J && J.rows && J.rows.length > 0 && nOpt > 0, 'beta_read answered: ' + (J ? J.rows.length + ' rows (' + nOpt + ' with a best profit taker), bot days ' + S.join(', ') + '; ' + HS.length + ' window bot days; ' + (LV.rows || []).length + ' live rows' : 'nothing'));
  const shown = cap.hk.filter(k => STD.indexOf(k) >= 0);
  const ss = S.length === 1 ? [null, S[0]] : S, swap = process.env.CONTROL === 'swap', winX = process.env.CONTROL === 'win' ? 1 : 0;
  const tdays = {}; (Array.isArray(cal) ? cal : []).forEach(c => { tdays[c.date] = 1; });
  const e0 = etNow(cap.at), bdC = e0.min >= 1200 ? addDay(e0.date, 1) : e0.date;
  const isTd = d => Object.keys(tdays).length ? !!tdays[d] : [1, 2, 3, 4, 5].indexOf(new Date(d + 'T12:00:00Z').getUTCDay()) >= 0;
  const BD = isTd(bdC) ? bdC : null, LD = LV.meta && LV.meta.sessions ? LV.meta.sessions[0] : null;
  const csDay = BD || (LD && (!ss[1] || LD >= ss[1]) ? LD : (ss[1] || LD));
  ok(JSON.stringify(shown) === JSON.stringify(STD), (PHONE ? 'phone, the group opened: ' : 'Standard: ') + STD.join(', ') + ' (' + shown.join(',') + ')');
  if (PHONE) ok(folded && JSON.stringify(folded.hk.filter(k => STD.indexOf(k) >= 0)) === '["po20"]' && !folded.note, 'phone, before the tap: folded to Optimal profit taker (20 days), no settings line (' + (folded && folded.hk.filter(k => STD.indexOf(k) >= 0).join(',')) + ')');
  const i0 = cap.hk.indexOf('po20'), prevK = PHONE ? 'bt20' : 'brt'; ok(cap.hk[i0 - 1] === prevK && cap.hk[i0 + STD.length] === (PHONE ? 'frompeak' : 'last') || (!PHONE ? false : cap.hk[i0 - 1] === prevK), 'between ' + (PHONE ? 'Beta return (20 days, folded)' : 'Relative beta return') + ' and the next group (' + cap.hk[i0 - 1] + ', ' + cap.hk[i0 + STD.length] + ')');
  ok((cap.hd.pols || '') === day(ss[1]) && (ss[0] ? (cap.hd.poprev || '') === day(ss[0]) : !cap.hd.poprev) && (cap.hd.rpo || '') === day(ss[1]), 'date lines: "' + cap.hd.poprev + '", "' + cap.hd.pols + '", relative "' + cap.hd.rpo + '"');
  ok(!cap.hd.po20 && !cap.hd.po10 && !cap.hd.po5 && !cap.hd.po3, 'the window columns carry no date line');
  ok((cap.hd.pocs || '') === day(csDay) + (BD ? ' · so far' : ' · latest session'), 'current day date line "' + cap.hd.pocs + '"');
  ok(cap.band.some(b => /^Optimal profit taker \(8\)/.test(b)), 'fold heading: ' + cap.band.filter(b => /Opt/.test(b)).join(' | '));
  const NOTE = '0.5% increment, $500 a level, $0.70 fee a cycle · profit takers 0.5%–3% in 0.1% steps, best in hindsight · headers sort by profit taker';
  ok(cap.note && cap.note.text === NOTE && cap.note.title === NOTE && cap.note.inside, 'settings line under the heading: "' + (cap.note && cap.note.text) + '" inside the heading cell ' + JSON.stringify(cap.note && { sw: cap.note.sw, cw: cap.note.cw }));
  if (!PHONE) ok(cap.note && cap.note.sw <= cap.note.cw + 1, 'the whole settings line is visible at ' + W + ' px (' + (cap.note && cap.note.sw) + ' of ' + (cap.note && cap.note.cw) + ' px)');
  const b15 = a => 'at 1.5% (Beta return): ' + (a[2] == null ? 'no return' : (a[2] * 100).toFixed(2) + '%');
  const dayWant = (a, sf) => { if (a[19]) return { want: { text: '–' }, hov: ['no optimal profit taker: ' + a[19]] };
    if (a[23] == null) return { want: { text: '–' }, hov: [a[26] === 'u' ? 'had $250 in use' : (a[26] === 'z' ? 'earned anything after fees' : 'not worked out for this bot day'), b15(a)] };
    const pt = +a[23], on = +a[24] * 100, oc = +a[25], edge = pt <= 0.5 || pt >= 3;
    return { want: { lines: [pt.toFixed(1) + '%', on.toFixed(2) + '% · ' + cyc(oc)] }, hov: ['was ' + pt.toFixed(1) + '%: return ' + on.toFixed(2) + '% after fees' + (sf ? ' so far' : '') + ', ' + cyc(oc), b15(a)].concat(edge ? ['profit taker tried'] : []), edge, pt }; };
  const win20 = {};
  const want = (k, t) => {
    if (k === 'pols' || k === 'poprev') { const d = ss[(k === 'pols') !== swap ? 1 : 0], a = d && RR[t] ? RR[t][d] : null;
      if (!d) return { want: { text: '–' }, hov: ['No Beta run stored yet'] };
      if (!a) return { want: { text: '–' }, hov: ['No optimal profit taker for ' + day(d) + ' for this name'] };
      return dayWant(a, false); }
    if (WIN[k]) { const w = WIN[k] + winX;
      if (HS.length < w) return { want: { text: '–' }, hov: ['Needs ' + WIN[k] + ' stored bot days'] };
      const ds = HS.slice(-w), span = WIN[k] + ' bot days ' + day(ds[0]) + ' to ' + day(ds[ds.length - 1]), h = HI[t];
      if (!h) return { want: { text: '–' }, hov: ['No optimal profit taker stored for this name'] };
      const st = String(h[4]).slice(-w), P = h[5].slice(-w), R = h[6].slice(-w), Cc = h[7].slice(-w);
      if (/-/.test(st)) return { want: { text: '–' }, hov: ['No Beta run stored for ' + (st.match(/-/g) || []).length + ' of the ' + span] };
      if (/e/.test(st)) return { want: { text: '–' }, hov: ['No 1-minute bars for this name on ' + (st.match(/e/g) || []).length + ' of the ' + span] };
      if (/n/.test(st)) return { want: { text: '–' }, hov: ['not worked out yet for ' + (st.match(/n/g) || []).length + ' of the ' + span] };
      const rs = []; let nn = 0; for (let i = 0; i < w; i++) { if (st[i] === 'r') rs.push([+P[i], +R[i] * 100, +Cc[i]]); else nn++; }
      if (nn * 2 > w || !rs.length) return { want: { text: '–' }, hov: ['no optimal profit taker on ' + nn + ' of them, more than half'] };
      const m = j => rs.reduce((a0, x) => a0 + x[j], 0) / rs.length; if (k === 'po20') win20[t] = m(0);
      return { want: { lines: [m(0).toFixed(2) + '%', m(1).toFixed(2) + '% · ' + m(2).toFixed(1) + ' cycles'] }, hov: ['Average of each day’s optimal profit taker over the ' + span, 'lowest ' + Math.min(...rs.map(x => x[0])).toFixed(1) + '%', 'highest ' + Math.max(...rs.map(x => x[0])).toFixed(1) + '%'], pt: m(0) }; }
    if (k === 'rpo') { const d = ss[1], a = d && RR[t] ? RR[t][d] : null, ls = a && !a[19] && a[23] != null ? +a[23] : null, w20 = win20[t];
      if (ls == null || w20 == null || !(w20 > 0)) return { want: { text: '–' }, hov: [] };
      const r = ls / w20; return { want: { text: r.toFixed(2) + 'x' }, hov: ['Last session optimal profit taker ' + ls.toFixed(1) + '% ÷ Optimal profit taker (20 days) ' + w20.toFixed(2) + '%'], gold: r >= 1.5 }; }
    if (k === 'pocs') {
      if (BD) { if (LD !== BD) return { want: { text: '–' }, hov: ['in progress: no figures for it yet'] };
        const a = LR[t]; if (!a) return { want: { text: '–' }, hov: ['in progress: no figures for this name in the run of'] };
        const x = dayWant(a, true); x.hov.push(', so far: up to '); x.old = cap.at - Date.parse(a[22]) > 2.5 * 3600e3; return x; }
      const a = RR[t] && RR[t][csDay];
      if (a) { const x = dayWant(a, false); if (x.want.lines) x.hov.push('as in Last session optimal profit taker'); return x; }
      const b = LD === csDay ? LR[t] : null;
      if (b) { const x = dayWant(b, false); if (x.want.lines) x.hov.push('its last hourly run'); return x; }
      return { want: { text: '–' }, hov: ['No optimal profit taker for ' + day(csDay)] }; }
  };
  let n = 0, bad = [], perK = {}, cols = { edge: {}, mid: {}, rpos: {} }, gold = {}, oldN = 0, edgeN = 0;
  for (const k of STD) for (const [t, row] of Object.entries(cap.rows)) { const c = row.cells[k]; if (!c) continue; n++; perK[k] = (perK[k] || 0) + 1;
    const x = want(k, t);
    const got = x.want.lines ? JSON.stringify(c.lines) : c.text.trim();
    if (got !== (x.want.lines ? JSON.stringify(x.want.lines) : x.want.text)) bad.push([t, k, got, x.want.lines || x.want.text]);
    for (const h of x.hov) if (!c.title.includes(h)) { bad.push([t, k, 'hover lacks: ' + h, c.title.slice(0, 160)]); break; }
    if (x.edge != null && x.want.lines && k !== 'rpo' && !WIN[k]) { if (x.edge) edgeN++; (x.edge ? cols.edge : cols.mid)[c.col] = 1; if ((c.edge === '1') !== x.edge) bad.push([t, k, 'edge flag ' + c.edge, x.edge]); }
    if (x.want.lines && c.rcol) cols.rpos[c.rcol] = 1;
    if (k === 'rpo' && x.gold != null) (gold[x.gold ? 'g' : 'n'] = gold[x.gold ? 'g' : 'n'] || {})[c.col] = 1;
    if (k === 'pocs' && x.old != null) { if (x.old) oldN++; if ((+c.op < 0.9) !== !!x.old) bad.push([t, k, 'opacity ' + c.op, 'old ' + x.old]); } }
  ok(bad.length === 0, n + ' cells against the mapping of the reply (' + JSON.stringify(perK) + '): ' + bad.length + ' mismatches' + (bad.length ? ' e.g. ' + JSON.stringify(bad.slice(0, 3)) : ''));
  ok(Object.keys(cols.edge).length <= 1 && Object.keys(cols.mid).length <= 1 && (!edgeN || Object.keys(cols.edge)[0] !== Object.keys(cols.mid)[0]), 'edge colour: one for 0.5% / 3% (' + edgeN + ' cells), another inside the range ' + JSON.stringify(cols.edge) + ' ' + JSON.stringify(cols.mid));
  ok(Object.keys(cols.rpos).length === 1, 'the return under every best in one colour (always above 0) ' + JSON.stringify(cols.rpos));
  ok(!gold.g || !gold.n || Object.keys(gold.g)[0] !== Object.keys(gold.n)[0], 'Relative: gold from 1.50x ' + JSON.stringify(gold));
  // the hist agrees with the stored rows of the two newest bot days
  let hv = 0, hb = 0; for (const [t, h] of Object.entries(HI)) [ss[0], ss[1]].forEach(d => { if (!d) return; const i = HS.indexOf(d), a = RR[t] && RR[t][d]; if (i < 0) return; hv++;
    const s0 = h[4][i], w0 = !a ? '-' : (a[19] ? 'e' : (a[23] != null ? 'r' : (a[26] || 'n'))); if (s0 !== w0 || (s0 === 'r' && (+h[5][i] !== +a[23] || Math.abs(+h[6][i] - +a[24]) > 6e-7 || +h[7][i] !== +a[25]))) hb++; });
  ok(hv > 0 && hb === 0, 'hist = the stored rows on the two newest bot days: ' + hb + ' of ' + hv + ' differ');
  ok(/Optimal profit taker \(20 days\)/.test(ex.defs) && /Current day optimal profit taker/.test(ex.defs) && /Relative optimal profit taker/.test(ex.defs) && /0\.5% to 3% in 0\.1% steps/.test(ex.defs), 'definitions cover the eight columns');
  ok(ex.po && /0\.5% to 3% in 0\.1% steps \(26 runs\)/.test(ex.poText) && /not a forecast/.test(ex.poText), 'plain-words box for Optimal profit taker');
  ok(/^Optimal profit taker: the same runs repeated with every profit taker from 0\.5% to 3% in 0\.1% steps/.test(cap.foot), 'footer: ' + cap.foot.slice(0, 160));
  ok(cap.sw <= cap.cw + 1, 'no sideways page scroll (' + cap.sw + ' / ' + cap.cw + ')');
  if (!PHONE) for (const k of ['pols', 'po20', 'pocs', 'rpo']) {
    await page.click('th[data-ss-h="' + k + '"]'); await page.waitForTimeout(600);
    const ord = await page.evaluate(k => [...document.querySelectorAll('tr[data-ss-row]')].map(tr => { const R = window.__ssRows[tr.getAttribute('data-ss-row')]; return R ? (R[k] == null ? null : R[k]) : null; }), k);
    const vals = ord.filter(v => v != null), sorted = vals.every((v, i) => i === 0 || vals[i - 1] >= v), blanksLast = ord.indexOf(null) < 0 || ord.slice(ord.indexOf(null)).every(v => v == null);
    ok(vals.length > 0 && sorted && blanksLast, k + ' sorts by the profit taker, highest first (' + vals.slice(0, 3).map(v => v.toFixed(2)).join(', ') + ' …; ' + (ord.length - vals.length) + ' blank)');
    await page.click('th[data-ss-h="' + k + '"]'); await page.waitForTimeout(300); await page.click('th[data-ss-h="' + k + '"]'); await page.waitForTimeout(300); }
  ok(writes === 0 && errs.length === 0, 'writes blocked ' + writes + ', page errors ' + errs.length + (errs[0] ? ': ' + errs[0] : ''));
  fs.writeFileSync(OUT, JSON.stringify({ cap, beta: J, W, BD, LD, csDay }));
  console.log(fails.length ? `\n${fails.length} of ${checks} checks FAILED` : `\nall ${checks} checks passed`, '(' + Object.keys(cap.rows).length + ' rows, ' + n + ' cells, edge ' + edgeN + ', late ' + oldN + ')');
  await br.close(); process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error('ERR', e.stack); process.exit(2); });

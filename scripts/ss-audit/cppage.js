// v762: the Choppiness group on the page. Loads Stock Selection (All tab), keeps the rpc chop_read reply the page used, then reads every
// row's Choppiness cells (text, data attributes, hover, the top line's colour, greying) in one evaluate, and checks each against this
// script's own mapping of the reply (written from the column definitions, not from the page): the 8 Standard columns in order between
// Relative close → high and Last, no Back and forth column left, the date lines (Previous day, Last session, Current session with
// "so far" / "latest session"), the fold heading, the plain-words box, the footer line, colours by the lab's words, no sideways scroll.
//   node cppage.js [dist] [out.json]        W=390 for a phone (folded: Choppiness (20 days) only). CPREPLY=file serves chop_read from a file.
//   CONTROL=swap maps Last session and Previous day the wrong way round: the cell check must fail.
const { chromium, URL, serveDist } = require('./lib'); const fs = require('fs');
const USE_DIST = process.argv[2] === 'dist', OUT = process.argv[3] || '/tmp/cppage.json', W = +(process.env.W || 1280), PHONE = W < 600;
const fails = []; let checks = 0; const ok = (c, m) => { checks++; if (!c) { fails.push(m); console.log('FAIL', m); } else if (process.env.V) console.log('ok  ', m); };
const STD = ['cp20', 'cp10', 'cp5', 'cp3', 'cpprev', 'cpls', 'cpcs', 'cpu'];
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = d => { const x = new Date(d + 'T12:00:00Z'); return DOW[x.getUTCDay()] + ' ' + x.getUTCDate() + ' ' + MON[x.getUTCMonth()]; };
const f2 = v => v == null ? '–' : (+v).toFixed(2);
const word = c => c == null ? 'n/a' : c >= 80 ? 'much choppier than usual' : c >= 65 ? 'choppier than usual' : c <= 20 ? 'much cleaner (more one-way) than usual' : c <= 35 ? 'cleaner (more one-way) than usual' : 'about usual';
const band = c => c == null ? 'none' : c >= 80 ? 'red' : c >= 65 ? 'gold' : c <= 35 ? 'blue' : 'plain';
// this script's mapping: which stored object each column shows, and the date it is for
function expect(r) {
  const T = r.today, Y = r.yesterday, P = r.aqa_prev, done = T.status === 'complete', E = {};
  E.cpls = { o: done ? T : Y, d: done ? T.date : Y.date };
  const pv = done ? Y : P; if (pv) E.cpprev = { o: pv, d: pv.date };
  if (T.status === 'no session today') E.cpcs = { o: Y, d: Y.date };
  else E.cpcs = { o: (T.chop != null || T.eff != null) ? T : null, d: T.date, prog: !done };
  for (const w of [20, 10, 5, 3]) { const o = r.last[String(w)]; if (o) { E['cp' + w] = { o }; E['cpa' + w] = { o: o.across_days }; } }
  E.cpu = { u: r.usual };
  if (process.env.CONTROL === 'swap') { const x = E.cpls; E.cpls = E.cpprev || x; E.cpprev = x; }   // control: the two finished sessions swapped (must fail)
  return E;
}
(async () => {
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
  await page.addInitScript(() => { try { ['ss_fold', 'ss_view'].forEach(k => localStorage.removeItem(k)); localStorage.setItem('ss_list', '5'); } catch (e) {} });
  await page.goto(URL, { waitUntil: 'load' }); await page.fill('input', 'BT'); await page.click('text=ENTER'); await page.waitForTimeout(2500);
  await page.evaluate(() => { window.location.hash = '#stockselection'; });
  await page.waitForFunction(() => { const R = window.__ssRows ? Object.values(window.__ssRows) : []; return R.length > 250 && R.filter(r => r.cp20 != null).length > 250; }, null, { timeout: 120000 });
  await page.waitForTimeout(1500);
  const cap = await page.evaluate(() => {
    const hk = [...document.querySelectorAll('tr[data-ss-hrow] th')].map(th => th.getAttribute('data-ss-h'));
    const hd = {}; document.querySelectorAll('[data-ss-hd]').forEach(x => { hd[x.getAttribute('data-ss-hd')] = x.textContent; });
    const rows = {}; document.querySelectorAll('tr[data-ss-row]').forEach(tr => { const t = tr.getAttribute('data-ss-row'), R = window.__ssRows[t], cells = {};
      [...tr.children].forEach((td, i) => { const k = hk[i]; if (!k || !/^cp/.test(k)) return;
        const divs = [...td.children].filter(x => x.tagName === 'DIV');
        cells[k] = { lines: divs.map(x => x.textContent), text: td.textContent, title: td.getAttribute('title') || '', op: getComputedStyle(td).opacity,
          col: divs[0] ? getComputedStyle(divs[0]).color : getComputedStyle(td).color }; });
      rows[t] = { cpOld: !!R.cpOld, cpMiss: R.cpMiss || null, cells }; });
    const band = [...document.querySelectorAll('[data-ss-gh]')].map(x => x.textContent);
    const de = document.documentElement;
    return { hk: hk.filter(Boolean), hd, rows, band, sw: de.scrollWidth, cw: de.clientWidth,
      foot: (document.body.innerText.match(/Choppiness: [^\n]*/) || [''])[0],
      todayEt: new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date()) };
  });
  await page.click('[data-testid="ss-defs-btn"]'); await page.waitForTimeout(300);
  const ex = await page.evaluate(() => ({ cp: !!document.querySelector('[data-testid="ss-cp-explain"]'), bf: !!document.querySelector('[data-testid="ss-bf-explain"]'),
    defs: (document.querySelector('[data-testid="ss-defs"]') || {}).innerText || '' }));
  const J = JSON.parse(reply || 'null'); const RR = {}; ((J && J.rows) || []).forEach(a => { RR[a[0]] = a; });
  ok(J && J.meta && J.rows && J.rows.length > 250, 'chop_read answered: ' + (J ? J.rows.length + ' rows, run ' + (J.meta && J.meta.made) : 'nothing'));
  const shown = cap.hk.filter(k => /^cp/.test(k));
  ok(!cap.hk.some(k => /^(bf|sw\d|rbf)/.test(k)), 'no Back and forth column on screen');
  if (PHONE) ok(JSON.stringify(shown) === JSON.stringify(['cp20']), 'phone: folded to Choppiness (20 days) (' + shown.join(',') + ')');
  else { ok(JSON.stringify(shown) === JSON.stringify(STD), 'Standard: the ' + STD.length + ' columns in order (' + shown.join(',') + ')');
    const i0 = cap.hk.indexOf('cp20'); ok(cap.hk[i0 - 1] === 'wrch' && cap.hk[i0 + STD.length] === 'btprev', 'between Relative close → high and the Beta return group (v767) (' + cap.hk[i0 - 1] + ', ' + cap.hk[i0 + STD.length] + ')'); }
  ok(cap.band.some(b => /^Choppiness \(8\)|^Chop \(8\)/.test(b)) && !cap.band.some(b => /Back and forth|B&F/.test(b)), 'fold headings: ' + cap.band.filter(b => /Chop|Back|B&F/.test(b)).join(' | '));
  if (!PHONE) {
    // date lines: the most common date among the rows, with "so far" / "latest session" on the current session
    const common = k => { const c = {}; Object.keys(cap.rows).forEach(t => { const a = RR[t]; if (!a || !a[5]) return; const e = expect(a[5])[k]; if (e && e.d) c[e.d] = (c[e.d] || 0) + 1; });
      return Object.keys(c).sort((a, b) => c[b] - c[a])[0]; };
    for (const k of ['cpprev', 'cpls', 'cpcs']) { const d = common(k), want = day(d) + (k === 'cpcs' ? (d !== cap.todayEt ? ' · latest session' : (Object.keys(cap.rows).some(t => RR[t] && RR[t][5] && expect(RR[t][5]).cpcs.d === d && expect(RR[t][5]).cpcs.prog) ? ' · so far' : '')) : '');
      ok((cap.hd[k] || '') === want, 'date line ' + k + ': "' + cap.hd[k] + '" (want "' + want + '")'); }
  }
  // every cell against the mapping
  let n = 0, bad = []; const colByBand = {};
  for (const [t, row] of Object.entries(cap.rows)) {
    const a = RR[t], r = a && a[5]; const E = r ? expect(r) : {};
    for (const [k, c] of Object.entries(row.cells)) { n++;
      let want;
      if (!r) want = { lines: [], text: '–' };
      else if (k === 'cpu') { const u = E.cpu.u; want = u.eff == null ? { text: '–' } : { lines: [f2(u.eff) + ' · ' + f2(u.ovl), u.sessions + ' sessions'] }; }
      else { const e = E[k], o = e && e.o; if (!o || (o.chop == null && o.eff == null)) want = { text: '–' };
        else { const own = e.d && cap.hd[k] && !cap.hd[k].startsWith(day(e.d)) ? ' ' + day(e.d) : '';
          want = { lines: [(o.chop == null ? '–' : String(Math.round(o.chop))) + own, f2(o.eff) + ' · ' + f2(o.ovl)] };
          const b = band(o.chop); (colByBand[b] = colByBand[b] || {})[c.col] = ((colByBand[b] || {})[c.col] || 0) + 1;
          if (!c.title.includes('chop score ' + (o.chop == null ? '–' : Math.round(o.chop)) + ' (' + word(o.chop) + ')')) bad.push([t, k, 'hover', c.title.slice(0, 90)]);
          // v763: the percentiles' history named (all it has under 250), and why a score is missing
          const us = r.usual && r.usual.sessions, hist = us != null && us < 250 ? 'its previous ' + us + ' sessions (all it has)' : 'its previous 250 sessions';
          if (!c.title.includes('percentile of ' + hist + ')')) bad.push([t, k, 'hover history', c.title.slice(0, 160)]);
          if ((o.chop == null) !== c.title.includes('no chop score: the percentiles need at least 20 earlier sessions')) bad.push([t, k, 'hover no-score reason', c.title.slice(0, 160)]); } }
      const got = want.lines ? c.lines : null;
      if (want.lines ? JSON.stringify(got) !== JSON.stringify(want.lines) : c.text.trim() !== want.text) bad.push([t, k, JSON.stringify(want.lines ? got : c.text), JSON.stringify(want.lines || want.text)]);
      const tick = !!(r && r.usual && r.usual.ovl != null && r.usual.ovl >= 8);   // v763: tick-bound names (BIL, SGOV) greyed with a note
      const shouldGrey = !!(r && (a[3] || tick || (J.meta && Date.parse(a[2]) < Date.parse(J.meta.made) - 60000)));
      if (r && c.text.trim() !== '–' && tick !== c.title.includes('measure one-cent ticks')) bad.push([t, k, 'tick note', String(tick)]);
      if (r && c.text.trim() !== '–' && (c.op === '0.55') !== shouldGrey) bad.push([t, k, 'greying ' + c.op, String(shouldGrey)]); } }
  ok(bad.length === 0, n + ' cells against the mapping of the reply: ' + bad.length + ' mismatches' + (bad.length ? ' e.g. ' + JSON.stringify(bad.slice(0, 4)) : ''));
  const bands = Object.keys(colByBand), oneEach = bands.every(b => Object.keys(colByBand[b]).length === 1);
  const distinct = new Set(bands.map(b => Object.keys(colByBand[b])[0])).size === bands.length;
  ok(oneEach && distinct, 'colours: one per band, bands distinct ' + JSON.stringify(colByBand));
  if (!PHONE) ok(ex.cp && !ex.bf, 'plain-words box for Choppiness, none for Back and forth');
  ok(!/Back and forth/.test(ex.defs) || PHONE, 'definitions do not mention Back and forth');
  ok(/Choppiness: the research lab’s choppiness code \(v1\) run by this app, /.test(cap.foot), 'footer: ' + cap.foot.slice(0, 160));
  ok(cap.sw <= cap.cw + 1, 'no sideways page scroll (' + cap.sw + ' / ' + cap.cw + ')');
  if (!PHONE) {   // v763: Usual choppiness sorts by the usual overlap, highest first (blanks last); the order read with the values, one evaluate
    await page.click('th[data-ss-h="cpu"]'); await page.waitForTimeout(600);
    const ord = await page.evaluate(() => [...document.querySelectorAll('tr[data-ss-row]')].map(tr => { const R = window.__ssRows[tr.getAttribute('data-ss-row')]; return R ? R.cpuO : null; }));
    const vals = ord.filter(v => v != null), sorted = vals.every((v, i) => i === 0 || vals[i - 1] >= v), blanksLast = ord.indexOf(null) < 0 || ord.slice(ord.indexOf(null)).every(v => v == null);
    ok(vals.length > 250 && sorted && blanksLast, 'Usual choppiness sorts by the usual overlap, highest first (' + vals.slice(0, 3).join(', ') + ' …; ' + (ord.length - vals.length) + ' blank)'); }
  ok(writes === 0 && errs.length === 0, 'writes blocked ' + writes + ', page errors ' + errs.length + (errs[0] ? ': ' + errs[0] : ''));
  fs.writeFileSync(OUT, JSON.stringify({ cap, chop: J, W }));
  console.log(fails.length ? `\n${fails.length} of ${checks} checks FAILED` : `\nall ${checks} checks passed`, '(' + Object.keys(cap.rows).length + ' rows, ' + n + ' cells)');
  await br.close(); process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error('ERR', e.stack); process.exit(2); });

// v767: the Beta return group on the page. Loads Stock Selection (All tab), keeps the rpc beta_read reply the page used, then reads every
// row's Beta return cells (text of both lines, hover, the top line's colour) in one evaluate and checks each against this script's own
// mapping of the reply (written from the column definitions, not from the page): the two Standard columns in order between Usual
// choppiness and Last, the date lines (the two newest stored bot days), the fold heading, the plain-words box, the footer line, sorting
// by the return (blanks last), no sideways scroll, nothing written.
//   node btpage.js [dist] [out.json]        W=390 for a phone (folded: Last session beta return only). BTREPLY=file serves beta_read from a file.
//   CONTROL=swap maps Last session and Previous day the wrong way round: the cell check must fail.
const { chromium, URL, serveDist } = require('./lib'); const fs = require('fs');
const USE_DIST = process.argv[2] === 'dist', OUT = process.argv[3] || '/tmp/btpage.json', W = +(process.env.W || 1280), PHONE = W < 600;
const fails = []; let checks = 0; const ok = (c, m) => { checks++; if (!c) { fails.push(m); console.log('FAIL', m); } else if (process.env.V) console.log('ok  ', m); };
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = d => { const x = new Date(d + 'T12:00:00Z'); return DOW[x.getUTCDay()] + ' ' + x.getUTCDate() + ' ' + MON[x.getUTCMonth()]; };
const usd = v => (v < 0 ? '-' : '') + '$' + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: Math.abs(v) < 1 ? 4 : 2, maximumFractionDigits: Math.abs(v) < 1 ? 4 : 2 });
(async () => {
  const br = await chromium.launch({ args: ['--no-sandbox', '--disable-gpu'] });
  const ctx = await br.newContext(PHONE ? { viewport: { width: W, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : { viewport: { width: W, height: 900 } });
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e)));
  if (USE_DIST) await serveDist(page);
  let reply = null, writes = 0;
  await page.route('https://haeqzegdlwryvaecanrn.supabase.co/**', async r => { const q = r.request();
    if (/rpc\/beta_read\b/.test(q.url())) { if (process.env.BTREPLY) { reply = fs.readFileSync(process.env.BTREPLY, 'utf8'); return r.fulfill({ status: 200, contentType: 'application/json', body: reply }); }
      const resp = await r.fetch(); const b = await resp.text(); reply = b; return r.fulfill({ response: resp, body: b }); }
    if (['GET', 'HEAD', 'OPTIONS'].includes(q.method()) || /rpc\/(get_app_client_keys|wholeday_recent2?|wholeday_usual|data_freshness|gamma_read|chop_read|beta_read)\b/.test(q.url())) return r.continue();
    writes++; return r.abort(); });
  await page.addInitScript(() => { try { ['ss_fold', 'ss_view'].forEach(k => localStorage.removeItem(k)); localStorage.setItem('ss_list', '5'); } catch (e) {} });
  await page.goto(URL, { waitUntil: 'load' }); await page.fill('input', 'BT'); await page.click('text=ENTER'); await page.waitForTimeout(2500);
  await page.evaluate(() => { window.location.hash = '#stockselection'; });
  await page.waitForFunction(() => { const R = window.__ssRows ? Object.values(window.__ssRows) : []; return R.length > 250 && window.__ssBt && R.filter(r => r.btlsNote).length > 250; }, null, { timeout: 120000 });
  await page.waitForTimeout(1500);
  const cap = await page.evaluate(() => {
    const hk = [...document.querySelectorAll('tr[data-ss-hrow] th')].map(th => th.getAttribute('data-ss-h'));
    const hd = {}; document.querySelectorAll('[data-ss-hd]').forEach(x => { hd[x.getAttribute('data-ss-hd')] = x.textContent; });
    const rows = {}; document.querySelectorAll('tr[data-ss-row]').forEach(tr => { const t = tr.getAttribute('data-ss-row'), cells = {};
      [...tr.children].forEach((td, i) => { const k = hk[i]; if (k !== 'btls' && k !== 'btprev') return;
        const divs = [...td.children].filter(x => x.tagName === 'DIV');
        cells[k] = { lines: divs.map(x => x.textContent), text: td.textContent, title: td.getAttribute('title') || '', col: divs[0] ? getComputedStyle(divs[0]).color : null }; });
      rows[t] = { extra: !!(window.__ssRows[t] || {}).extra, cells }; });
    const band = [...document.querySelectorAll('[data-ss-gh]')].map(x => x.textContent);
    const de = document.documentElement;
    return { hk: hk.filter(Boolean), hd, rows, band, sw: de.scrollWidth, cw: de.clientWidth, foot: (document.body.innerText.match(/Beta return: [^\n]*/) || [''])[0] };
  });
  await page.click('[data-testid="ss-defs-btn"]'); await page.waitForTimeout(300); await page.click('[data-testid="ss-xp-all"]'); await page.waitForTimeout(600);   // v770: the explainer, every group open
  const ex = await page.evaluate(() => ({ bt: !!document.querySelector('[data-testid="ss-bt-explain"]'), btText: (document.querySelector('[data-testid="ss-bt-explain"]') || {}).innerText || '', defs: (document.querySelector('[data-testid="ss-defs"]') || {}).innerText || '' }));
  const J = JSON.parse(reply || 'null'); const S = J ? J.sessions : []; const RR = {};
  ((J && J.rows) || []).forEach(a => { (RR[a[0]] = RR[a[0]] || {})[a[1]] = a; });
  ok(J && J.rows && J.rows.length > 0, 'beta_read answered: ' + (J ? J.rows.length + ' rows, bot days ' + S.join(', ') : 'nothing'));
  const shown = cap.hk.filter(k => k === 'btls' || k === 'btprev');
  if (PHONE) ok(JSON.stringify(shown) === JSON.stringify(['btls']), 'phone: folded to Last session beta return (' + shown.join(',') + ')');
  else { ok(JSON.stringify(shown) === JSON.stringify(['btprev', 'btls']), 'Standard: Previous day, Last session (' + shown.join(',') + ')');
    const i0 = cap.hk.indexOf('btprev'); ok(cap.hk[i0 - 1] === 'efu' && cap.hk[i0 + 2] === 'last', 'between Usual choppiness and Last (' + cap.hk[i0 - 1] + ', ' + cap.hk[i0 + 2] + ')');
    const ss = S.length === 1 ? [null, S[0]] : S;
    ok((cap.hd.btls || '') === day(ss[1]) && (ss[0] ? (cap.hd.btprev || '') === day(ss[0]) : !cap.hd.btprev), 'date lines: "' + cap.hd.btprev + '", "' + cap.hd.btls + '" (bot days ' + ss.join(', ') + ')'); }
  ok(cap.band.some(b => /^Beta return \(2\)|^Beta \(2\)/.test(b)), 'fold heading: ' + cap.band.filter(b => /Beta/.test(b)).join(' | '));
  // every cell against the mapping of the reply
  const ss = S.length === 1 ? [null, S[0]] : S, swap = process.env.CONTROL === 'swap';
  let n = 0, bad = [], col = { pos: {}, zero: {} };
  for (const [t, row] of Object.entries(cap.rows)) for (const [k, c] of Object.entries(row.cells)) { n++;
    const d = ss[(k === 'btls') !== swap ? 1 : 0], a = d && RR[t] ? RR[t][d] : null;
    let want, hov = [];
    if (!d) { want = { text: '–' }; hov = ['No Beta return stored yet']; }
    else if (!a) { want = { text: '–' }; hov = ['No Beta return for ' + day(d) + ' for this name']; }
    else if (a[19]) { want = { text: '–' }; hov = ['no Beta return: ' + a[19]]; }
    else { const net = a[2], cyc = a[4];
      want = { lines: [net == null ? '–' : (net * 100).toFixed(2) + '%', cyc + ' cycle' + (cyc === 1 ? '' : 's')] };
      hov = [cyc + ' cycle' + (cyc === 1 ? '' : 's') + ', profit ' + usd(a[5]) + ', fees ' + usd(a[6]) + ' ($0.70 a cycle)', 'fee $0.70 a cycle', 'average capital in use ' + usd(a[7]) + ' (most at once ' + usd(a[8]) + ')',
        net == null ? 'no return: less than $250 in use on average' : 'return ' + (a[3] * 100).toFixed(2) + '% before fees, ' + (net * 100).toFixed(2) + '% after',
        a[9] ? a[9] + ' lot' + (a[9] === 1 ? '' : 's') + ' still open at 8 pm: cost ' + usd(a[10]) : 'no lots open at 8 pm', 'Bot day 8 pm ', ' → 8 pm ' + day(d) + ' ET'];
      if (a[18]) hov.push(a[18]);
      if (c.col) (net != null && net > 0 ? col.pos : col.zero)[c.col] = 1; }
    const got = want.lines ? JSON.stringify(c.lines) : c.text.trim();
    if (got !== (want.lines ? JSON.stringify(want.lines) : want.text)) bad.push([t, k, got, want.lines || want.text]);
    for (const h of hov) if (!c.title.includes(h)) { bad.push([t, k, 'hover lacks: ' + h, c.title.slice(0, 120)]); break; } }
  // v769: the stored fee is $0.70 a completed cycle (cycles/beta_rank.py v2); rows of the v1 run ($0.005 a share sold) fail here
  const fv = ((J && J.rows) || []).filter(a => !a[19] && a[4] != null && Math.abs(+a[6] - 0.70 * a[4]) > 0.006);
  ok(fv.length === 0, 'stored fees = $0.70 x cycles: ' + fv.length + ' rows differ' + (fv.length ? ' e.g. ' + fv.slice(0, 3).map(a => a[0] + ' ' + a[1] + ' fees ' + a[6] + ' cycles ' + a[4]).join('; ') : ''));
  ok(/less a fee of \$0\.70 for each cycle/.test(ex.defs) && (PHONE || /less a fee of \$0\.70 for each cycle/.test(ex.bt ? ex.btText : '')), 'definitions and plain words say $0.70 a cycle');
  ok(bad.length === 0, n + ' cells against the mapping of the reply: ' + bad.length + ' mismatches' + (bad.length ? ' e.g. ' + JSON.stringify(bad.slice(0, 3)) : ''));
  ok(Object.keys(col.pos).length <= 1 && Object.keys(col.zero).length <= 1 && Object.keys(col.pos)[0] !== Object.keys(col.zero)[0], 'colours: one for a return above 0, another for none ' + JSON.stringify(col));
  if (!PHONE) ok(ex.bt, 'plain-words box for Beta return');
  ok(/Beta return: the cycles bot simulator \(a level every 0\.5%, sold 1\.5% above, \$500 a level, 8 pm to 8 pm ET\) run by this app /.test(cap.foot) || !J.meta, 'footer: ' + cap.foot.slice(0, 200));
  ok(cap.sw <= cap.cw + 1, 'no sideways page scroll (' + cap.sw + ' / ' + cap.cw + ')');
  if (!PHONE) {   // sorting by the return after fees, highest first, blanks last; the order read with the values in one evaluate
    await page.click('th[data-ss-h="btls"]'); await page.waitForTimeout(600);
    const ord = await page.evaluate(() => [...document.querySelectorAll('tr[data-ss-row]')].map(tr => { const R = window.__ssRows[tr.getAttribute('data-ss-row')]; return R ? (R.btls == null ? null : R.btls) : null; }));
    const vals = ord.filter(v => v != null), sorted = vals.every((v, i) => i === 0 || vals[i - 1] >= v), blanksLast = ord.indexOf(null) < 0 || ord.slice(ord.indexOf(null)).every(v => v == null);
    ok(vals.length > 0 && sorted && blanksLast, 'Last session beta return sorts by the return, highest first (' + vals.slice(0, 3).map(v => v.toFixed(2)).join(', ') + ' …; ' + (ord.length - vals.length) + ' blank)'); }
  ok(writes === 0 && errs.length === 0, 'writes blocked ' + writes + ', page errors ' + errs.length + (errs[0] ? ': ' + errs[0] : ''));
  fs.writeFileSync(OUT, JSON.stringify({ cap, beta: J, W }));
  console.log(fails.length ? `\n${fails.length} of ${checks} checks FAILED` : `\nall ${checks} checks passed`, '(' + Object.keys(cap.rows).length + ' rows, ' + n + ' cells)');
  await br.close(); process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error('ERR', e.stack); process.exit(2); });

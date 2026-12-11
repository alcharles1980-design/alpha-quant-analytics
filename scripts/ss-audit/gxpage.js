// v760 (v761: call and put levels): the GEX & gamma and Options implied volatility groups on the page. Loads Stock Selection (All tab), keeps the rpc gamma_read reply
// the page used, then reads every row's cells of the two groups (text, data attributes, hover) in one evaluate together with the row's Last,
// and checks the page's own wiring: the 29 Standard columns in order after Current regime × usual, their date lines (the expiry, 0DTE on
// the day), the two fold headings, the plain-words boxes, the footer line, the health line's "Options gamma" row, no sideways scroll.
// Writes the capture for gxcheck.py (an independent recompute of every cell from the reply).   node gxpage.js [dist] [out.json]
// W=390 for a phone (the groups folded: one column each). GXREPLY=file serves gamma_read from a file (a dry run not yet published).
const { chromium, URL, serveDist } = require('./lib'); const fs = require('fs');
const USE_DIST = process.argv[2] === 'dist', OUT = process.argv[3] || '/tmp/gxpage.json', W = +(process.env.W || 1280), PHONE = W < 600;
const fails = []; let checks = 0; const ok = (c, m) => { checks++; if (!c) { fails.push(m); console.log('FAIL', m); } else if (process.env.V) console.log('ok  ', m); };
const STD = ['gxs', 'gxf', 'gx1', 'gx2', 'gx3', 'gxc1', 'gxc2', 'gxc3', 'gxp1', 'gxp2', 'gxp3', 'gxn', 'g2s', 'g2f', 'g21', 'g22', 'g23', 'g2c1', 'g2c2', 'g2c3', 'g2p1', 'g2p2', 'g2p3', 'ivn', 'ivsd', 'ivst', 'iv2', 'iv2sd', 'iv2st'];   // v761
(async () => {
  const br = await chromium.launch({ args: ['--no-sandbox', '--disable-gpu'] });
  const ctx = await br.newContext(PHONE ? { viewport: { width: W, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : { viewport: { width: W, height: 900 } });
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e)));
  if (USE_DIST) await serveDist(page);
  let gamReply = null, writes = 0;
  await page.route('https://haeqzegdlwryvaecanrn.supabase.co/**', async r => { const q = r.request();
    if (/rpc\/gamma_read\b/.test(q.url())) { if (process.env.GXREPLY) { gamReply = fs.readFileSync(process.env.GXREPLY, 'utf8'); return r.fulfill({ status: 200, contentType: 'application/json', body: gamReply }); }
      const resp = await r.fetch(); const b = await resp.text(); gamReply = b; return r.fulfill({ response: resp, body: b }); }
    if (['GET', 'HEAD', 'OPTIONS'].includes(q.method()) || /rpc\/(get_app_client_keys|wholeday_recent2?|wholeday_usual|data_freshness|gamma_read|chop_read|beta_read)\b/.test(q.url())) return r.continue();
    writes++; return r.abort(); });
  await page.addInitScript(() => { try { ['ss_fold', 'ss_view'].forEach(k => localStorage.removeItem(k)); localStorage.setItem('ss_list', '5'); } catch (e) {} });
  await page.goto(URL, { waitUntil: 'load' }); await page.fill('input', 'BT'); await page.click('text=ENTER'); await page.waitForTimeout(2500);
  await page.evaluate(() => { window.location.hash = '#stockselection'; });
  await page.waitForFunction(() => { const R = window.__ssRows ? Object.values(window.__ssRows) : []; return R.length > 270 && R.filter(r => r.last != null).length > 270 && R.filter(r => r.gxs).length > 250; }, null, { timeout: 120000 });
  await page.waitForTimeout(1500);
  // the rows and the DOM in one evaluate, so Last and the cells are of the same moment (CLAUDE.md 5.7a)
  const cap = await page.evaluate(() => {
    const hk = [...document.querySelectorAll('tr[data-ss-hrow] th')].map(th => th.getAttribute('data-ss-h'));
    const hd = {}; document.querySelectorAll('[data-ss-hd]').forEach(x => { hd[x.getAttribute('data-ss-hd')] = x.textContent; });
    const hh = {}; document.querySelectorAll('tr[data-ss-hrow] th[data-ss-h]').forEach(th => { hh[th.getAttribute('data-ss-h')] = th.childNodes[0] ? th.childNodes[0].textContent : th.textContent; });
    const rows = {}; document.querySelectorAll('tr[data-ss-row]').forEach(tr => { const t = tr.getAttribute('data-ss-row'), R = window.__ssRows[t], cells = {};
      [...tr.children].forEach((td, i) => { const k = hk[i]; if (!k || !/^(gx|g2|iv)/.test(k)) return; const a = {}; [...td.querySelectorAll('*'), td].forEach(el => [...el.attributes].forEach(at => { if (/^data-ss-/.test(at.name)) a[at.name] = at.value; }));
        cells[k] = { text: td.textContent, attrs: a, title: td.getAttribute('title') || '', op: getComputedStyle(td).opacity,
          col: td.firstElementChild ? getComputedStyle(td.firstElementChild).color : getComputedStyle(td).color }; });
      rows[t] = { last: R.last, gxS0: R.gxS0, gxLx: R.gxLx, gxOld: !!R.gxOld, gxMiss: R.gxMiss || null, cells }; });
    const band = [...document.querySelectorAll('[data-ss-gh]')].map(x => x.textContent);
    const de = document.documentElement;
    return { hk: hk.filter(Boolean), hd, hh, rows, band, sw: de.scrollWidth, cw: de.clientWidth,
      gx: !!document.querySelector('[data-testid="ss-gx-explain"]'), iv: !!document.querySelector('[data-testid="ss-iv-explain"]'),
      foot: [...document.querySelectorAll('div')].map(d => d.textContent).find(t => /^Options gamma(,| and) implied vol/.test(t)) || (document.body.innerText.match(/Options gamma(,| and) implied vol[^\n]*/) || [''])[0],
      health: window.__ssFresh && window.__ssFresh.rows && window.__ssFresh.rows.gamma || null, todayEt: new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date()) };
  });
  // the definitions box shows the plain-words boxes only when opened
  await page.click('[data-testid="ss-defs-btn"]'); await page.waitForTimeout(300); await page.click('[data-testid="ss-xp-all"]'); await page.waitForTimeout(600);   // v770: the explainer, every group open
  const ex = await page.evaluate(() => ({ gx: !!document.querySelector('[data-testid="ss-gx-explain"]'), iv: !!document.querySelector('[data-testid="ss-iv-explain"]') }));
  const G = JSON.parse(gamReply || 'null');
  ok(G && G.meta && G.rows && G.rows.length > 270, 'gamma_read answered: ' + (G ? G.rows.length + ' rows, run ' + (G.meta && G.meta.made) : 'nothing'));
  const shown = cap.hk.filter(k => /^(gx|g2|iv)/.test(k));
  if (PHONE) ok(JSON.stringify(shown) === JSON.stringify(['gxs', 'ivn']), 'phone: folded to Gamma state and Implied vol (' + shown.join(',') + ')');
  else { ok(JSON.stringify(shown) === JSON.stringify(STD), 'Standard: the ' + STD.length + ' columns in order (' + shown.join(',') + ')');
    const i0 = cap.hk.indexOf('gxs'); ok(cap.hk[i0 - 1] === 'wrxl' && cap.hk[i0 + STD.length] === 'enext', 'between Current regime × usual and Next earnings (v782) (v780)'); }
  ok(cap.band.some(b => /^GEX & gamma \(\d+\)|^GEX \(\d+\)/.test(b)) && cap.band.some(b => /^Options implied volatility \(\d+\)|^Opt IV \(\d+\)/.test(b)), 'fold headings: ' + cap.band.filter(b => /GEX|IV/.test(b)).join(' | '));
  for (const k of shown) { const d = cap.hd[k] || ''; ok(/^exp\. (Mon|Tue|Wed|Thu|Fri) \d{1,2} [A-Z][a-z]{2}( · 0DTE)?$/.test(d), 'date line ' + k + ': "' + d + '"'); }
  ok(ex.gx && ex.iv, 'plain-words boxes in the definitions');
  ok(/Options gamma(,| and) implied vol[^:]*: the research lab’s gamma code run by this app, /.test(cap.foot), 'footer: ' + cap.foot.slice(0, 160));
  ok(cap.sw <= cap.cw + 1, 'no sideways page scroll (' + cap.sw + ' / ' + cap.cw + ')');
  ok(writes === 0 && errs.length === 0, 'writes blocked ' + writes + ', page errors ' + errs.length + (errs[0] ? ': ' + errs[0] : ''));
  fs.writeFileSync(OUT, JSON.stringify({ cap, gam: G, W }));
  console.log(fails.length ? `\n${fails.length} of ${checks} checks FAILED` : `\nall ${checks} checks passed`, '(capture: ' + OUT + ', ' + Object.keys(cap.rows).length + ' rows)');
  await br.close(); process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error('ERR', e.stack); process.exit(2); });

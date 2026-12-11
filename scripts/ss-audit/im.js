// v780: the Options implied moves group (nearest expiry, weeks 1-4). Loads Stock Selection (All tab), keeps the rpc gamma_read reply the page used, reads every row's
// fifteen cells (data attributes, text, hover) together with the row's Last in one evaluate, and recomputes each cell independently from the
// reply: move % = iv × √(sessions / 252), one day = iv × √(1.3 / 252), dollars = Last × move, upper / lower = Last ± dollars. Also the
// Standard order (after Straddle move, second expiry; before Next earnings), the date lines, the fold heading, the plain words, sorting,
// no sideways scroll, no writes.   node im.js [dist]   (W=390 for a phone; GXREPLY=file serves gamma_read from a file)
const { chromium, URL, serveDist } = require('./lib'); const fs = require('fs');
const USE_DIST = process.argv[2] === 'dist', W = +(process.env.W || 1280), PHONE = W < 600;
const fails = []; let checks = 0; const ok = (c, m) => { checks++; if (!c) { fails.push(m); console.log('FAIL', m); } else if (process.env.V) console.log('ok  ', m); };
const KS = ['imxi', 'imx', 'imxr'].concat(...[1, 2, 3, 4].map(n => ['iw' + n + 'i', 'iw' + n, 'iw' + n + 'r']));
const near = (a, b, t) => a != null && b != null && Math.abs(a - b) <= t * Math.max(1, Math.abs(b));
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
  await page.waitForFunction(() => document.querySelector('th[data-ss-h="imx"]') && document.querySelectorAll('tr[data-ss-row]').length > 270, null, { timeout: 60000 });   // the table drawn, not only the rows built
  await page.waitForTimeout(1500);
  const grab = () => page.evaluate(() => {
    const hk = [...document.querySelectorAll('tr[data-ss-hrow] th')].map(th => th.getAttribute('data-ss-h'));
    const hd = {}; document.querySelectorAll('[data-ss-hd]').forEach(x => { hd[x.getAttribute('data-ss-hd')] = x.textContent; });
    const rows = {}, order = [];
    document.querySelectorAll('tr[data-ss-row]').forEach(tr => { const t = tr.getAttribute('data-ss-row'), R = window.__ssRows[t], cells = {}; order.push(t);
      [...tr.children].forEach((td, i) => { const k = hk[i]; if (!k || !/^(im|iw\d)/.test(k)) return; const a = {};
        [...td.querySelectorAll('*'), td].forEach(el => [...el.attributes].forEach(at => { if (/^data-ss-/.test(at.name)) a[at.name] = at.value; }));
        cells[k] = { text: td.textContent, attrs: a, title: td.getAttribute('title') || '', op: getComputedStyle(td).opacity }; });
      rows[t] = { last: R.last, gxS0: R.gxS0, gxOld: !!R.gxOld, cells }; });
    const band = [...document.querySelectorAll('[data-ss-gh]')].map(x => x.textContent);
    const de = document.documentElement;
    return { hk: hk.filter(Boolean), hd, rows, order, band, sw: de.scrollWidth, cw: de.clientWidth };
  });
  const cap = await grab();
  const G = JSON.parse(gamReply || 'null'); const RR = {}; ((G && G.rows) || []).forEach(a => { RR[a[0]] = a; });
  ok(G && G.rows && G.rows.length > 270, 'gamma_read answered: ' + (G ? G.rows.length + ' rows' : 'nothing'));
  const shown = cap.hk.filter(k => /^(im|iw\d)/.test(k));
  if (PHONE) ok(JSON.stringify(shown) === JSON.stringify(['imx']), 'phone: folded to Implied move to the nearest expiry (' + shown.join(',') + ')');
  else { ok(JSON.stringify(shown) === JSON.stringify(KS), 'Standard: the 15 columns in order (' + shown.join(',') + ')');
    const i0 = cap.hk.indexOf('imxi'); ok(cap.hk[i0 - 1] === 'iv2st' && cap.hk[i0 + KS.length] === 'enext', 'between Straddle move, second expiry and Next earnings'); }
  ok(cap.band.some(b => /^Options implied moves \(\d+\)|^Opt moves \(\d+\)/.test(b)), 'fold heading: ' + cap.band.filter(b => /moves/.test(b)).join(' | '));
  for (const k of shown) { const d = cap.hd[k] || '';
    ok(/^imx/.test(k) ? /^exp\. (Mon|Tue|Wed|Thu|Fri) \d{1,2} [A-Z][a-z]{2}( · 0DTE)?$/.test(d) : /^(Mon|Tue|Wed|Thu|Fri) \d{1,2}( [A-Z][a-z]{2})? \u2013 (Mon|Tue|Wed|Thu|Fri) \d{1,2} [A-Z][a-z]{2}$/.test(d), 'date line ' + k + ': "' + d + '"'); }
  // every cell, recomputed from the reply
  let nCells = 0, nVal = 0, bad = []; const px = v => '$' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: v < 1 ? 4 : 2 });
  for (const [t, row] of Object.entries(cap.rows)) { const rec = RR[t], r = rec && rec[5]; const ref = row.last > 0 ? row.last : row.gxS0;
    const H = { imx: r ? [r.iv_near, r.aqa_iv_sessions_near, r.iv_near] : [null, null, null] }; const WK = (r && r.aqa_wk) || [];
    [1, 2, 3, 4].forEach(n => { const w = WK[n - 1]; H['iw' + n] = w ? [w[6] != null ? w[6] * 100 : null, w[3], w[5] != null ? w[5] * 100 : null, w] : [null, null, null, null]; });
    for (const k of shown) { const c = row.cells[k]; if (!c) continue; nCells++; const b = k.replace(/[ir]$/, ''), [iv, ses, own, wrow] = H[b];
      const has = iv > 0 && ses > 0 && ref > 0, mv = has ? iv * Math.sqrt(ses / 252) : null, day = own > 0 ? own * Math.sqrt(1.3 / 252) : null;
      const want = /i$/.test(k) ? own > 0 : has;
      if (!want) { if (c.text !== '–' || !c.title) bad.push(t + ' ' + k + ' should be – with a hover: "' + c.text + '"'); continue; }
      nVal++;
      if (/i$/.test(k)) { if (!near(+c.attrs['data-ss-imv'], own, 1e-9) || !near(+c.attrs['data-ss-imd'], day, 1e-9) || !c.text.startsWith(Math.round(own) + '%') || c.text.indexOf('±' + day.toFixed(2) + '% a day') < 0) bad.push(t + ' ' + k + ' ' + c.text); }
      else if (/r$/.test(k)) { const U = ref * (1 + mv / 100), L = ref * (1 - mv / 100);
        if (!near(+c.attrs['data-ss-imu'], U, 1e-9) || !near(+c.attrs['data-ss-iml'], L, 1e-9) || c.text.indexOf(px(L)) < 0) bad.push(t + ' ' + k + ' ' + c.text + ' want ' + U + '/' + L); }
      else { const M = ref * mv / 100; if (!near(+c.attrs['data-ss-imm'], mv, 1e-9) || !near(+c.attrs['data-ss-imdol'], M, 1e-9) || !c.text.startsWith('±' + mv.toFixed(1) + '%')) bad.push(t + ' ' + k + ' ' + c.text + ' want ' + mv); }
      if (b === 'imx' ? !/trading days from the quotes/.test(c.title) : !c.title.startsWith('Week ' + b.slice(2) + ': ')) bad.push(t + ' ' + k + ' hover: ' + c.title.slice(0, 80));
      const grey = row.gxOld || !(row.last > 0) || (/^iw\di$/.test(k) && wrow && wrow[7] !== 'listed'); if (grey !== (+c.op < 1)) bad.push(t + ' ' + k + ' greying ' + c.op); } }
  ok(nCells > 0 && bad.length === 0, nCells + ' cells, ' + nVal + ' with figures, every one = the recompute' + (bad.length ? ': ' + bad.length + ' wrong, e.g. ' + bad.slice(0, 4).join(' | ') : ''));
  // the weeks, checked again from the stored expiries: dates (consecutive calendar weeks, Mon-Fri), and each week's own and
  // cumulative vol = an independent interpolation of total variance (vol² × time) between the listed expiries (flat outside)
  let tN = 0, tBad = [], neg = 0, notListed = 0;
  const isoWk = d => { const x = new Date(d + 'T12:00:00Z'), y = new Date(x); y.setUTCDate(x.getUTCDate() + 3 - (x.getUTCDay() + 6) % 7); const f = new Date(Date.UTC(y.getUTCFullYear(), 0, 4)); return y.getUTCFullYear() * 100 + 1 + Math.round(((y - f) / 864e5 - 3 + (f.getUTCDay() + 6) % 7) / 7); };
  for (const [t, rec] of Object.entries(RR)) { const r = rec[5]; if (!r || !Array.isArray(r.aqa_term) || !Array.isArray(r.aqa_wk)) continue;
    const P = r.aqa_term.filter(p => p[1] > 0 && p[2] > 0).map(p => [p[2] / 252, p[1], p[0]]).sort((a, b) => a[0] - b[0]); if (!P.length) continue;
    const W = (T, e) => { const L = P.find(p => p[2] === e); if (L) return L[1] * L[1] * T; if (T <= P[0][0]) return P[0][1] ** 2 * T; if (T >= P[P.length - 1][0]) return P[P.length - 1][1] ** 2 * T;
      let j = 0; while (P[j + 1][0] < T) j++; const [t1, v1] = P[j], [t2, v2] = P[j + 1]; return v1 * v1 * t1 + (v2 * v2 * t2 - v1 * v1 * t1) * (T - t1) / (t2 - t1); };
    let pk = null;
    r.aqa_wk.forEach((w, i) => { tN++; const [s0, e, days, T252, W252, fv, cv, src, note] = w, T = T252 / 252, Tp = (T252 - W252) / 252;
      const ws = new Date(s0 + 'T12:00:00Z').getUTCDay(), we = new Date(e + 'T12:00:00Z').getUTCDay();
      if (!(ws >= 1 && ws <= 5 && we >= 1 && we <= 5 && s0 <= e && isoWk(s0) === isoWk(e) && (pk == null || isoWk(s0) > pk) && days >= 1 && days <= 5)) tBad.push(t + ' wk' + (i + 1) + ' dates ' + s0 + '|' + e);
      pk = isoWk(e); if (src !== 'listed') notListed++;
      const w1 = W(T, e), w0 = Tp > 0 ? (i === 0 ? (() => { const L = P.find(p => Math.abs(p[0] - Tp) < 1e-6); return L ? L[1] * L[1] * Tp : W(Tp, ''); })() : W(Tp, r.aqa_wk[i - 1][1])) : 0;
      const wantCv = Math.sqrt(w1 / T), wantFv = w1 - w0 > 0 ? Math.sqrt((w1 - w0) / (T - Tp)) : null;
      if (Math.abs(cv - wantCv) > 2e-4) tBad.push(t + ' wk' + (i + 1) + ' cumulative ' + cv + ' vs ' + wantCv.toFixed(4));
      if (wantFv == null ? fv != null : (fv == null || Math.abs(fv - wantFv) > 2e-4)) tBad.push(t + ' wk' + (i + 1) + ' own ' + fv + ' vs ' + (wantFv && wantFv.toFixed(4)));
      if (note === 'neg') neg++; }); }
  ok(tN > 900 && tBad.length === 0, tN + ' weeks: dates and vols = an independent interpolation of the stored expiries (' + neg + ' with no own figure, ' + notListed + ' not on a listed expiry)' + (tBad.length ? ': ' + tBad.length + ' wrong, e.g. ' + tBad.slice(0, 4).join(' | ') : ''));
  // sorting: Implied move, 1 week, highest first, blanks last (values read with the order)
  if (!PHONE) { await page.click('th[data-ss-h="iw1"]'); await page.waitForTimeout(800);
    const s = await page.evaluate(() => [...document.querySelectorAll('tr[data-ss-row]')].map(tr => window.__ssRows[tr.getAttribute('data-ss-row')].iw1));
    const vals = s.filter(v => v != null); ok(vals.length > 250 && vals.every((v, i) => i === 0 || vals[i - 1] >= v) && s.slice(vals.length).every(v => v == null), 'sort by Week 1 implied move: highest first, blanks last'); }
  await page.click('[data-testid="ss-defs-btn"]'); await page.waitForTimeout(300); await page.click('[data-testid="ss-xp-all"]'); await page.waitForTimeout(600);
  ok(await page.evaluate(() => !!document.querySelector('[data-testid="ss-im-explain"]')), 'plain-words box in Every column explained');
  ok(cap.sw <= cap.cw + 1, 'no sideways page scroll (' + cap.sw + ' / ' + cap.cw + ')');
  ok(writes === 0 && errs.length === 0, 'writes blocked ' + writes + ', page errors ' + errs.length + (errs[0] ? ': ' + errs[0] : ''));
  const S = cap.rows.NVDA; if (S) console.log('NVDA Last', S.last, Object.fromEntries(Object.entries(S.cells).map(([k, c]) => [k, c.text])));
  console.log(fails.length ? `\n${fails.length} of ${checks} checks FAILED` : `\nall ${checks} checks passed`);
  await br.close();
})();

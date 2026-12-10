// v773: the Stocks By Cycles Returns % List page (#cyclesreturns) holds no inverse ETF and no bond fund in any list table of any stored
// report. Reports published before a fund was left out of the lists still carry it in their markdown; the page hides those rows (it reads
// adv_list_exclusions), renumbers "#", and says so in the note (data-testid "cyc-inv-hidden"). Every view (Previous day, 5 and 22
// sessions, 52 weeks), every report in the picker, every list.
//   node cyclespage.js [dist] [width]     (dist = the build at the live origin; else the live site; width default 1280)
// Checks per report and list: no excluded ticker in the Stock column; "#" runs 1..n; the pill count = the rows; a report whose markdown
// holds an excluded ticker shows the note naming it, and one whose markdown holds none shows no note. Page errors 0, writes blocked.
// Positive control: the report's own markdown (the page's read of it, captured here) is counted too: a report published before today
// holds bond funds there, so the hiding is shown to do the work (the note must name exactly those).
const { chromium, URL, serveDist } = require('./lib');
const args = process.argv.slice(2), DIST = args.includes('dist'), W = +(args.find(a => /^\d+$/.test(a)) || 1280);
const SB = 'https://haeqzegdlwryvaecanrn.supabase.co';
const BAD = new Set('SOXS SQQQ RWM PSQ QID NVD SPDN AGG BIL BND EMB GOVT HYG IEF LQD MUB SGOV TLT USHY VCIT VTEB'.split(' '));
const fails = []; const ok = (c, m) => { if (!c) fails.push(m); console.log((c ? 'ok   ' : 'FAIL ') + m); };
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: W, height: 900 } }); const page = await ctx.newPage();
  const errs = [], writes = []; let lastMd = null;
  page.on('pageerror', e => errs.push(String(e)));
  if (DIST) await serveDist(page);
  await page.route(SB + '/rest/v1/**', async r => { const m = r.request().method();
    if (m !== 'GET' && m !== 'HEAD' && m !== 'OPTIONS' && !/\/rpc\//.test(r.request().url())) { writes.push(m + ' ' + r.request().url()); return r.fulfill({ status: 403, body: 'blocked' }); }
    const res = await r.fetch(); let body = await res.text();
    if (/cached_cycles_reports/.test(r.request().url())) { try { const j = JSON.parse(body); (Array.isArray(j) ? j : [j]).forEach(x => { if (x && x.md) lastMd = x.md; }); } catch (e) {} }
    return r.fulfill({ response: res, body }); });
  await page.goto(URL, { waitUntil: 'load' }); await page.fill('input', 'BT'); await page.click('text=ENTER'); await page.waitForTimeout(2500);
  await page.evaluate(() => { window.location.hash = '#cyclesreturns'; });
  await page.waitForFunction(() => [...document.querySelectorAll('th')].some(t => t.innerText.trim() === 'Stock'), null, { timeout: 120000 });
  const KINDS = ['Previous day', 'Last 5 sessions', 'Last 22 sessions', '52 weeks'];
  let reports = 0, tables = 0, rows = 0, withNote = 0, withMd = 0;
  for (const K of KINDS) {
    await page.locator('div', { hasText: new RegExp('^' + K + '$') }).last().click(); await page.waitForTimeout(1500);
    await page.waitForFunction(() => [...document.querySelectorAll('th')].some(t => t.innerText.trim() === 'Stock'), null, { timeout: 60000 });
    const nOpt = await page.evaluate(() => { const s = document.querySelector('select'); return s ? s.options.length : 1; });
    for (let o = 0; o < nOpt; o++) {
      if (nOpt > 1) { await page.evaluate(i => { const s = document.querySelector('select'); s.selectedIndex = i; s.dispatchEvent(new Event('change', { bubbles: true })); }, o); }
      await page.waitForTimeout(900);
      await page.waitForFunction(() => [...document.querySelectorAll('th')].some(t => t.innerText.trim() === 'Stock'), null, { timeout: 60000 });
      const label = await page.evaluate(() => { const s = document.querySelector('select'); return s ? s.options[s.selectedIndex].text : 'only report'; });
      const note = await page.evaluate(() => { const n = document.querySelector('[data-testid="cyc-inv-hidden"]'); return n ? n.innerText : ''; });
      const pills = await page.evaluate(() => [...document.querySelectorAll('div')].filter(d => /^\$(10bn|5bn|1bn|500m) \(\d+\)$/.test(d.innerText.trim()) && d.children.length === 0).map(d => d.innerText.trim()));
      const seen = new Set();
      for (const p of pills) {
        await page.locator('div', { hasText: new RegExp('^' + p.replace(/[$()]/g, '\\$&') + '$') }).last().click(); await page.waitForTimeout(250);
        const t = await page.evaluate(() => { const tb = [...document.querySelectorAll('table')].find(x => [...x.querySelectorAll('th')].some(h => h.innerText.trim() === 'Stock'));
          if (!tb) return null; const hd = [...tb.querySelectorAll('th')].map(h => h.innerText.trim()); const si = hd.indexOf('Stock'), ni = hd.indexOf('#');
          return [...tb.querySelectorAll('tbody tr')].map(tr => { const c = [...tr.children].map(td => td.innerText.trim()); return [ni < 0 ? null : c[ni], (c[si] || '').split(/\s/)[0]]; }); });
        if (!t) { ok(false, K + ' · ' + label + ' · ' + p + ': no table'); continue; }
        tables++; rows += t.length;
        const bad = t.map(x => x[1]).filter(s => BAD.has(s)); bad.forEach(s => seen.add(s));
        const nums = t.every((x, i) => x[0] === null || +x[0] === i + 1),   // the 52-week tables have no '#' column (v701)
        cnt = +p.match(/\((\d+)\)/)[1] === t.length;
        if (bad.length || !nums || !cnt) ok(false, K + ' · ' + label + ' · ' + p + ': ' + (bad.length ? 'excluded ' + bad.join(' ') : '') + (!nums ? ' # not 1..n' : '') + (!cnt ? ' pill count ' + p + ' vs ' + t.length + ' rows' : ''));
      }
      reports++; if (note) withNote++;
      const noteNames = (note.match(/: ([A-Z, ]+) hidden/) || [, ''])[1].split(/, /).filter(Boolean).sort();
      // the Stock column of every table in the stored markdown, found by its header
      const inMd = (() => { const out = new Set(), L = (lastMd || '').split('\n'); let si = -1;
        for (const ln of L) { if (!ln.startsWith('|')) { si = -1; continue; } const c = ln.split('|').map(x => x.trim());
          if (c.includes('Stock')) { si = c.indexOf('Stock'); continue; } if (si >= 0 && c[si] && BAD.has(c[si])) out.add(c[si]); }
        return [...out].sort(); })();
      ok(seen.size === 0 && noteNames.join() === inMd.join(), K + ' · ' + label + ': no excluded fund in ' + pills.length + ' lists; in the stored report ' + inMd.length + (inMd.length ? ' (' + inMd.join(' ') + ')' : '') + ', named in the note ' + noteNames.length);
      if (inMd.length) withMd++;
    }
  }
  console.log('reports ' + reports + ' | tables ' + tables + ' | rows ' + rows + ' | stored reports holding an excluded fund ' + withMd + ' | with the hidden-rows note ' + withNote);
  ok(errs.length === 0, 'page errors ' + errs.length + (errs[0] ? ': ' + errs[0].slice(0, 120) : ''));
  ok(writes.length === 0, 'writes blocked ' + writes.length);
  console.log(fails.length ? 'FAILS ' + fails.length : 'all ' + reports + ' reports clean');
  await b.close(); process.exit(fails.length ? 1 : 0);
})().catch(e => { console.log('ERR ' + e.message); process.exit(2); });

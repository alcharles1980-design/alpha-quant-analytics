// v784 / v787: layout. v787: the Live line, data health and failure lines sit under the table, above the view box. The intro text is gone from the top and sits folded in "How this list is made" at the foot; the view box and the
// column chooser sit below the table. Usage: node how.js [dist] [390|1280]. Live v783 is the control. All writes blocked.
const { URL, serveDist, chromium } = require('./lib');
const USE_DIST = process.argv.includes('dist'), W = +(process.argv.find(a => /^\d+$/.test(a)) || 390);
let fails = 0, n = 0; const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } };
(async () => {
  const br = await chromium.launch({ args: ['--no-sandbox', '--disable-gpu'] });
  const page = await br.newPage({ viewport: { width: W, height: W < 600 ? 844 : 900 }, isMobile: W < 600, hasTouch: W < 600 });
  const errs = [], blocked = []; page.on('pageerror', e => errs.push(String(e)));
  if (USE_DIST) await serveDist(page);
  await page.route('https://haeqzegdlwryvaecanrn.supabase.co/**', r => { const q = r.request();
    if (['GET', 'HEAD', 'OPTIONS'].includes(q.method()) || /rpc\/(get_app_client_keys|wholeday_recent2?|wholeday_usual|data_freshness|gamma_read|chop_read|beta_read)\b/.test(q.url())) return r.continue();
    blocked.push(q.method() + ' ' + q.url().slice(0, 100)); return r.abort(); });
  await page.goto(URL, { waitUntil: 'load' });
  if (await page.$('text=ENTER')) { await page.fill('input', 'BT'); await page.click('text=ENTER'); await page.waitForTimeout(2500); }
  await page.evaluate(() => { window.location.hash = '#stockselection'; });
  await page.waitForFunction(() => document.querySelector('[data-testid="ss-table"]') && document.querySelector('[data-testid="ss-views"]'), null, { timeout: 240000 });
  await page.waitForTimeout(1500);
  const y = sel => page.evaluate(s => { const e = document.querySelector(s); return e ? e.getBoundingClientRect().top + scrollY : null; }, sel);
  const tbl = await y('[data-testid="ss-table"]'), vw = await y('[data-testid="ss-views"]'), foot = await y('[data-testid="ss-how"]'), xp = await y('[data-testid="ss-xp"]');
  const listsY = await y('[data-testid="ss-list-1"]');
  const topTxt = await page.evaluate(() => { const t = document.body.innerText; const i = t.indexOf('Stock Selection'), j = t.indexOf('$10bn+'); return t.slice(i, j); });
  ok(!/each tab one band/.test(topTxt), 'intro text gone from the top');
  ok(vw > tbl, `view box (${vw}) below the table (${tbl})`);
  ok(listsY < tbl, 'tabs still above the table');
  const live = await y('[data-testid="ss-live"]'), hl = await y('[data-testid="ss-health"]'), sm = await y('[data-testid="ss-summary"]');
  ok(live > tbl && hl > live && hl < vw, `v787: Live line (${live}) and data health (${hl}) under the table (${tbl}), above the view box (${vw})`);
  ok(sm < tbl, 'v787: the list summary line stays above the table');
  const bodyTxt = await page.evaluate(() => document.body.innerText);
  ok(!/Lists: snapshot|Daily bars: Alpaca, prices as traded|Overlap and efficiency: the research lab/.test(bodyTxt), 'v785: the source notes at the foot are gone');
  ok(foot && foot > vw && foot < xp, `"How this list is made" (${foot}) after the view box and before Every column explained (${xp})`);
  ok(!(await page.$('[data-testid="ss-how-text"]')), 'folded by default');
  ok(/How this list is made/.test(await page.textContent('[data-testid="ss-how-btn"]')), 'title');
  await page.click('[data-testid="ss-how-btn"]'); await page.waitForTimeout(300);
  ok(/each tab one band of 20-day average daily \$ volume/.test(await page.textContent('[data-testid="ss-how-text"]') || ''), 'opens with the text');
  await page.click('[data-testid="ss-how-btn"]'); await page.waitForTimeout(300);
  ok(!(await page.$('[data-testid="ss-how-text"]')), 'folds again');
  await page.click('[data-testid="ss-cols-btn"]'); await page.waitForTimeout(400);
  const ch = await y('[data-testid="ss-chooser"]');
  ok(ch && ch > vw, 'column chooser opens under the view box');
  const sx = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  ok(sx <= 1, `no sideways scroll (${sx})`);
  ok(!errs.length, 'page errors: ' + errs.join(' | ')); ok(!blocked.length, 'writes blocked: ' + blocked.length);
  if (process.env.SHOT) { await page.click('[data-testid="ss-how-btn"]'); await page.waitForTimeout(300);
    await page.evaluate(() => document.querySelector('[data-testid="ss-views"]').scrollIntoView()); await page.screenshot({ path: process.env.SHOT }); }
  console.log(`${n} checks, ${fails} failures`); await br.close(); process.exit(fails ? 1 : 0);
})();

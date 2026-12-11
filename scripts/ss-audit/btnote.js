// v774: the Beta return heading's settings line: shown only while the group is open, inside its heading cell, the heading row still
// 40 px with the header row right under it, column widths unchanged by the line; folded: no line. W=390 = phone (folded by default).
const { chromium, URL, serveDist } = require('./lib');
const USE_DIST = process.argv[2] === 'dist', W = +(process.env.W || 1280), PHONE = W < 600;
const fails = []; let n = 0; const ok = (c, m) => { n++; console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails.push(m); };
const NOTE = '0.5% increment, 1.5% profit taker, ranges from 5% above the previous day’s high · $500 a level, $0.70 a cycle';   // v777 (v774: 'Based on a 0.5% increment and a 1.5% profit taker · $500 a level, $0.70 fee a cycle · headers sort by return %')
(async () => {
  const br = await chromium.launch({ args: ['--no-sandbox', '--disable-gpu'] });
  const ctx = await br.newContext(PHONE ? { viewport: { width: W, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : { viewport: { width: W, height: 900 } });
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e))); if (USE_DIST) await serveDist(page);
  let writes = 0;
  await page.route('https://haeqzegdlwryvaecanrn.supabase.co/**', r => { const q = r.request();
    if (['GET', 'HEAD', 'OPTIONS'].includes(q.method()) || /rpc\/(get_app_client_keys|wholeday_recent2?|wholeday_usual|data_freshness|gamma_read|chop_read|beta_read)\b/.test(q.url())) return r.continue();
    writes++; return r.abort(); });
  await page.addInitScript(() => { try { ['ss_fold', 'ss_view'].forEach(k => localStorage.removeItem(k)); localStorage.setItem('ss_list', '5'); } catch (e) {} });
  await page.goto(URL, { waitUntil: 'load' }); await page.fill('input', 'BT'); await page.click('text=ENTER'); await page.waitForTimeout(2500);
  await page.evaluate(() => { window.location.hash = '#stockselection'; });
  await page.waitForFunction(() => { const R = window.__ssRows ? Object.values(window.__ssRows) : []; return R.length > 250 && R.filter(r => r.btls != null).length > 200; }, null, { timeout: 120000 });
  await page.waitForTimeout(1500);
  const look = () => page.evaluate(() => {
    const th = document.querySelector('th[data-ss-group="bt"]'), nt = document.querySelector('[data-ss-gnote="bt"]'), band = document.querySelector('tr[data-ss-band]'), hrow = document.querySelector('tr[data-ss-hrow]');
    const r = e => { if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, r: b.right, b: b.bottom }; };
    const hs = [...document.querySelectorAll('tr[data-ss-hrow] th')]; const wid = {}; hs.forEach(h => { const k = h.getAttribute('data-ss-h'); if (k && /^b(t|rt)/.test(k)) wid[k] = Math.round(h.getBoundingClientRect().width * 10) / 10; });
    const other = [...document.querySelectorAll('[data-ss-gnote]')].map(x => x.getAttribute('data-ss-gnote'));
    const tw = nt ? (() => { const rg = document.createRange(); rg.selectNodeContents(nt); return rg.getBoundingClientRect().width; })() : null;
    return { tw, folded: th && th.getAttribute('data-ss-folded'), th: r(th), note: nt ? { text: nt.textContent, title: nt.title, box: r(nt), sw: nt.scrollWidth, cw: nt.clientWidth, vis: getComputedStyle(nt).visibility } : null,
      bandH: band && band.getBoundingClientRect().height, hrowTop: hrow && hrow.getBoundingClientRect().top, bandTop: band && band.getBoundingClientRect().top, wid, other,
      gh: (document.querySelector('[data-ss-gh="bt"]') || {}).textContent, docSW: document.documentElement.scrollWidth, docCW: document.documentElement.clientWidth }; });
  let a = await look();
  if (!PHONE) {
    ok(a.folded === '0', 'laptop: the Beta group is open by default');
    ok(a.note && a.note.text === NOTE, 'the settings line reads: ' + (a.note && a.note.text));
    ok(a.note && a.note.title === NOTE, 'its hover holds the whole line');
    ok(a.note && a.note.box.x >= a.th.x - 0.5 && a.note.box.r <= a.th.r + 0.5 && a.note.box.y >= a.th.y - 0.5 && a.note.box.b <= a.th.b + 0.5, 'the line sits inside the heading cell ' + JSON.stringify({ note: a.note && a.note.box, th: a.th }));
    ok(a.note && a.tw <= a.note.cw + 0.5, 'the whole line shows (no … at this width): text ' + (a.tw && a.tw.toFixed(1)) + ' px in ' + (a.note && a.note.cw) + ' px');
  } else {
    ok(a.folded === '1' && !a.note, 'phone: the group is folded and shows no line');
    await page.click('th[data-ss-group="bt"]'); await page.waitForTimeout(800); a = await look();
    ok(a.folded === '0' && a.note && a.note.text === NOTE, 'phone, expanded: the line is there');
    ok(a.note && a.note.box.x >= a.th.x - 0.5 && a.note.box.r <= a.th.r + 0.5, 'phone: inside the heading cell (' + (a.note && a.note.sw > a.note.cw + 1 ? 'shortened with …, whole line in the hover' : 'whole line shows') + ')');
  }
  ok(Math.abs(a.bandH - 40) < 0.6, 'heading row still 40 px high (' + a.bandH + ')');
  ok(Math.abs(a.hrowTop - (a.bandTop + 40)) < 1, 'header row right under it');
  ok(a.other.indexOf('bt') >= 0 && a.other.every(g => g === 'bt' || g === 'po'), 'only Beta (and since v775 Optimal profit taker) carry a line: ' + JSON.stringify(a.other));
  ok(/^Beta return \(8\)/.test(a.gh), 'heading text unchanged: ' + a.gh);
  ok(a.docSW <= a.docCW + 1, 'no sideways page scroll (' + a.docSW + ' / ' + a.docCW + ')');
  const widOpen = a.wid;
  await page.click('th[data-ss-group="bt"]'); await page.waitForTimeout(800); const b = await look();
  ok(b.folded === '1' && !b.note, 'folded: the line is gone');
  ok(/^Beta \(8\)/.test(b.gh), 'folded heading: ' + b.gh);
  console.log('widths open', JSON.stringify(widOpen));
  ok(writes === 0 && errs.length === 0, 'writes blocked ' + writes + ', page errors ' + errs.length + (errs[0] ? ': ' + errs[0] : ''));
  require('fs').writeFileSync('/tmp/btnote_' + (USE_DIST ? 'dist' : 'live') + '_' + W + '.json', JSON.stringify(widOpen));
  if (!PHONE) await page.click('th[data-ss-group="bt"]');
  await page.screenshot({ path: '/tmp/btnote_shot_' + W + '.png', clip: { x: 0, y: 0, width: W, height: 700 } }).catch(() => {});
  console.log(fails.length ? fails.length + ' of ' + n + ' FAILED' : 'all ' + n + ' checks passed');
  await br.close(); process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error('ERR', e.stack); process.exit(2); });

// Audit (v770): "Every column explained" at the foot of Stock Selection. Closed by default with a +; opened, every group closed; Open all
// shows every column of SS_COLS, each with its definition (without the "called ... until vNNN" notes), what it means and how to use it,
// equal to the app source's SS_XP (taken from the newest app_vN.jsx, not copied here); the plain-words texts at the top of their groups;
// "Only this view" = exactly the view's columns; search filters and opens; no sideways scroll on a phone; the table is not drawn again
// while the box is used (it has its own state). Supabase writes blocked. node xp.js [dist] [390|1280]   (CONTROL=1: expects the v769 box, to show the checks fail)
const { chromium, URL, APP, serveDist } = require('./lib'); const fs = require('fs');
const USE_DIST = process.argv[2] === 'dist', W = +(process.argv[3] || process.argv[2]) || 390;
const fails = []; let checks = 0; const ok = (c, m) => { checks++; if (!c) { fails.push(m); console.log('FAIL', m); } else if (process.env.V) console.log('ok  ', m); };
// what the explainer should hold, from the app source itself
const src = fs.readFileSync(APP, 'utf8');
const pick = (a, b) => src.slice(src.indexOf(a), src.indexOf(b));
const exp = (() => { const code = pick('var SS_GROUPS=', 'var SS_BYK=') + '\n' + [...src.matchAll(/^var SS_(TR|WD|OE|BT|PO|CPP|CH|RET|AN|EARN|GX|IV|IM)_EXPLAIN=.*$/mg)].map(m => m[0]).join('\n') + '\n' +
  (src.indexOf('var SS_XP_INTRO=') >= 0 ? pick('var SS_XP_INTRO=', 'function ssXpHow(') + src.slice(src.indexOf('function ssXpHow('), src.indexOf('\n', src.indexOf('function ssXpHow('))) : 'var SS_XP={},SS_XP_G={},SS_XP_INTRO=[];function ssXpHow(d){return d;}');
  return new Function(code + ';return {G:SS_GROUPS,C:SS_COLS,XP:SS_XP,XG:SS_XP_G,XI:SS_XP_INTRO,how:ssXpHow};')(); })();
const norm = t => String(t || '').replace(/\s+/g, ' ').trim();
(async () => {
  const br = await chromium.launch({ args: ['--no-sandbox', '--disable-gpu'] });
  const phone = W < 600;
  const ctx = await br.newContext(phone ? { viewport: { width: W, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: W, height: 900 } });
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e)));
  if (USE_DIST) await serveDist(page);
  let writes = 0;
  await page.route('https://haeqzegdlwryvaecanrn.supabase.co/**', r => { const q = r.request();
    if (['GET', 'HEAD', 'OPTIONS'].includes(q.method()) || /rpc\/(get_app_client_keys|wholeday_recent2?|wholeday_usual|data_freshness|gamma_read|chop_read|beta_read)\b/.test(q.url())) return r.continue(); writes++; return r.abort(); });
  await page.addInitScript(() => { try { ['ss_fold', 'ss_view'].forEach(k => localStorage.removeItem(k)); localStorage.setItem('ss_list', '5'); } catch (e) {} });
  await page.goto(URL, { waitUntil: 'load' }); await page.fill('input', 'BT'); await page.click('text=ENTER'); await page.waitForTimeout(2500);
  await page.evaluate(() => { window.location.hash = '#stockselection'; });
  await page.waitForFunction(() => { const R = window.__ssRows ? Object.values(window.__ssRows) : []; return R.length > 250 && R.filter(r => r.watr20 != null).length > 250; }, null, { timeout: 240000 });
  await page.waitForTimeout(1500);
  const st = () => page.evaluate(() => { const de = document.documentElement, b = document.querySelector('[data-testid="ss-defs-btn"]');
    return { btn: b ? b.innerText : null, sign: (document.querySelector('[data-ss-xp-sign]') || {}).textContent || null, body: !!document.querySelector('[data-testid="ss-defs"]'),
      groups: [...document.querySelectorAll('[data-ss-xg]')].map(e => e.getAttribute('data-ss-xg')), defs: [...document.querySelectorAll('[data-ss-def]')].map(e => e.getAttribute('data-ss-def')),
      sw: de.scrollWidth, cw: de.clientWidth, hk: [...document.querySelectorAll('[data-ss-h]')].map(e => e.getAttribute('data-ss-h')) }; });
  // ---- closed by default
  let s = await st();
  ok(s.btn && /Every column explained/.test(s.btn), 'the box is there: ' + JSON.stringify(s.btn && s.btn.slice(0, 80)));
  ok(s.sign === '+' && !s.body && !s.defs.length, 'closed by default with a + (' + s.sign + ', body ' + s.body + ')');
  // ---- open: groups listed, all closed
  await page.click('[data-testid="ss-defs-btn"]'); await page.waitForTimeout(400); s = await st();
  ok(s.sign === '−' && s.body, 'opens with a − (' + s.sign + ')');
  ok(JSON.stringify(s.groups) === JSON.stringify(['_intro'].concat(exp.G)), 'Reading this page + the ' + exp.G.length + ' groups in order (' + s.groups.length + ')');
  ok(!s.defs.length, 'every group closed at first (' + s.defs.length + ' entries)');
  ok(s.sw <= s.cw + 1, 'open, no sideways page scroll (' + s.sw + ' vs ' + s.cw + ')');
  // ---- one group: its plain-words text and its columns
  await page.click('[data-ss-xg="Whole-day ATR"] >> nth=0'); await page.waitForTimeout(300); s = await st();
  const wdKeys = exp.C.filter(c => c.g === 'Whole-day ATR').map(c => c.k);
  ok(JSON.stringify(s.defs) === JSON.stringify(wdKeys), 'Whole-day ATR opened alone: its ' + wdKeys.length + ' columns (' + s.defs.length + ')');
  ok(await page.$('[data-testid="ss-tr-explain"]') && await page.$('[data-testid="ss-wd-explain"]'), 'its plain-words texts (true range, whole-day ATR)');
  // ---- Open all (it still reads Open all with one group open): every column, word for word
  ok((await page.innerText('[data-testid="ss-xp-all"]')) === 'Open all', 'one group open: the button still reads Open all');
  await page.click('[data-testid="ss-xp-all"]'); await page.waitForTimeout(800); s = await st();
  ok(JSON.stringify(s.defs) === JSON.stringify(exp.G.flatMap(g => exp.C.filter(c => c.g === g).map(c => c.k))), 'Open all: all ' + exp.C.length + ' columns, by group (' + s.defs.length + ')');
  const ent = await page.evaluate(() => [...document.querySelectorAll('[data-ss-def]')].map(e => ({ k: e.getAttribute('data-ss-def'), h: (e.firstChild || {}).innerText || '',
    lines: [...e.children].slice(1).map(x => x.innerText), miss: !!e.querySelector('[data-ss-xp-miss]') })));
  let bad = [];
  ent.forEach(e => { const c = exp.C.find(x => x.k === e.k), x = exp.XP[e.k] || {};
    const want = ['How it’s worked out: ' + exp.how(c.d), 'What it means: ' + x.m, 'How to use it: ' + x.u];
    if (e.miss) bad.push(e.k + ' missing');
    else if (!norm(e.h).startsWith(norm(c.h))) bad.push(e.k + ' header ' + e.h);
    else want.forEach((w, i) => { if (norm(e.lines[i]) !== norm(w)) bad.push(e.k + ' line ' + i + ': ' + norm(e.lines[i]).slice(0, 60) + ' | want ' + norm(w).slice(0, 60)); }); });
  ok(!bad.length, 'every entry = its definition, what it means, how to use it (' + ent.length + ' entries, ' + bad.length + ' wrong) ' + JSON.stringify(bad.slice(0, 3)));
  ok(!ent.some(e => /until v\d/.test(e.lines[0] || '')), 'no renaming-history notes in "How it’s worked out"');
  const ids = ['ss-tr-explain', 'ss-wd-explain', 'ss-ch-explain', 'ss-oe-explain', 'ss-bt-explain', 'ss-earn-explain', 'ss-gx-explain', 'ss-iv-explain', 'ss-an-explain', 'ss-an-explain-tp', 'ss-ret-explain'];
  const have = await page.evaluate(ids => ids.filter(id => document.querySelector(`[data-testid="${id}"]`)), ids);
  ok(have.length === ids.length, 'plain-words texts: ' + have.length + ' of ' + ids.length + ' ' + ids.filter(i => !have.includes(i)).join(','));
  const gi = await page.evaluate(() => [...new Set([...document.querySelectorAll('[data-ss-xgi]')].map(e => e.getAttribute('data-ss-xgi')))]);
  ok(gi.length === exp.G.length, 'every group starts with its plain words (' + gi.length + ' of ' + exp.G.length + ')');
  const intro = await page.evaluate(() => [...document.querySelectorAll('[data-ss-xg="_intro"] > div:nth-child(2) > div')].map(e => e.innerText));
  ok(intro.length === exp.XI.length && intro.every((t, i) => norm(t) === norm(exp.XI[i][0] + '. ' + exp.XI[i][1])), 'Reading this page: ' + intro.length + ' notes, word for word');
  s = await st(); ok(s.sw <= s.cw + 1, 'all open, no sideways page scroll (' + s.sw + ' vs ' + s.cw + ')');
  // ---- in this view: the tag and the filter
  const view = await page.evaluate(() => { const ks = [...document.querySelectorAll('[data-ss-def]')].filter(e => e.querySelector('[data-ss-xp-in]')).map(e => e.getAttribute('data-ss-def')); return ks; });
  const hk = s.hk; // headers drawn (folded groups hide all but their lead)
  ok(hk.every(k => view.includes(k)), 'every column drawn in the table is tagged "in this view" (' + hk.length + ' drawn, ' + view.length + ' tagged)');
  const nLabel = await page.evaluate(() => +((document.querySelector('[data-testid="ss-xp-scr"]') || {}).innerText || '').replace(/[^0-9]/g, ''));
  ok(view.length === nLabel, 'tagged = the count on "Only this view" (' + view.length + ' vs ' + nLabel + ')');
  await page.click('[data-testid="ss-xp-scr"]'); await page.waitForTimeout(500); s = await st();
  ok(JSON.stringify([...s.defs].sort()) === JSON.stringify([...view].sort()) && s.defs.length === nLabel, 'Only this view: exactly the view’s ' + nLabel + ' columns (' + s.defs.length + ')');
  ok(!s.groups.includes('_intro'), 'Only this view: the page notes left out');
  await page.click('[data-testid="ss-xp-scr"]'); await page.waitForTimeout(400);
  ok((await page.innerText('[data-testid="ss-xp-all"]')) === 'Close all', 'all open: the button reads Close all');
  // ---- search
  await page.fill('[data-testid="ss-xp-q"]', 'gamma flip'); await page.waitForTimeout(500); s = await st();
  const wantQ = exp.C.filter(c => { const x = exp.XP[c.k] || {}; return (c.h + ' ' + exp.how(c.d) + ' ' + x.m + ' ' + x.u).toLowerCase().includes('gamma flip'); }).map(c => c.k);
  ok(wantQ.length > 0 && JSON.stringify([...s.defs].sort()) === JSON.stringify([...wantQ].sort()), 'search "gamma flip": ' + s.defs.length + ' entries, expected ' + wantQ.length);
  ok(!(await page.$('[data-testid="ss-xp-all"]')) && !(await page.$('[data-ss-xgi]')), 'while searching: groups open by themselves, no Open all, no group texts');
  await page.fill('[data-testid="ss-xp-q"]', 'zzzzqq'); await page.waitForTimeout(400); s = await st();
  ok(!s.defs.length && await page.$('text=No column matches “zzzzqq”.'), 'search with no match says so');
  await page.fill('[data-testid="ss-xp-q"]', ''); await page.waitForTimeout(400);
  // ---- Close all, then close the box
  await page.click('[data-testid="ss-xp-all"]'); await page.waitForTimeout(400); s = await st();
  ok(!s.defs.length && (await page.innerText('[data-testid="ss-xp-all"]')) === 'Open all', 'Close all closes every group (the button reads Open all again)');
  await page.click('[data-testid="ss-defs-btn"]'); await page.waitForTimeout(300); s = await st();
  ok(!s.body && s.sign === '+', 'closes again with a +');
  if (phone) await page.screenshot({ path: `xp${W}.png` });
  ok(errs.length === 0, 'page errors ' + errs.length + ' ' + errs.slice(0, 1));
  ok(writes === 0, 'writes blocked: ' + writes);
  console.log(JSON.stringify({ W, dist: USE_DIST, checks, fails: fails.length }));
  await br.close(); process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error('ERR', e.message); process.exit(2); });

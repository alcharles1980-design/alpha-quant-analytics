// v768: is the page light enough to scroll smoothly? Loads Stock Selection on a phone-sized screen, driven only through CDP (Playwright's
// own page helpers leave blocking touch listeners on window, which would spoil the first check), then with the CPU slowed 4x (about a
// mid-range phone) records the main thread for SECS seconds while the page sits idle and updates itself (live prices every 30 s, the
// whole day so far, the clock). Checks: no blocking touch listener on window / document / body (one makes every touch scroll wait for the
// main thread); no task over 1 s and the longest under 600 ms (v767: 3-5 s tasks every 30 s); the main thread busy under 35% of the time
// (v767: ~77%); fewer than SECS/2 pointer re-checks after layout (v767's text clock caused one every second, each a hit test of the whole
// table). node smooth.js [dist|live] [secs]    The live v767 page is the positive control: it fails.
const { chromium, URL, serveDist } = require('./lib');
const USE_DIST = process.argv[2] === 'dist', SECS = +(process.argv[3] || 40);
const fails = []; let checks = 0; const ok = (c, m) => { checks++; if (!c) { fails.push(m); console.log('FAIL', m); } else console.log('ok  ', m); };
(async () => {
  const br = await chromium.launch({ args: ['--no-sandbox', '--disable-gpu'] });
  const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
  const page = await ctx.newPage(); if (USE_DIST) await serveDist(page);
  let writes = 0;
  await page.route('https://haeqzegdlwryvaecanrn.supabase.co/**', r => { const q = r.request();
    if (['GET', 'HEAD', 'OPTIONS'].includes(q.method()) || /rpc\/(get_app_client_keys|wholeday_recent2?|wholeday_usual|data_freshness|gamma_read|chop_read|beta_read)\b/.test(q.url())) return r.continue(); writes++; return r.abort(); });
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Page.enable'); await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: "try{localStorage.removeItem('ss_fold');localStorage.removeItem('ss_view');localStorage.setItem('ss_list','5');sessionStorage.setItem('aq_auth','1');}catch(e){}" });
  await cdp.send('Page.navigate', { url: URL + '#stockselection' });
  const ev = async (expr) => (await cdp.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result.value;
  let n = 0; for (let i = 0; i < 240; i++) { n = await ev("(window.__ssRows?Object.values(window.__ssRows).filter(r=>r.watr20!=null&&r.mcap!=null).length:0)"); if (n > 300) break; await new Promise(r => setTimeout(r, 1000)); }
  ok(n > 300, 'the page loaded (' + n + ' rows with figures)');
  await new Promise(r => setTimeout(r, 8000));
  const blocking = {}; for (const ex of ['window', 'document', 'document.body']) { const { result } = await cdp.send('Runtime.evaluate', { expression: ex });
    const { listeners } = await cdp.send('DOMDebugger.getEventListeners', { objectId: result.objectId }); blocking[ex] = listeners.filter(l => /^touch(start|move)$/.test(l.type) && !l.passive).length; }
  ok(Object.values(blocking).every(v => v === 0), 'no blocking touch listener on window / document / body ' + JSON.stringify(blocking));
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const events = []; cdp.on('Tracing.dataCollected', e => events.push(...e.value)); const done = new Promise(r => cdp.once('Tracing.tracingComplete', r));
  await cdp.send('Tracing.start', { categories: 'toplevel,devtools.timeline,blink', transferMode: 'ReportEvents' });
  await new Promise(r => setTimeout(r, SECS * 1000));
  await cdp.send('Tracing.end'); await done;
  const tn = {}; events.filter(e => e.name === 'thread_name').forEach(e => tn[e.pid + ':' + e.tid] = e.args.name);
  const main = events.filter(e => e.ph === 'X' && e.dur && tn[e.pid + ':' + e.tid] === 'CrRendererMain');
  const tasks = main.filter(e => /RunTask/.test(e.name)), busy = tasks.reduce((a, e) => a + e.dur / 1000, 0), longest = Math.max(0, ...tasks.map(e => e.dur / 1000));
  const over1s = tasks.filter(e => e.dur > 1e6).length, over500 = tasks.filter(e => e.dur > 5e5).length, hover = main.filter(e => e.name === 'EventHandler::handleMouseMoveEvent').length;
  console.log(`  ${SECS} s at 4x CPU: main thread busy ${(busy / SECS / 10).toFixed(1)}%, longest task ${longest.toFixed(0)} ms, over 500 ms ${over500}, over 1 s ${over1s}, pointer re-checks ${hover}`);
  ok(over1s === 0 && longest < 600, 'no task over 1 s, the longest under 600 ms (' + longest.toFixed(0) + ' ms)');
  ok(busy / SECS / 10 < 35, 'main thread busy under 35% (' + (busy / SECS / 10).toFixed(1) + '%)');
  ok(hover < SECS / 2, 'pointer re-checks after layout under ' + SECS / 2 + ' (' + hover + ')');
  ok(writes === 0, 'writes blocked ' + writes);
  console.log(fails.length ? `\n${fails.length} of ${checks} checks FAILED` : `\nall ${checks} checks passed`);
  await br.close(); process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error('ERR', e.stack); process.exit(2); });

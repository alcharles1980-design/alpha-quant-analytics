// v788: the charts library must still load when jsdelivr's prop-types fails. Usage: node ptfallback.js [dist|live]
// Cases: none blocked; jsdelivr prop-types blocked (fallback must load it); both copies blocked (the app must still start).
const { URL, serveDist, chromium } = require('./lib');
const mode = process.argv[2] || 'dist';
(async () => {
  const b = await chromium.launch({ args: ['--no-sandbox', '--disable-gpu'] }); let fails = 0;
  for (const c of [{ n: 'none blocked', blk: [] }, { n: 'jsdelivr prop-types blocked', blk: ['cdn.jsdelivr.net/npm/prop-types'] },
                   { n: 'both prop-types blocked', blk: ['cdn.jsdelivr.net/npm/prop-types', 'unpkg.com/prop-types'] }]) {
    const pg = await b.newPage(); const errs = [];
    pg.on('pageerror', e => errs.push(e.message));
    await pg.route('**/*', r => { const u = r.request().url();
      if (c.blk.some(x => u.includes(x))) return r.abort(); if (/supabase\.co\/rest\/v1\//.test(u) && r.request().method() !== 'GET') return r.abort(); return r.fallback(); });
    if (mode === 'dist') await serveDist(pg);
    await pg.goto(URL, { waitUntil: 'load' }); await pg.waitForTimeout(6000);
    const st = await pg.evaluate(() => ({ pt: typeof PropTypes, rc: typeof Recharts !== 'undefined' && !!Recharts.AreaChart,
      banner: typeof BUILD_TS !== 'undefined' ? BUILD_TS.slice(0, 4) : null, root: document.getElementById('root').innerText.length }));
    const want = c.n === 'both prop-types blocked' ? (st.pt === 'undefined' && st.root > 0) : (st.pt === 'object' && st.rc && errs.length === 0);
    if (!want) fails++;
    console.log((want ? 'PASS' : 'FAIL') + ' ' + c.n + ': ' + JSON.stringify(st) + ' errors ' + errs.length + (errs[0] ? ' (' + errs[0].slice(0, 70) + ')' : ''));
    await pg.close();
  }
  console.log(fails ? fails + ' failure(s)' : 'all pass'); await b.close(); process.exit(fails ? 1 : 0);
})();

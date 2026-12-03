// Logic test for db-watchdog-worker.js with mocked fetch, KV and clock: node scripts/test-db-watchdog.mjs
// (the Worker is an ES module in a .js file, so it is copied to a temporary .mjs before importing).
import { readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const src = join(dirname(fileURLToPath(import.meta.url)), '..', 'db-watchdog-worker.js');
const tmp = join(tmpdir(), 'db-watchdog-test-' + process.pid + '.mjs');
writeFileSync(tmp, readFileSync(src));
const { run, parseMetrics, pgConfigRequest } = await import(pathToFileURL(tmp).href);
const assert = (c, m) => { if (!c) { console.log('FAIL', m); fails++; } else pass++; };
let fails = 0, pass = 0;

function kv() { const m = new Map(); return { m, async get(k) { return m.has(k) ? m.get(k) : null; }, async put(k, v) { m.set(k, v); }, async delete(k) { m.delete(k); } }; }
const PROM = `# HELP x\nnode_memory_MemTotal_bytes 4.5e8\nnode_memory_MemAvailable_bytes 1.2e8\nnode_memory_SwapTotal_bytes 1e9\nnode_memory_SwapFree_bytes 6e8\nnode_vmstat_pswpin 1234\nnode_vmstat_pswpout 567\nnode_disk_read_bytes_total{device="nvme0n1"} 1000\nnode_disk_read_bytes_total{device="nvme1n1"} 500\nnode_disk_read_bytes_total{device="loop0"} 99999\nnode_disk_written_bytes_total{device="nvme0n1"} 2000\nnode_cpu_seconds_total{cpu="0",mode="iowait"} 10\nnode_cpu_seconds_total{cpu="1",mode="iowait"} 5\nnode_cpu_seconds_total{cpu="0",mode="steal"} 3\nnode_load1 0.7\n`;

function world(o) {
  // o: { db: 'ok'|'down'|'401', status, restart: 200, metrics: 200|403, keys: true }
  const calls = [];
  const f = async (url, init) => {
    init = init || {}; const method = init.method || 'GET'; calls.push(method + ' ' + url.replace(/\?.*/, ''));
    const R = (s, body, txt) => ({ status: s, async text() { return txt !== undefined ? txt : JSON.stringify(body); }, async json() { return body; } });
    if (url.includes('/rest/v1/cached_regime_meta')) {
      if (o.db === 'down') throw Object.assign(new Error('t'), { name: 'TimeoutError' });
      if (o.db === '401') return R(401, {});
      if (o.db === '504') return R(504, {});
      return R(200, [{ asof: '2026-11-21' }]);
    }
    if (url.includes('/rest/v1/app_config')) return R(200, [{ value: 'topic-x' }]);
    if (url === 'https://ntfy.sh/') { calls.push('PUSH ' + JSON.parse(init.body).title + ' | ' + JSON.parse(init.body).message); return R(200, {}); }
    if (url.includes('/api-keys')) return o.keys === false ? R(403, {}) : R(200, [{ name: 'anon', type: 'legacy', api_key: 'a' }, { name: 'default', type: 'secret', api_key: 'sb_secret_zzz' }]);
    if (url.endsWith('/restart')) return R(o.restart || 200, {});
    if (url.endsWith('/config/database/postgres')) {
      if (method === 'GET') return R(o.cfgGet || 200, { statement_timeout: '120s', max_connections: null });
      calls.push('PUTBODY ' + init.body); return R(o.cfgPut || 200, { shared_buffers: '128MB' });
    }
    if (url.includes('/analytics/endpoints/metrics')) return o.metrics === 403 ? R(403, {}, '') : R(200, null, PROM);
    if (url.includes('/customer/v1/privileged/metrics')) return R(200, null, PROM);
    if (url.includes('/platform/')) return R(401, { message: 'no' });
    if (url.endsWith('/v1/projects/haeqzegdlwryvaecanrn')) return R(200, { status: o.status || 'ACTIVE_HEALTHY' });
    return R(404, {});
  };
  return { f, calls };
}
const noSleep = async () => {};
const pushes = c => c.filter(x => x.startsWith('PUSH '));
const env = (k, tok = 'sbp_test') => ({ KV: k, SUPABASE_ACCESS_TOKEN: tok });

// parseMetrics
const pm = parseMetrics(PROM).sample;
assert(pm.MemAvailable_bytes === 1.2e8 && pm.SwapFree_bytes === 6e8 && pm.pswpin === 1234, 'memory/vmstat parsed ' + JSON.stringify(pm));
assert(pm.disk_rd === 1500, 'disk read summed over real devices, loop excluded: ' + pm.disk_rd);
assert(pm.cpu_iowait === 15 && pm.cpu_steal === 3 && pm.load1 === 0.7, 'cpu modes summed');
// the real scrape labels every series (Dec 2 2026: the first parser dropped these and stored no memory at all)
const LAB = `node_memory_MemTotal_bytes{service_type="db",supabase_project_ref="x"} 4.6e8\nnode_memory_SwapFree_bytes{service_type="db",supabase_project_ref="x"} 5e8\nnode_memory_SwapFree_bytes{service_type="other"} 1\nnode_vmstat_pgmajfault{service_type="db"} 777\nnode_memory_Committed_AS_bytes{service_type="db"} 9e8\n`;
const pl = parseMetrics(LAB);
assert(pl.sample.MemTotal_bytes === 4.6e8 && pl.sample.SwapFree_bytes === 5e8 && pl.sample.pgmajfault === 777 && pl.sample.Committed_AS_bytes === 9e8, 'labelled memory lines kept, first series wins ' + JSON.stringify(pl.sample));
assert(/service_type="db"/.test(pl.heads.node_memory_MemTotal_bytes || ''), 'label set recorded');

let T = Date.UTC(2026, 10, 24, 2, 0, 0);
// 1. healthy first run: topic cached, metrics stored, armed push once, history tried once
{ const K = kv(); const w = world({ db: 'ok' });
  let st = await run(env(K), T, w.f, noSleep);
  assert(st.fails === 0 && !st.down && st.keyOk && /^ok \d+ via mgmt/.test(st.metrics), 'healthy run ' + st.metrics);
  assert(K.m.get('ntfy') === 'topic-x', 'topic cached in KV');
  assert(pushes(w.calls).length === 1 && /armed/.test(pushes(w.calls)[0]), 'armed push once');
  assert(K.m.has('m:2026-11-24T02') && JSON.parse(K.m.get('m:2026-11-24T02')).length === 1, 'metrics sample stored hourly');
  const w2 = world({ db: 'ok' }); st = await run(env(K), T + 300e3, w2.f, noSleep);
  assert(pushes(w2.calls).length === 0, 'no second armed push');
  assert(!w2.calls.some(c => c.includes('/platform/')), 'history tried only once');
  assert(JSON.parse(K.m.get('m:2026-11-24T02')).length === 2, 'second sample appended');
  assert(!w.calls.some(c => c.endsWith('/restart')) && !w2.calls.some(c => c.endsWith('/restart')), 'healthy never restarts');
  // metrics fallback when token lacks Logs permission
  const w3 = world({ db: 'ok', metrics: 403 }); st = await run(env(K), T + 600e3, w3.f, noSleep);
  assert(/via project/.test(st.metrics), 'falls back to project metrics endpoint: ' + st.metrics);
}
// 2. freeze: run 1 fails (no restart), run 2 fails -> exactly one restart + push; run 3 (5 min later) no new restart
{ const K = kv(); await run(env(K), T, world({ db: 'ok' }).f, noSleep);
  const a = world({ db: 'down' }); let st = await run(env(K), T + 300e3, a.f, noSleep);
  assert(st.fails === 1 && !a.calls.some(c => c.endsWith('/restart')), 'one failed run: no restart');
  assert(a.calls.filter(c => c.includes('cached_regime_meta')).length === 3, 'three probes per failing run');
  const b = world({ db: 'down' }); st = await run(env(K), T + 600e3, b.f, noSleep);
  assert(b.calls.filter(c => c === 'POST https://api.supabase.com/v1/projects/haeqzegdlwryvaecanrn/restart').length === 1, 'second failed run: one restart');
  assert(pushes(b.calls).length === 1 && /restarting/.test(pushes(b.calls)[0]), 'restart push: ' + pushes(b.calls));
  const c = world({ db: 'down', status: 'RESTARTING' }); st = await run(env(K), T + 900e3, c.f, noSleep);
  assert(!c.calls.some(x => x.endsWith('/restart')) && pushes(c.calls).length === 0, 'restarting: no action');
  const d = world({ db: 'down' }); st = await run(env(K), T + 1200e3, d.f, noSleep);
  assert(!d.calls.some(x => x.endsWith('/restart')) && pushes(d.calls).length === 0, '10 min after restart, healthy status: wait');
  const e = world({ db: 'down' }); st = await run(env(K), T + 1500e3, e.f, noSleep);
  assert(pushes(e.calls).length === 1 && /still down/.test(pushes(e.calls)[0]) && !e.calls.some(x => x.endsWith('/restart')), '15 min after restart: one escalation');
  const g = world({ db: 'down' }); st = await run(env(K), T + 1800e3, g.f, noSleep);
  assert(pushes(g.calls).length === 0, 'no second escalation');
  const h = world({ db: 'down' }); st = await run(env(K), T + 600e3 + 31 * 60e3, h.f, noSleep);
  assert(h.calls.filter(x => x.endsWith('/restart')).length === 1, 'after 30 min, a second restart is allowed');
  const r = world({ db: 'ok' }); st = await run(env(K), T + 600e3 + 40 * 60e3, r.f, noSleep);
  assert(pushes(r.calls).length === 1 && /answering again/.test(pushes(r.calls)[0]) && /restarted automatically/.test(pushes(r.calls)[0]), 'recovery push: ' + pushes(r.calls));
  assert(st.fails === 0 && !st.down, 'state reset');
  const r2 = world({ db: 'ok' }); await run(env(K), T + 600e3 + 45 * 60e3, r2.f, noSleep);
  assert(pushes(r2.calls).length === 0, 'no repeat recovery push');
}
// 3. a single blip that recovers on the retry probe is not a failure
{ const K = kv(); let n = 0; const w = world({ db: 'ok' });
  const f = async (u, i) => { if (u.includes('cached_regime_meta') && n++ === 0) throw Object.assign(new Error(), { name: 'TimeoutError' }); return w.f(u, i); };
  const st = await run(env(K), T, f, noSleep); assert(st.fails === 0, 'blip recovered on retry'); }
// 4. 504s count as down
{ const K = kv(); await run(env(K), T, world({ db: '504' }).f, noSleep); const b = world({ db: '504' });
  await run(env(K), T + 300e3, b.f, noSleep); assert(b.calls.some(x => x.endsWith('/restart')), '504 x2 -> restart'); }
// 5. 401 probe -> one "probe refused" push, never a restart
{ const K = kv(); K.m.set('ntfy', 'topic-x'); const a = world({ db: '401' }); let st = await run(env(K), T, a.f, noSleep);
  const b = world({ db: '401' }); st = await run(env(K), T + 300e3, b.f, noSleep);
  assert(pushes(a.calls).length === 1 && /refused/.test(pushes(a.calls)[0]) && pushes(b.calls).length === 0, '401 pushes once');
  assert(!a.calls.concat(b.calls).some(x => x.endsWith('/restart')) && st.fails === 0, '401 never restarts');
  assert(a.calls.filter(c => c.includes('cached_regime_meta')).length === 1, '401 not retried'); }
// 6. no token: probe only, one "restart it yourself" push using the cached topic
{ const K = kv(); K.m.set('ntfy', 'topic-x'); const a = world({ db: 'down' }); await run(env(K, ''), T, a.f, noSleep);
  const b = world({ db: 'down' }); let st = await run(env(K, ''), T + 300e3, b.f, noSleep);
  const c = world({ db: 'down' }); st = await run(env(K, ''), T + 600e3, c.f, noSleep);
  assert(pushes(b.calls).length === 1 && /dashboard/.test(pushes(b.calls)[0]) && pushes(c.calls).length === 0, 'no-token push once');
  assert(!b.calls.concat(c.calls).some(x => x.includes('api.supabase.com')), 'no Management API calls without a token');
  const ok = world({ db: 'ok' }); await run(env(K, ''), T + 900e3, ok.f, noSleep);
  assert(!ok.calls.some(x => x.includes('api.supabase.com')) && pushes(ok.calls).length === 1, 'no-token healthy: recovery push only'); }
// 7. restart refused (403) -> push says FAILED, no retry within 30 min
{ const K = kv(); K.m.set('ntfy', 'topic-x'); await run(env(K), T, world({ db: 'down', restart: 403 }).f, noSleep); const b = world({ db: 'down', restart: 403 });
  let st = await run(env(K), T + 300e3, b.f, noSleep);
  assert(/FAILED/.test(pushes(b.calls)[0] || '') && st.restartStatus === 403, 'failed restart reported'); }
// 8. secrets never leave: no push or KV value contains the secret key or token
{ const K = kv(); const w = world({ db: 'ok' }); await run(env(K), T, w.f, noSleep);
  const all = [...K.m.values()].join(' ') + w.calls.join(' ');
  assert(!all.includes('sb_secret_zzz') && !all.includes('sbp_test'), 'no secret in KV or pushes'); }

// 7. one-off Postgres config request through KV (Dec 3 2026)
{ const K = kv(); let w = world({ db: 'ok' }); await run(env(K), T, w.f, noSleep);
  assert(!w.calls.some(c => c.includes('/config/database/postgres')), 'no request: config never touched');
  K.m.set('pgcfg_req', JSON.stringify({ get: true }));
  w = world({ db: 'ok' }); await run(env(K), T + 300e3, w.f, noSleep);
  assert(w.calls.includes('GET https://api.supabase.com/v1/projects/haeqzegdlwryvaecanrn/config/database/postgres') && !w.calls.some(c => c.startsWith('PUT')), 'get-only request reads, never writes');
  assert(!K.m.has('pgcfg_req') && JSON.parse(K.m.get('pgcfg_res')).get.status === 200, 'request consumed, answer stored');
  K.m.set('pgcfg_req', JSON.stringify({ set: { shared_buffers: '128MB', max_connections: '999' }, restart: true }));
  w = world({ db: 'ok' }); let st = await run(env(K), T + 600e3, w.f, noSleep);
  const pb = JSON.parse((w.calls.find(c => c.startsWith('PUTBODY ')) || 'PUTBODY {}').slice(8));
  assert(pb.shared_buffers === '128MB' && pb.statement_timeout === '120s' && pb.restart_database === true && !('max_connections' in pb), 'PUT merges current overrides, only allowed keys, restart flag ' + JSON.stringify(pb));
  assert(st.lastRestartAt === T + 600e3 && /^PUT 200/.test(st.pgcfg), 'restart recorded so the downtime is not taken for a freeze');
  // the restart: next two runs fail -> no automatic restart inside 30 min
  const a = world({ db: 'down', status: 'ACTIVE_HEALTHY' }); await run(env(K), T + 900e3, a.f, noSleep);
  const b = world({ db: 'down', status: 'ACTIVE_HEALTHY' }); await run(env(K), T + 1200e3, b.f, noSleep);
  assert(!a.calls.concat(b.calls).some(c => c.endsWith('/restart')), 'no watchdog restart during the config restart');
  K.m.set('pgcfg_req', 'not json'); w = world({ db: 'ok' }); await run(env(K), T + 1500e3, w.f, noSleep);
  assert(!w.calls.some(c => c.includes('/config/')) && JSON.parse(K.m.get('pgcfg_res')).err, 'bad request: nothing called, error stored');
  K.m.set('pgcfg_req', JSON.stringify({ set: { shared_buffers: '128MB' }, restart: true }));
  w = world({ db: 'ok', cfgPut: 403 }); st = await run(env(K), T + 1800e3, w.f, noSleep);
  assert(/^PUT 403/.test(st.pgcfg) && st.lastRestartAt !== T + 1800e3, 'refused PUT: reported, no restart recorded');
}
console.log(pass + ' passed, ' + fails + ' failed');
process.exit(fails ? 1 : 0);

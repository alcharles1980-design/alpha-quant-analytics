// USAGE (from the repo root, ~6 s):
//   STUB_OUT=/tmp/sync.json SUPABASE_URL=https://stub.supabase.co SUPABASE_KEY=stub POLYGON_API_KEY=stub \
//     node -r ./scripts/test-tipranks-sync-stub.js pipeline.js --tipranks-sync --tickers ALL
//   then: node scripts/test-tipranks-sync-stub.js --check /tmp/sync.json
// Preloaded with `node -r` before the REAL pipeline.js --tipranks-sync. Replaces fetch so nothing
// leaves the sandbox, scripts TipRanks per ticker, and runs the sync's own waits 100x faster while recording
// the delay the code ASKED for (that is what the spacing assertions read). Writes a report on exit.
// Nov 28 2026: pacing 19 s / 120 s / 480 s (first 10 s / 60 s / 240 s), watchlist funds skipped, list-only stocks added (TipRanks cache only).
// STUB_MODE=nolist makes the stock_selection_names read fail; STUB_MODE=nouniverse makes the market_universe_full read fail.
// v757: the names come from stock_selection_names (the lists plus Stock Selection's Other and Shortlist; XTR1 = such a name, type not
// known); STUB_MODE=subset runs the catch-up (--tickers XA,BRK.B,LST3): TipRanks for just those, nothing else.
const fs = require('fs');
const WATCH = ['AAA', 'EEE', 'FND1', 'GGG', 'BBB', 'HHH', 'CCC', 'FFF', 'DDD', 'FND2'];
const TYPES = { AAA: 'CS', GGG: 'CS', BBB: 'CS', HHH: 'CS', CCC: 'CS', DDD: 'ADRC', FND1: 'ETF', FND2: 'ETV' };   // EEE, FFF: not in the universe
const LIST = [{ ticker: 'AAA', asset_type: 'CS' }, { ticker: 'LST1', asset_type: 'CS' }, { ticker: 'LFND', asset_type: 'ETF' },
  { ticker: 'BRK.B', asset_type: 'CS' }, { ticker: 'LST3', asset_type: 'ADRC' }, { ticker: 'BBB', asset_type: 'CS' }, { ticker: 'LST1', asset_type: 'CS' },
  { ticker: 'XTR1', asset_type: null }];

if (process.argv[2] === '--check') {
  const R = JSON.parse(fs.readFileSync(process.argv[3], 'utf8')), mode = process.argv[4] || '';
  const fails = []; const ok = (c, m) => { if (!c) fails.push(m); };
  const trq = R.ev.filter(e => e.kind === 'tr_request').map(e => e.tk);
  if (mode === 'subset') {
    ok(JSON.stringify(trq) === JSON.stringify(['XA', 'BRK.B', 'LST3']), 'TipRanks request order ' + trq.join(','));
    ok(JSON.stringify(R.delays) === JSON.stringify([19000, 19000]), 'delays ' + JSON.stringify(R.delays));
    ok(!R.ev.some(e => e.kind === 'poly' || e.kind === 'save_tr' || e.kind === 'mark_nocov' || e.kind === 'read'), 'no watchlist, list, universe, Polygon or glance call ' + JSON.stringify(R.ev.filter(e => /poly|save_tr|mark|read/.test(e.kind)).slice(0, 5)));
    const cacheS = R.ev.filter(e => e.kind === 'tr_cache').map(e => e.tk).sort();
    ok(JSON.stringify(cacheS) === JSON.stringify(['BRK.B', 'XA']), 'tipranks_cache writes ' + cacheS.join(','));
    ok(!R.ev.some(e => e.kind === 'unexpected'), 'unexpected calls ' + JSON.stringify(R.ev.filter(e => e.kind === 'unexpected')));
    const lastS = R.ev.filter(e => e.kind === 'progress').pop();
    ok(lastS && lastS.status === 'done' && /^Catch-up · TipRanks 2\/3 \(XA BRK\.B LST3; 0 fail, 1 no coverage/.test(lastS.msg), 'final message ' + (lastS && lastS.msg));
    console.log(fails.length ? 'FAIL\n  ' + fails.join('\n  ') : 'PASS (subset): ' + trq.length + ' TipRanks requests, delays ' + JSON.stringify(R.delays));
    console.log('final message: ' + (lastS && lastS.msg));
    process.exit(fails.length ? 1 : 0);
  }
  const want = mode === 'nolist' ? ['AAA', 'EEE', 'GGG', 'BBB', 'HHH', 'CCC', 'FFF', 'DDD', 'GGG', 'HHH']
    : mode === 'nouniverse' ? ['AAA', 'EEE', 'FND1', 'GGG', 'BBB', 'HHH', 'CCC', 'FFF', 'DDD', 'FND2', 'LST1', 'BRK.B', 'LST3', 'XTR1', 'GGG', 'HHH']
    : ['AAA', 'EEE', 'GGG', 'BBB', 'HHH', 'CCC', 'FFF', 'DDD', 'LST1', 'BRK.B', 'LST3', 'XTR1', 'GGG', 'HHH'];
  ok(JSON.stringify(trq) === JSON.stringify(want), 'TipRanks request order ' + trq.join(','));
  const wantD = mode === 'nolist' ? [19000, 19000, 120000, 19000, 120000, 19000, 19000, 480000, 19000]
    : mode === 'nouniverse' ? [19000, 19000, 19000, 120000, 19000, 120000, 19000, 19000, 19000, 19000, 19000, 19000, 19000, 480000, 19000]
    : [19000, 19000, 120000, 19000, 120000, 19000, 19000, 19000, 19000, 19000, 19000, 480000, 19000];
  ok(JSON.stringify(R.delays) === JSON.stringify(wantD), 'delays ' + JSON.stringify(R.delays));
  const poly = [...new Set(R.ev.filter(e => e.kind === 'poly').map(e => e.tk))].sort();
  ok(JSON.stringify(poly) === JSON.stringify(WATCH.slice().sort()), 'Polygon = every watchlist ticker ' + poly.join(','));
  const glance = R.ev.filter(e => e.kind === 'save_tr').map(e => e.tk).sort();
  const wantG = mode === 'nouniverse' ? ['AAA', 'BBB', 'CCC', 'DDD', 'FND1', 'FND2', 'GGG'] : ['AAA', 'BBB', 'CCC', 'DDD', 'GGG'];
  ok(JSON.stringify(glance) === JSON.stringify(wantG), 'glance saves (watchlist only) ' + glance.join(','));
  const cache = R.ev.filter(e => e.kind === 'tr_cache').map(e => e.tk).sort();
  const wantC = mode === 'nolist' ? ['AAA', 'BBB', 'CCC', 'DDD', 'GGG'] : (mode === 'nouniverse' ? ['AAA', 'BBB', 'BRK.B', 'CCC', 'DDD', 'FND1', 'FND2', 'GGG', 'LST1', 'XTR1']
    : ['AAA', 'BBB', 'BRK.B', 'CCC', 'DDD', 'GGG', 'LST1', 'XTR1']);
  ok(JSON.stringify(cache) === JSON.stringify(wantC), 'tipranks_cache writes ' + cache.join(','));
  const marks = R.ev.filter(e => e.kind === 'mark_nocov').map(e => e.tk).sort();
  ok(JSON.stringify(marks) === JSON.stringify(['EEE', 'FFF']), 'no-coverage marks (watchlist only; LST3 404 not marked) ' + marks.join(','));
  ok(!R.ev.some(e => e.kind === 'unexpected'), 'unexpected calls ' + JSON.stringify(R.ev.filter(e => e.kind === 'unexpected')));
  const last = R.ev.filter(e => e.kind === 'progress').pop();
  ok(last && last.status === 'done', 'final status done');
  ok(last && (mode === 'nolist' ? /LIST READ FAILED/.test(last.msg) : /\(4 list-only, /.test(last.msg)), 'final message ' + (last && last.msg));
  ok(last && new RegExp(mode === 'nouniverse' ? ' 0 funds skipped' : ' 2 funds skipped').test(last.msg), 'funds skipped in message');
  console.log(fails.length ? 'FAIL\n  ' + fails.join('\n  ') : 'PASS (' + (mode || 'normal') + '): ' + trq.length + ' TipRanks requests, delays ' + JSON.stringify(R.delays));
  console.log('final message: ' + (last && last.msg));
  process.exit(fails.length ? 1 : 0);
}

const OUT = process.env.STUB_OUT, MODE = process.env.STUB_MODE || '';
const ev = []; const tries = {}; const delays = [];
const T0 = Date.now();
const rec = (kind, o) => ev.push(Object.assign({ kind, t: Date.now() - T0 }, o || {}));
const realST = global.setTimeout;
global.setTimeout = function (fn, ms) {
  // only the sync's own waits (pipeline.js sleep()) are recorded and sped up; reportProgress's 10 s abort timers are not
  const fromSleep = /\bat sleep \(/.test(new Error().stack || '');
  if (fromSleep && ms >= 1000) { delays.push(ms); return realST(fn, Math.ceil(ms / 100)); }
  return realST(fn, ms);
};
const resp = (status, obj) => ({ ok: status < 400, status, json: async () => obj, text: async () => JSON.stringify(obj) });
const OK = { experts: [{ includedInConsensus: true, ratings: [{ date: '2026-10-01', ratingId: 1, priceTarget: 120 }] }],
             tipranksStockScore: { score: 8 }, prices: [{ p: 100 }] };
global.fetch = async function (url, opts) {
  url = String(url); const body = opts && opts.body ? JSON.parse(opts.body) : null;
  if (url.includes('tipranks-proxy')) {
    const tk = new URL(url).searchParams.get('ticker'); tries[tk] = (tries[tk] || 0) + 1;
    rec('tr_request', { tk, attempt: tries[tk] });
    if (tk === 'EEE' || tk === 'FFF' || tk === 'LST3') return resp(404, { error: true, status: 404, message: 'TipRanks returned 404' });
    if (tk === 'GGG' && tries[tk] === 1) return resp(403, { error: true, status: 403, message: 'Non-JSON response (likely blocked)' });
    if (tk === 'HHH') return resp(429, { error: true, status: 429, message: 'TipRanks returned 429' });
    return resp(200, OK);
  }
  if (url.includes('api.polygon.io')) { const m = url.match(/tickers\/([^/?]+)/) || url.match(/ticker\/([^/?]+)/); if (m) rec('poly', { tk: decodeURIComponent(m[1]) }); return resp(200, {}); }
  if (url.includes('/rest/v1/stocks_watchlist')) { rec('read', { what: 'watchlist' }); return resp(200, url.includes('offset=0') ? WATCH.map(t => ({ ticker: t })) : []); }
  if (url.includes('/rest/v1/market_universe_full')) {
    rec('read', { what: 'universe' });
    if (MODE === 'nouniverse') return resp(500, { message: 'stub: refused' });
    const inl = decodeURIComponent(url).match(/ticker=in\.\(([^)]*)\)/);
    const asked = inl ? inl[1].split(',').map(x => x.replace(/"/g, '')) : [];
    return resp(200, asked.filter(t => TYPES[t]).map(t => ({ ticker: t, type: TYPES[t] })));
  }
  if (url.includes('/rest/v1/stock_selection_names')) {
    rec('read', { what: 'names' });
    if (MODE === 'nolist') return resp(503, { message: 'stub: refused' });
    return resp(200, url.includes('offset=0') ? LIST : []);
  }
  if (url.includes('/rest/v1/pipeline_status')) { if (body && body.message) rec('progress', { msg: body.message, status: body.status }); return resp(200, []); }
  if (url.includes('rpc/mark_glance_tipranks_nocoverage')) { rec('mark_nocov', { tk: body.p_ticker }); return resp(200, true); }
  if (url.includes('rpc/save_glance_tipranks')) { rec('save_tr', { tk: body.p_ticker }); return resp(200, null); }
  if (url.includes('rpc/save_glance_polygon')) return resp(200, null);
  if (url.includes('/rest/v1/tipranks_cache')) { rec('tr_cache', { tk: body.ticker }); return resp(201, []); }
  rec('unexpected', { url: url.slice(0, 120) }); return resp(200, []);
};
process.on('exit', () => fs.writeFileSync(OUT, JSON.stringify({ ev, tries, delays }, null, 1)));

// USAGE (from the repo root, ~3 s):
//   STUB_OUT=/tmp/sr.json SUPABASE_URL=https://stub.supabase.co SUPABASE_KEY=stub POLYGON_API_KEY=stub \
//     node -r ./scripts/test-sector-refresh-stub.js pipeline.js --sector-refresh --tickers ALL
// Preloaded with `node -r` before the REAL pipeline.js --sector-refresh (Nov 25 2026). Replaces fetch so nothing leaves the
// sandbox. The market_universe_full POST behaves like PostgREST: a batch whose objects do not all carry the same keys is
// refused with 400 PGRST102, the rule the old Step 3 broke. Writes what was accepted, refused and reported to STUB_OUT.
// Expected with the fixed job: 0 refused; AAA/BBB/CCC prices and company shares + shares_as_of; FFF size from stored
// shares; GGG (list fund) shares 3,000,000 and size 3,000,000 × 20; HHH (list fund, no Polygon count) left alone; status
// complete. Positive control: the pre-fix pipeline.js refuses the price batch and still reports "complete".
// STUB_REFUSE_FUNDS=1 refuses any batch holding GGG: the fixed job must then end with status error and the count.
// v757: the funds come from stock_selection_names: III (a fund in Other) is asked in Step 4b, XUN (type not known) is not;
// the log line reads "List funds: 1/3 share counts refreshed, 2 without a count".
const fs = require('fs');
const OUT = process.env.STUB_OUT;
const accepted = [], refused = [], progress = [], polyDetail = [];
const resp = (status, obj) => ({ ok: status < 400, status, json: async () => obj, text: async () => JSON.stringify(obj) });
const realST = global.setTimeout;
global.setTimeout = function (fn, ms) { return realST(fn, ms >= 100 ? 1 : ms); };   // sleeps run fast
const UNIVERSE = [
  { ticker: 'AAA', type: 'CS', shares_outstanding: null, shares_as_of: null, price: 9 },
  { ticker: 'BBB', type: 'CS', shares_outstanding: null, shares_as_of: null, price: 9 },
  { ticker: 'CCC', type: 'ADRC', shares_outstanding: 555, shares_as_of: '2026-11-01', price: 9 },
  { ticker: 'FFF', type: 'ETF', shares_outstanding: 1000000, shares_as_of: null, price: 9 },
  { ticker: 'GGG', type: 'ETF', shares_outstanding: 1500000, shares_as_of: null, price: 9 },
  { ticker: 'HHH', type: 'ETF', shares_outstanding: 7000000, shares_as_of: null, price: 9 },
  { ticker: 'III', type: 'ETF', shares_outstanding: null, shares_as_of: null, price: 9 },
];
const CLOSES = { AAA: 100, BBB: 50, CCC: 10, FFF: 30, GGG: 20, HHH: 5, III: 7 };
const DETAIL = {
  AAA: { type: 'CS', market_cap: 1e12, weighted_shares_outstanding: 1e10, share_class_shares_outstanding: 9e9 },
  BBB: { type: 'CS', weighted_shares_outstanding: 2e9 },                       // no market_cap: shares × price fallback
  CCC: { type: 'ADRC', market_cap: 5e9 },                                     // no shares: keep the stored 555 and its date
  GGG: { type: 'ETF', share_class_shares_outstanding: 3000000 },
  HHH: { type: 'ETF' },                                                       // no count (like SNXX)
};
global.fetch = async function (url, opts) {
  url = String(url); const method = (opts && opts.method) || 'GET';
  const body = opts && opts.body ? JSON.parse(opts.body) : null;
  if (url.includes('/v2/aggs/grouped/')) return resp(200, { results: Object.keys(CLOSES).map(T => ({ T, c: CLOSES[T] })).concat(
    Array.from({ length: 120 }, (_, i) => ({ T: 'ZZ' + i, c: 1 }))) });       // >100 results, as the job requires
  if (url.includes('/v3/reference/tickers/')) {
    const tk = decodeURIComponent(url.split('/v3/reference/tickers/')[1].split('?')[0]); polyDetail.push(tk);
    if (tk.startsWith('ZZ')) return resp(404, {});                            // "new" tickers: not absorbed
    return resp(200, { results: DETAIL[tk] || {} });
  }
  if (url.includes('/rest/v1/pipeline_status')) { if (method === 'POST' || method === 'PATCH') progress.push(body); return resp(200, []); }
  // v757: every name Stock Selection shows (stock_selection_names, one row a name): III = a fund in Other (no Polygon count), XUN = an
  // Other name whose type is not known yet (left to Step 5: never asked in Step 4b)
  if (url.includes('/rest/v1/stock_selection_names')) return resp(200, [{ ticker: 'AAA', asset_type: 'CS' }, { ticker: 'GGG', asset_type: 'ETF' },
    { ticker: 'HHH', asset_type: 'ETF' }, { ticker: 'III', asset_type: 'ETF' }, { ticker: 'XUN', asset_type: null }]);
  if (url.includes('/rest/v1/market_universe_full')) {
    if (method === 'GET') { const off = +(new URL(url).searchParams.get('offset') || 0); return resp(200, off ? [] : UNIVERSE); }
    if (process.env.STUB_REFUSE_FUNDS && body.some(o => o.ticker === 'GGG')) { refused.push(...body.map(o => o.ticker)); return resp(500, { message: 'stub refusal' }); }
    const keys = body.map(o => Object.keys(o).sort().join(','));
    if (new Set(keys).size > 1) { refused.push(...body.map(o => o.ticker)); return resp(400, { code: 'PGRST102', message: 'All object keys must match' }); }
    accepted.push(...body); return resp(201, null);
  }
  return resp(200, []);
};
process.on('exit', () => fs.writeFileSync(OUT, JSON.stringify({ accepted, refused, progress, polyDetail }, null, 1)));

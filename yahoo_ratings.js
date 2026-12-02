// ============================================================================
// YAHOO ANALYST RATINGS PIPELINE  (mode: 'yahoo-ratings')
// ----------------------------------------------------------------------------
// Pulls analyst ratings from Yahoo Finance's quoteSummary endpoint, which
// requires a cookie+crumb handshake. We get ONE crumb and reuse it across the
// whole batch (re-handshaking only if it expires), with jittered delays and
// 429/401 backoff to avoid the runner IP being rate-limited or blocked.
//
// Nightly: pulls the top N (default 1000) tickers by chop composite_score.
// On-demand: a single ticker via --tickers SYM (used by the page's fetch btn).
//
// Stores into yahoo_ratings: reco_mean/key, target hi/mean/lo, current_price,
// num_analysts, and the strongBuy/buy/hold/sell/strongSell counts.
//
// v748: also the earnings dates. From quoteSummary's calendarEvents module (same request):
// earn_next_start / earn_next_end (Yahoo's next report date, or its window when estimated),
// earn_next_est (isEarningsDateEstimate) and earn_call_at (earningsCallDate). From the v7 quote
// endpoint, 50 symbols a request: q_earn_ts (earningsTimestamp), q_earn_start / q_earn_end,
// q_earn_est. The universe always includes the ADV-list stocks (v757: and Stock Selection's Other and Shortlist names,
// stock_selection_names), whatever the
// chop scan holds, and class shares are asked for with a dash (BRK.B -> BRK-B) but stored as listed.
//
// Exports runYahooRatings(deps). deps: { SB_URL, sbHeaders, sbUpsert,
// reportProgress }.
// ============================================================================

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const YR_DEFAULT_LIMIT = 3000;     // safety ceiling; covers the full ratable set (~1,700 stocks+ADRs)
const YR_BASE_DELAY = 350;         // ms, base spacing between calls
const YR_JITTER = 450;             // ms, random extra (250-800ms total-ish)
const YR_MAX_BACKOFF = 60000;      // cap a single backoff at 60s

const YR_QUOTE_BATCH = 50;         // v748: symbols per v7 quote request
const FUND_TYPES = { ETF: 1, ETV: 1, ETN: 1, ETS: 1, FUND: 1 };

function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
function jitterDelay() { return YR_BASE_DELAY + Math.floor(Math.random() * YR_JITTER); }
// Yahoo writes class shares with a dash (BRK-B); the lists and the chop scan with a dot (BRK.B)
function ySym(t) { return String(t).replace(/\./g, '-'); }
// epoch seconds (a number or Yahoo's {raw, fmt}) -> ISO string, or null
function isoOf(x) {
  var v = x && typeof x === 'object' ? x.raw : x;
  return (typeof v === 'number' && isFinite(v) && v > 0) ? new Date(v * 1000).toISOString() : null;
}

// ---- cookie + crumb handshake ----------------------------------------------
// Returns { cookie, crumb } or throws.
async function getCrumb() {
  // Step 1: session cookie from fc.yahoo.com
  var r1 = await fetch('https://fc.yahoo.com/', { headers: { 'User-Agent': UA } });
  var setCookie = r1.headers.get('set-cookie') || '';
  var cookie = setCookie.split(',').map(function (c) { return c.split(';')[0].trim(); }).filter(Boolean).join('; ');
  if (!cookie) throw new Error('no cookie from fc.yahoo.com');
  // Step 2: crumb using that cookie
  var r2 = await fetch('https://query1.finance.yahoo.com/v1/test/getcrumb', { headers: { 'User-Agent': UA, 'Cookie': cookie } });
  if (!r2.ok) throw new Error('getcrumb HTTP ' + r2.status);
  var crumb = (await r2.text()).trim();
  if (!crumb || crumb.length > 40) throw new Error('bad crumb');
  return { cookie: cookie, crumb: crumb };
}

// ---- fetch one ticker's ratings; returns row | null | {_rateLimited:true} ---
async function fetchRating(ticker, sess) {
  var url = 'https://query1.finance.yahoo.com/v10/finance/quoteSummary/' + encodeURIComponent(ySym(ticker)) +
    '?modules=financialData,recommendationTrend,calendarEvents&crumb=' + encodeURIComponent(sess.crumb);
  var r;
  try {
    r = await fetch(url, { headers: { 'User-Agent': UA, 'Cookie': sess.cookie } });
  } catch (e) { return { _err: 'fetch ' + e.message }; }
  if (r.status === 429) return { _rateLimited: true };
  if (r.status === 401) return { _crumbExpired: true };
  // 404 (and 400/422 from the quoteSummary "not found" path) means Yahoo has
  // no fundamentals for this symbol — almost always an ETF/ETN/fund/preferred
  // with no analyst coverage. That's NO-DATA, not a failure.
  if (r.status === 404 || r.status === 422 || r.status === 400) return null;
  if (!r.ok) return { _err: 'HTTP ' + r.status };
  var body;
  try { body = await r.json(); } catch (e) { return { _err: 'json' }; }
  // Yahoo sometimes returns 200 with an error envelope for unknown symbols.
  if (body && body.quoteSummary && body.quoteSummary.error) return null;
  var res = body && body.quoteSummary && body.quoteSummary.result && body.quoteSummary.result[0];
  if (!res) return null; // no data for this ticker (delisted/ETF/etc.)
  var fd = res.financialData || {};
  var tr = (res.recommendationTrend && res.recommendationTrend.trend && res.recommendationTrend.trend[0]) || {};
  function raw(x) { return x && typeof x === 'object' ? (x.raw != null ? x.raw : null) : (x != null ? x : null); }
  // v748: earnings dates (calendarEvents). earningsDate holds one date, or two (a window) while Yahoo estimates it.
  var ce = (res.calendarEvents && res.calendarEvents.earnings) || {};
  var ed = Array.isArray(ce.earningsDate) ? ce.earningsDate.map(isoOf).filter(Boolean) : [];
  var cd = Array.isArray(ce.earningsCallDate) ? ce.earningsCallDate.map(isoOf).filter(Boolean) : [];
  var est = ce.isEarningsDateEstimate;
  if (est && typeof est === 'object') est = est.raw;
  // require at least a recommendation, a target or an earnings date to count as real data
  var rm = raw(fd.recommendationMean), tm = raw(fd.targetMeanPrice);
  if (rm == null && tm == null && tr.buy == null && !ed.length) return null;
  return {
    ticker: ticker,
    reco_mean: rm,
    reco_key: fd.recommendationKey || null,
    target_mean: tm,
    target_high: raw(fd.targetHighPrice),
    target_low: raw(fd.targetLowPrice),
    current_price: raw(fd.currentPrice),
    num_analysts: raw(fd.numberOfAnalystOpinions),
    strong_buy: tr.strongBuy != null ? tr.strongBuy : null,
    buy: tr.buy != null ? tr.buy : null,
    hold: tr.hold != null ? tr.hold : null,
    sell: tr.sell != null ? tr.sell : null,
    strong_sell: tr.strongSell != null ? tr.strongSell : null,
    earn_next_start: ed[0] || null,
    earn_next_end: ed.length > 1 ? ed[ed.length - 1] : null,
    earn_next_est: typeof est === 'boolean' ? est : null,
    earn_call_at: cd[0] || null,
    fetched_at: new Date().toISOString(),
  };
}

// ---- v748: earnings timestamps from the v7 quote endpoint, 50 symbols a request -------------------
// Returns { map: {TICKER: {q_earn_ts, q_earn_start, q_earn_end, q_earn_est}}, ok, failed, sess }.
// ok is false when any batch failed after its retries: the caller then leaves the q_* columns out of
// every row (stored values kept; a bulk upsert needs the same keys on every row).
async function fetchQuoteEarnings(tickers, sess) {
  var map = {}, failed = 0;
  for (var i = 0; i < tickers.length; i += YR_QUOTE_BATCH) {
    var batch = tickers.slice(i, i + YR_QUOTE_BATCH), back = {};
    batch.forEach(function (t) { back[ySym(t).toUpperCase()] = t; });
    var done = false;
    for (var attempt = 0; attempt < 4 && !done; attempt++) {
      var url = 'https://query1.finance.yahoo.com/v7/finance/quote?symbols=' + encodeURIComponent(batch.map(ySym).join(',')) +
        '&fields=earningsTimestamp,earningsTimestampStart,earningsTimestampEnd,isEarningsDateEstimate&crumb=' + encodeURIComponent(sess.crumb);
      var r = null;
      try { r = await fetch(url, { headers: { 'User-Agent': UA, 'Cookie': sess.cookie } }); } catch (e) { r = null; }
      if (r && r.ok) {
        var body = null;
        try { body = await r.json(); } catch (e) { body = null; }
        var res = body && body.quoteResponse && body.quoteResponse.result;
        if (Array.isArray(res)) {
          res.forEach(function (q) {
            var t = back[String(q.symbol || '').toUpperCase()];
            if (!t) return;
            map[t] = { q_earn_ts: isoOf(q.earningsTimestamp), q_earn_start: isoOf(q.earningsTimestampStart), q_earn_end: isoOf(q.earningsTimestampEnd),
              q_earn_est: typeof q.isEarningsDateEstimate === 'boolean' ? q.isEarningsDateEstimate : null };
          });
          done = true; break;
        }
      }
      if (r && r.status === 401) { try { sess = await getCrumb(); } catch (e) { /* retry with the old one */ } }
      await sleep(r && r.status === 429 ? 5000 * (attempt + 1) : 1500 * (attempt + 1));
    }
    if (!done) failed += batch.length;
    await sleep(jitterDelay());
  }
  return { map: map, ok: failed === 0, failed: failed, sess: sess };
}

// ============================================================================
// MAIN ENTRY
// ============================================================================
async function runYahooRatings(deps, opts) {
  var SB_URL = deps.SB_URL, sbHeaders = deps.sbHeaders, sbUpsert = deps.sbUpsert,
    reportProgress = deps.reportProgress;
  opts = opts || {};
  var explicitTickers = opts.tickers && opts.tickers.length ? opts.tickers : null;
  var limit = opts.limit || YR_DEFAULT_LIMIT;

  // Concurrent-run guard (updated_at recency, mirror chop pipeline)
  try {
    var lockR = await fetch(SB_URL + '/rest/v1/pipeline_status?mode=eq.yahoo-ratings&status=eq.running&select=updated_at&order=updated_at.desc&limit=3', { headers: sbHeaders() });
    if (lockR.ok) {
      var lk = await lockR.json();
      for (var i = 0; i < lk.length; i++) {
        var age = (Date.now() - new Date(lk[i].updated_at).getTime()) / 1000;
        if (age < 300) { await reportProgress({ mode: 'yahoo-ratings', ticker: 'ALL', status: 'error', progress_pct: 0, message: 'Another ratings run active (' + Math.round(age) + 's ago). Aborting.' }); return; }
      }
    }
  } catch (e) { /* continue */ }

  await reportProgress({ mode: 'yahoo-ratings', ticker: 'ALL', status: 'running', progress_pct: 0, message: 'Building ticker list...' });

  // ---- universe ----
  var tickers = [];
  if (explicitTickers) {
    tickers = explicitTickers.map(function (t) { return t.toUpperCase(); });
  } else {
    // Full RATABLE universe: every stock (CS) + ADR (ADRC) from the latest chop
    // scan, ordered by chop score. ETFs/ETNs/funds/preferreds are skipped —
    // they have no analyst coverage, so fetching them only wastes calls and
    // adds block risk. `limit` remains a safety ceiling.
    var sdR = await fetch(SB_URL + '/rest/v1/cached_chop_screener?select=scan_date&order=scan_date.desc&limit=1', { headers: sbHeaders() });
    var sdRows = await sdR.json();
    if (!sdRows.length) { await reportProgress({ mode: 'yahoo-ratings', ticker: 'ALL', status: 'error', progress_pct: 0, message: 'No chop scan found.' }); return; }
    var sd = sdRows[0].scan_date;
    var off = 0;
    while (tickers.length < limit) {
      var h = sbHeaders(); h['Range'] = off + '-' + (off + 999);
      var tr = await fetch(SB_URL + '/rest/v1/cached_chop_screener?scan_date=eq.' + sd + '&ticker_type=in.(CS,ADRC)&select=ticker&order=composite_score.desc.nullslast,ticker.asc', { headers: h });
      if (!tr.ok) break;
      var batch = await tr.json();
      if (!Array.isArray(batch) || batch.length === 0) break;
      for (var b = 0; b < batch.length && tickers.length < limit; b++) tickers.push(batch[b].ticker);
      if (batch.length < 1000) break;
      off += 1000;
    }
  }
  // v748: the ADV-list stocks always, whatever the chop scan holds (a partial chop scan on 27 Nov 2026 left
  // NU, STM and SKHY out of three daily runs). Funds have no analysts or earnings.
  // v757: every stock Stock Selection shows: the lists plus its Other and Shortlist names (stock_selection_names).
  var listAdded = 0, listErr = null;
  if (!explicitTickers) {
    try {
      var have = {};
      tickers.forEach(function (x) { have[x] = 1; });
      for (var lo = 0; lo < 10000; lo += 1000) {
        var lh = sbHeaders(); lh['Range-Unit'] = 'items'; lh['Range'] = lo + '-' + (lo + 999);
        var lr = await fetch(SB_URL + '/rest/v1/stock_selection_names?select=ticker,asset_type', { headers: lh });
        if (!lr.ok) { listErr = 'HTTP ' + lr.status; break; }
        var lrows = await lr.json();
        lrows.forEach(function (x) { if (!FUND_TYPES[String(x.asset_type || '').toUpperCase()] && !have[x.ticker]) { have[x.ticker] = 1; tickers.push(x.ticker); listAdded++; } });
        if (lrows.length < 1000) break;
      }
    } catch (e) { listErr = e.message; }
  }
  if (tickers.length === 0) { await reportProgress({ mode: 'yahoo-ratings', ticker: 'ALL', status: 'error', progress_pct: 0, message: 'No tickers to fetch.' }); return; }
  console.log('Yahoo ratings: ' + tickers.length + ' tickers');

  // ---- one crumb for the whole batch ----
  var sess;
  try { sess = await getCrumb(); } catch (e) { await reportProgress({ mode: 'yahoo-ratings', ticker: 'ALL', status: 'error', progress_pct: 0, message: 'Crumb handshake failed: ' + e.message }); return; }
  console.log('Got crumb.');

  // ---- v748: earnings timestamps for the whole batch, before the per-ticker loop ----
  await reportProgress({ mode: 'yahoo-ratings', ticker: 'ALL', status: 'running', progress_pct: 0, message: 'Earnings timestamps (v7 quote) for ' + tickers.length + ' tickers...' });
  var qe = await fetchQuoteEarnings(tickers, sess);
  sess = qe.sess;
  console.log('v7 quote earnings: ' + Object.keys(qe.map).length + ' of ' + tickers.length + (qe.ok ? '' : ' (' + qe.failed + ' not read: q_earn_* left as stored)'));

  var buffer = [];
  var ok = 0, noData = 0, failed = 0, refused = 0;
  var consecutiveRateLimits = 0;

  for (var t = 0; t < tickers.length; t++) {
    var tk = tickers[t];
    var row = await fetchRating(tk, sess);

    // crumb expired → re-handshake once and retry this ticker
    if (row && row._crumbExpired) {
      try { sess = await getCrumb(); console.log('Refreshed crumb.'); } catch (e) { /* keep going, will fail */ }
      await sleep(1500);
      row = await fetchRating(tk, sess);
    }
    // rate limited → exponential backoff, then retry this ticker
    if (row && row._rateLimited) {
      consecutiveRateLimits++;
      var backoff = Math.min(YR_MAX_BACKOFF, 3000 * Math.pow(2, consecutiveRateLimits - 1));
      console.log('429 on ' + tk + ' — backing off ' + backoff + 'ms');
      await reportProgress({ mode: 'yahoo-ratings', ticker: tk, status: 'running', progress_pct: Math.round(t / tickers.length * 95), message: 'Rate limited — backing off ' + Math.round(backoff / 1000) + 's (' + ok + ' done)' });
      await sleep(backoff);
      // refresh crumb after a rate-limit pause (often helps)
      try { sess = await getCrumb(); } catch (e) { /* */ }
      row = await fetchRating(tk, sess);
    } else {
      consecutiveRateLimits = 0;
    }

    if (row && row.ticker && qe.ok) {
      var q = qe.map[tk] || {};
      row.q_earn_ts = q.q_earn_ts || null; row.q_earn_start = q.q_earn_start || null;
      row.q_earn_end = q.q_earn_end || null; row.q_earn_est = q.q_earn_est != null ? q.q_earn_est : null;
    }
    if (row && row.ticker) { buffer.push(row); ok++; }
    else if (row === null) { noData++; }
    else { failed++; }

    // flush every 100
    if (buffer.length >= 100) {
      var f = buffer.splice(0, buffer.length);
      refused += (await sbUpsert('yahoo_ratings', f, 'ticker')) || 0;
    }
    if (t % 20 === 0 || t === tickers.length - 1) {
      await reportProgress({ mode: 'yahoo-ratings', ticker: tk, status: 'running', progress_pct: Math.round(t / tickers.length * 95), message: 'Fetched ' + (t + 1) + '/' + tickers.length + ' (ok ' + ok + ', no-data ' + noData + ', fail ' + failed + ')' });
    }

    await sleep(jitterDelay());
  }

  if (buffer.length) refused += (await sbUpsert('yahoo_ratings', buffer, 'ticker')) || 0;

  var extra = (listAdded ? ', ' + listAdded + ' list stocks added to the chop universe' : '') + (listErr ? ', LIST READ FAILED (' + listErr + ')' : '') +
    ', earnings timestamps ' + Object.keys(qe.map).length + (qe.ok ? '' : ' (' + qe.failed + ' NOT READ, kept as stored)') +
    (refused ? ', ' + refused + ' rows REFUSED by the database' : '');
  await reportProgress({ mode: 'yahoo-ratings', ticker: 'ALL', status: refused ? 'error' : 'complete', progress_pct: 100, message: 'Ratings done: ok ' + ok + ', no-data ' + noData + ', fail ' + failed + ' of ' + tickers.length + extra });
  if (refused) process.exitCode = 1;
  console.log('Yahoo ratings complete: ok=' + ok + ' noData=' + noData + ' failed=' + failed);
}

module.exports = { runYahooRatings, getCrumb, fetchRating, fetchQuoteEarnings };

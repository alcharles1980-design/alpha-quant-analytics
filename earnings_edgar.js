// ============================================================================
// SEC EDGAR LAST-EARNINGS PIPELINE  (mode: 'earnings-edgar')  ·  v748
// ----------------------------------------------------------------------------
// For every stock on the ADV lists and in Stock Selection's Other and Shortlist (stock_selection_names, v757; funds left out), or
// --tickers, find the newest
// 8-K whose items include 2.02, "Results of Operations and Financial Condition", in SEC
// EDGAR's submissions JSON. A US company files it when it releases its quarterly results, so its
// acceptanceDateTime is when the results came out. That time is UTC (checked Nov 30 2026: AAL
// 11:00Z = 07:00 ET, a before-the-open report; AAOI 21:10Z = 17:10 ET, after the close).
//
// Foreign private issuers (TSM, ASML, ARM, NVO, SAP, ...) file 6-K / 20-F, which carry no item
// numbers, so they are marked filer='foreign' and the page takes their last date from Yahoo.
//
// SEC fair access: a User-Agent naming the company and a contact, at most 10 requests a second
// (this job waits 150 ms between calls). company_tickers.json maps tickers to CIKs; class shares use
// a dash there (BRK-B).
//
// Writes cached_earnings: ticker, cik, filer, last_at, last_filed (EDGAR filingDate: a filing accepted
// after 5:30 pm ET gets the next business day and is disseminated at 6 am that day), last_form, last_acc
// (accession number), last_items, prev_at / prev_filed / prev_acc (the Item 2.02 8-K before it), rep_at / rep_filed / rep_form /
// rep_acc / rep_period (the newest 10-Q / 10-K and the period it covers), checked_at. Every row carries the same keys
// (a bulk insert with mixed keys is refused whole, CLAUDE.md §5.4) and a refused write ends the
// run in 'error'.
//
// Exports runEarningsEdgar(deps, opts). deps: { SB_URL, sbHeaders, sbUpsert, reportProgress }.
// ============================================================================

const SEC_UA = 'Alpha Quant Analytics admin@alphaquant.dev';
const SEC_GAP_MS = 150;            // <= ~7 requests a second, under SEC's 10
const FUND_TYPES = { ETF: 1, ETV: 1, ETN: 1, ETS: 1, FUND: 1 };
const MAX_OLDER_FILES = 2;         // 'recent' holds >= 1,000 filings or a year; look at most 2 older pages beyond it

function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

async function secJson(url) {
  var lastErr = null;
  for (var attempt = 0; attempt < 3; attempt++) {
    try {
      var r = await fetch(url, { headers: { 'User-Agent': SEC_UA, 'Accept-Encoding': 'gzip, deflate' } });
      if (r.status === 404) return { _status: 404 };
      if (r.status === 429 || r.status >= 500) { lastErr = 'HTTP ' + r.status; await sleep(2000 * (attempt + 1)); continue; }
      if (!r.ok) return { _status: r.status };
      return await r.json();
    } catch (e) { lastErr = e.message; await sleep(1500 * (attempt + 1)); }
  }
  return { _err: lastErr || 'failed' };
}

// The newest and the one before it: 8-K with Item 2.02, from one filings block (parallel arrays).
function scanBlock(b, found) {
  var forms = b.form || [];
  for (var i = 0; i < forms.length && found.length < 2; i++) {
    var f = forms[i];
    // 8-K only: an 8-K/A with Item 2.02 amends a release already filed, it is not a new one
    if (f !== '8-K') continue;
    var items = String((b.items && b.items[i]) || '').split(',').map(function (s) { return s.trim(); });
    if (items.indexOf('2.02') < 0) continue;
    var at = b.acceptanceDateTime && b.acceptanceDateTime[i];
    if (!at) continue;
    found.push({ at: at, filed: (b.filingDate && b.filingDate[i]) || null, form: f, acc: b.accessionNumber && b.accessionNumber[i], items: items.join(',') });
  }
}

// The newest quarterly or annual report (10-Q / 10-K / 10-KT, not amendments) in one filings block: a company that reports a
// quarter without an Item 2.02 8-K (BMNR since Nov 2025: 10-Qs and a 10-K only) is dated by it on the page.
function scanReport(b, rep) {
  if (rep.r) return;
  var forms = b.form || [];
  for (var i = 0; i < forms.length; i++) {
    var f = forms[i];
    if (f !== '10-Q' && f !== '10-K' && f !== '10-KT') continue;
    var at = b.acceptanceDateTime && b.acceptanceDateTime[i];
    if (!at) continue;
    rep.r = { at: at, filed: (b.filingDate && b.filingDate[i]) || null, form: f, acc: b.accessionNumber && b.accessionNumber[i], period: (b.reportDate && b.reportDate[i]) || null };
    return;
  }
}

function filerKind(forms) {
  var s = {};
  forms.forEach(function (f) { s[f] = 1; });
  if (s['10-Q'] || s['10-K'] || s['8-K'] || s['10-K/A'] || s['10-Q/A']) return 'us';
  if (s['6-K'] || s['20-F'] || s['40-F'] || s['20-F/A']) return 'foreign';
  return 'none';
}

async function edgarLast(cik) {
  var j = await secJson('https://data.sec.gov/submissions/CIK' + String(cik).padStart(10, '0') + '.json');
  if (!j || j._status || j._err) return { _err: j && (j._err || ('HTTP ' + j._status)) };
  var rec = (j.filings && j.filings.recent) || {};
  var found = [], rp = {};
  scanBlock(rec, found); scanReport(rec, rp);
  var files = (j.filings && j.filings.files) || [];
  for (var k = 0; k < files.length && k < MAX_OLDER_FILES && (found.length < 2 || !rp.r); k++) {
    await sleep(SEC_GAP_MS);
    var o = await secJson('https://data.sec.gov/submissions/' + files[k].name);
    if (o && !o._status && !o._err) { scanBlock(o, found); scanReport(o, rp); }
  }
  // every form in 'recent' (big banks file hundreds of 424B2 / FWP a month, so their 10-Q can sit past the first few hundred);
  // a company with an Item 2.02 8-K is a US filer whatever else it files
  return { filer: (found.length || rp.r) ? 'us' : filerKind(rec.form || []), last: found[0] || null, prev: found[1] || null, report: rp.r || null };
}

async function runEarningsEdgar(deps, opts) {
  var SB_URL = deps.SB_URL, sbHeaders = deps.sbHeaders, sbUpsert = deps.sbUpsert, reportProgress = deps.reportProgress;
  opts = opts || {};
  var MODE = 'earnings-edgar';
  await reportProgress({ mode: MODE, ticker: 'ALL', status: 'running', progress_pct: 0, message: 'Reading the lists...' });

  // ---- universe: every stock Stock Selection shows (funds have no earnings), or an explicit list ----
  var tickers = [];
  if (opts.tickers && opts.tickers.length) {
    tickers = opts.tickers.map(function (t) { return String(t).trim().toUpperCase(); }).filter(Boolean);
  } else {
    var seen = {};
    for (var off = 0; off < 10000; off += 1000) {
      var h = sbHeaders(); h['Range-Unit'] = 'items'; h['Range'] = off + '-' + (off + 999);
      var r = await fetch(SB_URL + '/rest/v1/stock_selection_names?select=ticker,asset_type', { headers: h });   // v757: the lists plus Stock Selection's Other and Shortlist
      if (!r.ok) { await reportProgress({ mode: MODE, ticker: 'ALL', status: 'error', progress_pct: 0, message: 'stock_selection_names read failed: HTTP ' + r.status }); return; }
      var rows = await r.json();
      rows.forEach(function (x) { if (!FUND_TYPES[String(x.asset_type || '').toUpperCase()] && !seen[x.ticker]) { seen[x.ticker] = 1; tickers.push(x.ticker); } });
      if (rows.length < 1000) break;
    }
  }
  tickers.sort();
  if (!tickers.length) { await reportProgress({ mode: MODE, ticker: 'ALL', status: 'error', progress_pct: 0, message: 'No tickers.' }); return; }
  console.log('EDGAR last earnings: ' + tickers.length + ' tickers');

  // ---- ticker -> CIK ----
  var ct = await secJson('https://www.sec.gov/files/company_tickers.json');
  if (!ct || ct._status || ct._err) { await reportProgress({ mode: MODE, ticker: 'ALL', status: 'error', progress_pct: 0, message: 'company_tickers.json: ' + (ct && (ct._err || ('HTTP ' + ct._status))) }); return; }
  var cikOf = {};
  Object.keys(ct).forEach(function (k) { var v = ct[k]; if (v && v.ticker) cikOf[String(v.ticker).toUpperCase()] = v.cik_str; });

  var out = [], nUs = 0, nFound = 0, nForeign = 0, nNoCik = 0, nErr = 0, errNames = [];
  for (var i = 0; i < tickers.length; i++) {
    var t = tickers[i];
    var cik = cikOf[t] || cikOf[t.replace(/\./g, '-')] || null;
    var row = { ticker: t, cik: cik, filer: 'unknown', last_at: null, last_filed: null, last_form: null, last_acc: null, last_items: null, prev_at: null, prev_filed: null, prev_acc: null, rep_at: null, rep_filed: null, rep_form: null, rep_acc: null, rep_period: null, checked_at: new Date().toISOString() };
    if (!cik) { nNoCik++; out.push(row); continue; }
    await sleep(SEC_GAP_MS);
    var e = await edgarLast(cik);
    if (e._err) { nErr++; errNames.push(t); continue; }   // not written: the stored row (if any) stays
    row.filer = e.filer;
    if (e.filer === 'us') nUs++; else if (e.filer === 'foreign') nForeign++;
    if (e.last) { nFound++; row.last_at = e.last.at; row.last_filed = e.last.filed; row.last_form = e.last.form; row.last_acc = e.last.acc; row.last_items = e.last.items; }
    if (e.prev) { row.prev_at = e.prev.at; row.prev_filed = e.prev.filed; row.prev_acc = e.prev.acc; }
    if (e.report) { row.rep_at = e.report.at; row.rep_filed = e.report.filed; row.rep_form = e.report.form; row.rep_acc = e.report.acc; row.rep_period = e.report.period; }
    out.push(row);
    if (i % 25 === 0) await reportProgress({ mode: MODE, ticker: t, status: 'running', progress_pct: Math.round(i / tickers.length * 95), message: 'EDGAR ' + (i + 1) + '/' + tickers.length });
  }

  var refused = out.length ? await sbUpsert('cached_earnings', out, 'ticker') : 0;
  var msg = 'EDGAR last earnings: ' + out.length + ' written of ' + tickers.length + ' (' + nFound + ' with an Item 2.02 8-K, ' + nUs + ' US filers, ' +
    nForeign + ' foreign filers, ' + nNoCik + ' without a CIK' + (nErr ? ', ' + nErr + ' not read: ' + errNames.slice(0, 12).join(' ') : '') + ')' +
    (refused ? ' · ' + refused + ' rows REFUSED by the database' : '');
  console.log(msg);
  await reportProgress({ mode: MODE, ticker: 'ALL', status: (refused || nErr > Math.max(3, tickers.length * 0.05)) ? 'error' : 'complete', progress_pct: 100, message: msg });
  if (refused) process.exitCode = 1;
}

module.exports = { runEarningsEdgar, edgarLast, scanBlock, scanReport, filerKind };

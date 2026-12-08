#!/usr/bin/env node
// Alpha Quant Analytics - Automated Pipeline
// Usage:
//   node pipeline.js --nightly --tickers ONON,CCL
//   node pipeline.js --hourly --tickers ONON,CCL
//
// Environment variables required:
//   POLYGON_API_KEY  - Polygon.io developer plan API key
//   SUPABASE_URL     - Supabase project URL
//   SUPABASE_KEY     - Supabase anon key

const POLYGON_KEY = process.env.POLYGON_API_KEY;
const SB_URL = process.env.SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_KEY;
const CAP_PER_LEVEL = 200;

// Known tickers Polygon mislabels (e.g. funds tagged as common stock "CS").
// Applied when building the universe so the type/label is correct everywhere.
const TICKER_TYPE_OVERRIDE = {
  VCX: 'FUND',   // Fundrise Innovation Fund, LLC — Polygon returns CS
};
const FEE_PER_SHARE = 0.005;

// ── Timezone ─────────────────────────────────────────────
const _etFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hour12: false });
function getETHourFromMs(ms) { return parseInt(_etFmt.format(new Date(ms))); }
function getETOffset(dateStr) {
  var d = new Date(dateStr + 'T12:00:00Z');
  var fmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hour12: false, year: 'numeric', month: 'numeric', day: 'numeric' });
  var parts = fmt.formatToParts(d);
  var utcH = d.getUTCHours(), etH = 0;
  for (var p of parts) { if (p.type === 'hour') etH = parseInt(p.value); }
  var off = utcH - etH; if (off < 0) off += 24;
  return off;
}
function toETHour(ts) { var ms; if (ts > 1e15) ms = ts / 1e6; else if (ts > 1e12) ms = ts / 1e3; else ms = ts; return getETHourFromMs(ms); }

// ── Supabase helpers ─────────────────────────────────────
function sbHeaders() { return { 'Content-Type': 'application/json', 'apikey': SB_KEY, 'Authorization': 'Bearer ' + SB_KEY, 'Prefer': 'return=representation' }; }

async function sbFetch(path, opts) {
  var r = await fetch(SB_URL + '/rest/v1/' + path, Object.assign({ headers: sbHeaders() }, opts || {}));
  if (!r.ok) { var t = await r.text(); throw new Error('Supabase error ' + r.status + ': ' + t); }
  return r.json();
}

async function sbFetchPaginated(path) {
  var all = [], offset = 0;
  while (true) {
    var sep = path.includes('?') ? '&' : '?';
    var rows = await sbFetch(path + sep + 'limit=1000&offset=' + offset);
    if (!rows.length) break;
    all = all.concat(rows);
    if (rows.length < 1000) break;
    offset += 1000;
  }
  return all;
}

async function sbUpsert(table, rows, conflictCols) {
  // Upsert in batches; surface failures (previously swallowed) and retry once.
  // conflictCols: optional comma-separated unique columns for ON CONFLICT.
  // Required when a table has BOTH a serial PK and a separate UNIQUE constraint
  // (e.g. cached_chop_screener: id PK + UNIQUE(ticker,scan_date)) — otherwise
  // PostgREST can't pick the merge target and the batch fails on conflict.
  var h = sbHeaders();
  var failed = 0;
  var onConflict = conflictCols ? ('?on_conflict=' + conflictCols) : '';
  for (var i = 0; i < rows.length; i += 200) {
    var batch = rows.slice(i, i + 200);
    var body = JSON.stringify(batch);
    var ok = false;
    for (var attempt = 0; attempt < 2 && !ok; attempt++) {
      try {
        var r = await fetch(SB_URL + '/rest/v1/' + table + onConflict, {
          method: 'POST',
          headers: Object.assign({}, h, { 'Content-Type': 'application/json', 'Prefer': 'resolution=merge-duplicates,return=minimal' }),
          body: body,
        });
        if (r.ok) { ok = true; }
        else {
          var txt = '';
          try { txt = await r.text(); } catch (e) { }
          console.log('  sbUpsert ' + table + ' batch ' + i + ' HTTP ' + r.status + ' ' + txt.slice(0, 200));
          await new Promise(function (res) { setTimeout(res, 1000); });
        }
      } catch (e) {
        console.log('  sbUpsert ' + table + ' batch ' + i + ' threw: ' + e.message);
        await new Promise(function (res) { setTimeout(res, 1000); });
      }
    }
    if (!ok) failed += batch.length;
  }
  if (failed) console.log('  sbUpsert ' + table + ': ' + failed + ' rows FAILED to write');
  return failed;
}

// ── Core Engine (must match app exactly) ─────────────────
function analyzePriceLevels(trades, tpPct) {
  if (!trades.length) return { levels: [], summary: {} };
  var tf = tpPct / 100;
  var minP = Infinity, maxP = -Infinity;
  for (var z = 0; z < trades.length; z++) { if (trades[z].price < minP) minP = trades[z].price; if (trades[z].price > maxP) maxP = trades[z].price; }
  var minLvl = Math.floor(minP * 100) / 100, maxLvl = Math.ceil(maxP * 100) / 100;
  var openLvl = Math.floor(trades[0].price * 100) / 100;
  var preSeedMax = Math.round(openLvl * 1.01 * 100) / 100;
  var minCents = Math.round(minLvl * 100), maxCents = Math.round(maxLvl * 100);
  var count = maxCents - minCents + 1;
  var lvlActive = new Uint8Array(count);
  var lvlCycles = new Int32Array(count);
  var lvlTarget = new Float64Array(count);
  var lvlPrice = new Float64Array(count);
  var openCents = Math.round(openLvl * 100);
  var preSeedMaxCents = Math.round(preSeedMax * 100);
  // Active-set: compact buffer of active level indices (avoids scanning all 10K+ levels per tick)
  var actBuf = new Int32Array(count); var actN = 0;
  for (var c = 0; c < count; c++) {
    lvlPrice[c] = (minCents + c) / 100;
    lvlTarget[c] = Math.ceil(lvlPrice[c] * (1 + tf) * 100) / 100;
    if (minCents + c >= openCents && minCents + c <= preSeedMaxCents) { lvlActive[c] = 1; actBuf[actN++] = c; }
  }
  for (var i = 1; i < trades.length; i++) {
    var p = trades[i].price;
    // SELL: scan only active levels
    var newN = 0;
    for (var ai = 0; ai < actN; ai++) {
      var j = actBuf[ai];
      if (p >= lvlTarget[j]) { lvlCycles[j]++; lvlActive[j] = 0; }
      else { actBuf[newN++] = j; }
    }
    // BUY: activate level at current price
    var idx = Math.floor(p * 100) - minCents;
    if (idx >= 0 && idx < count && lvlActive[idx] === 0) { lvlActive[idx] = 1; actBuf[newN++] = idx; }
    actN = newN;
  }
  var totalCycles = 0, activeLevels = 0;
  var levels = [];
  for (var c2 = 0; c2 < count; c2++) { totalCycles += lvlCycles[c2]; if (lvlCycles[c2] > 0) { activeLevels++; levels.push({ price: lvlPrice[c2], target: lvlTarget[c2], cycles: lvlCycles[c2] }); } }
  return { levels, summary: { totalLevels: count, activeLevels, totalCycles, tpPct } };
}

function computeHourlyCycles(trades, tpPct) {
  if (!trades || trades.length < 2) return {};
  var tf = tpPct / 100;
  var minP = Infinity, maxP = -Infinity;
  for (var i = 0; i < trades.length; i++) { if (trades[i].price < minP) minP = trades[i].price; if (trades[i].price > maxP) maxP = trades[i].price; }
  var minC = Math.round(Math.floor(minP * 100) / 100 * 100), maxC = Math.round(Math.ceil(maxP * 100) / 100 * 100), cnt = maxC - minC + 1;
  var openC = Math.round(Math.floor(trades[0].price * 100) / 100 * 100), psC = Math.round(Math.round(Math.floor(trades[0].price * 100) / 100 * 1.01 * 100) / 100 * 100);
  var active = new Uint8Array(cnt), target = new Float64Array(cnt);
  var actBuf = new Int32Array(cnt); var actN = 0;
  for (var c = 0; c < cnt; c++) { target[c] = Math.ceil((minC + c) / 100 * (1 + tf) * 100) / 100; if (minC + c >= openC && minC + c <= psC) { active[c] = 1; actBuf[actN++] = c; } }
  var hourCycles = {}; for (var h = 4; h < 20; h++) hourCycles[h] = 0;
  for (var i2 = 1; i2 < trades.length; i2++) {
    var p = trades[i2].price; var hr = toETHour(trades[i2].ts);
    var newN = 0;
    for (var ai = 0; ai < actN; ai++) {
      var j = actBuf[ai];
      if (p >= target[j]) { active[j] = 0; if (hourCycles[hr] !== undefined) hourCycles[hr]++; }
      else { actBuf[newN++] = j; }
    }
    var idx = Math.floor(p * 100) - minC; if (idx >= 0 && idx < cnt && active[idx] === 0) { active[idx] = 1; actBuf[newN++] = idx; }
    actN = newN;
  }
  return hourCycles;
}

function computeCycleHoldTimes(trades, tpPct) {
  if (!trades || trades.length < 2) return [];
  var tf = tpPct / 100;
  var minP = Infinity, maxP = -Infinity;
  for (var i = 0; i < trades.length; i++) { if (trades[i].price < minP) minP = trades[i].price; if (trades[i].price > maxP) maxP = trades[i].price; }
  var minC = Math.round(Math.floor(minP * 100) / 100 * 100), maxC = Math.round(Math.ceil(maxP * 100) / 100 * 100), cnt = maxC - minC + 1;
  var openC = Math.round(Math.floor(trades[0].price * 100) / 100 * 100), psC = Math.round(Math.round(Math.floor(trades[0].price * 100) / 100 * 1.01 * 100) / 100 * 100);
  var active = new Uint8Array(cnt), target = new Float64Array(cnt), buyMs = new Float64Array(cnt);
  var t0 = trades[0].ts; var t0ms = t0 > 1e15 ? t0 / 1e6 : t0 > 1e12 ? t0 / 1e3 : t0;
  var actBuf = new Int32Array(cnt); var actN = 0;
  for (var c = 0; c < cnt; c++) { target[c] = Math.ceil((minC + c) / 100 * (1 + tf) * 100) / 100; if (minC + c >= openC && minC + c <= psC) { active[c] = 1; buyMs[c] = t0ms; actBuf[actN++] = c; } }
  var hourDur = {}; for (var h = 4; h < 20; h++) hourDur[h] = [];
  for (var i2 = 1; i2 < trades.length; i2++) {
    var p = trades[i2].price; var ts = trades[i2].ts; var ms = ts > 1e15 ? ts / 1e6 : ts > 1e12 ? ts / 1e3 : ts;
    var hr = getETHourFromMs(ms);
    var newN = 0;
    for (var ai = 0; ai < actN; ai++) {
      var j = actBuf[ai];
      if (p >= target[j]) { active[j] = 0; if (hr >= 4 && hr < 20 && buyMs[j] > 0) { var dur = (ms - buyMs[j]) / 60000; if (dur > 0 && dur < 960) hourDur[hr].push(dur); } buyMs[j] = 0; }
      else { actBuf[newN++] = j; }
    }
    var idx = Math.floor(p * 100) - minC; if (idx >= 0 && idx < cnt && active[idx] === 0) { active[idx] = 1; buyMs[idx] = ms; actBuf[newN++] = idx; }
    actN = newN;
  }
  var result = [];
  for (var h2 = 4; h2 < 20; h2++) {
    var durations = hourDur[h2]; var avg = 0, mn = 0, mx = 0, cnt2 = durations.length;
    if (cnt2 > 0) { var sum = 0; mn = Infinity; mx = -Infinity; for (var d = 0; d < cnt2; d++) { sum += durations[d]; if (durations[d] < mn) mn = durations[d]; if (durations[d] > mx) mx = durations[d]; } avg = sum / cnt2; }
    result.push({ hour: h2, avg: Math.round(avg * 10) / 10, min: Math.round(mn * 10) / 10, max: Math.round(mx * 10) / 10, count: cnt2 });
  }
  return result;
}

// ── Polygon fetch ────────────────────────────────────────
async function fetchTicks(ticker, date) {
  var etOff = getETOffset(date);
  var pad = function(n) { return String(n).padStart(2, '0'); };
  var nextDay = new Date(new Date(date + 'T12:00:00Z').getTime() + 86400000).toISOString().slice(0, 10);
  var hPre = 4 + etOff, hMid = 10 + etOff, hAft = 15 + etOff, hEnd = 20 + etOff;
  var wEndTs = hEnd < 24 ? date + 'T' + pad(hEnd) + ':30:00Z' : nextDay + 'T' + pad(hEnd - 24) + ':30:00Z';
  var windows = [
    { from: date + 'T' + pad(hPre) + ':00:00Z', to: date + 'T' + pad(hMid + 2) + ':00:00Z' },
    { from: date + 'T' + pad(hMid - 1) + ':00:00Z', to: date + 'T' + pad(hAft + 2) + ':00:00Z' },
    { from: date + 'T' + pad(hAft - 1) + ':00:00Z', to: wEndTs }
  ];
  var allRaw = [];
  for (var w of windows) {
    var url = 'https://api.polygon.io/v3/trades/' + ticker + '?timestamp.gte=' + w.from + '&timestamp.lt=' + w.to + '&limit=500000&sort=timestamp&order=asc&apiKey=' + POLYGON_KEY;
    while (url) {
      var r = await fetch(url);
      if (!r.ok) break;
      var d = await r.json();
      if (d.results) for (var t of d.results) allRaw.push({ price: t.price, size: t.size, ts: t.sip_timestamp });
      url = d.next_url ? d.next_url + '&apiKey=' + POLYGON_KEY : null;
    }
    await sleep(200);
  }
  // Dedup by timestamp
  allRaw.sort((a, b) => a.ts - b.ts);
  var trades = []; var lastTs = null;
  for (var t2 of allRaw) { if (t2.ts !== lastTs) { trades.push(t2); lastTs = t2.ts; } }
  return trades;
}

async function fetchHourlyTicks(ticker, date, hour) {
  // Fetch just 1 hour of ticks
  var etOff = getETOffset(date);
  var pad = function(n) { return String(n).padStart(2, '0'); };
  var nextDay = new Date(new Date(date + 'T12:00:00Z').getTime() + 86400000).toISOString().slice(0, 10);
  var utcStart = hour + etOff;
  var utcEnd = utcStart + 1;
  var fromTs = utcStart < 24 ? date + 'T' + pad(utcStart) + ':00:00Z' : nextDay + 'T' + pad(utcStart - 24) + ':00:00Z';
  var toTs = utcEnd < 24 ? date + 'T' + pad(utcEnd) + ':00:00Z' : nextDay + 'T' + pad(utcEnd - 24) + ':00:00Z';
  var allRaw = [];
  var url = 'https://api.polygon.io/v3/trades/' + ticker + '?timestamp.gte=' + fromTs + '&timestamp.lt=' + toTs + '&limit=500000&sort=timestamp&order=asc&apiKey=' + POLYGON_KEY;
  while (url) {
    var r = await fetch(url);
    if (!r.ok) break;
    var d = await r.json();
    if (d.results) for (var t of d.results) allRaw.push({ price: t.price, size: t.size, ts: t.sip_timestamp });
    url = d.next_url ? d.next_url + '&apiKey=' + POLYGON_KEY : null;
  }
  allRaw.sort((a, b) => a.ts - b.ts);
  return allRaw;
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// Nasdaq 23/5 (from Sun 6 Dec 2026): Polygon's intraday aggregates for a date also hold the night session from 21:00 ET the
// evening before (none existed before 7 Dec). Every computation here was written for 4 am-8 pm ET, so the minute / second
// reads keep ET hours 4-19, as the app does (app v765). Results for dates before 7 Dec are unchanged.
var _etHour235 = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hour12: false });
function dayHoursOnly(bars) {
  return (bars || []).filter(function (b) { var h = parseInt(_etHour235.format(new Date(b.t)), 10); if (h === 24) h = 0; return h >= 4 && h < 20; });
}

// ── Feature Extraction (single hour) ─────────────────────
function extractHourlyFeatures(trades, ticker, date, hour) {
  if (!trades.length) return null;
  var hOpen = trades[0].price, hClose = trades[trades.length - 1].price;
  var hHigh = -Infinity, hLow = Infinity, hVol = 0, hTrades = trades.length;
  var vwapNum = 0, prevPrice = null, prevRet = null;
  var sumAbsMove = 0, sumSqRet = 0, sumRet = 0, retCount = 0;
  var upTicks = 0, downTicks = 0, reversals = 0, lastDir = 0;
  var runHigh = -Infinity, maxDD = 0;
  var acSumXY = 0, acSumX = 0, acSumY = 0, acSumX2 = 0, acSumY2 = 0, acN = 0;
  var runDir = 0, runLen = 0, upRunSum = 0, upRunCnt = 0, downRunSum = 0, downRunCnt = 0, totalRuns = 0;
  var runStartPrice = null, runExcursions = [], upExcursions = [], downExcursions = [];
  var retArr = [];
  var entUp = 0, entDown = 0, entFlat = 0;
  var ofiSum = 0, ofiVol = 0;
  var priceLevels = {};
  var r2N = 0, r2SumX = 0, r2SumY = 0, r2SumXY = 0, r2SumX2 = 0, r2SumY2 = 0;
  var first15High = -Infinity, first15Low = Infinity, first15Set = false;

  for (var i = 0; i < trades.length; i++) {
    var price = trades[i].price, size = trades[i].size;
    if (price > hHigh) hHigh = price;
    if (price < hLow) hLow = price;
    hVol += size;
    vwapNum += price * size;

    if (prevPrice !== null) {
      var move = price - prevPrice;
      sumAbsMove += Math.abs(move);
      if (prevPrice > 0) {
        var ret = price / prevPrice - 1;
        sumSqRet += ret * ret; sumRet += ret; retCount++;
        if (retArr.length < 10000) retArr.push(ret);
        if (prevRet !== null) { acSumXY += prevRet * ret; acSumX += prevRet; acSumY += ret; acSumX2 += prevRet * prevRet; acSumY2 += ret * ret; acN++; }
        prevRet = ret;
      }
      if (move > 0) { upTicks++; entUp++; ofiSum += size; }
      else if (move < 0) { downTicks++; entDown++; ofiSum -= size; }
      else { entFlat++; }
      ofiVol += size;
      var dir = move > 0 ? 1 : (move < 0 ? -1 : 0);
      if (dir !== 0 && lastDir !== 0 && dir !== lastDir) reversals++;
      if (dir !== 0) lastDir = dir;
      // Run tracking
      if (dir !== 0) {
        if (dir === runDir) { runLen++; }
        else {
          if (runLen > 0) {
            totalRuns++;
            if (runDir === 1) { upRunSum += runLen; upRunCnt++; } else if (runDir === -1) { downRunSum += runLen; downRunCnt++; }
            if (runStartPrice !== null && runStartPrice > 0) {
              var exc = Math.abs(prevPrice - runStartPrice) / runStartPrice * 100;
              runExcursions.push(exc);
              if (runDir === 1) upExcursions.push(exc); else downExcursions.push(exc);
            }
          }
          runDir = dir; runLen = 1; runStartPrice = prevPrice;
        }
      }
    }
    prevPrice = price;
    // R2
    r2SumX += r2N; r2SumY += price; r2SumXY += r2N * price; r2SumX2 += r2N * r2N; r2SumY2 += price * price; r2N++;
    // Price levels
    var pKey = Math.round(price * 10000);
    if (!priceLevels[pKey]) priceLevels[pKey] = 1;
    // Running high + drawdown
    if (price > runHigh) runHigh = price;
    if (runHigh > 0) { var dd = (runHigh - price) / runHigh * 100; if (dd > maxDD) maxDD = dd; }
    // First 15min
    if (!first15Set && i > 0) {
      var ft = trades[0].ts, ct = trades[i].ts;
      var elMs = ft > 1e15 ? (ct - ft) / 1e6 : ft > 1e12 ? (ct - ft) / 1e3 : ct - ft;
      if (elMs <= 900000) { if (price > first15High) first15High = price; if (price < first15Low) first15Low = price; }
      else first15Set = true;
    }
  }

  // Flush last run
  if (runLen > 0) {
    totalRuns++;
    if (runDir === 1) { upRunSum += runLen; upRunCnt++; } else if (runDir === -1) { downRunSum += runLen; downRunCnt++; }
    if (runStartPrice && runStartPrice > 0) { runExcursions.push(Math.abs(hClose - runStartPrice) / runStartPrice * 100); }
  }

  var atrD = hHigh - hLow;
  var atrP = hLow > 0 ? (atrD / hLow) * 100 : 0;
  var vwap = hVol > 0 ? vwapNum / hVol : hClose;
  var realizedVol = null;
  if (retCount > 1) { var meanRet = sumRet / retCount; var variance = (sumSqRet - retCount * meanRet * meanRet) / (retCount - 1); realizedVol = Math.sqrt(Math.max(0, variance)) * 100; }
  var tickVol = hTrades > 1 ? (sumAbsMove / (hTrades - 1) * 100) : null;
  var returnPct = hOpen > 0 ? ((hClose - hOpen) / hOpen * 100) : null;
  var autoCorr = null;
  if (acN >= 10) { var acNum = acN * acSumXY - acSumX * acSumY; var acD1 = acN * acSumX2 - acSumX * acSumX; var acD2 = acN * acSumY2 - acSumY * acSumY; if (acD1 > 0 && acD2 > 0) autoCorr = acNum / Math.sqrt(acD1 * acD2); }
  // Hurst
  var hurstExp = null;
  if (retArr.length >= 50) {
    var windows = [8, 16, 32]; if (retArr.length >= 128) windows.push(64); if (retArr.length >= 256) windows.push(128);
    var logRS = [], logN = [];
    for (var wi = 0; wi < windows.length; wi++) {
      var wSz = windows[wi]; if (wSz > retArr.length) continue;
      var numW = Math.floor(retArr.length / wSz), rsSum = 0, rsCount = 0;
      for (var wj = 0; wj < numW; wj++) {
        var wStart = wj * wSz, wMean = 0;
        for (var wk = wStart; wk < wStart + wSz; wk++) wMean += retArr[wk]; wMean /= wSz;
        var cumDev = 0, cumMin = Infinity, cumMax = -Infinity, ssq = 0;
        for (var wk2 = wStart; wk2 < wStart + wSz; wk2++) { cumDev += retArr[wk2] - wMean; if (cumDev < cumMin) cumMin = cumDev; if (cumDev > cumMax) cumMax = cumDev; ssq += (retArr[wk2] - wMean) * (retArr[wk2] - wMean); }
        var wStd = Math.sqrt(ssq / wSz); if (wStd > 0) { rsSum += (cumMax - cumMin) / wStd; rsCount++; }
      }
      if (rsCount > 0) { logRS.push(Math.log(rsSum / rsCount)); logN.push(Math.log(wSz)); }
    }
    if (logRS.length >= 2) { var sX = 0, sY = 0, sXY = 0, sX2b = 0, nP = logRS.length; for (var li = 0; li < nP; li++) { sX += logN[li]; sY += logRS[li]; sXY += logN[li] * logRS[li]; sX2b += logN[li] * logN[li]; } hurstExp = (nP * sXY - sX * sY) / (nP * sX2b - sX * sX); if (hurstExp < 0) hurstExp = 0; if (hurstExp > 1) hurstExp = 1; }
  }
  var halfLife = null;
  if (autoCorr !== null && Math.abs(autoCorr) < 1 && Math.abs(autoCorr) > 0.001) { halfLife = -Math.log(2) / Math.log(Math.abs(autoCorr)); if (halfLife < 0 || halfLife > 10000) halfLife = null; }
  var avgRunLen = totalRuns > 0 ? (upRunSum + downRunSum) / totalRuns : null;
  var avgUpRun = upRunCnt > 0 ? upRunSum / upRunCnt : null;
  var avgDownRun = downRunCnt > 0 ? downRunSum / downRunCnt : null;
  var runAsym = (avgDownRun && avgDownRun > 0 && avgUpRun) ? avgUpRun / avgDownRun : null;
  var oscScore = null, oscParts = 0, oscSum = 0;
  if (autoCorr !== null) { oscSum += Math.max(0, Math.min(1, 0.5 - autoCorr)); oscParts++; }
  if (hurstExp !== null) { oscSum += Math.max(0, Math.min(1, 1 - hurstExp * 2)); oscParts++; }
  var reversalRate = hTrades > 1 ? (reversals / (hTrades - 1)) * 100 : null;
  if (reversalRate !== null) { oscSum += Math.min(1, reversalRate / 60); oscParts++; }
  if (avgRunLen !== null) { oscSum += Math.max(0, Math.min(1, (3 - avgRunLen) / 2)); oscParts++; }
  if (oscParts >= 2) oscScore = oscSum / oscParts;
  // ECE/CWE/CEP
  var ecePct = null, cwePct = null, cepMedian = null, cepP90 = null, cepTailRatio = null;
  if (runExcursions.length >= 5) {
    var eceS = 0; for (var ei = 0; ei < runExcursions.length; ei++) eceS += runExcursions[ei]; ecePct = eceS / runExcursions.length;
    var cweSq = 0; for (var ci = 0; ci < runExcursions.length; ci++) cweSq += runExcursions[ci] * runExcursions[ci]; cwePct = Math.sqrt(cweSq / runExcursions.length);
    var sorted = runExcursions.slice().sort((a, b) => a - b);
    cepMedian = sorted[Math.floor(sorted.length * 0.5)];
    cepP90 = sorted[Math.floor(sorted.length * 0.9)];
    cepTailRatio = cepMedian > 0 ? cepP90 / cepMedian : null;
  }
  var eceUpPct = null, eceDownPct = null;
  if (upExcursions.length >= 3) { var ueS = 0; for (var ui = 0; ui < upExcursions.length; ui++) ueS += upExcursions[ui]; eceUpPct = ueS / upExcursions.length; }
  if (downExcursions.length >= 3) { var deS = 0; for (var di = 0; di < downExcursions.length; di++) deS += downExcursions[di]; eceDownPct = deS / downExcursions.length; }
  // R2
  var trendR2 = null;
  if (r2N >= 10) { var r2Num = r2N * r2SumXY - r2SumX * r2SumY; var r2D1 = r2N * r2SumX2 - r2SumX * r2SumX; var r2D2 = r2N * r2SumY2 - r2SumY * r2SumY; if (r2D1 > 0 && r2D2 > 0) trendR2 = (r2Num * r2Num) / (r2D1 * r2D2); }
  // Entropy
  var retEntropy = null;
  var entTotal = entUp + entDown + entFlat;
  if (entTotal >= 10) { var entH = 0; var cats = [entUp, entDown, entFlat]; for (var ei2 = 0; ei2 < 3; ei2++) { if (cats[ei2] > 0) { var ep = cats[ei2] / entTotal; entH -= ep * Math.log(ep) / Math.log(2); } } retEntropy = entH / Math.log(3) * Math.log(2); }
  // OFI
  var ofi = ofiVol > 0 ? ofiSum / ofiVol : null;
  // VWAP deviation
  var vwapDev = vwap > 0 ? ((hClose - vwap) / vwap * 100) : null;
  // Price level concentration
  var uniqueLevels = Object.keys(priceLevels).length;
  var rangeCents = Math.round((hHigh - hLow) * 100);
  var priceLevelConc = (rangeCents > 0 && uniqueLevels > 0) ? uniqueLevels / (rangeCents + 1) : null;
  var f15Rng = (first15High > -Infinity && first15Low < Infinity && first15Low > 0) ? ((first15High - first15Low) / first15Low) * 100 : null;
  var upDownRatio = downTicks > 0 ? upTicks / downTicks : null;
  var tradeIntensity = null;
  if (trades.length >= 2) { var ft2 = trades[0].ts, lt2 = trades[trades.length - 1].ts; var durMs = ft2 > 1e15 ? (lt2 - ft2) / 1e6 : ft2 > 1e12 ? (lt2 - ft2) / 1e3 : lt2 - ft2; var durMin = durMs / 60000; if (durMin > 0) tradeIntensity = hTrades / durMin; }

  var rd = (v, d) => v !== null ? Math.round(v * Math.pow(10, d)) / Math.pow(10, d) : null;
  return {
    ticker, trade_date: date, hour,
    hour_open: rd(hOpen, 4), hour_close: rd(hClose, 4), hour_high: rd(hHigh, 4), hour_low: rd(hLow, 4),
    hour_atr_dollar: rd(atrD, 4), hour_atr_pct: rd(atrP, 4),
    hour_volume: hVol, hour_trades: hTrades,
    hour_vwap: rd(vwap, 4),
    hour_first_ts: trades[0].ts, hour_last_ts: trades[trades.length - 1].ts,
    hour_realized_vol: rd(realizedVol, 5), hour_tick_volatility: rd(tickVol, 4),
    hour_return_pct: rd(returnPct, 4), hour_max_drawdown_pct: rd(maxDD, 4),
    hour_upper_wick_pct: atrD > 0 ? rd(((hHigh - Math.max(hOpen, hClose)) / atrD) * 100, 2) : null,
    first_15min_range_pct: rd(f15Rng, 4),
    hour_avg_trade_size: rd(hTrades > 0 ? hVol / hTrades : null, 2),
    hour_trade_intensity: rd(tradeIntensity, 2),
    hour_up_down_ratio: rd(upDownRatio, 4),
    hour_reversal_count: reversals, hour_reversal_rate: rd(reversalRate, 2),
    hour_return_autocorr: rd(autoCorr, 5), hour_hurst_exponent: rd(hurstExp, 4),
    hour_mean_reversion_hl: rd(halfLife, 2),
    hour_avg_run_length: rd(avgRunLen, 3), hour_avg_up_run: rd(avgUpRun, 3), hour_avg_down_run: rd(avgDownRun, 3),
    hour_run_asymmetry: rd(runAsym, 4), hour_oscillation_score: rd(oscScore, 4),
    hour_ece_pct: rd(ecePct, 5), hour_cwe_pct: rd(cwePct, 5),
    hour_cep_median: rd(cepMedian, 5), hour_cep_p90: rd(cepP90, 5), hour_cep_tail_ratio: rd(cepTailRatio, 4),
    hour_ece_up_pct: rd(eceUpPct, 5), hour_ece_down_pct: rd(eceDownPct, 5),
    hour_trend_r2: rd(trendR2, 5), hour_return_entropy: rd(retEntropy, 4),
    hour_order_flow_imbalance: rd(ofi, 5), hour_vwap_deviation: rd(vwapDev, 4),
    hour_price_level_concentration: rd(priceLevelConc, 4)
  };
}

// ── Full day feature extraction ──────────────────────────
async function extractDayFeatures(ticker, date, allTrades, prevDayClose) {
  if (!allTrades.length) return [];
  var allP = allTrades.map(t => t.price);
  var allS = allTrades.map(t => t.size);
  var allTs = allTrades.map(t => t.ts);

  // Split ticks by hour
  var hourTrades = {};
  for (var h = 4; h < 20; h++) hourTrades[h] = [];
  for (var i = 0; i < allTrades.length; i++) {
    var hr = toETHour(allTs[i]);
    if (hr >= 4 && hr < 20) hourTrades[hr].push(allTrades[i]);
  }

  // Day-level aggregates
  var dayOpen = allP[0], dayClose = allP[allP.length - 1];
  var dayHigh = -Infinity, dayLow = Infinity, dayVol = 0;
  for (var i2 = 0; i2 < allP.length; i2++) { if (allP[i2] > dayHigh) dayHigh = allP[i2]; if (allP[i2] < dayLow) dayLow = allP[i2]; dayVol += allS[i2]; }
  var dayDow = new Date(date + 'T12:00:00Z').getUTCDay();
  var gapPct = (prevDayClose && prevDayClose > 0) ? ((dayOpen - prevDayClose) / prevDayClose) * 100 : null;

  // Fetch VIX (UVXY)
  var vixByHour = {}; var vixFallback = null;
  try {
    var vixR = await fetch('https://api.polygon.io/v2/aggs/ticker/UVXY/range/1/hour/' + date + '/' + date + '?adjusted=true&apiKey=' + POLYGON_KEY);
    if (vixR.ok) { var vixD = await vixR.json(); if (vixD.results) for (var vBar of vixD.results) { var vHour = getETHourFromMs(vBar.t); if (vHour >= 4 && vHour < 20) vixByHour[vHour] = vBar.c; vixFallback = vBar.c; } }
  } catch (e) {}
  if (vixFallback) { var lastVix = null; for (var vh = 4; vh < 20; vh++) { if (vixByHour[vh]) lastVix = vixByHour[vh]; else if (lastVix) vixByHour[vh] = lastVix; else vixByHour[vh] = vixFallback; } }

  // Extract features per hour
  var rows = [];
  var cumVol = 0, cumHigh = -Infinity, cumLow = Infinity, prevHourRange = null;
  for (var h2 = 4; h2 < 20; h2++) {
    if (!hourTrades[h2].length) continue;
    var hf = extractHourlyFeatures(hourTrades[h2], ticker, date, h2);
    if (!hf) continue;
    cumVol += hf.hour_volume;
    if (hf.hour_high > cumHigh) cumHigh = hf.hour_high;
    if (hf.hour_low < cumLow) cumLow = hf.hour_low;
    // Add day context
    hf.day_open = Math.round(dayOpen * 10000) / 10000;
    hf.day_high = Math.round(dayHigh * 10000) / 10000;
    hf.day_low = Math.round(dayLow * 10000) / 10000;
    hf.day_close = Math.round(dayClose * 10000) / 10000;
    hf.day_volume = dayVol;
    hf.day_trades = allP.length;
    hf.price_vs_day_open_pct = dayOpen > 0 ? Math.round(((hf.hour_close - dayOpen) / dayOpen) * 100 * 10000) / 10000 : 0;
    hf.intraday_range_pct = (cumLow > 0 && cumLow < Infinity) ? Math.round(((cumHigh - cumLow) / cumLow) * 100 * 10000) / 10000 : 0;
    hf.cumulative_volume_pct = dayVol > 0 ? Math.round((cumVol / dayVol) * 100 * 100) / 100 : 0;
    hf.prev_day_close = prevDayClose ? Math.round(prevDayClose * 10000) / 10000 : null;
    hf.overnight_gap_pct = gapPct !== null ? Math.round(gapPct * 10000) / 10000 : null;
    hf.vix_close = vixByHour[h2] || vixFallback || null;
    hf.day_of_week = dayDow;
    hf.hour_range_vs_prev = (prevHourRange !== null && prevHourRange > 0) ? Math.round((hf.hour_atr_dollar / prevHourRange) * 10000) / 10000 : null;
    prevHourRange = hf.hour_atr_dollar;
    rows.push(hf);
  }
  return rows;
}

// ── Prediction Model ─────────────────────────────────────
function buildQuintileModel(joined, topN) {
  var leadableKeys = ['is_rth', 'prev_hour_atr_pct', 'prev_hour_volume', 'prev_hour_trades', 'prev_hour_realized_vol', 'prev_hour_reversal_rate', 'prev_hour_trade_intensity', 'prev_hour_avg_trade_size', 'prev_hour_oscillation_score', 'prev_hour_ece', 'prev_hour_best_tp', 'overnight_gap_pct', 'vix_close', 'day_of_week', 'hour', 'cumulative_volume_pct', 'hour_vol_pct_of_day'];
  function pearson(x, y) {
    if (x.length < 3) return 0;
    var n = x.length, sx = 0, sy = 0, sxy = 0, sx2 = 0, sy2 = 0;
    for (var i = 0; i < n; i++) { sx += x[i]; sy += y[i]; sxy += x[i] * y[i]; sx2 += x[i] * x[i]; sy2 += y[i] * y[i]; }
    var num = n * sxy - sx * sy; var d1 = n * sx2 - sx * sx; var d2 = n * sy2 - sy * sy;
    return (d1 > 0 && d2 > 0) ? num / Math.sqrt(d1 * d2) : 0;
  }
  var featureCorrs = [];
  for (var fk of leadableKeys) {
    var xv = [], yp = [];
    for (var t of joined) { var v = parseFloat(t[fk]); if (!isNaN(v)) { xv.push(v); yp.push(t.best_net_profit); } }
    if (xv.length >= 5) featureCorrs.push({ key: fk, rProfit: pearson(xv, yp), n: xv.length });
  }
  featureCorrs.sort((a, b) => Math.abs(b.rProfit) - Math.abs(a.rProfit));
  var selected = featureCorrs.slice(0, topN);

  for (var sf of selected) {
    var vals = [];
    for (var t2 of joined) { var v2 = parseFloat(t2[sf.key]); if (!isNaN(v2)) vals.push({ v: v2, tp: t2.best_tp_pct, np: t2.best_net_profit }); }
    vals.sort((a, b) => a.v - b.v);
    sf.quintiles = [];
    for (var qi = 0; qi < 5; qi++) {
      var qStart = Math.floor(vals.length * qi / 5), qEnd = Math.floor(vals.length * (qi + 1) / 5);
      var qVals = vals.slice(qStart, qEnd);
      var tpSum = 0, npSum = 0; for (var qv of qVals) { tpSum += qv.tp; npSum += qv.np; }
      sf.quintiles.push({ min: qVals[0].v, max: qVals[qVals.length - 1].v, avgTp: tpSum / qVals.length, avgProfit: npSum / qVals.length });
    }
  }
  return selected;
}

function predictTP(model, featureValues) {
  var tpPreds = [];
  for (var sf of model) {
    var val = featureValues[sf.key];
    if (val === null || val === undefined || isNaN(val)) continue;
    for (var qi = 0; qi < sf.quintiles.length; qi++) {
      if (val <= sf.quintiles[qi].max || qi === 4) { tpPreds.push(sf.quintiles[qi].avgTp); break; }
    }
  }
  if (!tpPreds.length) return null;
  var sum = 0; for (var tp of tpPreds) sum += tp;
  return Math.round(sum / tpPreds.length * 100) / 100;
}

// ── Nightly Pipeline ─────────────────────────────────────
async function runNightly(tickers) {
  // Get yesterday's date
  var now = new Date();
  var yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  while (yesterday.getUTCDay() === 0 || yesterday.getUTCDay() === 6) yesterday = new Date(yesterday.getTime() - 24 * 60 * 60 * 1000);
  var date = yesterday.toISOString().slice(0, 10);

  for (var ticker of tickers) {
    console.log(`\n[NIGHTLY] ${ticker} ${date}`);
    await reportProgress({ mode: 'nightly', ticker, status: 'running', current_day: date, current_stage: 'fetch', message: 'Nightly: ' + ticker + ' ' + date });

    // 1. Fetch ticks
    console.log('  Fetching ticks...');
    var trades = await fetchTicks(ticker, date);
    console.log(`  ${trades.length} ticks fetched`);
    if (trades.length < 100) { console.log('  Skipping (too few ticks)'); continue; }

    // 2. Get prev day close
    var prevDayClose = null;
    try {
      var prevDate = new Date(date + 'T12:00:00Z'); prevDate.setUTCDate(prevDate.getUTCDate() - 1);
      while (prevDate.getUTCDay() === 0 || prevDate.getUTCDay() === 6) prevDate.setUTCDate(prevDate.getUTCDate() - 1);
      var ohlcR = await fetch('https://api.polygon.io/v1/open-close/' + ticker + '/' + prevDate.toISOString().slice(0, 10) + '?adjusted=true&apiKey=' + POLYGON_KEY);
      if (ohlcR.ok) { var ohlcD = await ohlcR.json(); if (ohlcD.close) prevDayClose = ohlcD.close; }
    } catch (e) {}

    // 3. Extract features
    console.log('  Extracting features...');
    var rows = await extractDayFeatures(ticker, date, trades, prevDayClose);
    console.log(`  ${rows.length} feature rows`);

    // 4. Save features
    console.log('  Saving to hourly_features...');
    // Delete existing then insert
    await fetch(SB_URL + '/rest/v1/hourly_features?ticker=eq.' + ticker + '&trade_date=eq.' + date, { method: 'DELETE', headers: sbHeaders() });
    await sbUpsert('hourly_features', rows);

    // 5. Run TP% scan (100 TP% x 16 hours)
    console.log('  Running hourly TP% scan...');
    var sharePrice = trades[0].price;
    var fracQty = sharePrice > 0 ? CAP_PER_LEVEL / sharePrice : 0;
    var adjFee = FEE_PER_SHARE * fracQty;
    var optRows = [];
    for (var tpInt = 1; tpInt <= 100; tpInt++) {
      var tpPct = tpInt / 100;
      var hc = computeHourlyCycles(trades, tpPct);
      var tpDollar = Math.round((Math.ceil(sharePrice * (1 + tpPct / 100) * 100) / 100 - sharePrice) * 100) / 100;
      if (tpDollar < 0.01) tpDollar = 0.01;
      var grossPC = fracQty * tpDollar;
      var netPC = grossPC - adjFee;
      for (var h = 4; h < 20; h++) {
        var cy = hc[h] || 0;
        optRows.push({ ticker, trade_date: date, hour: h, tp_pct: tpPct, session_type: 'full', cycles: cy, tp_dollar: tpDollar, net_profit: Math.round(cy * netPC * 100) / 100 });
      }
    }
    console.log(`  ${optRows.length} optimal_tp_hourly rows`);
    await fetch(SB_URL + '/rest/v1/optimal_tp_hourly?ticker=eq.' + ticker + '&trade_date=eq.' + date, { method: 'DELETE', headers: sbHeaders() });
    await sbUpsert('optimal_tp_hourly', optRows);

    // 6. Build prediction model and predict today
    console.log('  Building prediction model...');
    var allFeatures = await sbFetchPaginated('hourly_features?ticker=eq.' + ticker + '&order=trade_date.asc,hour.asc&select=*');
    var allOpt = await sbFetchPaginated('optimal_tp_hourly?ticker=eq.' + ticker + '&order=trade_date.asc,hour.asc,net_profit.desc&select=trade_date,hour,tp_pct,net_profit');
    var bestTP = {};
    for (var o of allOpt) { var ok = o.trade_date + '|' + o.hour; if (!bestTP[ok]) bestTP[ok] = { tp: o.tp_pct, np: o.net_profit }; }
    var joined = [];
    for (var f of allFeatures) {
      var fk = f.trade_date + '|' + f.hour;
      if (bestTP[fk]) {
        var row = Object.assign({}, f);
        row.best_tp_pct = bestTP[fk].tp; row.best_net_profit = bestTP[fk].np;
        row.is_rth = (parseInt(f.hour) >= 9 && parseInt(f.hour) < 16) ? 1 : 0;
        row.hour_vol_pct_of_day = (parseFloat(f.hour_volume) || 0) / (parseFloat(f.day_volume) || 1) * 100;
        // Prev hour
        if (joined.length > 0 && joined[joined.length - 1].trade_date === row.trade_date) {
          var ph = joined[joined.length - 1];
          row.prev_hour_atr_pct = parseFloat(ph.hour_atr_pct) || null;
          row.prev_hour_volume = parseFloat(ph.hour_volume) || null;
          row.prev_hour_trades = parseFloat(ph.hour_trades) || null;
          row.prev_hour_realized_vol = parseFloat(ph.hour_realized_vol) || null;
          row.prev_hour_reversal_rate = parseFloat(ph.hour_reversal_rate) || null;
          row.prev_hour_trade_intensity = parseFloat(ph.hour_trade_intensity) || null;
          row.prev_hour_avg_trade_size = parseFloat(ph.hour_avg_trade_size) || null;
          row.prev_hour_oscillation_score = parseFloat(ph.hour_oscillation_score) || null;
          row.prev_hour_ece = parseFloat(ph.hour_ece_pct) || null;
          row.prev_hour_best_tp = ph.best_tp_pct;
        }
        joined.push(row);
      }
    }
    if (joined.length < 20) { console.log('  Only ' + joined.length + ' joined points, skipping prediction'); continue; }
    var model = buildQuintileModel(joined, 5);
    console.log('  Model features:', model.map(m => m.key + ' (r=' + m.rProfit.toFixed(3) + ')').join(', '));

    // Predict for today (each hour gets a baseline prediction)
    var today = new Date();
    var todayStr = today.toISOString().slice(0, 10);
    // Use median TP% from all training data as daily prediction
    var allTps = joined.map(j => j.best_tp_pct).sort((a, b) => a - b);
    var medianTp = allTps[Math.floor(allTps.length / 2)];
    await fetch(SB_URL + '/rest/v1/daily_predictions?ticker=eq.' + ticker + '&trade_date=eq.' + todayStr, { method: 'DELETE', headers: sbHeaders() });
    await sbUpsert('daily_predictions', [{ ticker, trade_date: todayStr, predicted_tp_pct: medianTp, flat_tp_pct: medianTp, model_version: 'quintile_v1', features_used: model.map(m => m.key), train_days: joined.length }]);
    console.log(`  Daily prediction saved: ${medianTp}% TP for ${todayStr}`);

    await sleep(500);
  }
}

// ── Hourly Pipeline ──────────────────────────────────────
async function runHourly(tickers) {
  // Determine current ET hour
  var now = new Date();
  var etHour = parseInt(_etFmt.format(now));
  var prevHour = etHour - 1;
  if (prevHour < 4 || prevHour >= 20) { console.log('Outside trading hours (' + etHour + ' ET)'); return; }

  var todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(now);

  for (var ticker of tickers) {
    console.log(`\n[HOURLY] ${ticker} ${todayStr} hour ${prevHour} -> predict hour ${etHour}`);
    await reportProgress({ mode: 'hourly', ticker, status: 'running', current_day: todayStr, current_stage: 'fetch', message: 'Hourly: ' + ticker + ' H' + prevHour + ' -> predict H' + etHour });

    // 1. Fetch just the previous hour ticks
    console.log('  Fetching hour ' + prevHour + ' ticks...');
    var hourTicks = await fetchHourlyTicks(ticker, todayStr, prevHour);
    console.log(`  ${hourTicks.length} ticks`);
    if (hourTicks.length < 10) { console.log('  Too few ticks, skipping'); continue; }

    // 2. Extract features for this hour
    var hf = extractHourlyFeatures(hourTicks, ticker, todayStr, prevHour);
    if (!hf) { console.log('  Feature extraction failed'); continue; }

    // Add day context from existing features or OHLC
    try {
      var existing = await sbFetch('hourly_features?ticker=eq.' + ticker + '&trade_date=eq.' + todayStr + '&limit=1&select=day_open,day_volume,day_trades,prev_day_close,overnight_gap_pct,vix_close,day_of_week');
      if (existing.length) { Object.assign(hf, { day_open: existing[0].day_open, day_volume: existing[0].day_volume, day_trades: existing[0].day_trades, prev_day_close: existing[0].prev_day_close, overnight_gap_pct: existing[0].overnight_gap_pct, vix_close: existing[0].vix_close, day_of_week: existing[0].day_of_week }); }
    } catch (e) {}

    // 3. Save feature row
    console.log('  Saving feature row...');
    await fetch(SB_URL + '/rest/v1/hourly_features?ticker=eq.' + ticker + '&trade_date=eq.' + todayStr + '&hour=eq.' + prevHour, { method: 'DELETE', headers: sbHeaders() });
    await sbUpsert('hourly_features', [hf]);

    // 4. Load trained model (from last nightly run)
    var allFeatures = await sbFetchPaginated('hourly_features?ticker=eq.' + ticker + '&order=trade_date.asc,hour.asc&select=*');
    var allOpt = await sbFetchPaginated('optimal_tp_hourly?ticker=eq.' + ticker + '&order=trade_date.asc,hour.asc,net_profit.desc&select=trade_date,hour,tp_pct,net_profit');
    var bestTP = {};
    for (var o of allOpt) { var ok = o.trade_date + '|' + o.hour; if (!bestTP[ok]) bestTP[ok] = { tp: o.tp_pct, np: o.net_profit }; }
    var joined = [];
    for (var f of allFeatures) {
      var fk = f.trade_date + '|' + f.hour;
      if (bestTP[fk]) {
        var row = Object.assign({}, f);
        row.best_tp_pct = bestTP[fk].tp; row.best_net_profit = bestTP[fk].np;
        row.is_rth = (parseInt(f.hour) >= 9 && parseInt(f.hour) < 16) ? 1 : 0;
        if (joined.length > 0 && joined[joined.length - 1].trade_date === row.trade_date) {
          var ph = joined[joined.length - 1];
          row.prev_hour_trades = parseFloat(ph.hour_trades) || null;
          row.prev_hour_trade_intensity = parseFloat(ph.hour_trade_intensity) || null;
          row.prev_hour_oscillation_score = parseFloat(ph.hour_oscillation_score) || null;
          row.prev_hour_ece = parseFloat(ph.hour_ece_pct) || null;
          row.prev_hour_best_tp = ph.best_tp_pct;
        }
        joined.push(row);
      }
    }
    if (joined.length < 20) { console.log('  Not enough training data (' + joined.length + ')'); continue; }
    var model = buildQuintileModel(joined, 5);

    // 5. Predict next hour
    var predTp = predictTP(model, hf);
    console.log(`  Predicted TP% for hour ${etHour}: ${predTp}%`);

    // 6. Save prediction
    await fetch(SB_URL + '/rest/v1/hourly_predictions?ticker=eq.' + ticker + '&trade_date=eq.' + todayStr + '&hour=eq.' + etHour, { method: 'DELETE', headers: sbHeaders() });
    await sbUpsert('hourly_predictions', [{
      ticker, trade_date: todayStr, hour: etHour,
      predicted_tp_pct: predTp,
      features_used: model.map(m => m.key),
      quintile_values: Object.fromEntries(model.map(m => [m.key, parseFloat(hf[m.key]) || null])),
      model_version: 'quintile_v1'
    }]);
    console.log(`  Saved to hourly_predictions`);

    await sleep(300);
  }
}

// ── Stage 1: Seasonality + Sessions ──────────────────────
function computeSeasonality(trades) {
  var hourData = {};
  for (var h = 4; h < 20; h++) hourData[h] = { high: -Infinity, low: Infinity, vol: 0, trades: 0, open: null, close: null };
  for (var i = 0; i < trades.length; i++) {
    var hr = toETHour(trades[i].ts);
    if (hr >= 4 && hr < 20) {
      var hd = hourData[hr];
      if (hd.open === null) hd.open = trades[i].price;
      hd.close = trades[i].price;
      if (trades[i].price > hd.high) hd.high = trades[i].price;
      if (trades[i].price < hd.low) hd.low = trades[i].price;
      hd.vol += trades[i].size;
      hd.trades++;
    }
  }
  var result = [];
  for (var h2 = 4; h2 < 20; h2++) {
    var d = hourData[h2];
    if (d.trades === 0) continue;
    var atr = d.high - d.low;
    result.push({ hour: h2, high: d.high, low: d.low, atr: Math.round(atr * 10000) / 10000, atr_pct: d.low > 0 ? Math.round((atr / d.low) * 100 * 10000) / 10000 : 0, volume: d.vol, trades: d.trades });
  }
  return result;
}

function computeSessions(trades) {
  var _etFmt2 = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: 'numeric', hour12: false });
  var sessions = { pre: { high: -Infinity, low: Infinity, vol: 0, trades: 0 }, reg: { high: -Infinity, low: Infinity, vol: 0, trades: 0 }, post: { high: -Infinity, low: Infinity, vol: 0, trades: 0 } };
  for (var i = 0; i < trades.length; i++) {
    var ms = trades[i].ts > 1e15 ? trades[i].ts / 1e6 : trades[i].ts > 1e12 ? trades[i].ts / 1e3 : trades[i].ts;
    var parts = _etFmt2.format(new Date(ms)).split(':');
    var etMin = parseInt(parts[0]) * 60 + parseInt(parts[1]);
    var s = etMin < 570 ? 'pre' : etMin < 960 ? 'reg' : 'post';
    var sd = sessions[s];
    if (trades[i].price > sd.high) sd.high = trades[i].price;
    if (trades[i].price < sd.low) sd.low = trades[i].price;
    sd.vol += trades[i].size; sd.trades++;
  }
  var result = [];
  for (var sk of ['pre', 'reg', 'post']) {
    var ss = sessions[sk];
    if (ss.trades === 0) continue;
    var range = ss.high - ss.low;
    result.push({ session_type: sk, high: ss.high, low: ss.low, range_dollars: Math.round(range * 10000) / 10000, range_pct: ss.low > 0 ? Math.round((range / ss.low) * 100 * 10000) / 10000 : 0, volume: ss.vol, trades: ss.trades });
  }
  return result;
}

// ── Resume Check ─────────────────────────────────────────
async function checkExisting(ticker, date) {
  try {
    var features = await sbFetch('hourly_features?ticker=eq.' + ticker + '&trade_date=eq.' + date + '&select=hour&limit=1');
    var optimal = await sbFetch('optimal_tp_hourly?ticker=eq.' + ticker + '&trade_date=eq.' + date + '&select=hour&limit=1');
    var analyses = await sbFetch('cached_analyses?ticker=eq.' + ticker + '&trade_date=eq.' + date + '&select=id&limit=1');
    var dailyOpt = await sbFetch('cached_daily_optimal_tp?ticker=eq.' + ticker + '&trade_date=eq.' + date + '&select=tp_pct&limit=1');
    var levels = analyses.length > 0 ? await sbFetch('cached_levels?analysis_id=eq.' + analyses[0].id + '&select=id&limit=1') : [];
    return { complete: features.length > 0 && optimal.length > 0 && analyses.length > 0 && dailyOpt.length > 0 && levels.length > 0 };
  } catch (e) { return { complete: false }; }
}

// ── Progress Reporting ───────────────────────────────────
var RUN_ID = 'run_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);

async function reportProgress(data) {
  try {
    var row = Object.assign({ run_id: RUN_ID, updated_at: new Date().toISOString() }, data);
    var ctrl = new AbortController();
    var timer = setTimeout(function() { ctrl.abort(); }, 10000);
    var r = await fetch(SB_URL + '/rest/v1/pipeline_status?run_id=eq.' + RUN_ID, { method: 'GET', headers: sbHeaders(), signal: ctrl.signal });
    var existing = await r.json();
    clearTimeout(timer);
    var ctrl2 = new AbortController();
    var timer2 = setTimeout(function() { ctrl2.abort(); }, 10000);
    if (existing.length > 0) {
      await fetch(SB_URL + '/rest/v1/pipeline_status?run_id=eq.' + RUN_ID, { method: 'PATCH', headers: Object.assign({}, sbHeaders(), { 'Prefer': 'return=minimal' }), body: JSON.stringify(row), signal: ctrl2.signal });
    } else {
      row.started_at = new Date().toISOString();
      await fetch(SB_URL + '/rest/v1/pipeline_status', { method: 'POST', headers: sbHeaders(), body: JSON.stringify(row), signal: ctrl2.signal });
    }
    clearTimeout(timer2);
  } catch (e) { console.log('reportProgress error:', e.message); }
}

// ── Robust Save Helper ───────────────────────────────────
async function sbDeleteInsert(table, deleteFilter, rows, label) {
  if (!rows.length) return;
  // Step 1: DELETE existing
  var delR = await fetch(SB_URL + '/rest/v1/' + table + '?' + deleteFilter, { method: 'DELETE', headers: sbHeaders() });
  if (!delR.ok) console.log('    ' + label + ' DELETE ' + delR.status);
  // Step 2: Wait for DELETE to commit
  await sleep(300);
  // Step 3: INSERT in batches with full error logging
  var totalInserted = 0;
  for (var i = 0; i < rows.length; i += 200) {
    var batch = rows.slice(i, i + 200);
    var postR = await fetch(SB_URL + '/rest/v1/' + table, { method: 'POST', headers: Object.assign({}, sbHeaders(), { 'Prefer': 'return=minimal' }), body: JSON.stringify(batch) });
    if (postR.ok) {
      totalInserted += batch.length;
    } else {
      var errTxt = await postR.text();
      console.log('    ' + label + ' INSERT FAILED batch ' + i + '-' + (i + batch.length) + ': ' + postR.status + ' ' + errTxt.slice(0, 300));
      // Retry with longer delay
      await sleep(1000);
      var retryR = await fetch(SB_URL + '/rest/v1/' + table, { method: 'POST', headers: Object.assign({}, sbHeaders(), { 'Prefer': 'return=minimal' }), body: JSON.stringify(batch) });
      if (retryR.ok) { totalInserted += batch.length; console.log('    ' + label + ' retry OK'); }
      else { var retryErr = await retryR.text(); console.log('    ' + label + ' retry FAILED: ' + retryR.status + ' ' + retryErr.slice(0, 300)); }
    }
  }
  if (totalInserted < rows.length) console.log('    ' + label + ': only ' + totalInserted + '/' + rows.length + ' rows inserted');
}

// ── Trading Days ─────────────────────────────────────────
function getTradingDays(start, end) {
  var days = [];
  var d = new Date(start + 'T12:00:00Z');
  var e = new Date(end + 'T12:00:00Z');
  while (d <= e) {
    var dow = d.getUTCDay();
    if (dow !== 0 && dow !== 6) days.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return days;
}

// ── Backfill Pipeline ────────────────────────────────────
async function runBackfill(tickers, startDate, endDate, skipExisting) {
  var days = getTradingDays(startDate, endDate);
  console.log(`\nDate range: ${startDate} to ${endDate} (${days.length} trading days)`);
  console.log(`Tickers: ${tickers.join(', ')}`);
  console.log(`Skip existing: ${skipExisting}`);
  console.log(`Total jobs: ${days.length * tickers.length}`);

  var stats = { processed: 0, skipped: 0, noData: 0, errors: 0, totalTicks: 0 };
  var startTime = Date.now();
  await reportProgress({ mode: 'backfill', ticker: tickers.join(','), status: 'running', days_total: days.length * tickers.length, message: 'Starting backfill: ' + tickers.join(',') + ' ' + startDate + ' to ' + endDate });

  for (var ti = 0; ti < tickers.length; ti++) {
    var ticker = tickers[ti];
    var prevDayClose = null;
    console.log(`\n${'─'.repeat(40)}`);
    console.log(`TICKER: ${ticker} (${ti + 1}/${tickers.length})`);
    console.log(`${'─'.repeat(40)}`);

    for (var di = 0; di < days.length; di++) {
      var date = days[di];
      var elapsed = Math.round((Date.now() - startTime) / 1000);
      var pct = Math.round(((ti * days.length + di) / (tickers.length * days.length)) * 100);

      // Safety: stop before GitHub Actions timeout (5hr of 5h50m limit)
      var MAX_RUNTIME_SEC = 5 * 3600;
      if (elapsed > MAX_RUNTIME_SEC) {
        console.log('\n⏱ MAX RUNTIME REACHED (' + Math.round(elapsed / 60) + 'm). Stopping to allow auto-retrigger.');
        var remaining = days.length - di;
        console.log('  Remaining: ' + remaining + ' days for ' + ticker);
        await reportProgress({ status: 'complete', progress_pct: pct, days_processed: stats.processed, days_skipped: stats.skipped, days_error: stats.errors, total_ticks: stats.totalTicks, current_stage: 'done', message: 'Paused: ' + stats.processed + ' processed, ' + remaining + ' remaining. Will auto-resume.' });
        // Write marker file for GitHub Actions to detect
        require('fs').writeFileSync('/tmp/BACKFILL_INCOMPLETE', JSON.stringify({ ticker: ticker, remaining: remaining, start_date: date, end_date: endDate, processed: stats.processed }));
        return;
      }

      console.log(`\n[${pct}%] ${ticker} ${date} (day ${di + 1}/${days.length}) [${elapsed}s elapsed]`);

      // Resume check
      if (skipExisting) {
        var existing = await checkExisting(ticker, date);
        if (existing.complete) {
          console.log('  SKIP: already complete in database (all 8 tables)');
          stats.skipped++;
          await reportProgress({ current_day: date, ticker, progress_pct: pct, days_processed: stats.processed, days_skipped: stats.skipped, current_stage: 'skip', message: ticker + ' ' + date + ': skipped (already in DB)' });
          // Still fetch prev day close for next day's gap calculation
          try {
            var prevR = await sbFetch('hourly_features?ticker=eq.' + ticker + '&trade_date=eq.' + date + '&select=day_close&limit=1');
            if (prevR.length) prevDayClose = parseFloat(prevR[0].day_close);
          } catch (e) {}
          continue;
        }
      }

      // 1. Fetch ticks
      console.log('  Fetching ticks...');
      var trades;
      try {
        trades = await fetchTicks(ticker, date);
      } catch (e) {
        console.log('  ERROR fetching ticks: ' + e.message);
        stats.errors++;
        continue;
      }
      console.log('  ' + trades.length.toLocaleString() + ' ticks');
      if (trades.length < 100) {
        console.log('  SKIP: too few ticks (holiday/no data)');
        stats.noData++;
        await reportProgress({ current_day: date, ticker, progress_pct: pct, days_processed: stats.processed, current_stage: 'no_data', message: ticker + ' ' + date + ': no data (holiday?)' });
        continue;
      }
      stats.totalTicks += trades.length;
      await reportProgress({ current_day: date, ticker, progress_pct: pct, total_ticks: stats.totalTicks, current_stage: 'fetched', message: ticker + ' ' + date + ': ' + trades.length.toLocaleString() + ' ticks fetched' });

      // 2. Get prev day close (for first day only)
      if (prevDayClose === null && di === 0) {
        try {
          var prevDate = new Date(date + 'T12:00:00Z');
          prevDate.setUTCDate(prevDate.getUTCDate() - 1);
          while (prevDate.getUTCDay() === 0 || prevDate.getUTCDay() === 6) prevDate.setUTCDate(prevDate.getUTCDate() - 1);
          var ohlcR = await fetch('https://api.polygon.io/v1/open-close/' + ticker + '/' + prevDate.toISOString().slice(0, 10) + '?adjusted=true&apiKey=' + POLYGON_KEY);
          if (ohlcR.ok) { var ohlcD = await ohlcR.json(); if (ohlcD.close) prevDayClose = ohlcD.close; }
        } catch (e) {}
      }

      try {
        // ── STAGE 1: Analysis ──
        console.log('  Stage 1: Cycle analysis...');
        var sharePrice = trades[0].price;
        var tpPct = 1.0; // default TP% for Stage 1
        var result = analyzePriceLevels(trades, tpPct);
        var minP = Infinity, maxP = -Infinity;
        for (var z = 0; z < trades.length; z++) { if (trades[z].price < minP) minP = trades[z].price; if (trades[z].price > maxP) maxP = trades[z].price; }
        var openLvl = Math.floor(trades[0].price * 100) / 100;
        var preSeedMax = Math.round(openLvl * 1.01 * 100) / 100;

        // Fetch OHLC for the day
        var ohlc = null;
        try {
          var ohlcR2 = await fetch('https://api.polygon.io/v1/open-close/' + ticker + '/' + date + '?adjusted=true&apiKey=' + POLYGON_KEY);
          if (ohlcR2.ok) ohlc = await ohlcR2.json();
        } catch (e) {}

        // Save cached_analyses via PostgREST upsert (no DELETE — merge only)
        var analysisBody = { ticker, trade_date: date, tp_pct: tpPct, session_type: 'all', total_cycles: result.summary.totalCycles, active_levels: result.summary.activeLevels, total_levels: result.summary.totalLevels, total_trades: trades.length, tick_min: minP, tick_max: maxP, open_price: sharePrice, pre_seed_max: preSeedMax };
        if (ohlc && ohlc.open) { analysisBody.ohlc_open = ohlc.open; analysisBody.ohlc_high = ohlc.high; analysisBody.ohlc_low = ohlc.low; analysisBody.ohlc_close = ohlc.close; analysisBody.ohlc_volume = ohlc.volume; }
        var upsertH = Object.assign({}, sbHeaders(), { 'Prefer': 'resolution=merge-duplicates,return=representation' });
        var aR = await fetch(SB_URL + '/rest/v1/cached_analyses?on_conflict=ticker,trade_date,tp_pct,session_type', { method: 'POST', headers: upsertH, body: JSON.stringify(analysisBody) });
        var analysisId = null;
        if (aR.ok) {
          var aData = await aR.json();
          analysisId = Array.isArray(aData) ? (aData[0]||{}).id : (aData||{}).id;
        } else {
          var aErr = await aR.text();
          console.log('  WARN: analyses upsert ' + aR.status + ': ' + aErr.slice(0, 200));
          // Fallback: try fetching existing ID
          var existA = await sbFetch('cached_analyses?ticker=eq.' + ticker + '&trade_date=eq.' + date + '&select=id&limit=1');
          analysisId = existA.length > 0 ? existA[0].id : null;
        }

        // Save cached_levels
        if (analysisId) {
          // Delete old levels for this analysis
          await fetch(SB_URL + '/rest/v1/cached_levels?analysis_id=eq.' + analysisId, { method: 'DELETE', headers: sbHeaders() });
          await sleep(100);
          var levelRows = [];
          for (var lv of result.levels || []) { if (lv && lv.cycles > 0) levelRows.push({ analysis_id: analysisId, level_price: lv.price, target_price: lv.target, cycles: lv.cycles }); }
          if (levelRows.length) {
            for (var li = 0; li < levelRows.length; li += 200) {
              var lvBatch = levelRows.slice(li, li + 200);
              var lvR = await fetch(SB_URL + '/rest/v1/cached_levels', { method: 'POST', headers: Object.assign({}, sbHeaders(), { 'Prefer': 'return=minimal' }), body: JSON.stringify(lvBatch) });
              if (!lvR.ok) console.log('    WARN: levels POST failed batch ' + li + ': ' + lvR.status);
            }
          }
          console.log('  Stage 1: ' + result.summary.totalCycles + ' cycles, ' + levelRows.length + ' active levels (ID: ' + analysisId + ')');
        } else {
          console.log('  Stage 1: ' + result.summary.totalCycles + ' cycles (WARNING: analyses ID not found)');
        }
        await reportProgress({ current_day: date, ticker, progress_pct: pct, current_stage: 'stage1', message: ticker + ' ' + date + ': Stage 1 done (' + result.summary.totalCycles + ' cycles)' });

        // Save cached_seasonality + sessions
        console.log('  Stage 1: Seasonality + Sessions...');
        var seasonality = computeSeasonality(trades);
        var seasonRows = seasonality.map(s => ({ ticker, trade_date: date, hour: s.hour, high: s.high, low: s.low, atr: s.atr, atr_pct: s.atr_pct, volume: s.volume, trades: s.trades }));
        await sbDeleteInsert('cached_seasonality', 'ticker=eq.' + ticker + '&trade_date=eq.' + date, seasonRows, 'seasonality');
        var sessionData = computeSessions(trades);
        var sessionRows = sessionData.map(s => ({ ticker, trade_date: date, session_type: s.session_type, high: s.high, low: s.low, range_dollars: s.range_dollars, range_pct: s.range_pct, volume: s.volume, trades: s.trades }));
        await sbDeleteInsert('cached_sessions', 'ticker=eq.' + ticker + '&trade_date=eq.' + date, sessionRows, 'sessions');

        // ── STAGE 2: Hourly Optimal TP% ──
        console.log('  Stage 2: Scanning 100 TP% x 16 hours (' + trades.length + ' ticks, active-set optimized)...');
        var fracQty = sharePrice > 0 ? CAP_PER_LEVEL / sharePrice : 0;
        var adjFee = FEE_PER_SHARE * fracQty;
        var optRows = [];
        for (var tpInt = 1; tpInt <= 100; tpInt++) {
          var tp = tpInt / 100;
          var hc = computeHourlyCycles(trades, tp);
          var tpDollar = Math.round((Math.ceil(sharePrice * (1 + tp / 100) * 100) / 100 - sharePrice) * 100) / 100;
          if (tpDollar < 0.01) tpDollar = 0.01;
          var grossPC = fracQty * tpDollar;
          var netPC = grossPC - adjFee;
          for (var h = 4; h < 20; h++) {
            var cy = hc[h] || 0;
            optRows.push({ ticker, trade_date: date, hour: h, tp_pct: tp, session_type: 'full', cycles: cy, tp_dollar: tpDollar, net_profit: Math.round(cy * netPC * 100) / 100 });
          }
        }
        console.log('  Stage 2: ' + optRows.length + ' rows');
        await reportProgress({ current_day: date, ticker, progress_pct: pct, current_stage: 'stage2', message: ticker + ' ' + date + ': Stage 2 done (' + trades.length + ' ticks, 100 TP% x 16 hrs)' });
        await sbDeleteInsert('optimal_tp_hourly', 'ticker=eq.' + ticker + '&trade_date=eq.' + date, optRows, 'optimal');
        var hcDefault = computeHourlyCycles(trades, 1.0);
        var hcRows = [];
        for (var hh = 4; hh < 20; hh++) hcRows.push({ ticker, trade_date: date, hour: hh, tp_pct: 1.0, session_type: 'all', cycles: hcDefault[hh] || 0 });
        await sbDeleteInsert('cached_hourly_cycles', 'ticker=eq.' + ticker + '&trade_date=eq.' + date + '&tp_pct=eq.1&session_type=eq.all', hcRows, 'hourly_cycles');

        // Save cached_hourly_hold_times (cycle holding durations)
        {
          var holdTimes = computeCycleHoldTimes(trades, 1.0);
          var htRows = holdTimes.filter(ht => ht.count > 0).map(ht => ({
            ticker, trade_date: date, hour: ht.hour, tp_pct: 1.0, session_type: 'all',
            avg_duration: ht.avg, min_duration: ht.min, max_duration: ht.max, cycle_count: ht.count
          }));
          if (htRows.length) await sbDeleteInsert('cached_hourly_hold_times', 'ticker=eq.' + ticker + '&trade_date=eq.' + date + '&tp_pct=eq.1&session_type=eq.all', htRows, 'hold_times');
          console.log('  Stage 1: Hold times: ' + htRows.length + ' hours with cycles');
        }

        // ── Daily Optimal TP% (flat scan for the whole day) ──
        console.log('  Stage 2b: Daily flat TP% scan...');
        var dailyOptRows = [];
        for (var dtpInt = 1; dtpInt <= 100; dtpInt++) {
          var dtp = dtpInt / 100;
          var dRes = analyzePriceLevels(trades, dtp);
          var dtpDollar = Math.round((Math.ceil(sharePrice * (1 + dtp / 100) * 100) / 100 - sharePrice) * 100) / 100;
          if (dtpDollar < 0.01) dtpDollar = 0.01;
          var dGrossPC = fracQty * dtpDollar;
          var dNetPC = dGrossPC - adjFee;
          var dCycles = dRes.summary.totalCycles;
          dailyOptRows.push({
            ticker, trade_date: date, tp_pct: dtp, tp_dollar: dtpDollar,
            cycles: dCycles, gross_per_cycle: Math.round(dGrossPC * 10000) / 10000,
            adj_fee: Math.round(adjFee * 10000) / 10000, net_per_cycle: Math.round(dNetPC * 10000) / 10000,
            gross_total: Math.round(dCycles * dGrossPC * 100) / 100,
            net_total: Math.round(dCycles * dNetPC * 100) / 100,
            cap_deployed: Math.round(dRes.summary.activeLevels * CAP_PER_LEVEL * 100) / 100,
            roi: dRes.summary.activeLevels > 0 ? Math.round((dCycles * dNetPC) / (dRes.summary.activeLevels * CAP_PER_LEVEL) * 100 * 100) / 100 : 0,
            total_trades: trades.length, share_price: sharePrice,
            cap_per_level: CAP_PER_LEVEL, fee_per_share: FEE_PER_SHARE
          });
        }
        // Deduplicate by tp_dollar (UNIQUE constraint includes tp_dollar not tp_pct)
        var bySpread = {};
        for (var ddi = 0; ddi < dailyOptRows.length; ddi++) {
          var dk = dailyOptRows[ddi].tp_dollar.toFixed(2);
          if (!bySpread[dk] || dailyOptRows[ddi].net_total > bySpread[dk].net_total) bySpread[dk] = dailyOptRows[ddi];
        }
        var dedupedRows = []; for (var dsk in bySpread) dedupedRows.push(bySpread[dsk]);
        await sbDeleteInsert('cached_daily_optimal_tp', 'ticker=eq.' + ticker + '&trade_date=eq.' + date, dedupedRows, 'daily_optimal');
        console.log('  Stage 2b: ' + dedupedRows.length + ' daily optimal rows (deduped from 100)');

        // ── STAGE 3: Feature Extraction ──
        console.log('  Stage 3: Extracting features...');
        var featureRows = await extractDayFeatures(ticker, date, trades, prevDayClose);
        console.log('  Stage 3: ' + featureRows.length + ' feature rows');
        await sbDeleteInsert('hourly_features', 'ticker=eq.' + ticker + '&trade_date=eq.' + date, featureRows, 'features');

        // ── VERIFY ALL 9 TABLES ──
        var vA = await sbFetch('cached_analyses?ticker=eq.' + ticker + '&trade_date=eq.' + date + '&select=id&limit=1');
        var vS = await sbFetch('cached_seasonality?ticker=eq.' + ticker + '&trade_date=eq.' + date + '&select=hour&limit=1');
        var vO = await sbFetch('optimal_tp_hourly?ticker=eq.' + ticker + '&trade_date=eq.' + date + '&select=hour&limit=1');
        var vF = await sbFetch('hourly_features?ticker=eq.' + ticker + '&trade_date=eq.' + date + '&select=hour&limit=1');
        var vH = await sbFetch('cached_hourly_cycles?ticker=eq.' + ticker + '&trade_date=eq.' + date + '&select=hour&limit=1');
        var vSe = await sbFetch('cached_sessions?ticker=eq.' + ticker + '&trade_date=eq.' + date + '&select=session_type&limit=1');
        var vD = await sbFetch('cached_daily_optimal_tp?ticker=eq.' + ticker + '&trade_date=eq.' + date + '&select=tp_pct&limit=1');
        var vL = analysisId ? await sbFetch('cached_levels?analysis_id=eq.' + analysisId + '&select=id&limit=1') : [];
        var vHT = await sbFetch('cached_hourly_hold_times?ticker=eq.' + ticker + '&trade_date=eq.' + date + '&select=hour&limit=1');
        var missing = [];
        if(!vA.length)missing.push('A');if(!vS.length)missing.push('S');if(!vO.length)missing.push('O');
        if(!vF.length)missing.push('F');if(!vH.length)missing.push('HC');if(!vSe.length)missing.push('Se');
        if(!vD.length)missing.push('D');if(!vL.length)missing.push('L');if(!vHT.length)missing.push('HT');
        if(missing.length) console.log('  WARNING: Missing: ' + missing.join(', '));
        else console.log('  VERIFIED: All 9 tables populated');


        // Update prevDayClose for next day
        prevDayClose = trades[trades.length - 1].price;
        stats.processed++;
        console.log('  DONE: Stages 1+2+3 complete');
        await reportProgress({ current_day: date, ticker, progress_pct: pct, days_processed: stats.processed, total_ticks: stats.totalTicks, current_stage: 'complete', message: ticker + ' ' + date + ': all stages complete' });

      } catch (e) {
        console.log('  ERROR: ' + e.message);
        stats.errors++;
        await reportProgress({ current_day: date, ticker, progress_pct: pct, days_error: stats.errors, current_stage: 'error', message: ticker + ' ' + date + ': ERROR - ' + e.message });
      }

      // Rate limit pause between days
      await sleep(500);
    }
  }

  var totalElapsed = Math.round((Date.now() - startTime) / 1000);
  console.log(`\n${'='.repeat(50)}`);
  console.log(`BACKFILL COMPLETE`);
  console.log(`  Processed: ${stats.processed} days`);
  console.log(`  Skipped: ${stats.skipped} (already in DB)`);
  console.log(`  No data: ${stats.noData} (holidays/weekends)`);
  console.log(`  Errors: ${stats.errors}`);
  console.log(`  Total ticks: ${stats.totalTicks.toLocaleString()}`);
  console.log(`  Time: ${totalElapsed}s (${Math.round(totalElapsed / 60)}m)`);
  console.log(`${'='.repeat(50)}`);
  await reportProgress({ status: 'complete', progress_pct: 100, days_processed: stats.processed, days_skipped: stats.skipped, days_error: stats.errors, total_ticks: stats.totalTicks, current_stage: 'done', message: 'Complete: ' + stats.processed + ' processed, ' + stats.skipped + ' skipped, ' + stats.errors + ' errors. ' + Math.round(totalElapsed / 60) + 'm' });
}

// ── CLI Entry Point ──────────────────────────────────────
// ── AUTO-TUNE: Run all model/param combinations ──────────
async function runAutotune(tickers) {
  var runDate = new Date().toISOString().slice(0, 10);
  await reportProgress({ mode: 'autotune', ticker: tickers.join(','), status: 'running', progress_pct: 0, message: 'Starting auto-tune...' });

  var pearson = function(x, y) {
    if (x.length < 3) return 0;
    var n = x.length, sx = 0, sy = 0, sxy = 0, sx2 = 0, sy2 = 0;
    for (var i = 0; i < n; i++) { sx += x[i]; sy += y[i]; sxy += x[i] * y[i]; sx2 += x[i] * x[i]; sy2 += y[i] * y[i]; }
    var num = n * sxy - sx * sy; var d1 = n * sx2 - sx * sx; var d2 = n * sy2 - sy * sy;
    return (d1 > 0 && d2 > 0) ? num / Math.sqrt(d1 * d2) : 0;
  };

  var leadableKeys = ['is_rth', 'prev_hour_atr_pct', 'prev_hour_volume', 'prev_hour_trades', 'prev_hour_realized_vol', 'prev_hour_reversal_rate', 'prev_hour_trade_intensity', 'prev_hour_avg_trade_size', 'prev_hour_oscillation_score', 'prev_hour_ece', 'prev_hour_best_tp', 'prev_hour_trend_r2', 'prev_hour_return_entropy', 'prev_hour_order_flow_imbalance', 'prev_hour_vwap_deviation', 'prev_hour_hurst', 'prev_hour_autocorr', 'prev_hour_avg_run_length', 'overnight_gap_pct', 'vix_close', 'day_of_week', 'hour', 'cumulative_volume_pct', 'price_vs_day_open_pct', 'intraday_range_pct', 'hour_vol_pct_of_day'];

  // ── Model functions ──
  function runQuintile(trainD, testD, selFeat, weighted) {
    for (var si = 0; si < selFeat.length; si++) {
      var sf = selFeat[si]; var vals = [];
      for (var ti = 0; ti < trainD.length; ti++) { var v = parseFloat(trainD[ti][sf.key]); if (!isNaN(v)) vals.push({ v: v, tp: trainD[ti].best_tp_pct }); }
      vals.sort(function(a, b) { return a.v - b.v; });
      var quintiles = [];
      for (var qi = 0; qi < 5; qi++) {
        var qS = Math.floor(vals.length * qi / 5); var qE = Math.floor(vals.length * (qi + 1) / 5);
        var qV = vals.slice(qS, qE); var tS = 0;
        for (var qj = 0; qj < qV.length; qj++) tS += qV[qj].tp;
        quintiles.push({ min: qV[0].v, max: qV[qV.length - 1].v, avgTp: tS / qV.length });
      }
      sf.quintiles = quintiles;
    }
    var preds = [];
    for (var ti2 = 0; ti2 < testD.length; ti2++) {
      var pt = testD[ti2]; var tpPreds = []; var weights = [];
      for (var si2 = 0; si2 < selFeat.length; si2++) {
        var sf2 = selFeat[si2]; var val = parseFloat(pt[sf2.key]);
        if (isNaN(val)) continue;
        for (var qi2 = 0; qi2 < sf2.quintiles.length; qi2++) {
          var q = sf2.quintiles[qi2];
          if (val <= q.max || qi2 === 4) { tpPreds.push(q.avgTp); weights.push(Math.abs(sf2.rProfit)); break; }
        }
      }
      if (tpPreds.length > 0) {
        if (weighted) { var wS = 0, wT = 0; for (var pi = 0; pi < tpPreds.length; pi++) { wS += tpPreds[pi] * weights[pi]; wT += weights[pi]; } preds.push(wT > 0 ? Math.round(wS / wT * 100) / 100 : null); }
        else { var s = 0; for (var pi = 0; pi < tpPreds.length; pi++) s += tpPreds[pi]; preds.push(Math.round(s / tpPreds.length * 100) / 100); }
      } else preds.push(null);
    }
    return preds;
  }

  function runKNN(trainD, testD, selFeat, k) {
    var fStats = {};
    for (var si = 0; si < selFeat.length; si++) {
      var fk = selFeat[si].key; var mn = Infinity, mx = -Infinity;
      for (var ti = 0; ti < trainD.length; ti++) { var v = parseFloat(trainD[ti][fk]); if (!isNaN(v)) { if (v < mn) mn = v; if (v > mx) mx = v; } }
      fStats[fk] = { range: mx - mn > 0 ? mx - mn : 1 };
    }
    var preds = [];
    for (var ti2 = 0; ti2 < testD.length; ti2++) {
      var pt = testD[ti2]; var dists = [];
      for (var tri = 0; tri < trainD.length; tri++) {
        var dist = 0; var validF = 0;
        for (var si2 = 0; si2 < selFeat.length; si2++) {
          var fk2 = selFeat[si2].key;
          var v1 = parseFloat(pt[fk2]); var v2 = parseFloat(trainD[tri][fk2]);
          if (!isNaN(v1) && !isNaN(v2)) { var d = (v1 - v2) / fStats[fk2].range; dist += d * d; validF++; }
        }
        if (validF > 0) dists.push({ dist: dist / validF, tp: trainD[tri].best_tp_pct });
      }
      dists.sort(function(a, b) { return a.dist - b.dist; });
      var topK = dists.slice(0, k);
      if (topK.length > 0) { var tS = 0; for (var ki = 0; ki < topK.length; ki++) tS += topK[ki].tp; preds.push(Math.round(tS / topK.length * 100) / 100); }
      else preds.push(null);
    }
    return preds;
  }

  function runLinearReg(trainD, testD, selFeat) {
    var models = [];
    for (var si = 0; si < selFeat.length; si++) {
      var fk = selFeat[si].key; var xs = [], ys = [];
      for (var ti = 0; ti < trainD.length; ti++) { var v = parseFloat(trainD[ti][fk]); if (!isNaN(v)) { xs.push(v); ys.push(trainD[ti].best_tp_pct); } }
      if (xs.length < 3) { models.push(null); continue; }
      var n = xs.length, sx = 0, sy = 0, sxy = 0, sx2 = 0;
      for (var i = 0; i < n; i++) { sx += xs[i]; sy += ys[i]; sxy += xs[i] * ys[i]; sx2 += xs[i] * xs[i]; }
      var denom = n * sx2 - sx * sx;
      if (Math.abs(denom) < 1e-12) { models.push(null); continue; }
      models.push({ slope: (n * sxy - sx * sy) / denom, intercept: (sy - ((n * sxy - sx * sy) / denom) * sx) / n, weight: Math.abs(selFeat[si].rProfit) });
    }
    var preds = [];
    for (var ti2 = 0; ti2 < testD.length; ti2++) {
      var pt = testD[ti2]; var tpPreds = []; var wts = [];
      for (var si2 = 0; si2 < selFeat.length; si2++) {
        if (!models[si2]) continue;
        var v = parseFloat(pt[selFeat[si2].key]); if (isNaN(v)) continue;
        var pred = Math.max(0.01, Math.min(1.0, models[si2].slope * v + models[si2].intercept));
        tpPreds.push(pred); wts.push(models[si2].weight);
      }
      if (tpPreds.length > 0) { var wS = 0, wT = 0; for (var pi = 0; pi < tpPreds.length; pi++) { wS += tpPreds[pi] * wts[pi]; wT += wts[pi]; } preds.push(wT > 0 ? Math.round(wS / wT * 100) / 100 : null); }
      else preds.push(null);
    }
    return preds;
  }

  // Model 5: Ensemble Average
  function runEnsemble(trainD, testD, selFeat) {
    var p1 = runQuintile(trainD, testD, selFeat, false);
    var p2 = runQuintile(trainD, testD, selFeat, true);
    var p3 = runKNN(trainD, testD, selFeat, 7);
    var p4 = runLinearReg(trainD, testD, selFeat);
    var preds = [];
    for (var i = 0; i < testD.length; i++) {
      var vals = []; if (p1[i] !== null) vals.push(p1[i]); if (p2[i] !== null) vals.push(p2[i]); if (p3[i] !== null) vals.push(p3[i]); if (p4[i] !== null) vals.push(p4[i]);
      if (vals.length > 0) { var s = 0; for (var j = 0; j < vals.length; j++) s += vals[j]; preds.push(Math.round(s / vals.length * 100) / 100); }
      else preds.push(null);
    }
    return preds;
  }

  // Model 6: Weighted KNN (inverse distance)
  function runWeightedKNN(trainD, testD, selFeat, k) {
    var fStats = {};
    for (var si = 0; si < selFeat.length; si++) {
      var fk = selFeat[si].key; var mn = Infinity, mx = -Infinity;
      for (var ti = 0; ti < trainD.length; ti++) { var v = parseFloat(trainD[ti][fk]); if (!isNaN(v)) { if (v < mn) mn = v; if (v > mx) mx = v; } }
      fStats[fk] = { range: mx - mn > 0 ? mx - mn : 1 };
    }
    var preds = [];
    for (var ti2 = 0; ti2 < testD.length; ti2++) {
      var pt = testD[ti2]; var dists = [];
      for (var tri = 0; tri < trainD.length; tri++) {
        var dist = 0; var validF = 0;
        for (var si2 = 0; si2 < selFeat.length; si2++) {
          var fk2 = selFeat[si2].key; var v1 = parseFloat(pt[fk2]); var v2 = parseFloat(trainD[tri][fk2]);
          if (!isNaN(v1) && !isNaN(v2)) { var d = (v1 - v2) / fStats[fk2].range; dist += d * d; validF++; }
        }
        if (validF > 0) dists.push({ dist: Math.sqrt(dist / validF), tp: trainD[tri].best_tp_pct });
      }
      dists.sort(function(a, b) { return a.dist - b.dist; });
      var topK = dists.slice(0, k);
      if (topK.length > 0) {
        var wSum = 0, wTot = 0;
        for (var ki = 0; ki < topK.length; ki++) { var w = 1 / (topK[ki].dist + 0.001); wSum += topK[ki].tp * w; wTot += w; }
        preds.push(Math.round(wSum / wTot * 100) / 100);
      } else preds.push(null);
    }
    return preds;
  }

  // Model 7: Recency-Weighted KNN
  function runRecencyKNN(trainD, testD, selFeat, k) {
    var fStats = {};
    for (var si = 0; si < selFeat.length; si++) {
      var fk = selFeat[si].key; var mn = Infinity, mx = -Infinity;
      for (var ti = 0; ti < trainD.length; ti++) { var v = parseFloat(trainD[ti][fk]); if (!isNaN(v)) { if (v < mn) mn = v; if (v > mx) mx = v; } }
      fStats[fk] = { range: mx - mn > 0 ? mx - mn : 1 };
    }
    // Get all training dates for recency scoring
    var allDates = {}; for (var ti = 0; ti < trainD.length; ti++) allDates[trainD[ti].trade_date] = true;
    var dateArr = Object.keys(allDates).sort(); var dateRank = {}; for (var di = 0; di < dateArr.length; di++) dateRank[dateArr[di]] = di;
    var maxRank = dateArr.length - 1;
    var preds = [];
    for (var ti2 = 0; ti2 < testD.length; ti2++) {
      var pt = testD[ti2]; var dists = [];
      for (var tri = 0; tri < trainD.length; tri++) {
        var dist = 0; var validF = 0;
        for (var si2 = 0; si2 < selFeat.length; si2++) {
          var fk2 = selFeat[si2].key; var v1 = parseFloat(pt[fk2]); var v2 = parseFloat(trainD[tri][fk2]);
          if (!isNaN(v1) && !isNaN(v2)) { var d = (v1 - v2) / fStats[fk2].range; dist += d * d; validF++; }
        }
        var recency = maxRank > 0 ? (dateRank[trainD[tri].trade_date] || 0) / maxRank : 0.5;
        if (validF > 0) dists.push({ dist: Math.sqrt(dist / validF), tp: trainD[tri].best_tp_pct, recency: recency });
      }
      dists.sort(function(a, b) { return a.dist - b.dist; });
      var topK = dists.slice(0, k);
      if (topK.length > 0) {
        var wSum = 0, wTot = 0;
        for (var ki = 0; ki < topK.length; ki++) { var w = (1 / (topK[ki].dist + 0.001)) * (0.5 + topK[ki].recency); wSum += topK[ki].tp * w; wTot += w; }
        preds.push(Math.round(wSum / wTot * 100) / 100);
      } else preds.push(null);
    }
    return preds;
  }

  // Model 8: Decile Lookup (10 buckets)
  function runDecile(trainD, testD, selFeat, weighted) {
    var nBuckets = 10;
    for (var si = 0; si < selFeat.length; si++) {
      var sf = selFeat[si]; var vals = [];
      for (var ti = 0; ti < trainD.length; ti++) { var v = parseFloat(trainD[ti][sf.key]); if (!isNaN(v)) vals.push({ v: v, tp: trainD[ti].best_tp_pct }); }
      vals.sort(function(a, b) { return a.v - b.v; });
      var buckets = [];
      for (var qi = 0; qi < nBuckets; qi++) {
        var qS = Math.floor(vals.length * qi / nBuckets); var qE = Math.floor(vals.length * (qi + 1) / nBuckets);
        var qV = vals.slice(qS, Math.max(qS + 1, qE)); var tS = 0;
        for (var qj = 0; qj < qV.length; qj++) tS += qV[qj].tp;
        buckets.push({ min: qV[0].v, max: qV[qV.length - 1].v, avgTp: tS / qV.length });
      }
      sf.deciles = buckets;
    }
    var preds = [];
    for (var ti2 = 0; ti2 < testD.length; ti2++) {
      var pt = testD[ti2]; var tpPreds = []; var weights = [];
      for (var si2 = 0; si2 < selFeat.length; si2++) {
        var sf2 = selFeat[si2]; var val = parseFloat(pt[sf2.key]); if (isNaN(val)) continue;
        for (var qi2 = 0; qi2 < sf2.deciles.length; qi2++) {
          if (val <= sf2.deciles[qi2].max || qi2 === sf2.deciles.length - 1) { tpPreds.push(sf2.deciles[qi2].avgTp); weights.push(Math.abs(sf2.rProfit)); break; }
        }
      }
      if (tpPreds.length > 0) {
        if (weighted) { var wS = 0, wT = 0; for (var pi = 0; pi < tpPreds.length; pi++) { wS += tpPreds[pi] * weights[pi]; wT += weights[pi]; } preds.push(wT > 0 ? Math.round(wS / wT * 100) / 100 : null); }
        else { var s = 0; for (var pi = 0; pi < tpPreds.length; pi++) s += tpPreds[pi]; preds.push(Math.round(s / tpPreds.length * 100) / 100); }
      } else preds.push(null);
    }
    return preds;
  }

  // Model 9: Feature Bagging (random subsets averaged)
  function runFeatureBagging(trainD, testD, selFeat) {
    var nIters = 20; var subSize = Math.min(3, selFeat.length);
    var allPreds = [];
    // Simple deterministic "random" using feature index permutations
    for (var iter = 0; iter < nIters; iter++) {
      var subset = [];
      for (var si = 0; si < selFeat.length; si++) { if (((iter * 7 + si * 13) % 5) < 3) subset.push(selFeat[si]); }
      if (subset.length === 0) subset = [selFeat[iter % selFeat.length]];
      if (subset.length > subSize) subset = subset.slice(0, subSize);
      var iterPreds = runKNN(trainD, testD, subset, 7);
      allPreds.push(iterPreds);
    }
    var preds = [];
    for (var i = 0; i < testD.length; i++) {
      var vals = [];
      for (var j = 0; j < allPreds.length; j++) { if (allPreds[j][i] !== null) vals.push(allPreds[j][i]); }
      if (vals.length > 0) { var s = 0; for (var k = 0; k < vals.length; k++) s += vals[k]; preds.push(Math.round(s / vals.length * 100) / 100); }
      else preds.push(null);
    }
    return preds;
  }

  // Model 10: Regime-Switching (high/low vol separate models)
  function runRegimeSwitching(trainD, testD, selFeat) {
    // Split training data by ATR regime (above/below median)
    var atrVals = [];
    for (var ti = 0; ti < trainD.length; ti++) { var a = parseFloat(trainD[ti].prev_hour_atr_pct || trainD[ti].hour_atr_pct); if (!isNaN(a)) atrVals.push(a); }
    atrVals.sort(function(a, b) { return a - b; });
    var medianATR = atrVals.length > 0 ? atrVals[Math.floor(atrVals.length / 2)] : 0;
    var trainHigh = []; var trainLow = [];
    for (var ti = 0; ti < trainD.length; ti++) {
      var a = parseFloat(trainD[ti].prev_hour_atr_pct || trainD[ti].hour_atr_pct);
      if (!isNaN(a) && a >= medianATR) trainHigh.push(trainD[ti]); else trainLow.push(trainD[ti]);
    }
    // Build separate KNN models for each regime
    var preds = [];
    for (var ti2 = 0; ti2 < testD.length; ti2++) {
      var pt = testD[ti2];
      var a2 = parseFloat(pt.prev_hour_atr_pct || pt.hour_atr_pct);
      var useHigh = !isNaN(a2) && a2 >= medianATR;
      var regime = useHigh ? trainHigh : trainLow;
      if (regime.length < 5) regime = trainD; // fallback
      var knnPred = runKNN(regime, [pt], selFeat, 7);
      preds.push(knnPred[0]);
    }
    return preds;
  }

  var modelDefs = [
    { id: 'quintile', name: 'Quintile Lookup', fn: function(tr, te, sf) { return runQuintile(tr, te, sf, false); } },
    { id: 'weighted', name: 'Weighted Quintile', fn: function(tr, te, sf) { return runQuintile(tr, te, sf, true); } },
    { id: 'knn', name: 'KNN (K=7)', fn: function(tr, te, sf) { return runKNN(tr, te, sf, 7); } },
    { id: 'linear', name: 'Linear Regression', fn: function(tr, te, sf) { return runLinearReg(tr, te, sf); } },
    { id: 'ensemble', name: 'Ensemble Average', fn: function(tr, te, sf) { return runEnsemble(tr, te, sf); } },
    { id: 'wknn', name: 'Weighted KNN', fn: function(tr, te, sf) { return runWeightedKNN(tr, te, sf, 7); } },
    { id: 'rknn', name: 'Recency KNN', fn: function(tr, te, sf) { return runRecencyKNN(tr, te, sf, 7); } },
    { id: 'decile', name: 'Decile Lookup', fn: function(tr, te, sf) { return runDecile(tr, te, sf, true); } },
    { id: 'bagging', name: 'Feature Bagging', fn: function(tr, te, sf) { return runFeatureBagging(tr, te, sf); } },
    { id: 'regime', name: 'Regime Switch', fn: function(tr, te, sf) { return runRegimeSwitching(tr, te, sf); } }
  ];
  var topNs = [3, 5, 7, 10];
  var trainPcts = [60, 70, 80, 90];
  var totalCombos = modelDefs.length * topNs.length * trainPcts.length;

  for (var tIdx = 0; tIdx < tickers.length; tIdx++) {
    var ticker = tickers[tIdx];
    console.log('\n── Auto-Tune: ' + ticker + ' ──');
    await reportProgress({ mode: 'autotune', ticker: ticker, status: 'running', progress_pct: 0, message: 'Loading data for ' + ticker + '...' });

    // Load features
    var features = [];
    var fOff = 0;
    while (true) {
      var fb = await sbFetch('hourly_features?ticker=eq.' + ticker + '&select=*&order=trade_date.asc,hour.asc&limit=1000&offset=' + fOff);
      for (var fi = 0; fi < fb.length; fi++) features.push(fb[fi]);
      if (fb.length < 1000) break;
      fOff += 1000;
    }
    if (!features.length) { console.log('  No features for ' + ticker); continue; }
    console.log('  Features: ' + features.length + ' rows');

    // Load optimal TP% — stream directly into lookups (don't store raw rows)
    var bestTP = {};
    var allTP = {};
    var optCount = 0;
    var oOff = 0;
    console.log('  Loading optimal TP% (paginated)...');
    while (true) {
      try {
        var oUrl = 'optimal_tp_hourly?ticker=eq.' + ticker + '&select=trade_date,hour,tp_pct,net_profit&order=trade_date.asc,hour.asc,net_profit.desc&limit=1000&offset=' + oOff;
        var ob = await sbFetch(oUrl);
        if (!ob || !ob.length) { if (oOff === 0) console.log('  WARN: First optimal fetch returned empty'); break; }
        for (var oi = 0; oi < ob.length; oi++) {
          var ok = ob[oi].trade_date + '|' + ob[oi].hour;
          if (!bestTP[ok]) bestTP[ok] = { tp: ob[oi].tp_pct, np: ob[oi].net_profit };
          allTP[ok + '|' + parseFloat(ob[oi].tp_pct).toFixed(2)] = ob[oi].net_profit;
          optCount++;
        }
        if (ob.length < 1000) break;
        oOff += 1000;
        if (oOff % 10000 === 0) console.log('  Optimal: ' + optCount + ' rows loaded...');
        if (oOff % 50000 === 0) await reportProgress({ mode: 'autotune', ticker: ticker, status: 'running', progress_pct: 0, message: 'Loading optimal TP%: ' + optCount + ' rows...' });
      } catch (loadErr) {
        console.log('  ERROR loading optimal at offset ' + oOff + ': ' + loadErr.message);
        break;
      }
    }
    if (optCount === 0) { console.log('  No optimal TP% for ' + ticker); continue; }
    console.log('  Optimal: ' + optCount + ' rows -> ' + Object.keys(bestTP).length + ' hours');

    // Join features with best TP% + derive prev_hour
    var joined = []; var dates = {};
    for (var i = 0; i < features.length; i++) {
      var fk = features[i].trade_date + '|' + features[i].hour;
      if (bestTP[fk]) {
        var row = Object.assign({}, features[i]);
        row.best_tp_pct = bestTP[fk].tp; row.best_net_profit = bestTP[fk].np;
        if (joined.length > 0 && joined[joined.length - 1].trade_date === row.trade_date) {
          var ph = joined[joined.length - 1];
          row.prev_hour_atr_pct = parseFloat(ph.hour_atr_pct) || null;
          row.prev_hour_volume = parseFloat(ph.hour_volume) || null;
          row.prev_hour_trades = parseFloat(ph.hour_trades) || null;
          row.prev_hour_realized_vol = parseFloat(ph.hour_realized_vol) || null;
          row.prev_hour_reversal_rate = parseFloat(ph.hour_reversal_rate) || null;
          row.prev_hour_trade_intensity = parseFloat(ph.hour_trade_intensity) || null;
          row.prev_hour_avg_trade_size = parseFloat(ph.hour_avg_trade_size) || null;
          row.prev_hour_oscillation_score = parseFloat(ph.hour_oscillation_score) || null;
          row.prev_hour_ece = parseFloat(ph.hour_ece_pct) || null;
          row.prev_hour_best_tp = ph.best_tp_pct;
          row.prev_hour_trend_r2 = parseFloat(ph.hour_trend_r2) || null;
          row.prev_hour_return_entropy = parseFloat(ph.hour_return_entropy) || null;
          row.prev_hour_order_flow_imbalance = parseFloat(ph.hour_order_flow_imbalance) || null;
          row.prev_hour_vwap_deviation = parseFloat(ph.hour_vwap_deviation) || null;
          row.prev_hour_hurst = parseFloat(ph.hour_hurst_exponent) || null;
          row.prev_hour_autocorr = parseFloat(ph.hour_return_autocorr) || null;
          row.prev_hour_avg_run_length = parseFloat(ph.hour_avg_run_length) || null;
        }
        row.is_rth = (parseInt(row.hour) >= 9 && parseInt(row.hour) < 16) ? 1 : 0;
        row.hour_vol_pct_of_day = (parseFloat(row.hour_volume) || 0) / (parseFloat(row.day_volume) || 1) * 100;
        joined.push(row); dates[row.trade_date] = true;
      }
    }
    var dayList = Object.keys(dates).sort();
    console.log('  Joined: ' + joined.length + ' points across ' + dayList.length + ' days');
    if (joined.length < 20) { console.log('  Too few data points, skipping'); continue; }

    // Delete old leaderboard for this ticker+date
    await fetch(SB_URL + '/rest/v1/prediction_leaderboard?ticker=eq.' + ticker + '&run_date=eq.' + runDate, { method: 'DELETE', headers: sbHeaders() });
    await sleep(200);

    var comboNum = 0;
    var leaderboardRows = [];

    for (var mi = 0; mi < modelDefs.length; mi++) {
      for (var ni = 0; ni < topNs.length; ni++) {
        for (var pi = 0; pi < trainPcts.length; pi++) {
          comboNum++;
          var model = modelDefs[mi];
          var topN = topNs[ni];
          var trainPct = trainPcts[pi];
          var pct = Math.round(comboNum / totalCombos * 100);

          // Train/test split
          var trainDays = Math.max(3, Math.floor(dayList.length * trainPct / 100));
          var trainDateSet = {}; for (var di = 0; di < trainDays; di++) trainDateSet[dayList[di]] = true;
          var train = []; var test = [];
          for (var ji = 0; ji < joined.length; ji++) {
            if (trainDateSet[joined[ji].trade_date]) train.push(joined[ji]); else test.push(joined[ji]);
          }
          if (train.length < 5 || test.length < 1) continue;

          // Feature selection
          var featureCorrs = [];
          for (var fci = 0; fci < leadableKeys.length; fci++) {
            var fKey = leadableKeys[fci]; var xv = []; var yp = [];
            for (var ti = 0; ti < train.length; ti++) { var v = parseFloat(train[ti][fKey]); if (!isNaN(v)) { xv.push(v); yp.push(train[ti].best_net_profit); } }
            if (xv.length >= 5) featureCorrs.push({ key: fKey, rProfit: pearson(xv, yp) });
          }
          featureCorrs.sort(function(a, b) { return Math.abs(b.rProfit) - Math.abs(a.rProfit); });
          var selFeat = featureCorrs.slice(0, topN);
          if (selFeat.length === 0) continue;

          // Run model
          var modelPreds = model.fn(train, test, selFeat);

          // Flat benchmark
          var flatScores = {};
          for (var tpInt = 1; tpInt <= 100; tpInt++) {
            var tpVal = (tpInt / 100).toFixed(2); var totalNp = 0;
            for (var ti2 = 0; ti2 < test.length; ti2++) { var lk = test[ti2].trade_date + '|' + test[ti2].hour + '|' + tpVal; if (allTP[lk] !== undefined) totalNp += allTP[lk]; }
            flatScores[tpVal] = totalNp;
          }
          var flatTp = 0.01; var flatBest = -Infinity;
          for (var tp in flatScores) { if (flatScores[tp] > flatBest) { flatBest = flatScores[tp]; flatTp = parseFloat(tp); } }

          // Evaluate
          var predProfit = 0; var flatProfit = 0; var actualProfit = 0; var wins = 0;
          for (var ti3 = 0; ti3 < test.length; ti3++) {
            var pt = test[ti3]; var predTp = modelPreds[ti3];
            var dk = pt.trade_date + '|' + pt.hour;
            var predNp = 0; var flatNp = 0;
            if (predTp !== null) {
              var predKey = dk + '|' + predTp.toFixed(2);
              if (allTP[predKey] !== undefined) predNp = allTP[predKey];
              else { var bDist = Infinity; for (var tpS = 1; tpS <= 100; tpS++) { var tpR = (tpS / 100).toFixed(2); var lk2 = dk + '|' + tpR; if (allTP[lk2] !== undefined && Math.abs(parseFloat(tpR) - predTp) < bDist) { bDist = Math.abs(parseFloat(tpR) - predTp); predNp = allTP[lk2]; } } }
            }
            var flatLk = dk + '|' + flatTp.toFixed(2);
            if (allTP[flatLk] !== undefined) flatNp = allTP[flatLk];
            if (predNp > flatNp) wins++;
            predProfit += predNp; flatProfit += flatNp; actualProfit += pt.best_net_profit;
          }

          var edge = predProfit - flatProfit;
          var edgePct = flatProfit !== 0 ? (edge / Math.abs(flatProfit)) * 100 : 0;
          var winRate = test.length > 0 ? (wins / test.length * 100) : 0;
          var captureRate = actualProfit !== 0 ? (predProfit / actualProfit * 100) : 0;
          var testDays = dayList.length - trainDays;

          leaderboardRows.push({
            ticker: ticker, model: model.id, top_n: topN, train_pct: trainPct,
            edge_dollars: Math.round(edge * 100) / 100, edge_pct: Math.round(edgePct * 10) / 10,
            win_rate: Math.round(winRate * 10) / 10, capture_rate: Math.round(captureRate * 10) / 10,
            predicted_profit: Math.round(predProfit * 100) / 100, flat_profit: Math.round(flatProfit * 100) / 100,
            actual_profit: Math.round(actualProfit * 100) / 100, flat_tp: flatTp,
            test_days: testDays, test_points: test.length, train_points: train.length,
            wins: wins, run_date: runDate
          });

          if (comboNum % 4 === 0 || comboNum === totalCombos) {
            await reportProgress({ mode: 'autotune', ticker: ticker, status: 'running', progress_pct: pct, message: model.name + ' | N=' + topN + ' | Train ' + trainPct + '% | ' + comboNum + '/' + totalCombos });
          }
        }
      }
    }

    // Save leaderboard
    console.log('  Saving ' + leaderboardRows.length + ' leaderboard rows...');
    await sbDeleteInsert('prediction_leaderboard', 'ticker=eq.' + ticker + '&run_date=eq.' + runDate, leaderboardRows, 'leaderboard');

    // Log top 5
    leaderboardRows.sort(function(a, b) { return b.edge_dollars - a.edge_dollars; });
    console.log('\n  TOP 5 BY EDGE $:');
    for (var ri = 0; ri < Math.min(5, leaderboardRows.length); ri++) {
      var r = leaderboardRows[ri];
      console.log('  ' + (ri + 1) + '. ' + r.model + ' N=' + r.top_n + ' T=' + r.train_pct + '% | Edge: $' + r.edge_dollars + ' (' + r.edge_pct + '%) | Win: ' + r.win_rate + '% | Capture: ' + r.capture_rate + '%');
    }
  }

  await reportProgress({ mode: 'autotune', ticker: tickers.join(','), status: 'complete', progress_pct: 100, message: 'Auto-tune complete: ' + totalCombos + ' combinations tested' });
}

// ── SCREENER: Stock Oscillation Scanner ──────────────────

// ============================================================================
// Stage A: Regime Classification helpers (used in runScreener)
// ============================================================================
function _yzAnnVol(bars) {
  // Yang-Zhang annualized vol (% units) on the given bar array
  var n = bars.length;
  if (n < 5) return null;
  var logOC = [], logCO = [], logHL = [];
  for (var i = 0; i < n; i++) {
    if (bars[i].o <= 0 || bars[i].c <= 0 || bars[i].h <= 0 || bars[i].l <= 0) return null;
    logOC.push(Math.log(bars[i].c / bars[i].o));
    if (i > 0 && bars[i - 1].c > 0) logCO.push(Math.log(bars[i].o / bars[i - 1].c));
    logHL.push(Math.log(bars[i].h / bars[i].l));
  }
  if (logCO.length < 1) return null;
  var meanOC = 0; for (var i = 0; i < logOC.length; i++) meanOC += logOC[i]; meanOC /= logOC.length;
  var varOC = 0; for (var i = 0; i < logOC.length; i++) varOC += (logOC[i] - meanOC) * (logOC[i] - meanOC); varOC /= Math.max(1, logOC.length - 1);
  var meanCO = 0; for (var i = 0; i < logCO.length; i++) meanCO += logCO[i]; meanCO /= logCO.length;
  var varCO = 0; for (var i = 0; i < logCO.length; i++) varCO += (logCO[i] - meanCO) * (logCO[i] - meanCO); varCO /= Math.max(1, logCO.length - 1);
  var k = 0.34 / (1.34 + (n + 1) / Math.max(1, n - 1));
  var varRS = 0;
  for (var i = 0; i < n; i++) {
    var u = Math.log(bars[i].h / bars[i].o);
    var d2 = Math.log(bars[i].l / bars[i].o);
    var c2 = Math.log(bars[i].c / bars[i].o);
    varRS += u * (u - c2) + d2 * (d2 - c2);
  }
  varRS /= n;
  var yzVar = varCO + k * varOC + (1 - k) * varRS;
  return Math.sqrt(Math.max(0, yzVar) * 252) * 100;
}

function _rollingYzWindow(bars, windowSize) {
  // Return array of rolling YZ vol values, one per day starting from windowSize-th bar
  var out = [];
  for (var i = windowSize; i <= bars.length; i++) {
    var seg = bars.slice(i - windowSize, i);
    var v = _yzAnnVol(seg);
    if (v != null) out.push(v);
  }
  return out;
}

function _percentileRank(arr, value) {
  if (!arr.length) return null;
  var below = 0, equal = 0;
  for (var i = 0; i < arr.length; i++) {
    if (arr[i] < value) below++;
    else if (arr[i] === value) equal++;
  }
  return (below + 0.5 * equal) / arr.length;
}

function _hurstRS(returns) {
  // Hurst exponent via Detrended Fluctuation Analysis (DFA) on a returns array.
  // Replaced rescaled-range (R/S) in v391: on short (~60) daily series R/S is
  // heavily biased upward (a true random walk reads ~0.57, a true mean-reverter
  // at H=0.4 reads ~0.51), which mislabels grid candidates as trend-risk. DFA is
  // near-unbiased on short series (bias < 0.03 across H=0.3..0.7 in Monte Carlo)
  // and robust to drift. Returns the scaling exponent alpha on the SAME 0.5 axis
  // (alpha < 0.5 mean-revert, ~0.5 random, > 0.5 trend), so the field meaning,
  // regime thresholds (<0.45 / >0.55) and all downstream consumers are unchanged.
  if (returns.length < 20) return null;
  var n = returns.length;
  var mean = 0; for (var i = 0; i < n; i++) mean += returns[i]; mean /= n;
  // Integrate the mean-removed series into a cumulative profile.
  var Y = new Array(n); var cum = 0; for (var i = 0; i < n; i++) { cum += returns[i] - mean; Y[i] = cum; }
  var winSizes = [8, 10, 12, 16, 20, 28, 40];
  var logN = [], logF = [];
  for (var wi = 0; wi < winSizes.length; wi++) {
    var ws = winSizes[wi];
    if (ws > Math.floor(n / 2)) continue; // need at least 2 boxes for a stable fit
    var Fsum = 0, Fcount = 0;
    // Non-overlapping boxes scanned from both ends so all data is used even when
    // n is not a multiple of the box size.
    var starts = [];
    for (var s = 0; s + ws <= n; s += ws) starts.push(s);
    for (var s2 = n - ws; s2 >= 0; s2 -= ws) starts.push(s2);
    for (var si = 0; si < starts.length; si++) {
      var st = starts[si];
      // Least-squares linear detrend within the box, then RMS of residuals.
      var sx = 0, sy = 0, sxy = 0, sx2 = 0;
      for (var k = 0; k < ws; k++) { var x = k, y = Y[st + k]; sx += x; sy += y; sxy += x * y; sx2 += x * x; }
      var den = ws * sx2 - sx * sx; if (Math.abs(den) < 1e-12) continue;
      var b = (ws * sxy - sx * sy) / den; var a = (sy - b * sx) / ws;
      var ss = 0; for (var k = 0; k < ws; k++) { var fit = a + b * k; var d = Y[st + k] - fit; ss += d * d; }
      Fsum += ss / ws; Fcount++;
    }
    if (Fcount > 0) { var F = Math.sqrt(Fsum / Fcount); if (F > 0) { logN.push(Math.log(ws)); logF.push(Math.log(F)); } }
  }
  if (logN.length < 2) return null;
  // Slope of log(F) vs log(box size) is the DFA scaling exponent (Hurst-equivalent).
  var sX = 0, sY = 0, sXY = 0, sX2 = 0, nP = logN.length;
  for (var j = 0; j < nP; j++) { sX += logN[j]; sY += logF[j]; sXY += logN[j] * logF[j]; sX2 += logN[j] * logN[j]; }
  var denom = nP * sX2 - sX * sX;
  if (Math.abs(denom) < 1e-12) return null;
  var alpha = (nP * sXY - sX * sY) / denom;
  return Math.max(0, Math.min(1, alpha));
}

function _autocorr1(returns) {
  if (returns.length < 5) return null;
  var n = returns.length;
  var mean = 0; for (var i = 0; i < n; i++) mean += returns[i]; mean /= n;
  var num = 0, den = 0;
  for (var i = 0; i < n; i++) {
    den += (returns[i] - mean) * (returns[i] - mean);
    if (i > 0) num += (returns[i] - mean) * (returns[i - 1] - mean);
  }
  if (den === 0) return null;
  return num / den;
}

function _adx(bars, period) {
  // Wilder's ADX. Returns the ADX value computed on the last `period` bars after warmup.
  var n = bars.length;
  if (n < period * 2 + 1) return null;
  var tr = [], plusDM = [], minusDM = [];
  for (var i = 1; i < n; i++) {
    var high = bars[i].h, low = bars[i].l, prevClose = bars[i - 1].c, prevHigh = bars[i - 1].h, prevLow = bars[i - 1].l;
    var t1 = high - low;
    var t2 = Math.abs(high - prevClose);
    var t3 = Math.abs(low - prevClose);
    tr.push(Math.max(t1, t2, t3));
    var upMove = high - prevHigh;
    var downMove = prevLow - low;
    plusDM.push(upMove > downMove && upMove > 0 ? upMove : 0);
    minusDM.push(downMove > upMove && downMove > 0 ? downMove : 0);
  }
  // Wilder smoothing
  function wilderSmooth(arr, p) {
    if (arr.length < p) return [];
    var out = [];
    var sum = 0;
    for (var i = 0; i < p; i++) sum += arr[i];
    out.push(sum);
    for (var i = p; i < arr.length; i++) {
      sum = sum - sum / p + arr[i];
      out.push(sum);
    }
    return out;
  }
  var atr = wilderSmooth(tr, period);
  var pDM = wilderSmooth(plusDM, period);
  var mDM = wilderSmooth(minusDM, period);
  if (!atr.length) return null;
  var dx = [];
  for (var i = 0; i < atr.length; i++) {
    if (atr[i] === 0) { dx.push(0); continue; }
    var pDI = 100 * pDM[i] / atr[i];
    var mDI = 100 * mDM[i] / atr[i];
    var sum = pDI + mDI;
    dx.push(sum === 0 ? 0 : 100 * Math.abs(pDI - mDI) / sum);
  }
  if (dx.length < period) return null;
  var adxStart = 0;
  for (var i = 0; i < period; i++) adxStart += dx[i];
  adxStart /= period;
  var adxVal = adxStart;
  for (var i = period; i < dx.length; i++) {
    adxVal = (adxVal * (period - 1) + dx[i]) / period;
  }
  return adxVal;
}

function _atr14(bars, period) {
  // Wilder ATR. Returns latest ATR value (in price units) after warmup.
  var n = bars.length;
  if (n < period + 2) return null;
  var tr = [];
  for (var i = 1; i < n; i++) {
    var high = bars[i].h, low = bars[i].l, prevClose = bars[i - 1].c;
    var t1 = high - low;
    var t2 = Math.abs(high - prevClose);
    var t3 = Math.abs(low - prevClose);
    tr.push(Math.max(t1, t2, t3));
  }
  if (tr.length < period) return null;
  // Initial ATR = simple avg of first `period` TR values
  var atrVal = 0;
  for (var i = 0; i < period; i++) atrVal += tr[i];
  atrVal /= period;
  // Wilder smoothing for remaining
  for (var i = period; i < tr.length; i++) {
    atrVal = (atrVal * (period - 1) + tr[i]) / period;
  }
  return atrVal;
}

function _netReturn(bars, lookback) {
  // Net return over the last `lookback` bars (current close vs lookback-ago close)
  var n = bars.length;
  if (n < lookback + 1) return null;
  var startClose = bars[n - 1 - lookback].c;
  var endClose = bars[n - 1].c;
  if (startClose <= 0) return null;
  return ((endClose / startClose) - 1) * 100;
}

function _trendR2(bars, lookback) {
  // Linear regression of close ~ time index, return R^2 (0..1)
  var n = bars.length;
  if (n < lookback + 1) return null;
  var seg = bars.slice(n - lookback);
  var k = seg.length;
  var sx = 0, sy = 0, sxy = 0, sx2 = 0, sy2 = 0;
  for (var i = 0; i < k; i++) {
    var x = i, y = seg[i].c;
    sx += x; sy += y; sxy += x * y; sx2 += x * x; sy2 += y * y;
  }
  var denom = (k * sx2 - sx * sx) * (k * sy2 - sy * sy);
  if (denom <= 0) return null;
  var num = k * sxy - sx * sy;
  var r = num / Math.sqrt(denom);
  return r * r;
}

function _classifyDirection(retPct, atr14Pct, lookback) {
  // ATR-relative deadband: sideways if |return| < 0.5 * ATR% * sqrt(lookback/14)
  if (retPct == null) return null;
  var deadband = 2.0; // fallback flat threshold (%)
  if (atr14Pct != null && atr14Pct > 0) {
    deadband = 0.5 * atr14Pct * Math.sqrt(lookback / 14);
  }
  if (retPct > deadband) return 'Up';
  if (retPct < -deadband) return 'Down';
  return 'Sideways';
}

function _meanN(bars, n, key) {
  // Mean of the last `n` bars' `key`. Used for the recent-volume windows, where MEAN is correct
  // and median is not: the whole point is to catch a spike, and a median would discard it.
  // (The 20-day BASELINE uses median for the opposite reason -- see _median20.)
  if (!bars || bars.length < n) return null;
  var t = 0;
  for (var i = bars.length - n; i < bars.length; i++) {
    var x = bars[i][key];
    if (typeof x !== 'number' || !isFinite(x)) return null;
    t += x;
  }
  return t / n;
}

function _median20(bars, key) {
  // Median of the last 20 bars' `key`. MEDIAN not mean: a single earnings or index-rebalance day
  // can be 10x normal volume and would drag a mean badly. Same reasoning as the Stage 9 dollar-bar
  // threshold calibration. Needs 20 bars; even count -> mean of the two middle values.
  if (!bars || bars.length < 20) return null;
  var v = [];
  for (var i = bars.length - 20; i < bars.length; i++) {
    var x = bars[i][key];
    if (typeof x !== 'number' || !isFinite(x)) return null;
    v.push(x);
  }
  v.sort(function (a, b) { return a - b; });
  return (v[9] + v[10]) / 2;
}

function _c2hAvg(bars, n) {
  // Mean close-to-next-day-high over the last `n` transitions, in percent AND dollars.
  // n = 1 is simply the most recent transition, not an average.
  // Needs n+1 bars (each transition reads the PRIOR bar's close).
  // GUARD: any single |transition| > 100% voids the whole metric (returns null) rather than
  // poisoning the mean — a delisted name with a 4030% final session produced a 405% "average"
  // before this existed. Both legs are voided together so a % never shows without its $.
  // pct and dollar are summed INDEPENDENTLY: each transition divides by a different prior
  // close, so mean(pct) != mean(dollar)/lastClose*100. Never derive one from the other.
  if (!bars || bars.length < n + 1) return null;
  var pSum = 0, dSum = 0;
  for (var i = bars.length - n; i < bars.length; i++) {
    var prev = bars[i - 1].c;
    if (!prev || prev <= 0) return null;
    var d = bars[i].h - prev;
    var p = d / prev * 100;
    if (!isFinite(p) || Math.abs(p) > 100) return null;
    pSum += p; dSum += d;
  }
  return { pct: pSum / n, dollar: dSum / n };
}

function _classifyRegime(allBars, refMs) {
  // v626: refMs = the scan's reference time (ms). When supplied, a ticker whose most recent bar
  // predates it by more than STALE_DAYS is treated as a STALE LISTING and both the ATR ladder and
  // the C->H ladder are nulled. Without this a delisted name (e.g. one that stopped trading in
  // June) would emit a June-window value stamped with a July scan_date -- the same number meaning
  // two different things depending on which scan you read. 6 days covers a long weekend plus a
  // market holiday while still catching genuinely dead listings, which are weeks or months stale.
  // Scoped deliberately to the two DATE-WINDOWED ladders; hurst/adx/returns are left alone.
  // Compute the full regime classification block from a daily bar array.
  // Returns an object with all 11 regime fields. Bars assumed sorted oldest-first.
  var n = allBars.length;
  if (n < 25) {
    return {
      yz_vol_252d: null, yz_vol_63d: null, yz_pct_252d: null, yz_pct_63d: null,
      hurst_60d: null, autocorr_60d: null, adx_14d: null,
      atr_14d_dollar: null, atr_14d_pct: null,
      atr_7d_dollar: null, atr_7d_pct: null,
      atr_3d_dollar: null, atr_3d_pct: null,
      atr_1d_dollar: null, atr_1d_pct: null,
      c2h_10d_pct: null, c2h_10d_dollar: null,
      vol_med_20d: null, trades_med_20d: null,
      vol_mean_5d: null, vol_mean_3d: null, vol_mean_1d: null,
      trades_mean_5d: null, trades_mean_3d: null, trades_mean_1d: null,
      c2h_5d_pct: null, c2h_5d_dollar: null,
      c2h_3d_pct: null, c2h_3d_dollar: null,
      c2h_1d_pct: null, c2h_1d_dollar: null,
      return_10d_pct: null, return_60d_pct: null,
      direction_10d: null, direction_60d: null,
      trend_r2_60d: null, trend_pattern: null,
      regime_vol: null, regime_trend: null, regime_label: null,
      regime_confidence: null, regime_source: 'insufficient'
    };
  }

  // 252d and 63d windows (truncate if not enough history)
  var w252 = Math.min(252, n);
  var w63 = Math.min(63, n);
  var bars252 = allBars.slice(-w252);
  var bars63 = allBars.slice(-w63);

  var yz252 = _yzAnnVol(bars252);
  var yz63 = _yzAnnVol(bars63);

  // For percentile: build rolling history of 21-day YZ vol values,
  // then compute today's 21-day YZ percentile vs trailing windows.
  var WIN = 21; // 1-month rolling window for the per-day vol baseline
  var todayVol = null;
  if (n >= WIN) todayVol = _yzAnnVol(allBars.slice(-WIN));
  var rolling = _rollingYzWindow(allBars, WIN); // includes today as last value
  var pct252 = null, pct63 = null;
  if (rolling.length >= 30 && todayVol != null) {
    // exclude today from baseline (compare against last N excluding today)
    var hist252 = rolling.slice(0, rolling.length - 1).slice(-(252 - WIN));
    var hist63 = rolling.slice(0, rolling.length - 1).slice(-(63 - WIN));
    if (hist252.length >= 30) pct252 = _percentileRank(hist252, todayVol);
    if (hist63.length >= 15) pct63 = _percentileRank(hist63, todayVol);
  }

  var source = pct252 != null ? '252d' : (pct63 != null ? '63d_short_history' : 'insufficient');

  // Trend ensemble (last 60 daily returns)
  var w60 = Math.min(60, n);
  var bars60 = allBars.slice(-w60);
  var rets60 = [];
  for (var i = 1; i < bars60.length; i++) {
    if (bars60[i - 1].c > 0) rets60.push(Math.log(bars60[i].c / bars60[i - 1].c));
  }
  var hurst60 = _hurstRS(rets60);
  var ac60 = _autocorr1(rets60);
  // ADX 14-day on last ~30 bars (need 2*period+1 = 29 minimum)
  var adxBars = allBars.slice(-Math.min(40, n));
  var adx14 = _adx(adxBars, 14);
  // ATR 14d (Wilder) on the same recent bars
  var atr14d = _atr14(adxBars, 14);
  // Short-window ATR ladder (v620). Same Wilder function, same 40-bar window, so all four
  // rungs are computed identically and are directly comparable. NOTE: Wilder(N) carries an
  // effective memory of ~2N-1 bars, so this is a 27/13/5/1-day memory ladder, not 14/7/3/1.
  // That understates fresh vol spikes vs a simple trailing mean (measured: SMCI 3d reads 8.9%
  // Wilder vs 12.5% simple) — this is a deliberate, accepted choice to keep the ladder
  // methodologically consistent with the pre-existing 14d column. Do not "fix" one rung alone.
  // At period 1 Wilder degenerates to exactly the last true range, which is what we want for
  // "previous trading day".
  var atr7d = _atr14(adxBars, 7);
  var atr3d = _atr14(adxBars, 3);
  var atr1d = _atr14(adxBars, 1);
  var lastClose = allBars[allBars.length - 1].c;
  var atr14dPct = (atr14d != null && lastClose > 0) ? (atr14d / lastClose) * 100 : null;
  var atr7dPct = (atr7d != null && lastClose > 0) ? (atr7d / lastClose) * 100 : null;
  var atr3dPct = (atr3d != null && lastClose > 0) ? (atr3d / lastClose) * 100 : null;
  var atr1dPct = (atr1d != null && lastClose > 0) ? (atr1d / lastClose) * 100 : null;
  // v623: 10-day average close-to-next-day-high. Mean of (day high - PRIOR close)/prior close %
  // over the last 10 transitions, so it needs 11 bars. Reads as: buy at the close, how much
  // upside to the next session's peak.
  // GUARD: a single pathological transition destroys a 10-day MEAN (a delisted name with a 4030%
  // final day produced a 405% "average" during the v623 backfill). Any |transition| > 100% voids
  // the metric rather than poisoning it. ATR is far less sensitive to this, which is why the
  // ladder has no equivalent guard.
  // v625: close-to-next-day-high ladder. See _c2hAvg for the guards.
  var c2hL10 = _c2hAvg(allBars, 10), c2hL5 = _c2hAvg(allBars, 5),
      c2hL3 = _c2hAvg(allBars, 3),  c2hL1 = _c2hAvg(allBars, 1);
  // NOTE: this flag is applied at the RETURN below, never by mutating atr14d/c2hL* here --
  // the *Pct vars are already derived above, so mutating would null the dollar leg and leave
  // the percent leg populated, and would also change dir10/dir60 which read atr14dPct.
  var trdMean5 = _meanN(allBars, 5, 'n');
  var trdMean3 = _meanN(allBars, 3, 'n');
  var trdMean1 = _meanN(allBars, 1, 'n');
  var volMean5 = _meanN(allBars, 5, 'v');
  var volMean3 = _meanN(allBars, 3, 'v');
  var volMean1 = _meanN(allBars, 1, 'v');
  var volMed20 = _median20(allBars, 'v');
  var trdMed20 = _median20(allBars, 'n');
  var STALE_DAYS = 6;
  // v627 CRITICAL FIX: production bars are {o,h,l,c,v,n,date} -- there is NO `t` field. v626 read
  // .t, got undefined, and the guard was silently inert in production while passing a node test
  // that fed a synthesised `t`. Accept both shapes; verify against the REAL bar object.
  var _lb = allBars[allBars.length - 1];
  var lastBarMs = !_lb ? null
    : (typeof _lb.t === 'number' ? _lb.t
      : (_lb.date ? Date.parse(String(_lb.date).slice(0, 10) + 'T00:00:00Z') : null));
  var staleListing = (refMs != null && lastBarMs != null &&
                      (refMs - lastBarMs) > STALE_DAYS * 86400000);
  var c2h10 = c2hL10 ? c2hL10.pct : null, c2h10Dol = c2hL10 ? c2hL10.dollar : null;

  // Trend direction: net return over 10d + 60d windows, ATR-relative deadband
  var ret10 = _netReturn(allBars, 10);
  var ret60 = _netReturn(allBars, 60);
  var dir10 = _classifyDirection(ret10, atr14dPct, 10);
  var dir60 = _classifyDirection(ret60, atr14dPct, 60);
  var r2_60 = _trendR2(allBars, 60);

  // Combined trend pattern (4-char string for compact display + sorting)
  var dirToken = function (d) { return d === 'Up' ? 'U' : (d === 'Down' ? 'D' : (d === 'Sideways' ? 'S' : '?')); };
  var trendPattern = (dir10 && dir60) ? (dirToken(dir10) + dirToken(dir60)) : null;

  // Vol regime classification
  var regimeVol = null;
  var pctForVol = pct252 != null ? pct252 : pct63;
  if (pctForVol != null) {
    if (pctForVol < 0.333) regimeVol = 'Low';
    else if (pctForVol < 0.667) regimeVol = 'Normal';
    else regimeVol = 'High';
  }

  // Trend ensemble vote
  var votes = [];
  if (hurst60 != null) {
    if (hurst60 < 0.45) votes.push('MeanRevert');
    else if (hurst60 > 0.55) votes.push('Trend');
    else votes.push('Random');
  }
  if (ac60 != null) {
    if (ac60 < -0.05) votes.push('MeanRevert');
    else if (ac60 > 0.05) votes.push('Trend');
    else votes.push('Random');
  }
  if (adx14 != null) {
    if (adx14 > 25) votes.push('Trend');
    else if (adx14 < 20) votes.push('Random'); // ADX low = no trend; doesn't distinguish MR from random
    else votes.push('Random');
  }
  var regimeTrend = null, regimeConf = null;
  if (votes.length > 0) {
    var counts = { MeanRevert: 0, Random: 0, Trend: 0 };
    for (var i = 0; i < votes.length; i++) counts[votes[i]]++;
    var topKey = null, topCount = 0;
    for (var k in counts) {
      if (counts[k] > topCount) { topCount = counts[k]; topKey = k; }
    }
    if (topCount === votes.length) regimeConf = 'High';
    else if (topCount === votes.length - 1 || (votes.length === 3 && topCount === 2)) regimeConf = 'Med';
    else regimeConf = 'Low';
    if (regimeConf === 'Low' && votes.length >= 2) {
      regimeTrend = 'Mixed';
    } else {
      regimeTrend = topKey;
    }
  }

  var regimeLabel = (regimeVol && regimeTrend) ? (regimeVol + '_' + regimeTrend) : null;

  return {
    yz_vol_252d: yz252 != null ? Math.round(yz252 * 10) / 10 : null,
    yz_vol_63d: yz63 != null ? Math.round(yz63 * 10) / 10 : null,
    yz_pct_252d: pct252 != null ? Math.round(pct252 * 1000) / 1000 : null,
    yz_pct_63d: pct63 != null ? Math.round(pct63 * 1000) / 1000 : null,
    hurst_60d: hurst60 != null ? Math.round(hurst60 * 1000) / 1000 : null,
    autocorr_60d: ac60 != null ? Math.round(ac60 * 1000) / 1000 : null,
    adx_14d: adx14 != null ? Math.round(adx14 * 100) / 100 : null,
    atr_14d_dollar: (staleListing || atr14d == null) ? null : Math.round(atr14d * 1000) / 1000,
    atr_14d_pct: (staleListing || atr14dPct == null) ? null : Math.round(atr14dPct * 100) / 100,
    atr_7d_dollar: (staleListing || atr7d == null) ? null : Math.round(atr7d * 1000) / 1000,
    atr_7d_pct: (staleListing || atr7dPct == null) ? null : Math.round(atr7dPct * 100) / 100,
    atr_3d_dollar: (staleListing || atr3d == null) ? null : Math.round(atr3d * 1000) / 1000,
    atr_3d_pct: (staleListing || atr3dPct == null) ? null : Math.round(atr3dPct * 100) / 100,
    atr_1d_dollar: (staleListing || atr1d == null) ? null : Math.round(atr1d * 1000) / 1000,
    atr_1d_pct: (staleListing || atr1dPct == null) ? null : Math.round(atr1dPct * 100) / 100,
    vol_med_20d: (staleListing || volMed20 == null) ? null : Math.round(volMed20),
    vol_mean_5d: (staleListing || volMean5 == null) ? null : Math.round(volMean5),
    vol_mean_3d: (staleListing || volMean3 == null) ? null : Math.round(volMean3),
    vol_mean_1d: (staleListing || volMean1 == null) ? null : Math.round(volMean1),
    trades_mean_5d: (staleListing || trdMean5 == null) ? null : Math.round(trdMean5),
    trades_mean_3d: (staleListing || trdMean3 == null) ? null : Math.round(trdMean3),
    trades_mean_1d: (staleListing || trdMean1 == null) ? null : Math.round(trdMean1),
    trades_med_20d: (staleListing || trdMed20 == null) ? null : Math.round(trdMed20),
    c2h_10d_pct: (staleListing || c2h10 == null) ? null : Math.round(c2h10 * 100) / 100,
    c2h_10d_dollar: (staleListing || c2h10Dol == null) ? null : Math.round(c2h10Dol * 1000) / 1000,
    c2h_5d_pct: (staleListing || !c2hL5) ? null : Math.round(c2hL5.pct * 100) / 100,
    c2h_5d_dollar: (staleListing || !c2hL5) ? null : Math.round(c2hL5.dollar * 1000) / 1000,
    c2h_3d_pct: (staleListing || !c2hL3) ? null : Math.round(c2hL3.pct * 100) / 100,
    c2h_3d_dollar: (staleListing || !c2hL3) ? null : Math.round(c2hL3.dollar * 1000) / 1000,
    c2h_1d_pct: (staleListing || !c2hL1) ? null : Math.round(c2hL1.pct * 100) / 100,
    c2h_1d_dollar: (staleListing || !c2hL1) ? null : Math.round(c2hL1.dollar * 1000) / 1000,
    return_10d_pct: ret10 != null ? Math.round(ret10 * 100) / 100 : null,
    return_60d_pct: ret60 != null ? Math.round(ret60 * 100) / 100 : null,
    direction_10d: dir10,
    direction_60d: dir60,
    trend_r2_60d: r2_60 != null ? Math.round(r2_60 * 1000) / 1000 : null,
    trend_pattern: trendPattern,
    regime_vol: regimeVol,
    regime_trend: regimeTrend,
    regime_label: regimeLabel,
    regime_confidence: regimeConf,
    regime_source: source
  };
}

async function runScreener() {
  // Use ET date to avoid UTC midnight rollover (11PM ET = next day UTC)
  var scanDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());

  // Concurrent-run guard: abort if another screener is already running
  try {
    var lockR = await fetch(SB_URL + "/rest/v1/pipeline_status?mode=eq.screener&status=eq.running&select=ticker,started_at,message&order=started_at.desc&limit=5", { headers: sbHeaders() });
    if (lockR.ok) {
      var lockRows = await lockR.json();
      var nowMs = Date.now();
      for (var li = 0; li < lockRows.length; li++) {
        var startedMs = new Date(lockRows[li].started_at).getTime();
        var ageSec = (nowMs - startedMs) / 1000;
        if (ageSec < 3600) { // active within last hour
          var msg = "Another screener is already running (started " + Math.round(ageSec) + "s ago). Aborting to prevent race condition. Cancel the other run from Settings if needed.";
          console.log(msg);
          await reportProgress({ mode: "screener", ticker: "ALL", status: "error", progress_pct: 0, message: msg });
          return;
        }
      }
    }
  } catch (e) {
    console.log("Concurrent-run check failed (continuing): " + e.message);
  }

  await reportProgress({ mode: 'screener', ticker: 'ALL', status: 'running', progress_pct: 0, message: 'Starting oscillation screener...' });

  // Step 1: Get last 260 trading days (~1 year) of grouped daily bars
  var LOOKBACK = 260;
  var RECENT = 25; // short-term window for ATR, Hurst, etc.
  var days = [];
  var d = new Date(); d.setDate(d.getDate() - 1); // start yesterday
  while (days.length < LOOKBACK + 20) { // extra buffer for weekends/holidays
    var dow = d.getDay();
    if (dow !== 0 && dow !== 6) days.push(d.toISOString().slice(0, 10));
    d.setDate(d.getDate() - 1);
  }
  days = days.slice(0, LOOKBACK + 10);
  days.reverse(); // oldest first

  console.log('Fetching ' + days.length + ' days of grouped daily bars...');
  var tickerData = {}; // ticker -> [{o,h,l,c,v,date}]

  for (var di = 0; di < days.length; di++) {
    var date = days[di];
    var pct = Math.round((di / days.length) * 25);
    await reportProgress({ mode: 'screener', ticker: 'ALL', status: 'running', progress_pct: pct, message: 'Fetching daily bars: ' + date + ' (' + (di + 1) + '/' + days.length + ')' });
    try {
      var url = 'https://api.polygon.io/v2/aggs/grouped/locale/us/market/stocks/' + date + '?adjusted=true&apiKey=' + POLYGON_KEY;
      var dCtrl = new AbortController();
      var dTimer = setTimeout(function() { dCtrl.abort(); }, 30000);
      var r = await fetch(url, { signal: dCtrl.signal });
      clearTimeout(dTimer);
      if (!r.ok) { console.log('  Grouped daily ' + date + ': HTTP ' + r.status); continue; }
      var body = await r.json();
      if (!body.results) { console.log('  Grouped daily ' + date + ': no results (holiday?)'); continue; }
      for (var i = 0; i < body.results.length; i++) {
        var bar = body.results[i];
        var tk = bar.T;
        if (!tk || tk.indexOf('.') >= 0 || tk.indexOf('/') >= 0 || tk.length > 5) continue; // skip warrants, classes, etc
        if (!tickerData[tk]) tickerData[tk] = [];
        tickerData[tk].push({ o: bar.o, h: bar.h, l: bar.l, c: bar.c, v: bar.v || 0, n: bar.n || 0, date: date });
      }
    } catch (e) { console.log('  Grouped daily ' + date + ' error: ' + e.message); }
    await sleep(250); // rate limit
  }

  var allTickers = Object.keys(tickerData);
  console.log('Tickers with data: ' + allTickers.length);

  // Step 1b: Fetch market cap data from Polygon reference tickers
  console.log('Fetching market cap data...');
  await reportProgress({ mode: 'screener', ticker: 'ALL', status: 'running', progress_pct: 32, message: 'Fetching market cap data...' });
  var mcapMap = {};
  var typeMap = {};
  var mcUrl = 'https://api.polygon.io/v3/reference/tickers?market=stocks&active=true&limit=1000&apiKey=' + POLYGON_KEY;
  var mcPages = 0;
  while (mcUrl && mcPages < 50) {
    try {
      var mcCtrl2 = new AbortController();
      var mcTimer2 = setTimeout(function() { mcCtrl2.abort(); }, 30000);
      var mcR = await fetch(mcUrl, { signal: mcCtrl2.signal });
      clearTimeout(mcTimer2);
      if (!mcR.ok) break;
      var mcD = await mcR.json();
      if (mcD.results) for (var mi = 0; mi < mcD.results.length; mi++) {
        var mTk = mcD.results[mi];
        if (mTk.ticker && mTk.market_cap) mcapMap[mTk.ticker] = mTk.market_cap;
        if (mTk.ticker && mTk.type) typeMap[mTk.ticker] = mTk.type;
      }
      mcUrl = mcD.next_url ? mcD.next_url + '&apiKey=' + POLYGON_KEY : null;
      mcPages++;
      if (mcPages % 10 === 0) await sleep(250);
    } catch (e) { console.log('  Market cap fetch error: ' + e.message); break; }
  }
  console.log('Market cap data for ' + Object.keys(mcapMap).length + ' tickers (' + mcPages + ' pages)');

  // Step 2: Filter to liquid stocks (ADV > $10M, price > $3, >= 15 days data)
  var MIN_ADV = 10000000;
  var MIN_PRICE = 3;
  var MIN_DAYS = 15;
  var candidates = [];

  for (var ti = 0; ti < allTickers.length; ti++) {
    var tk = allTickers[ti];
    var bars = tickerData[tk];
    if (bars.length < MIN_DAYS) continue;
    var lastPrice = bars[bars.length - 1].c;
    if (lastPrice < MIN_PRICE) continue;
    var totalDolVol = 0;
    for (var bi = 0; bi < bars.length; bi++) totalDolVol += bars[bi].v * ((bars[bi].h + bars[bi].l) / 2);
    var adv = totalDolVol / bars.length;
    if (adv < MIN_ADV) continue;
    candidates.push({ ticker: tk, bars: bars, price: lastPrice, adv: adv, market_cap: mcapMap[tk] || null, ticker_type: typeMap[tk] || null });
  }
  console.log('Candidates after filter: ' + candidates.length);
  
  // Limit to top ~2500 by ADV (S&P 500 + Russell 2000 equivalent)
  if (candidates.length > 2500) {
    candidates.sort(function(a, b) { return b.adv - a.adv; });
    candidates = candidates.slice(0, 2500);
    console.log('Trimmed to top 2500 by ADV');
  }
  
  // Fetch individual market cap for candidates missing from grouped fetch
  var missingMcap = candidates.filter(function(c) { return !c.market_cap; });
  if (missingMcap.length > 0) {
    console.log('Fetching individual market cap for ' + missingMcap.length + ' candidates...');
    var mcUpdated = 0;
    for (var mi2 = 0; mi2 < missingMcap.length; mi2++) {
      try {
        var mcCtrl = new AbortController();
        var mcTimer = setTimeout(function() { mcCtrl.abort(); }, 15000);
        var tkR = await fetch('https://api.polygon.io/v3/reference/tickers/' + missingMcap[mi2].ticker + '?apiKey=' + POLYGON_KEY, { signal: mcCtrl.signal });
        clearTimeout(mcTimer);
        if (tkR.ok) {
          var tkD = await tkR.json();
          var rr = tkD && tkD.results;
          if (rr && rr.market_cap) {
            missingMcap[mi2].market_cap = rr.market_cap; mcUpdated++;
          } else if (rr) {
            // Fallback: Polygon leaves market_cap null for some multi-share-class
            // stocks (e.g. Class A listings) where it lacks total weighted shares.
            // Approximate with price × listed-class shares outstanding.
            var sh = rr.weighted_shares_outstanding || rr.share_class_shares_outstanding;
            var px = missingMcap[mi2].price;
            if (sh && px) { missingMcap[mi2].market_cap = Math.round(sh * px); mcUpdated++; }
          }
          if (rr && rr.type && !missingMcap[mi2].ticker_type) missingMcap[mi2].ticker_type = rr.type;
        }
      } catch (e) {}
      if (mi2 % 5 === 0) await sleep(100);
      if (mi2 % 200 === 0) {
        console.log('  Market cap: ' + mi2 + '/' + missingMcap.length + ' (' + mcUpdated + ' found)');
        await reportProgress({ mode: 'screener', ticker: 'ALL', status: 'running', progress_pct: 33 + Math.round((mi2 / missingMcap.length) * 5), message: 'Fetching market cap: ' + mi2 + '/' + missingMcap.length });
      }
    }
    console.log('Market cap fetched: ' + mcUpdated + '/' + missingMcap.length);
  }

  await reportProgress({ mode: 'screener', ticker: 'ALL', status: 'running', progress_pct: 35, message: 'Computing metrics for ' + candidates.length + ' stocks...' });

  // Step 3: Compute metrics for each candidate
  console.log('Step 3: Computing daily metrics for ' + candidates.length + ' stocks...');
  var results = [];
  for (var ci = 0; ci < candidates.length; ci++) {
    var cand = candidates[ci];
    var allBars = cand.bars;
    var bars = allBars.length > RECENT ? allBars.slice(-RECENT) : allBars; // recent window for short-term metrics
    var n = bars.length;

    // ATR%
    var atrSum = 0;
    for (var i = 1; i < n; i++) {
      var tr = Math.max(bars[i].h - bars[i].l, Math.abs(bars[i].h - bars[i - 1].c), Math.abs(bars[i].l - bars[i - 1].c));
      atrSum += tr;
    }
    var atr = atrSum / (n - 1);
    var atrPct = (atr / cand.price) * 100;

    // Yang-Zhang Volatility
    var logOC = [], logCO = [], logHL = [];
    for (var i = 0; i < n; i++) {
      logOC.push(Math.log(bars[i].c / bars[i].o));
      if (i > 0) logCO.push(Math.log(bars[i].o / bars[i - 1].c));
      logHL.push(Math.log(bars[i].h / bars[i].l));
    }
    var meanOC = 0; for (var i = 0; i < logOC.length; i++) meanOC += logOC[i]; meanOC /= logOC.length;
    var varOC = 0; for (var i = 0; i < logOC.length; i++) varOC += (logOC[i] - meanOC) * (logOC[i] - meanOC); varOC /= (logOC.length - 1);
    var meanCO = 0; for (var i = 0; i < logCO.length; i++) meanCO += logCO[i]; meanCO /= logCO.length;
    var varCO = 0; for (var i = 0; i < logCO.length; i++) varCO += (logCO[i] - meanCO) * (logCO[i] - meanCO); varCO /= Math.max(1, logCO.length - 1);
    var k = 0.34 / (1.34 + (n + 1) / (n - 1));
    var varRS = 0; for (var i = 0; i < n; i++) { var u = Math.log(bars[i].h / bars[i].o); var d2 = Math.log(bars[i].l / bars[i].o); varRS += u * (u - Math.log(bars[i].c / bars[i].o)) + d2 * (d2 - Math.log(bars[i].c / bars[i].o)); } varRS /= n;
    var yzVar = varCO + k * varOC + (1 - k) * varRS;
    var yzVol = Math.sqrt(Math.max(0, yzVar) * 252) * 100; // annualized %

    // Parkinson Volatility
    var parkSum = 0;
    for (var i = 0; i < n; i++) { var lhl = Math.log(bars[i].h / bars[i].l); parkSum += lhl * lhl; }
    var parkVol = Math.sqrt(parkSum / (n * 4 * Math.log(2)) * 252) * 100;

    // Hurst Exponent (R/S analysis on daily returns)
    var returns = [];
    for (var i = 1; i < n; i++) returns.push(Math.log(bars[i].c / bars[i - 1].c));
    var hurst = 0.5; // default random walk
    if (returns.length >= 10) {
      var winSizes = [4, 6, 8, 10];
      var logN = [], logRS = [];
      for (var wi = 0; wi < winSizes.length; wi++) {
        var ws = winSizes[wi];
        if (ws > returns.length) continue;
        var rsVals = [];
        for (var start = 0; start + ws <= returns.length; start += ws) {
          var seg = returns.slice(start, start + ws);
          var mean = 0; for (var j = 0; j < seg.length; j++) mean += seg[j]; mean /= seg.length;
          var cumDev = 0, maxD = -Infinity, minD = Infinity, ss = 0;
          for (var j = 0; j < seg.length; j++) { cumDev += seg[j] - mean; if (cumDev > maxD) maxD = cumDev; if (cumDev < minD) minD = cumDev; ss += (seg[j] - mean) * (seg[j] - mean); }
          var stdDev = Math.sqrt(ss / seg.length);
          if (stdDev > 0) rsVals.push((maxD - minD) / stdDev);
        }
        if (rsVals.length > 0) { var avgRS = 0; for (var j = 0; j < rsVals.length; j++) avgRS += rsVals[j]; avgRS /= rsVals.length; logN.push(Math.log(ws)); logRS.push(Math.log(avgRS)); }
      }
      if (logN.length >= 2) {
        var sX = 0, sY = 0, sXY = 0, sX2 = 0, nP = logN.length;
        for (var j = 0; j < nP; j++) { sX += logN[j]; sY += logRS[j]; sXY += logN[j] * logRS[j]; sX2 += logN[j] * logN[j]; }
        var denom = nP * sX2 - sX * sX;
        if (Math.abs(denom) > 1e-12) hurst = (nP * sXY - sX * sY) / denom;
        hurst = Math.max(0, Math.min(1, hurst));
      }
    }

    // Oscillation/Drift Ratio
    var totalRange = 0, netDrift = 0;
    for (var i = 0; i < n; i++) totalRange += bars[i].h - bars[i].l;
    netDrift = Math.abs(bars[n - 1].c - bars[0].o);
    var oscDrift = netDrift > 0 ? totalRange / netDrift : totalRange > 0 ? 99 : 0;

    // Reversal %
    var reversals = 0;
    for (var i = 2; i < n; i++) {
      var prev = bars[i - 1].c - bars[i - 2].c;
      var curr = bars[i].c - bars[i - 1].c;
      if ((prev > 0 && curr < 0) || (prev < 0 && curr > 0)) reversals++;
    }
    var reversalPct = n > 2 ? (reversals / (n - 2)) * 100 : 0;

    // Composite Oscillation Score (daily-only, will be overwritten if intraday succeeds)
    var hurstScore = Math.max(0, Math.min(100, (0.5 - hurst) * 200 + 50));
    var atrScore = Math.min(100, atrPct * 20);
    var oscScore2 = Math.min(100, oscDrift * 10);
    var revScore = Math.min(100, reversalPct * 2);
    var yzScore = Math.min(100, yzVol * 1.5);
    // Daily-only score penalized by 0.7x since no intraday validation
    var dailyOnlyScore = Math.round((hurstScore * 0.30 + atrScore * 0.25 + oscScore2 * 0.25 + revScore * 0.10 + yzScore * 0.10) * 0.7 * 10) / 10;

    // Daily Close to Next Day High % (full year data for statistical significance)
    var dcSwings = []; var dcByDow = {1:[],2:[],3:[],4:[],5:[]};
    for (var dci = 0; dci < allBars.length - 1; dci++) {
      if (allBars[dci].c > 0) {
        var dcPct = (allBars[dci + 1].h - allBars[dci].c) / allBars[dci].c * 100;
        dcSwings.push(dcPct);
        var dcDow = new Date(allBars[dci].date + 'T12:00:00Z').getDay(); // 1=Mon..5=Fri
        if (dcByDow[dcDow]) dcByDow[dcDow].push(dcPct);
      }
    }
    var dcAvg = 0, dcMin = 0, dcMax = 0, dcStd = 0;
    if (dcSwings.length > 0) {
      for (var j = 0; j < dcSwings.length; j++) dcAvg += dcSwings[j]; dcAvg /= dcSwings.length;
      dcMin = dcSwings[0]; dcMax = dcSwings[0];
      for (var j = 0; j < dcSwings.length; j++) { if (dcSwings[j] < dcMin) dcMin = dcSwings[j]; if (dcSwings[j] > dcMax) dcMax = dcSwings[j]; }
      var dcVar = 0; for (var j = 0; j < dcSwings.length; j++) dcVar += (dcSwings[j] - dcAvg) * (dcSwings[j] - dcAvg); dcStd = Math.sqrt(dcVar / dcSwings.length);
    }
    var dcDowAvg = {};
    var dowNames = {1:'mon',2:'tue',3:'wed',4:'thu',5:'fri'};
    for (var dw = 1; dw <= 5; dw++) {
      var darr = dcByDow[dw];
      if (darr && darr.length > 0) { var ds = 0; for (var j = 0; j < darr.length; j++) ds += darr[j]; dcDowAvg[dowNames[dw]] = Math.round(ds / darr.length * 1000) / 1000; }
      else dcDowAvg[dowNames[dw]] = 0;
    }
    var dailyCloseHigh = { avg: Math.round(dcAvg * 1000) / 1000, min: Math.round(dcMin * 1000) / 1000, max: Math.round(dcMax * 1000) / 1000, std: Math.round(dcStd * 1000) / 1000, n: dcSwings.length };
    for (var dk in dcDowAvg) dailyCloseHigh[dk] = dcDowAvg[dk];

    // Daily Low to Next Day High % — compute for multiple lookback windows
    var dlhPairs = []; // [{pct, dow}] — all swing values with day-of-week
    for (var dlhi = 0; dlhi < allBars.length - 1; dlhi++) {
      if (allBars[dlhi].l > 0) {
        var dlhPct = (allBars[dlhi + 1].h - allBars[dlhi].l) / allBars[dlhi].l * 100;
        var dlhDow = new Date(allBars[dlhi].date + 'T12:00:00Z').getDay();
        dlhPairs.push({ pct: dlhPct, dow: dlhDow });
      }
    }
    // Helper: compute profile from a subset of pairs
    function _dlhProfile(pairs) {
      if (!pairs.length) return { avg: 0, min: 0, max: 0, std: 0, n: 0, mon: 0, tue: 0, wed: 0, thu: 0, fri: 0 };
      var sum = 0, mn = pairs[0].pct, mx = pairs[0].pct;
      var byDow = {1:[],2:[],3:[],4:[],5:[]};
      for (var j = 0; j < pairs.length; j++) {
        sum += pairs[j].pct;
        if (pairs[j].pct < mn) mn = pairs[j].pct;
        if (pairs[j].pct > mx) mx = pairs[j].pct;
        if (byDow[pairs[j].dow]) byDow[pairs[j].dow].push(pairs[j].pct);
      }
      var avg = sum / pairs.length;
      var vr = 0; for (var j = 0; j < pairs.length; j++) vr += (pairs[j].pct - avg) * (pairs[j].pct - avg);
      var std = Math.sqrt(vr / pairs.length);
      var dowAvg = {};
      for (var dw2 = 1; dw2 <= 5; dw2++) {
        var darr = byDow[dw2];
        if (darr && darr.length > 0) { var ds = 0; for (var j = 0; j < darr.length; j++) ds += darr[j]; dowAvg[dowNames[dw2]] = Math.round(ds / darr.length * 1000) / 1000; }
        else dowAvg[dowNames[dw2]] = 0;
      }
      var p = { avg: Math.round(avg * 1000) / 1000, min: Math.round(mn * 1000) / 1000, max: Math.round(mx * 1000) / 1000, std: Math.round(std * 1000) / 1000, n: pairs.length };
      for (var k in dowAvg) p[k] = dowAvg[k];
      return p;
    }
    var dlhWindows = [5, 10, 30, 60, 90, 180, 252];
    var dailyLowHigh = {};
    for (var wi = 0; wi < dlhWindows.length; wi++) {
      var w = dlhWindows[wi];
      var subset = dlhPairs.length > w ? dlhPairs.slice(-w) : dlhPairs;
      dailyLowHigh[String(w)] = _dlhProfile(subset);
    }

    // Directional Bias & Consecutive Streaks (full year data)
    var ab = allBars; var abn = ab.length;
    var upDays = 0, dnDays = 0, avgUpPct = 0, avgDnPct = 0;
    var upPcts = [], dnPcts = [];
    for (var dbi = 0; dbi < abn; dbi++) {
      var dayRet = (ab[dbi].c - ab[dbi].o) / ab[dbi].o * 100;
      if (ab[dbi].c > ab[dbi].o) { upDays++; upPcts.push(dayRet); }
      else if (ab[dbi].c < ab[dbi].o) { dnDays++; dnPcts.push(dayRet); }
    }
    var totalDays = upDays + dnDays;
    var winRate = totalDays > 0 ? Math.round(upDays / totalDays * 1000) / 10 : 50;
    if (upPcts.length > 0) { for (var j = 0; j < upPcts.length; j++) avgUpPct += upPcts[j]; avgUpPct /= upPcts.length; }
    if (dnPcts.length > 0) { for (var j = 0; j < dnPcts.length; j++) avgDnPct += dnPcts[j]; avgDnPct /= dnPcts.length; }

    // Per day-of-week win rate
    var dowWins = {1:0,2:0,3:0,4:0,5:0}; var dowTotal = {1:0,2:0,3:0,4:0,5:0};
    for (var dbi2 = 0; dbi2 < abn; dbi2++) {
      var dbDow = new Date(ab[dbi2].date + 'T12:00:00Z').getDay();
      if (dowTotal[dbDow] !== undefined) {
        dowTotal[dbDow]++;
        if (ab[dbi2].c > ab[dbi2].o) dowWins[dbDow]++;
      }
    }
    var dowWinRates = {};
    for (var dw2 = 1; dw2 <= 5; dw2++) {
      dowWinRates[dowNames[dw2]] = dowTotal[dw2] > 0 ? Math.round(dowWins[dw2] / dowTotal[dw2] * 1000) / 10 : 50;
    }

    // Consecutive streaks
    var upStreaks = [], dnStreaks = [];
    var curStreak = 0, curDir = 0;
    for (var dbi3 = 0; dbi3 < abn; dbi3++) {
      var dir3 = ab[dbi3].c > ab[dbi3].o ? 1 : ab[dbi3].c < ab[dbi3].o ? -1 : 0;
      if (dir3 === 0) continue;
      if (dir3 === curDir) { curStreak++; }
      else {
        if (curStreak > 0) { if (curDir === 1) upStreaks.push(curStreak); else dnStreaks.push(curStreak); }
        curStreak = 1; curDir = dir3;
      }
    }
    if (curStreak > 0) { if (curDir === 1) upStreaks.push(curStreak); else dnStreaks.push(curStreak); }

    var avgUpStreak = 0, maxUpStreak = 0, avgDnStreak = 0, maxDnStreak = 0;
    if (upStreaks.length > 0) { for (var j = 0; j < upStreaks.length; j++) { avgUpStreak += upStreaks[j]; if (upStreaks[j] > maxUpStreak) maxUpStreak = upStreaks[j]; } avgUpStreak /= upStreaks.length; }
    if (dnStreaks.length > 0) { for (var j = 0; j < dnStreaks.length; j++) { avgDnStreak += dnStreaks[j]; if (dnStreaks[j] > maxDnStreak) maxDnStreak = dnStreaks[j]; } avgDnStreak /= dnStreaks.length; }

    var dirBias = {
      win_rate: winRate, days_sampled: abn,
      avg_up_pct: Math.round(avgUpPct * 1000) / 1000, avg_dn_pct: Math.round(avgDnPct * 1000) / 1000,
      avg_up_streak: Math.round(avgUpStreak * 10) / 10, max_up_streak: maxUpStreak,
      avg_dn_streak: Math.round(avgDnStreak * 10) / 10, max_dn_streak: maxDnStreak
    };
    for (var dwk in dowWinRates) dirBias[dwk] = dowWinRates[dwk];

    // Recovery After Drop: bounce behavior after large down days
    var longATR = 0;
    if (abn > 1) {
      var atrS2 = 0;
      for (var rai = 1; rai < abn; rai++) {
        atrS2 += Math.max(ab[rai].h - ab[rai].l, Math.abs(ab[rai].h - ab[rai - 1].c), Math.abs(ab[rai].l - ab[rai - 1].c));
      }
      longATR = atrS2 / (abn - 1);
    }
    var longATRPct = cand.price > 0 ? (longATR / cand.price) * 100 : 0;

    // 1x ATR drops and 2x ATR drops
    var drops1x = [], drops2x = [];
    var bounces1x = [], bounces2x = [];
    var recoveries1x = [], recoveries2x = [];
    for (var rdi = 1; rdi < abn - 1; rdi++) {
      var dropPct = (ab[rdi].c - ab[rdi - 1].c) / ab[rdi - 1].c * 100;
      var dropAbs = Math.abs(ab[rdi].c - ab[rdi - 1].c);
      if (dropPct >= 0) continue; // not a drop
      var nextRet = (ab[rdi + 1].c - ab[rdi + 1].o) / ab[rdi + 1].o * 100; // next day open-to-close
      var nextBounce = ab[rdi + 1].c > ab[rdi + 1].o; // closed green
      var recovRatio = Math.abs(dropPct) > 0 ? Math.min(nextRet / Math.abs(dropPct), 2) : 0; // cap at 200%
      if (dropAbs >= longATR) {
        drops1x.push(dropPct);
        bounces1x.push(nextBounce ? 1 : 0);
        recoveries1x.push({ ret: nextRet, ratio: recovRatio });
      }
      if (dropAbs >= longATR * 2) {
        drops2x.push(dropPct);
        bounces2x.push(nextBounce ? 1 : 0);
        recoveries2x.push({ ret: nextRet, ratio: recovRatio });
      }
    }

    var avg = function(arr) { if (!arr.length) return 0; var s = 0; for (var j = 0; j < arr.length; j++) s += arr[j]; return s / arr.length; };
    var bounceRate1 = bounces1x.length > 0 ? Math.round(avg(bounces1x) * 1000) / 10 : 0;
    var bounceRate2 = bounces2x.length > 0 ? Math.round(avg(bounces2x) * 1000) / 10 : 0;
    var avgBounce1 = recoveries1x.length > 0 ? Math.round(avg(recoveries1x.map(function(r2){return r2.ret;})) * 1000) / 1000 : 0;
    var avgBounce2 = recoveries2x.length > 0 ? Math.round(avg(recoveries2x.map(function(r2){return r2.ret;})) * 1000) / 1000 : 0;
    var avgDrop1 = drops1x.length > 0 ? Math.round(avg(drops1x) * 1000) / 1000 : 0;
    var avgDrop2 = drops2x.length > 0 ? Math.round(avg(drops2x) * 1000) / 1000 : 0;
    var avgRecov1 = recoveries1x.length > 0 ? Math.round(avg(recoveries1x.map(function(r2){return r2.ratio;})) * 1000) / 1000 : 0;
    var avgRecov2 = recoveries2x.length > 0 ? Math.round(avg(recoveries2x.map(function(r2){return r2.ratio;})) * 1000) / 1000 : 0;

    var recovProf = {
      atr_pct_1y: Math.round(longATRPct * 100) / 100,
      drops_1x: drops1x.length, bounce_rate_1x: bounceRate1, avg_bounce_1x: avgBounce1,
      avg_drop_1x: avgDrop1, recovery_ratio_1x: avgRecov1,
      drops_2x: drops2x.length, bounce_rate_2x: bounceRate2, avg_bounce_2x: avgBounce2,
      avg_drop_2x: avgDrop2, recovery_ratio_2x: avgRecov2,
      days_sampled: abn
    };

    // Pullback After Rally: fade behavior after large up days
    var rallies1x = [], rallies2x = [];
    var fades1x = [], fades2x = [];
    var fadeRatios1x = [], fadeRatios2x = [];
    for (var rri = 1; rri < abn - 1; rri++) {
      var rallyPct = (ab[rri].c - ab[rri - 1].c) / ab[rri - 1].c * 100;
      var rallyAbs = Math.abs(ab[rri].c - ab[rri - 1].c);
      if (rallyPct <= 0) continue; // not a rally
      var nextRetR = (ab[rri + 1].c - ab[rri + 1].o) / ab[rri + 1].o * 100;
      var nextFade = ab[rri + 1].c < ab[rri + 1].o; // closed red
      var fadeRatio = rallyPct > 0 ? Math.min(Math.abs(nextRetR) / rallyPct, 2) : 0;
      if (rallyAbs >= longATR) {
        rallies1x.push(rallyPct);
        fades1x.push(nextFade ? 1 : 0);
        fadeRatios1x.push({ ret: nextRetR, ratio: fadeRatio });
      }
      if (rallyAbs >= longATR * 2) {
        rallies2x.push(rallyPct);
        fades2x.push(nextFade ? 1 : 0);
        fadeRatios2x.push({ ret: nextRetR, ratio: fadeRatio });
      }
    }
    var fadeRate1 = fades1x.length > 0 ? Math.round(avg(fades1x) * 1000) / 10 : 0;
    var fadeRate2 = fades2x.length > 0 ? Math.round(avg(fades2x) * 1000) / 10 : 0;
    var avgFade1 = fadeRatios1x.length > 0 ? Math.round(avg(fadeRatios1x.map(function(r2){return r2.ret;})) * 1000) / 1000 : 0;
    var avgFade2 = fadeRatios2x.length > 0 ? Math.round(avg(fadeRatios2x.map(function(r2){return r2.ret;})) * 1000) / 1000 : 0;
    var avgRally1 = rallies1x.length > 0 ? Math.round(avg(rallies1x) * 1000) / 1000 : 0;
    var avgRally2 = rallies2x.length > 0 ? Math.round(avg(rallies2x) * 1000) / 1000 : 0;
    var avgFadeRatio1 = fadeRatios1x.length > 0 ? Math.round(avg(fadeRatios1x.map(function(r2){return r2.ratio;})) * 1000) / 1000 : 0;
    var avgFadeRatio2 = fadeRatios2x.length > 0 ? Math.round(avg(fadeRatios2x.map(function(r2){return r2.ratio;})) * 1000) / 1000 : 0;

    var pullProf = {
      atr_pct_1y: Math.round(longATRPct * 100) / 100,
      rallies_1x: rallies1x.length, fade_rate_1x: fadeRate1, avg_fade_1x: avgFade1,
      avg_rally_1x: avgRally1, fade_ratio_1x: avgFadeRatio1,
      rallies_2x: rallies2x.length, fade_rate_2x: fadeRate2, avg_fade_2x: avgFade2,
      avg_rally_2x: avgRally2, fade_ratio_2x: avgFadeRatio2,
      days_sampled: abn
    };

    // Mean Reversion Z-Score backtest
    var zThresholds = [-2.5, -2, -1.5, -1, 1, 1.5, 2, 2.5];
    var zResults = {}; // key: threshold -> {n, fwd1, fwd3, fwd5, win1, win3, win5}
    for (var zt = 0; zt < zThresholds.length; zt++) zResults[zThresholds[zt]] = {n:0, fwd1:[], fwd3:[], fwd5:[]};

    // Compute Z-scores and forward returns
    var currentZ = 0;
    var ZWIN = 20;
    if (abn >= ZWIN + 5) {
      for (var zi = ZWIN; zi < abn; zi++) {
        // Trailing 20-day mean and stddev of closes
        var zMean = 0;
        for (var zj = zi - ZWIN; zj < zi; zj++) zMean += ab[zj].c;
        zMean /= ZWIN;
        var zVar = 0;
        for (var zj = zi - ZWIN; zj < zi; zj++) zVar += (ab[zj].c - zMean) * (ab[zj].c - zMean);
        var zStd = Math.sqrt(zVar / ZWIN);
        if (zStd < 0.0001) continue;
        var zScore = (ab[zi].c - zMean) / zStd;

        // If this is the last bar, record current Z
        if (zi === abn - 1) currentZ = zScore;

        // Check each threshold and measure forward returns
        for (var zt2 = 0; zt2 < zThresholds.length; zt2++) {
          var th = zThresholds[zt2];
          var match = false;
          if (th < 0 && zScore <= th) match = true;
          if (th > 0 && zScore >= th) match = true;
          if (!match) continue;
          zResults[th].n++;
          if (zi + 1 < abn) { var r1 = (ab[zi+1].c - ab[zi].c) / ab[zi].c * 100; zResults[th].fwd1.push(r1); }
          if (zi + 3 < abn) { var r3 = (ab[zi+3].c - ab[zi].c) / ab[zi].c * 100; zResults[th].fwd3.push(r3); }
          if (zi + 5 < abn) { var r5 = (ab[zi+5].c - ab[zi].c) / ab[zi].c * 100; zResults[th].fwd5.push(r5); }
        }
      }
    }

    var zProf = { current_z: Math.round(currentZ * 100) / 100, days: abn };
    for (var zt3 = 0; zt3 < zThresholds.length; zt3++) {
      var th3 = zThresholds[zt3];
      var zr = zResults[th3];
      var tKey = (th3 > 0 ? 'p' : 'n') + Math.abs(th3 * 10); // n25, n20, n15, n10, p10, p15, p20, p25
      var avg1 = zr.fwd1.length > 0 ? avg(zr.fwd1) : 0;
      var avg3 = zr.fwd3.length > 0 ? avg(zr.fwd3) : 0;
      var avg5 = zr.fwd5.length > 0 ? avg(zr.fwd5) : 0;
      // Win = positive return for oversold (negative Z), negative return for overbought (positive Z)
      var win1 = 0, win3 = 0, win5 = 0;
      if (th3 < 0) {
        win1 = zr.fwd1.length > 0 ? Math.round(zr.fwd1.filter(function(v){return v>0;}).length / zr.fwd1.length * 1000) / 10 : 0;
        win3 = zr.fwd3.length > 0 ? Math.round(zr.fwd3.filter(function(v){return v>0;}).length / zr.fwd3.length * 1000) / 10 : 0;
        win5 = zr.fwd5.length > 0 ? Math.round(zr.fwd5.filter(function(v){return v>0;}).length / zr.fwd5.length * 1000) / 10 : 0;
      } else {
        win1 = zr.fwd1.length > 0 ? Math.round(zr.fwd1.filter(function(v){return v<0;}).length / zr.fwd1.length * 1000) / 10 : 0;
        win3 = zr.fwd3.length > 0 ? Math.round(zr.fwd3.filter(function(v){return v<0;}).length / zr.fwd3.length * 1000) / 10 : 0;
        win5 = zr.fwd5.length > 0 ? Math.round(zr.fwd5.filter(function(v){return v<0;}).length / zr.fwd5.length * 1000) / 10 : 0;
      }
      zProf[tKey] = { n: zr.n, r1: Math.round(avg1*1000)/1000, r3: Math.round(avg3*1000)/1000, r5: Math.round(avg5*1000)/1000, w1: win1, w3: win3, w5: win5 };
    }

    // Volatility Squeeze Detection (Bollinger Band width)
    var BBWIN = 20; var SQWIN = 60;
    var bbWidths = []; // all BB widths for history
    var sqProf = { in_squeeze: false, days_in_squeeze: 0, bb_width_pct: 0, bb_pctile: 0, days: abn };

    if (abn >= BBWIN + SQWIN) {
      // Compute BB width at each day from BBWIN onwards
      for (var bbi = BBWIN; bbi < abn; bbi++) {
        var bbMean = 0;
        for (var bbj = bbi - BBWIN; bbj < bbi; bbj++) bbMean += ab[bbj].c;
        bbMean /= BBWIN;
        var bbVar = 0;
        for (var bbj = bbi - BBWIN; bbj < bbi; bbj++) bbVar += (ab[bbj].c - bbMean) * (ab[bbj].c - bbMean);
        var bbStd = Math.sqrt(bbVar / BBWIN);
        var bbW = bbMean > 0 ? (2 * bbStd / bbMean) * 100 : 0; // width as % of SMA
        bbWidths.push({ idx: bbi, width: bbW });
      }

      // Current BB width and percentile within last 60 days
      if (bbWidths.length >= SQWIN) {
        var recent60 = bbWidths.slice(-SQWIN);
        var currentWidth = bbWidths[bbWidths.length - 1].width;
        var sorted60 = recent60.slice().sort(function(a, b) { return a.width - b.width; });
        var rank = 0;
        for (var si3 = 0; si3 < sorted60.length; si3++) { if (currentWidth > sorted60[si3].width) rank++; }
        var pctile = Math.round(rank / sorted60.length * 100);

        // Squeeze threshold = 20th percentile of last 120 days (or all if less)
        var hist120 = bbWidths.slice(-Math.min(120, bbWidths.length));
        var sorted120 = hist120.slice().sort(function(a, b) { return a.width - b.width; });
        var sqThresh = sorted120[Math.floor(sorted120.length * 0.2)].width;

        // Days in current squeeze
        var daysInSq = 0;
        for (var sqi = bbWidths.length - 1; sqi >= 0; sqi--) {
          if (bbWidths[sqi].width <= sqThresh) daysInSq++;
          else break;
        }

        // Historical squeeze breakouts
        var sqBreakouts = [];
        var inSq = false; var sqEnd = -1;
        for (var sqi2 = 0; sqi2 < bbWidths.length; sqi2++) {
          if (bbWidths[sqi2].width <= sqThresh) {
            inSq = true;
          } else if (inSq) {
            // Squeeze just ended at this bar
            sqEnd = bbWidths[sqi2].idx;
            inSq = false;
            // Measure 5-day forward return from squeeze end
            if (sqEnd + 5 < abn) {
              var sqRet5 = (ab[sqEnd + 5].c - ab[sqEnd].c) / ab[sqEnd].c * 100;
              var sqRet3 = sqEnd + 3 < abn ? (ab[sqEnd + 3].c - ab[sqEnd].c) / ab[sqEnd].c * 100 : 0;
              sqBreakouts.push({ r3: sqRet3, r5: sqRet5, up: sqRet5 > 0 });
            }
          }
        }

        var sqUpRate = 0, sqAvgUp = 0, sqAvgDn = 0, sqAvgMag = 0;
        if (sqBreakouts.length > 0) {
          var ups = sqBreakouts.filter(function(b) { return b.up; });
          var dns = sqBreakouts.filter(function(b) { return !b.up; });
          sqUpRate = Math.round(ups.length / sqBreakouts.length * 1000) / 10;
          if (ups.length > 0) { var us = 0; for (var j = 0; j < ups.length; j++) us += ups[j].r5; sqAvgUp = Math.round(us / ups.length * 1000) / 1000; }
          if (dns.length > 0) { var ds = 0; for (var j = 0; j < dns.length; j++) ds += dns[j].r5; sqAvgDn = Math.round(ds / dns.length * 1000) / 1000; }
          var ms = 0; for (var j = 0; j < sqBreakouts.length; j++) ms += Math.abs(sqBreakouts[j].r5); sqAvgMag = Math.round(ms / sqBreakouts.length * 1000) / 1000;
        }

        // Avg 3-day return after squeeze
        var sqAvgR3 = 0;
        if (sqBreakouts.length > 0) { var r3s = 0; for (var j = 0; j < sqBreakouts.length; j++) r3s += sqBreakouts[j].r3; sqAvgR3 = Math.round(r3s / sqBreakouts.length * 1000) / 1000; }

        sqProf = {
          in_squeeze: daysInSq > 0, days_in_squeeze: daysInSq,
          bb_width_pct: Math.round(currentWidth * 1000) / 1000,
          bb_pctile: pctile, squeeze_count: sqBreakouts.length,
          breakout_up_rate: sqUpRate, avg_breakout_up: sqAvgUp,
          avg_breakout_dn: sqAvgDn, avg_breakout_mag: sqAvgMag,
          avg_r3: sqAvgR3, days: abn
        };
      }
    }

    // 52-Week Range Position
    var wkHigh = -Infinity, wkLow = Infinity;
    for (var wi = 0; wi < abn; wi++) {
      if (ab[wi].h > wkHigh) wkHigh = ab[wi].h;
      if (ab[wi].l < wkLow) wkLow = ab[wi].l;
    }
    var wkRange = wkHigh - wkLow;
    // 30-day and 7-day high/low from the same daily bars (last N daily candles).
    var h30 = -Infinity, l30 = Infinity, h7 = -Infinity, l7 = Infinity;
    var n30 = Math.min(30, abn), n7 = Math.min(7, abn);
    for (var wi30 = abn - n30; wi30 < abn; wi30++) { if (ab[wi30].h > h30) h30 = ab[wi30].h; if (ab[wi30].l < l30) l30 = ab[wi30].l; }
    for (var wi7 = abn - n7; wi7 < abn; wi7++) { if (ab[wi7].h > h7) h7 = ab[wi7].h; if (ab[wi7].l < l7) l7 = ab[wi7].l; }
    var hl30 = (abn > 0 && isFinite(h30) && isFinite(l30)) ? { high: Math.round(h30 * 100) / 100, low: Math.round(l30 * 100) / 100 } : null;
    var hl7 = (abn > 0 && isFinite(h7) && isFinite(l7)) ? { high: Math.round(h7 * 100) / 100, low: Math.round(l7 * 100) / 100 } : null;
    var wkPctile = wkRange > 0 ? Math.round((cand.price - wkLow) / wkRange * 1000) / 10 : 50;
    var distToHigh = cand.price > 0 ? Math.round((wkHigh - cand.price) / cand.price * 1000) / 10 : 0;
    var distToLow = cand.price > 0 ? Math.round((cand.price - wkLow) / cand.price * 1000) / 10 : 0;

    // Backtest: forward returns by decile position
    var decileReturns = {}; // key: decile (0-9) -> {fwd5:[], fwd10:[], fwd20:[]}
    for (var di2 = 0; di2 < 10; di2++) decileReturns[di2] = {fwd5:[],fwd10:[],fwd20:[]};
    // Rolling 52-week high/low at each point
    if (abn >= 60) {
      for (var rpi = 60; rpi < abn; rpi++) {
        var lookback = Math.min(rpi, 252);
        var rHi = -Infinity, rLo = Infinity;
        for (var rpj = rpi - lookback; rpj <= rpi; rpj++) {
          if (ab[rpj].h > rHi) rHi = ab[rpj].h;
          if (ab[rpj].l < rLo) rLo = ab[rpj].l;
        }
        var rRange = rHi - rLo;
        if (rRange <= 0) continue;
        var rPct = (ab[rpi].c - rLo) / rRange * 100;
        var decile = Math.min(9, Math.floor(rPct / 10));
        if (rpi + 5 < abn) decileReturns[decile].fwd5.push((ab[rpi+5].c - ab[rpi].c) / ab[rpi].c * 100);
        if (rpi + 10 < abn) decileReturns[decile].fwd10.push((ab[rpi+10].c - ab[rpi].c) / ab[rpi].c * 100);
        if (rpi + 20 < abn) decileReturns[decile].fwd20.push((ab[rpi+20].c - ab[rpi].c) / ab[rpi].c * 100);
      }
    }

    var decileSummary = {};
    for (var di3 = 0; di3 < 10; di3++) {
      var dr = decileReturns[di3];
      var avg5 = dr.fwd5.length > 0 ? avg(dr.fwd5) : 0;
      var avg10 = dr.fwd10.length > 0 ? avg(dr.fwd10) : 0;
      var avg20 = dr.fwd20.length > 0 ? avg(dr.fwd20) : 0;
      var win5 = dr.fwd5.length > 0 ? Math.round(dr.fwd5.filter(function(v){return v>0;}).length / dr.fwd5.length * 1000) / 10 : 0;
      decileSummary[di3] = {n:dr.fwd5.length, r5:Math.round(avg5*1000)/1000, r10:Math.round(avg10*1000)/1000, r20:Math.round(avg20*1000)/1000, w5:win5};
    }

    // Current decile's stats for quick reference
    var curDecile = Math.min(9, Math.floor(wkPctile / 10));
    var curDS = decileSummary[curDecile] || {};

    var rangePos = {
      high: Math.round(wkHigh * 100) / 100, low: Math.round(wkLow * 100) / 100,
      hl30: hl30, hl7: hl7,
      pctile: wkPctile, dist_high: distToHigh, dist_low: distToLow,
      cur_decile: curDecile, cur_r5: curDS.r5 || 0, cur_r10: curDS.r10 || 0,
      cur_r20: curDS.r20 || 0, cur_w5: curDS.w5 || 0, cur_n: curDS.n || 0,
      deciles: decileSummary, days: abn
    };

    // Volume Profile
    var volArr = [];
    for (var vi = 0; vi < abn; vi++) volArr.push(ab[vi].v || 0);
    var avgVol20 = 0, avgVol1y = 0;
    if (abn > 0) { for (var vi2 = 0; vi2 < abn; vi2++) avgVol1y += volArr[vi2]; avgVol1y /= abn; }
    var recentVols = volArr.slice(-20);
    if (recentVols.length > 0) { for (var vi3 = 0; vi3 < recentVols.length; vi3++) avgVol20 += recentVols[vi3]; avgVol20 /= recentVols.length; }
    var lastVolRatio = avgVol20 > 0 ? Math.round(volArr[volArr.length - 1] / avgVol20 * 100) / 100 : 1;
    // Volume trend: last 5 days avg / previous 15 days avg
    var volTrend = 1;
    if (recentVols.length >= 20) {
      var last5 = 0, prev15 = 0;
      for (var vi4 = 15; vi4 < 20; vi4++) last5 += recentVols[vi4];
      for (var vi4 = 0; vi4 < 15; vi4++) prev15 += recentVols[vi4];
      last5 /= 5; prev15 /= 15;
      volTrend = prev15 > 0 ? Math.round(last5 / prev15 * 100) / 100 : 1;
    }
    // High volume day percentage
    var hvDays = 0; var hvThresh = avgVol1y * 1.5;
    for (var vi5 = 0; vi5 < abn; vi5++) { if (volArr[vi5] > hvThresh) hvDays++; }
    var hvPct = abn > 0 ? Math.round(hvDays / abn * 1000) / 10 : 0;

    // Volume-confirmed recovery: bounce rate on high-vol drops vs low-vol drops
    var hvBounces = [], lvBounces = [];
    for (var vri = 1; vri < abn - 1; vri++) {
      var vDropPct = (ab[vri].c - ab[vri - 1].c) / ab[vri - 1].c * 100;
      var vDropAbs = Math.abs(ab[vri].c - ab[vri - 1].c);
      if (vDropPct >= 0 || vDropAbs < longATR) continue;
      var vBounce = ab[vri + 1].c > ab[vri + 1].o ? 1 : 0;
      if (ab[vri].v > hvThresh) hvBounces.push(vBounce);
      else lvBounces.push(vBounce);
    }
    var hvBounceRate = hvBounces.length >= 3 ? Math.round(avg(hvBounces) * 1000) / 10 : null;
    var lvBounceRate = lvBounces.length >= 3 ? Math.round(avg(lvBounces) * 1000) / 10 : null;

    // Volume-confirmed Z-score: win rate on high-vol Z<-2 vs low-vol
    var hvZWins = [], lvZWins = [];
    if (abn >= 25) {
      for (var vzi = 20; vzi < abn - 3; vzi++) {
        var vzMean = 0;
        for (var vzj = vzi - 20; vzj < vzi; vzj++) vzMean += ab[vzj].c;
        vzMean /= 20;
        var vzVar2 = 0;
        for (var vzj = vzi - 20; vzj < vzi; vzj++) vzVar2 += (ab[vzj].c - vzMean) * (ab[vzj].c - vzMean);
        var vzStd = Math.sqrt(vzVar2 / 20);
        if (vzStd < 0.0001) continue;
        var vzScore = (ab[vzi].c - vzMean) / vzStd;
        if (vzScore > -2) continue;
        var vzRet = (ab[vzi + 3].c - ab[vzi].c) / ab[vzi].c * 100;
        var vzWin = vzRet > 0 ? 1 : 0;
        if (ab[vzi].v > hvThresh) hvZWins.push(vzWin);
        else lvZWins.push(vzWin);
      }
    }
    var hvZWinRate = hvZWins.length >= 3 ? Math.round(avg(hvZWins) * 1000) / 10 : null;
    var lvZWinRate = lvZWins.length >= 3 ? Math.round(avg(lvZWins) * 1000) / 10 : null;

    var volProf = {
      avg_vol_20d: Math.round(avgVol20), avg_vol_1y: Math.round(avgVol1y),
      last_vol_ratio: lastVolRatio, vol_trend: volTrend,
      hv_day_pct: hvPct,
      hv_bounce_rate: hvBounceRate, lv_bounce_rate: lvBounceRate,
      hv_bounce_n: hvBounces.length, lv_bounce_n: lvBounces.length,
      hv_z_win: hvZWinRate, lv_z_win: lvZWinRate,
      hv_z_n: hvZWins.length, lv_z_n: lvZWins.length
    };

    // Volatility Regime Classification
    var RATR = 20; // rolling ATR window
    var rollingATRs = [];
    for (var vri2 = RATR; vri2 < abn; vri2++) {
      var rAtrSum = 0;
      for (var vri3 = vri2 - RATR + 1; vri3 <= vri2; vri3++) {
        rAtrSum += Math.max(ab[vri3].h - ab[vri3].l, vri3 > 0 ? Math.abs(ab[vri3].h - ab[vri3 - 1].c) : 0, vri3 > 0 ? Math.abs(ab[vri3].l - ab[vri3 - 1].c) : 0);
      }
      var rAtrVal = ab[vri2].c > 0 ? (rAtrSum / RATR / ab[vri2].c) * 100 : 0;
      rollingATRs.push(rAtrVal);
    }

    var vrRegime = 'NORMAL', vrPctile = 50, vrDirection = 'STABLE', vrDirRatio = 1;
    var vrCurrentATR = 0, vrATR5 = 0, vrATR20 = 0, vr5dReturn = 0, vrDaysInRegime = 0;

    if (rollingATRs.length >= 20) {
      vrCurrentATR = Math.round(rollingATRs[rollingATRs.length - 1] * 1000) / 1000;

      // Percentile of current ATR vs full history
      var sortedATRs = rollingATRs.slice().sort(function(a2, b2) { return a2 - b2; });
      var rank2 = 0;
      for (var vri4 = 0; vri4 < sortedATRs.length; vri4++) { if (vrCurrentATR > sortedATRs[vri4]) rank2++; }
      vrPctile = Math.round(rank2 / sortedATRs.length * 100);

      // Regime classification
      if (vrPctile <= 10) vrRegime = 'SQUEEZE';
      else if (vrPctile <= 30) vrRegime = 'LOW';
      else if (vrPctile <= 70) vrRegime = 'NORMAL';
      else if (vrPctile <= 90) vrRegime = 'ELEVATED';
      else vrRegime = 'HIGH';

      // 5-day ATR vs 20-day ATR (volatility direction)
      if (abn >= 6) {
        var atr5Sum2 = 0;
        for (var vri5 = abn - 5; vri5 < abn; vri5++) {
          atr5Sum2 += Math.max(ab[vri5].h - ab[vri5].l, Math.abs(ab[vri5].h - ab[vri5 - 1].c), Math.abs(ab[vri5].l - ab[vri5 - 1].c));
        }
        vrATR5 = ab[abn - 1].c > 0 ? (atr5Sum2 / 5 / ab[abn - 1].c) * 100 : 0;
        vrATR20 = vrCurrentATR;
        vrDirRatio = vrATR20 > 0 ? Math.round(vrATR5 / vrATR20 * 100) / 100 : 1;
        if (vrDirRatio >= 1.2) vrDirection = 'EXPANDING';
        else if (vrDirRatio <= 0.8) vrDirection = 'CONTRACTING';
        else vrDirection = 'STABLE';
      }

      // 5-day return for directional context
      if (abn >= 5) {
        vr5dReturn = Math.round((ab[abn - 1].c - ab[abn - 5].c) / ab[abn - 5].c * 10000) / 100;
      }

      // Days in current regime
      for (var vri6 = rollingATRs.length - 2; vri6 >= 0; vri6--) {
        var histPctile2 = 0;
        for (var vri7 = 0; vri7 < sortedATRs.length; vri7++) { if (rollingATRs[vri6] > sortedATRs[vri7]) histPctile2++; }
        histPctile2 = Math.round(histPctile2 / sortedATRs.length * 100);
        var histRegime = 'NORMAL';
        if (histPctile2 <= 10) histRegime = 'SQUEEZE';
        else if (histPctile2 <= 30) histRegime = 'LOW';
        else if (histPctile2 <= 70) histRegime = 'NORMAL';
        else if (histPctile2 <= 90) histRegime = 'ELEVATED';
        else histRegime = 'HIGH';
        if (histRegime === vrRegime) vrDaysInRegime++;
        else break;
      }
      vrDaysInRegime++; // include today

      // Vol-of-Vol Stability
      var vovMean = 0, vovN = rollingATRs.length;
      for (var vovi = 0; vovi < vovN; vovi++) vovMean += rollingATRs[vovi];
      vovMean = vovN > 0 ? vovMean / vovN : 0;
      var vovSqSum = 0;
      for (var vovi2 = 0; vovi2 < vovN; vovi2++) { var vovD = rollingATRs[vovi2] - vovMean; vovSqSum += vovD * vovD; }
      var vovStd = vovN > 0 ? Math.sqrt(vovSqSum / vovN) : 0;
      var vovCV = vovMean > 0 ? Math.round(vovStd / vovMean * 1000) / 1000 : 0;
      // Recent 60-day stability
      var vov60 = rollingATRs.slice(-60);
      var vov60Mean = 0; for (var vovi3 = 0; vovi3 < vov60.length; vovi3++) vov60Mean += vov60[vovi3];
      vov60Mean = vov60.length > 0 ? vov60Mean / vov60.length : 0;
      var vov60SqSum = 0;
      for (var vovi4 = 0; vovi4 < vov60.length; vovi4++) { var vov60D = vov60[vovi4] - vov60Mean; vov60SqSum += vov60D * vov60D; }
      var vov60Std = vov60.length > 0 ? Math.sqrt(vov60SqSum / vov60.length) : 0;
      var vov60CV = vov60Mean > 0 ? Math.round(vov60Std / vov60Mean * 1000) / 1000 : 0;
      // Max/min ATR ratio
      var vovMax = rollingATRs[0], vovMin = rollingATRs[0];
      for (var vovi5 = 1; vovi5 < vovN; vovi5++) { if (rollingATRs[vovi5] > vovMax) vovMax = rollingATRs[vovi5]; if (rollingATRs[vovi5] < vovMin) vovMin = rollingATRs[vovi5]; }
      var vovRange = vovMin > 0 ? Math.round(vovMax / vovMin * 100) / 100 : 0;
      // Regime change count in last 60 days
      var regChanges = 0;
      var rLen = rollingATRs.length;
      var rc60Start = Math.max(0, rLen - 60);
      for (var vovi6 = rc60Start + 1; vovi6 < rLen; vovi6++) {
        var getR = function(v) { var p2 = 0; for (var vi = 0; vi < sortedATRs.length; vi++) { if (v > sortedATRs[vi]) p2++; } p2 = Math.round(p2 / sortedATRs.length * 100); return p2 <= 10 ? 'SQ' : p2 <= 30 ? 'LO' : p2 <= 70 ? 'NO' : p2 <= 90 ? 'EL' : 'HI'; };
        if (getR(rollingATRs[vovi6]) !== getR(rollingATRs[vovi6 - 1])) regChanges++;
      }
    }

    var volRegime = {
      regime: vrRegime, pctile: vrPctile, direction: vrDirection,
      dir_ratio: vrDirRatio, current_atr: vrCurrentATR,
      atr_5d: Math.round(vrATR5 * 1000) / 1000, atr_20d: Math.round(vrATR20 * 1000) / 1000,
      ret_5d: vr5dReturn, days_in_regime: vrDaysInRegime, days: abn,
      vol_stability: vovCV, vol_stability_60d: vov60CV,
      atr_range_ratio: vovRange, regime_changes_60d: regChanges
    };

    // Stage A: Regime classification (uses cand.bars, no extra API calls)
    var regimeBlock = _classifyRegime(allBars, Date.parse(scanDate + 'T00:00:00Z'));

    results.push({
      ticker: cand.ticker, price: Math.round(cand.price * 100) / 100,
      adv_dollars: Math.round(cand.adv), market_cap: cand.market_cap ? Math.round(cand.market_cap) : null,
      ticker_type: TICKER_TYPE_OVERRIDE[cand.ticker] || cand.ticker_type || null,
      yz_vol: Math.round(yzVol * 10) / 10,
      yz_vol_252d: regimeBlock.yz_vol_252d,
      yz_vol_63d: regimeBlock.yz_vol_63d,
      yz_pct_252d: regimeBlock.yz_pct_252d,
      yz_pct_63d: regimeBlock.yz_pct_63d,
      hurst_60d: regimeBlock.hurst_60d,
      autocorr_60d: regimeBlock.autocorr_60d,
      adx_14d: regimeBlock.adx_14d,
      atr_14d_dollar: regimeBlock.atr_14d_dollar,
      atr_14d_pct: regimeBlock.atr_14d_pct,
      atr_7d_dollar: regimeBlock.atr_7d_dollar,
      atr_7d_pct: regimeBlock.atr_7d_pct,
      atr_3d_dollar: regimeBlock.atr_3d_dollar,
      atr_3d_pct: regimeBlock.atr_3d_pct,
      atr_1d_dollar: regimeBlock.atr_1d_dollar,
      atr_1d_pct: regimeBlock.atr_1d_pct,
      vol_med_20d: regimeBlock.vol_med_20d,
      vol_mean_5d: regimeBlock.vol_mean_5d,
      vol_mean_3d: regimeBlock.vol_mean_3d,
      vol_mean_1d: regimeBlock.vol_mean_1d,
      trades_mean_5d: regimeBlock.trades_mean_5d,
      trades_mean_3d: regimeBlock.trades_mean_3d,
      trades_mean_1d: regimeBlock.trades_mean_1d,
      trades_med_20d: regimeBlock.trades_med_20d,
      c2h_10d_pct: regimeBlock.c2h_10d_pct,
      c2h_10d_dollar: regimeBlock.c2h_10d_dollar,
      c2h_5d_pct: regimeBlock.c2h_5d_pct,   c2h_5d_dollar: regimeBlock.c2h_5d_dollar,
      c2h_3d_pct: regimeBlock.c2h_3d_pct,   c2h_3d_dollar: regimeBlock.c2h_3d_dollar,
      c2h_1d_pct: regimeBlock.c2h_1d_pct,   c2h_1d_dollar: regimeBlock.c2h_1d_dollar,
      return_10d_pct: regimeBlock.return_10d_pct,
      return_60d_pct: regimeBlock.return_60d_pct,
      direction_10d: regimeBlock.direction_10d,
      direction_60d: regimeBlock.direction_60d,
      trend_r2_60d: regimeBlock.trend_r2_60d,
      trend_pattern: regimeBlock.trend_pattern,
      regime_vol: regimeBlock.regime_vol,
      regime_trend: regimeBlock.regime_trend,
      regime_label: regimeBlock.regime_label,
      regime_confidence: regimeBlock.regime_confidence,
      regime_source: regimeBlock.regime_source,
      parkinson_vol: Math.round(parkVol * 10) / 10, hurst: Math.round(hurst * 1000) / 1000,
      atr_pct: Math.round(atrPct * 100) / 100, osc_drift_ratio: Math.round(oscDrift * 10) / 10,
      reversal_pct: Math.round(reversalPct * 10) / 10, osc_score: dailyOnlyScore,
      days_sampled: n, scan_date: scanDate,
      daily_close_high_profile: JSON.stringify(dailyCloseHigh),
      daily_low_high_profile: JSON.stringify(dailyLowHigh),
      directional_bias: JSON.stringify(dirBias),
      recovery_profile: JSON.stringify(recovProf),
      pullback_profile: JSON.stringify(pullProf),
      zscore_profile: JSON.stringify(zProf),
      squeeze_profile: JSON.stringify(sqProf),
      range_position: JSON.stringify(rangePos),
      volume_profile: JSON.stringify(volProf),
      volatility_regime: JSON.stringify(volRegime)
    });

    if (ci % 200 === 0) {
      var pct2 = 35 + Math.round((ci / candidates.length) * 25);
      await reportProgress({ mode: 'screener', ticker: 'ALL', status: 'running', progress_pct: pct2, message: 'Daily metrics: ' + ci + '/' + candidates.length + ' stocks' });
    }
  }

  // Step 3b: Fetch 1-min bars for intraday metrics
  console.log('Step 3 complete: ' + results.length + ' stocks with daily metrics');
  console.log('Step 3b: Fetching 1-min intraday bars for ' + results.length + ' stocks...');
  var intradayFrom = days[Math.max(0, days.length - 11)]; // last 10 trading days
  var intradayTo = days[days.length - 1];
  var processed5m = 0;
  var etDateFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' });
  var etHrFmtShared = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hour12: false });
  var etHrShared = function(ms) { var h = parseInt(etHrFmtShared.format(new Date(ms))); return (isNaN(h) || h === 24) ? 0 : h; }; // clamp "24" (midnight in some locales) to 0
  var etMinFmtShared = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: 'numeric', hour12: false });

  for (var ri = 0; ri < results.length; ri++) {
    var res = results[ri];
    try {
      var url5 = 'https://api.polygon.io/v2/aggs/ticker/' + res.ticker + '/range/1/minute/' + intradayFrom + '/' + intradayTo + '?adjusted=true&sort=asc&limit=50000&apiKey=' + POLYGON_KEY;
      var fetchCtrl = new AbortController();
      var fetchTimer = setTimeout(function() { fetchCtrl.abort(); }, 30000);
      var r5 = await fetch(url5, { signal: fetchCtrl.signal });
      clearTimeout(fetchTimer);
      if (!r5.ok) { res.intraday_hurst = null; res.intraday_osc_ratio = null; res.intraday_reversal_rate = null; res.avg_vwap_crossings = null; res.avg_osc_pct = null; res.avg_osc_dollar = null; res.avg_up_osc_dollar = null; res.avg_up_osc_pct = null; res.avg_dn_osc_dollar = null; res.avg_dn_osc_pct = null; res.osc_per_day = null; res.session_metrics = null; res.hourly_atr_profile = null; res.hourly_swing_profile = null; res.hourly_close_high_profile = null; res.hourly_vol_regime = null; res.overlap_ratio = null; res.cycle_density = null; res.minute_swing_profile = null; continue; }
      var d5 = await r5.json();
      var bars5 = dayHoursOnly(d5.results);
      if (bars5.length < 20) { res.intraday_hurst = null; res.intraday_osc_ratio = null; res.intraday_reversal_rate = null; res.avg_vwap_crossings = null; res.avg_osc_pct = null; res.avg_osc_dollar = null; res.avg_up_osc_dollar = null; res.avg_up_osc_pct = null; res.avg_dn_osc_dollar = null; res.avg_dn_osc_pct = null; res.osc_per_day = null; res.session_metrics = null; res.hourly_atr_profile = null; res.hourly_swing_profile = null; res.hourly_close_high_profile = null; res.hourly_vol_regime = null; res.overlap_ratio = null; res.cycle_density = null; res.minute_swing_profile = null; continue; }

      // Compute 1-min returns PER DAY (exclude overnight gaps)
      var dayBarsForReturns = {};
      for (var bi5 = 0; bi5 < bars5.length; bi5++) {
        var bDateR = etDateFmt.format(new Date(bars5[bi5].t));
        if (!dayBarsForReturns[bDateR]) dayBarsForReturns[bDateR] = [];
        dayBarsForReturns[bDateR].push(bars5[bi5]);
      }
      var returns5 = [];
      var dbrKeys = Object.keys(dayBarsForReturns);
      for (var dri = 0; dri < dbrKeys.length; dri++) {
        var dbr = dayBarsForReturns[dbrKeys[dri]];
        for (var bi5 = 1; bi5 < dbr.length; bi5++) {
          if (dbr[bi5 - 1].c > 0) returns5.push(Math.log(dbr[bi5].c / dbr[bi5 - 1].c));
        }
      }

      // Intraday Hurst (R/S on 1-min returns)
      var iHurst = 0.5;
      if (returns5.length >= 20) {
        var iWins = [10, 20, 40, 80, 120, 200];
        var iLogN = [], iLogRS = [];
        for (var wi = 0; wi < iWins.length; wi++) {
          var ws = iWins[wi]; if (ws > returns5.length) continue;
          var rsV = [];
          for (var st = 0; st + ws <= returns5.length; st += ws) {
            var seg = returns5.slice(st, st + ws);
            var mn2 = 0; for (var j = 0; j < seg.length; j++) mn2 += seg[j]; mn2 /= seg.length;
            var cum = 0, mxC = -Infinity, mnC = Infinity, ss = 0;
            for (var j = 0; j < seg.length; j++) { cum += seg[j] - mn2; if (cum > mxC) mxC = cum; if (cum < mnC) mnC = cum; ss += (seg[j] - mn2) * (seg[j] - mn2); }
            var sd = Math.sqrt(ss / seg.length);
            if (sd > 0) rsV.push((mxC - mnC) / sd);
          }
          if (rsV.length > 0) { var avg = 0; for (var j = 0; j < rsV.length; j++) avg += rsV[j]; avg /= rsV.length; iLogN.push(Math.log(ws)); iLogRS.push(Math.log(avg)); }
        }
        if (iLogN.length >= 2) {
          var sX2 = 0, sY2 = 0, sXY2 = 0, sX22 = 0, nP2 = iLogN.length;
          for (var j = 0; j < nP2; j++) { sX2 += iLogN[j]; sY2 += iLogRS[j]; sXY2 += iLogN[j] * iLogRS[j]; sX22 += iLogN[j] * iLogN[j]; }
          var den2 = nP2 * sX22 - sX2 * sX2;
          if (Math.abs(den2) > 1e-12) iHurst = (nP2 * sXY2 - sX2 * sY2) / den2;
          iHurst = Math.max(0, Math.min(1, iHurst));
        }
      }

      // Intraday Oscillation Ratio: sum of |1-min moves| / |net move| per day
      // Group bars by day (ET-aware, reusing etDateFmt from above)
      var dayBars = {};
      for (var bi5 = 0; bi5 < bars5.length; bi5++) {
        var bDate = etDateFmt.format(new Date(bars5[bi5].t));
        if (!dayBars[bDate]) dayBars[bDate] = [];
        dayBars[bDate].push(bars5[bi5]);
      }
      var oscRatios = []; var revRates = []; var vwapCross = [];
      var dayKeys = Object.keys(dayBars);
      for (var dk = 0; dk < dayKeys.length; dk++) {
        var db = dayBars[dayKeys[dk]];
        if (db.length < 5) continue;
        // Oscillation ratio for this day
        var sumAbsMoves = 0; var netMove = Math.abs(db[db.length - 1].c - db[0].o);
        for (var bi5 = 1; bi5 < db.length; bi5++) sumAbsMoves += Math.abs(db[bi5].c - db[bi5 - 1].c);
        oscRatios.push(netMove > 0 ? sumAbsMoves / netMove : sumAbsMoves > 0 ? 99 : 0);
        // Reversal rate for this day
        var revs = 0;
        for (var bi5 = 2; bi5 < db.length; bi5++) {
          var prev = db[bi5 - 1].c - db[bi5 - 2].c;
          var curr = db[bi5].c - db[bi5 - 1].c;
          if ((prev > 0 && curr < 0) || (prev < 0 && curr > 0)) revs++;
        }
        revRates.push(db.length > 2 ? (revs / (db.length - 2)) * 100 : 0);
        // VWAP crossings: compute VWAP then count crosses
        var cumVol = 0, cumPV = 0, crosses = 0, prevSide = 0;
        for (var bi5 = 0; bi5 < db.length; bi5++) {
          cumVol += db[bi5].v || 0; cumPV += ((db[bi5].h + db[bi5].l + db[bi5].c) / 3) * (db[bi5].v || 0);
          var vwap = cumVol > 0 ? cumPV / cumVol : db[bi5].c;
          var side = db[bi5].c >= vwap ? 1 : -1;
          if (prevSide !== 0 && side !== prevSide) crosses++;
          prevSide = side;
        }
        vwapCross.push(crosses);
      }

      var avgOscRatio = 0; if (oscRatios.length > 0) { for (var j = 0; j < oscRatios.length; j++) avgOscRatio += oscRatios[j]; avgOscRatio /= oscRatios.length; }
      var avgRevRate = 0; if (revRates.length > 0) { for (var j = 0; j < revRates.length; j++) avgRevRate += revRates[j]; avgRevRate /= revRates.length; }
      var avgCrossings = 0; if (vwapCross.length > 0) { for (var j = 0; j < vwapCross.length; j++) avgCrossings += vwapCross[j]; avgCrossings /= vwapCross.length; }

      // Expected Completed Excursion (ECE): avg size of each directional run
      // Split into UP (profit opportunity) and DOWN (entry opportunity)
      var upExcursions = [], dnExcursions = [];
      var daysProcessed = 0; // track actual days counted (skip holidays/partial days)
      for (var dk2 = 0; dk2 < dayKeys.length; dk2++) {
        var db2 = dayBars[dayKeys[dk2]];
        if (db2.length < 5) continue;
        daysProcessed++;
        var runStart = db2[0].c;
        var runDir = 0; // 0=none, 1=up, -1=down
        for (var bi6 = 1; bi6 < db2.length; bi6++) {
          var move = db2[bi6].c - db2[bi6 - 1].c;
          var dir = move > 0 ? 1 : move < 0 ? -1 : 0;
          if (dir === 0) continue;
          if (runDir === 0) { runDir = dir; runStart = db2[bi6 - 1].c; }
          else if (dir !== runDir) {
            // Direction reversed — completed excursion
            var excSize = Math.abs(db2[bi6 - 1].c - runStart);
            if (excSize > 0) { if (runDir === 1) upExcursions.push(excSize); else dnExcursions.push(excSize); }
            runStart = db2[bi6 - 1].c;
            runDir = dir;
          }
        }
        // Count the final run-in-progress (previously dropped silently)
        if (runDir !== 0) {
          var finalExc = Math.abs(db2[db2.length - 1].c - runStart);
          if (finalExc > 0) { if (runDir === 1) upExcursions.push(finalExc); else dnExcursions.push(finalExc); }
        }
      }
      var allExcursions = upExcursions.concat(dnExcursions);
      var avgExcDollar = 0;
      if (allExcursions.length > 0) { for (var j = 0; j < allExcursions.length; j++) avgExcDollar += allExcursions[j]; avgExcDollar /= allExcursions.length; }
      var avgExcPct = res.price > 0 ? (avgExcDollar / res.price) * 100 : 0;
      var oscPerDay = daysProcessed > 0 ? Math.round(allExcursions.length / daysProcessed * 10) / 10 : 0;
      var avgUpExc = 0; if (upExcursions.length > 0) { for (var j = 0; j < upExcursions.length; j++) avgUpExc += upExcursions[j]; avgUpExc /= upExcursions.length; }
      var avgDnExc = 0; if (dnExcursions.length > 0) { for (var j = 0; j < dnExcursions.length; j++) avgDnExc += dnExcursions[j]; avgDnExc /= dnExcursions.length; }

      res.intraday_hurst = Math.round(iHurst * 1000) / 1000;
      res.intraday_osc_ratio = Math.round(avgOscRatio * 10) / 10;
      res.intraday_reversal_rate = Math.round(avgRevRate * 10) / 10;
      res.avg_vwap_crossings = Math.round(avgCrossings * 10) / 10;
      res.avg_osc_pct = Math.round(avgExcPct * 1000) / 1000;
      res.avg_osc_dollar = Math.round(avgExcDollar * 100) / 100;
      res.avg_up_osc_dollar = Math.round(avgUpExc * 100) / 100;
      res.avg_up_osc_pct = res.price > 0 ? Math.round(avgUpExc / res.price * 100000) / 1000 : 0;
      res.avg_dn_osc_dollar = Math.round(avgDnExc * 100) / 100;
      res.avg_dn_osc_pct = res.price > 0 ? Math.round(avgDnExc / res.price * 100000) / 1000 : 0;
      res.osc_per_day = oscPerDay;

      // Overlap Ratio computation
      var olapSum = 0, olapCount = 0, gapCount = 0, olapStreakSum = 0, olapStreakCount = 0, curStreak = 0;
      var hrOlap = {}; for (var oh = 4; oh < 20; oh++) { hrOlap[oh] = { sum: 0, n: 0, gaps: 0 }; }
      for (var oi = 1; oi < bars5.length; oi++) {
        var b0 = bars5[oi - 1], b1 = bars5[oi];
        // Skip cross-day pairs (overnight gaps are expected, not relevant)
        if (b1.t - b0.t > 300000) continue; // >5 min gap = different session/day
        var overlap = Math.min(b0.h, b1.h) - Math.max(b0.l, b1.l);
        var combined = Math.max(b0.h, b1.h) - Math.min(b0.l, b1.l);
        var ratio = combined > 0 ? Math.max(0, overlap / combined) : 0;
        olapSum += ratio; olapCount++;
        var oHr = etHrShared(b1.t);
        if (hrOlap[oHr]) { hrOlap[oHr].sum += ratio; hrOlap[oHr].n++; }
        if (overlap <= 0) { gapCount++; if (hrOlap[oHr]) hrOlap[oHr].gaps++; if (curStreak > 0) { olapStreakSum += curStreak; olapStreakCount++; } curStreak = 0; }
        else { curStreak++; }
      }
      if (curStreak > 0) { olapStreakSum += curStreak; olapStreakCount++; }
      var avgOlap = olapCount > 0 ? olapSum / olapCount : 0;
      var gapPct = olapCount > 0 ? gapCount / olapCount * 100 : 0;
      var avgStreak = olapStreakCount > 0 ? olapStreakSum / olapStreakCount : 0;
      var hrOlapArr = [];
      for (var oh2 = 4; oh2 < 20; oh2++) {
        var hd = hrOlap[oh2];
        hrOlapArr.push({ hour: oh2, avg: hd.n > 0 ? Math.round(hd.sum / hd.n * 1000) / 1000 : 0, n: hd.n, gapPct: hd.n > 0 ? Math.round(hd.gaps / hd.n * 1000) / 10 : 0 });
      }
      res.overlap_ratio = JSON.stringify({ avg: Math.round(avgOlap * 1000) / 1000, gapPct: Math.round(gapPct * 10) / 10, avgStreak: Math.round(avgStreak * 10) / 10, hours: hrOlapArr });

      // Cycle Density computation — simulate grid at 4 TP% levels
      var cdLevels = [];
      var cdPcts = [0.0005, 0.001, 0.0015, 0.002]; // 0.05%, 0.10%, 0.15%, 0.20%
      for (var cpi = 0; cpi < cdPcts.length; cpi++) {
        var cdPct = cdPcts[cpi];
        var tpDollar = Math.ceil(res.price * cdPct * 100) / 100; // round up to whole cent
        if (tpDollar < 0.01) tpDollar = 0.01;
        var tpCents = Math.round(tpDollar * 100);
        var effPct = tpDollar / res.price;
        var cdTotal = 0;
        var cdHr = {}; for (var cdh = 4; cdh < 20; cdh++) cdHr[cdh] = 0;
        for (var cdi = 0; cdi < dbrKeys.length; cdi++) {
          var cdb = dayBarsForReturns[dbrKeys[cdi]]; if (cdb.length < 10) continue;
          var cdHeld = {};
          for (var cdbi = 0; cdbi < cdb.length; cdbi++) {
            var cdBar = cdb[cdbi];
            var cdLowC = Math.round(cdBar.l * 100);
            var cdHighC = Math.round(cdBar.h * 100);
            var cdOpenC = Math.round(cdBar.o * 100);
            var cdCloseC = Math.round(cdBar.c * 100);
            var cdBullish = cdCloseC >= cdOpenC;
            var cdBHr = etHrShared(cdBar.t);
            // Check completions: any held level + tpCents <= highC
            var cdKeys = Object.keys(cdHeld);
            for (var cdk = 0; cdk < cdKeys.length; cdk++) {
              var cdLv = parseInt(cdKeys[cdk]);
              if (cdLv + tpCents <= cdHighC) { cdTotal++; if (cdHr[cdBHr] !== undefined) cdHr[cdBHr]++; delete cdHeld[cdLv]; }
            }
            // New buys: from entry point down to low
            var cdEntry = cdBullish ? cdOpenC - 1 : cdHighC - 1;
            for (var cdLv2 = cdEntry; cdLv2 >= cdLowC; cdLv2--) { if (cdHeld[cdLv2] === undefined) cdHeld[cdLv2] = true; }
          }
        }
        var cdHrArr = [];
        for (var cdh2 = 4; cdh2 < 20; cdh2++) cdHrArr.push(cdHr[cdh2]);
        cdLevels.push({ pct: cdPct, tp: tpDollar, eff: Math.round(effPct * 100000) / 100000, cycles: cdTotal, hr: cdHrArr });
      }
      res.cycle_density = JSON.stringify({ levels: cdLevels, days: dbrKeys.length, bars: bars5.length });

      // Per-session metrics
      var sessionDefs = {pre:[4,0,9,30],rth:[9,30,16,0],post:[16,0,20,0],night:[20,0,24,0],morning:[0,0,4,0]};
      var sesKeys = Object.keys(sessionDefs);
      var sesMetrics = {};
      var etFmt2 = etMinFmtShared;
      for (var si = 0; si < sesKeys.length; si++) {
        var sk = sesKeys[si]; var sd2 = sessionDefs[sk];
        var startMin = sd2[0] * 60 + sd2[1]; var endMin = sd2[2] * 60 + sd2[3];
        // Filter bars to this session
        var sesBars = [];
        for (var bi7 = 0; bi7 < bars5.length; bi7++) {
          var bTime = etFmt2.format(new Date(bars5[bi7].t));
          var bParts = bTime.split(':'); var bH = parseInt(bParts[0]) || 0; var bM = parseInt(bParts[1]) || 0;
          var bMin = bH * 60 + bM;
          if (bMin >= startMin && bMin < endMin) sesBars.push(bars5[bi7]);
        }
        if (sesBars.length < 5) { sesMetrics[sk] = {bars:sesBars.length}; continue; }
        // Hurst on session bars
        var sRet = []; for (var j = 1; j < sesBars.length; j++) if (sesBars[j-1].c > 0) sRet.push(Math.log(sesBars[j].c / sesBars[j-1].c));
        var sH = 0.5;
        if (sRet.length >= 16) {
          var sWins = sRet.length >= 100 ? [10, 20, 40, 80] : [8, 12, 16, 20]; var sLN = [], sLR = [];
          for (var wi = 0; wi < sWins.length; wi++) {
            var ws = sWins[wi]; if (ws > sRet.length) continue;
            var rsV = [];
            for (var st = 0; st + ws <= sRet.length; st += ws) {
              var seg = sRet.slice(st, st + ws); var mn2 = 0; for (var j = 0; j < seg.length; j++) mn2 += seg[j]; mn2 /= seg.length;
              var cum = 0, mxC = -Infinity, mnC = Infinity, ss = 0;
              for (var j = 0; j < seg.length; j++) { cum += seg[j] - mn2; if (cum > mxC) mxC = cum; if (cum < mnC) mnC = cum; ss += (seg[j] - mn2) * (seg[j] - mn2); }
              var sd3 = Math.sqrt(ss / seg.length); if (sd3 > 0) rsV.push((mxC - mnC) / sd3);
            }
            if (rsV.length > 0) { var avg = 0; for (var j = 0; j < rsV.length; j++) avg += rsV[j]; avg /= rsV.length; sLN.push(Math.log(ws)); sLR.push(Math.log(avg)); }
          }
          if (sLN.length >= 2) { var sx = 0, sy = 0, sxy = 0, sx2 = 0, np = sLN.length; for (var j = 0; j < np; j++) { sx += sLN[j]; sy += sLR[j]; sxy += sLN[j] * sLR[j]; sx2 += sLN[j] * sLN[j]; } var dn = np * sx2 - sx * sx; if (Math.abs(dn) > 1e-12) sH = (np * sxy - sx * sy) / dn; sH = Math.max(0, Math.min(1, sH)); }
        }
        // Osc ratio, reversals, VWAP crossings, ECE per session-day
        var sOscR = [], sRevR = [], sVX = [], sExc = [], sUpExc = [], sDnExc = [];
        // Group session bars by day
        var sDayBars = {};
        for (var j = 0; j < sesBars.length; j++) { var dd = etDateFmt.format(new Date(sesBars[j].t)); if (!sDayBars[dd]) sDayBars[dd] = []; sDayBars[dd].push(sesBars[j]); }
        var sDaysProcessed = 0;
        var sDayKeys = Object.keys(sDayBars);
        for (var dki = 0; dki < sDayKeys.length; dki++) {
          var sdb = sDayBars[sDayKeys[dki]]; if (sdb.length < 3) continue;
          sDaysProcessed++;
          var sam = 0, snm = Math.abs(sdb[sdb.length-1].c - sdb[0].o);
          for (var j = 1; j < sdb.length; j++) sam += Math.abs(sdb[j].c - sdb[j-1].c);
          sOscR.push(snm > 0 ? sam / snm : sam > 0 ? 99 : 0);
          var sr = 0; for (var j = 2; j < sdb.length; j++) { var p2 = sdb[j-1].c - sdb[j-2].c, c2 = sdb[j].c - sdb[j-1].c; if ((p2>0&&c2<0)||(p2<0&&c2>0)) sr++; }
          sRevR.push(sdb.length > 2 ? (sr/(sdb.length-2))*100 : 0);
          var cv = 0, cpv = 0, cx = 0, ps = 0;
          for (var j = 0; j < sdb.length; j++) { cv += sdb[j].v||0; cpv += ((sdb[j].h+sdb[j].l+sdb[j].c)/3)*(sdb[j].v||0); var vw = cv>0?cpv/cv:sdb[j].c; var ss2 = sdb[j].c>=vw?1:-1; if (ps!==0&&ss2!==ps) cx++; ps = ss2; }
          sVX.push(cx);
          var rs2 = sdb[0].c, rd2 = 0;
          for (var j = 1; j < sdb.length; j++) { var mv = sdb[j].c - sdb[j-1].c; var dr = mv>0?1:mv<0?-1:0; if (dr===0) continue; if (rd2===0) { rd2=dr; rs2=sdb[j-1].c; } else if (dr!==rd2) { var ex = Math.abs(sdb[j-1].c - rs2); if (ex>0) { sExc.push(ex); if (rd2===1) sUpExc.push(ex); else sDnExc.push(ex); } rs2=sdb[j-1].c; rd2=dr; } }
          // Count final run-in-progress (was dropped silently)
          if (rd2 !== 0) { var fex = Math.abs(sdb[sdb.length-1].c - rs2); if (fex>0) { sExc.push(fex); if (rd2===1) sUpExc.push(fex); else sDnExc.push(fex); } }
        }
        var aOR = 0; if (sOscR.length) { for (var j = 0; j < sOscR.length; j++) aOR += sOscR[j]; aOR /= sOscR.length; }
        var aRR = 0; if (sRevR.length) { for (var j = 0; j < sRevR.length; j++) aRR += sRevR[j]; aRR /= sRevR.length; }
        var aVX = 0; if (sVX.length) { for (var j = 0; j < sVX.length; j++) aVX += sVX[j]; aVX /= sVX.length; }
        var aED = 0; if (sExc.length) { for (var j = 0; j < sExc.length; j++) aED += sExc[j]; aED /= sExc.length; }
        var aUE = 0; if (sUpExc.length) { for (var j = 0; j < sUpExc.length; j++) aUE += sUpExc[j]; aUE /= sUpExc.length; }
        var aDnE = 0; if (sDnExc.length) { for (var j = 0; j < sDnExc.length; j++) aDnE += sDnExc[j]; aDnE /= sDnExc.length; }
        var aEP = res.price > 0 ? (aED / res.price) * 100 : 0;
        var sOscPerDay = sDaysProcessed > 0 ? Math.round(sExc.length / sDaysProcessed * 10) / 10 : 0;
        sesMetrics[sk] = { bars: sesBars.length, hurst: Math.round(sH*1000)/1000, osc_ratio: Math.round(aOR*10)/10, rev_rate: Math.round(aRR*10)/10, vx: Math.round(aVX*10)/10, osc_pct: Math.round(aEP*1000)/1000, osc_dollar: Math.round(aED*100)/100, up_osc_dollar: Math.round(aUE*100)/100, dn_osc_dollar: Math.round(aDnE*100)/100, osc_per_day: sOscPerDay };
      }
      res.session_metrics = JSON.stringify(sesMetrics);

      // Hourly ATR profile: ATR% per hour (4-19) averaged across days
      var hourlyAtr = {};
      var etHrFmt = etHrFmtShared; // alias — use etHrShared() for safe parsing
      // Group bars by ET date + hour
      var hrDayData = {}; // key: "h" -> [{date, high, low}]
      for (var bi8 = 0; bi8 < bars5.length; bi8++) {
        var bTs = new Date(bars5[bi8].t);
        var bHr = etHrShared(bTs.getTime ? bTs.getTime() : new Date(bTs).getTime());
        var bDt = etDateFmt.format(bTs);
        var hdk = bHr + '_' + bDt;
        if (!hrDayData[hdk]) hrDayData[hdk] = { hr: bHr, date: bDt, high: -Infinity, low: Infinity, close: 0 };
        if (bars5[bi8].h > hrDayData[hdk].high) hrDayData[hdk].high = bars5[bi8].h;
        if (bars5[bi8].l < hrDayData[hdk].low) hrDayData[hdk].low = bars5[bi8].l;
        hrDayData[hdk].close = bars5[bi8].c; // last bar's close = hour close
      }
      // Average ATR% per hour across days
      var hrAtrSums = {}; var hrAtrCounts = {};
      var hdKeys = Object.keys(hrDayData);
      for (var hdi = 0; hdi < hdKeys.length; hdi++) {
        var hd = hrDayData[hdKeys[hdi]];
        if (hd.high <= 0 || hd.low <= 0 || hd.high === -Infinity) continue;
        var hAtr = (hd.high - hd.low) / hd.low * 100;
        if (!hrAtrSums[hd.hr]) { hrAtrSums[hd.hr] = 0; hrAtrCounts[hd.hr] = 0; }
        hrAtrSums[hd.hr] += hAtr;
        hrAtrCounts[hd.hr]++;
      }
      for (var h = 4; h < 20; h++) {
        hourlyAtr[h] = hrAtrCounts[h] ? Math.round(hrAtrSums[h] / hrAtrCounts[h] * 1000) / 1000 : 0;
      }
      res.hourly_atr_profile = JSON.stringify(hourlyAtr);

      // Hourly Volatility Regime: per-hour ATR% arrays for regime classification
      var hrDayATRs = {}; // key: hour -> [{date, atr}] sorted by date
      for (var hri = 0; hri < hdKeys.length; hri++) {
        var hrd = hrDayData[hdKeys[hri]];
        if (hrd.high <= 0 || hrd.low <= 0 || hrd.high === -Infinity) continue;
        var hrAtr2 = (hrd.high - hrd.low) / hrd.low * 100;
        if (!hrDayATRs[hrd.hr]) hrDayATRs[hrd.hr] = [];
        hrDayATRs[hrd.hr].push({ date: hrd.date, atr: hrAtr2 });
      }
      // Sort each hour's entries by date
      var hrRegime = {};
      var hottestHr = -1, hottestRatio = 0, coolestHr = -1, coolestRatio = 999;
      var expandingCount = 0, contractingCount = 0;
      for (var h3 = 4; h3 < 20; h3++) {
        var hArr = hrDayATRs[h3];
        if (!hArr || hArr.length < 3) { hrRegime[h3] = { avg: 0, last: 0, ratio: 1, trend: 'STABLE', pctile: 50, n: 0 }; continue; }
        hArr.sort(function(a2, b2) { return a2.date < b2.date ? -1 : a2.date > b2.date ? 1 : 0; });
        var hSum = 0; for (var hi = 0; hi < hArr.length; hi++) hSum += hArr[hi].atr;
        var hAvg = hSum / hArr.length;
        var hLast = hArr[hArr.length - 1].atr;
        var hRatio = hAvg > 0 ? Math.round(hLast / hAvg * 100) / 100 : 1;
        // Percentile of last day within this hour's history
        var hSorted = hArr.map(function(x){return x.atr;}).sort(function(a2,b2){return a2-b2;});
        var hRank = 0; for (var hi2 = 0; hi2 < hSorted.length; hi2++) { if (hLast > hSorted[hi2]) hRank++; }
        var hPctile = Math.round(hRank / hSorted.length * 100);
        // Trend: last 3 vs first portion
        var hTrend = 'STABLE';
        var hAvg3 = hLast;
        if (hArr.length >= 3) {
          hAvg3 = (hArr[hArr.length - 3].atr + hArr[hArr.length - 2].atr + hArr[hArr.length - 1].atr) / 3;
          var prev2avg = (hArr[hArr.length - 3].atr + hArr[hArr.length - 2].atr) / 2;
          if (prev2avg > 0) {
            var tRatio = hLast / prev2avg;
            if (tRatio >= 1.2) hTrend = 'EXPANDING';
            else if (tRatio <= 0.8) hTrend = 'CONTRACTING';
          }
        }
        hrRegime[h3] = { avg: Math.round(hAvg * 1000) / 1000, avg3: Math.round(hAvg3 * 1000) / 1000, last: Math.round(hLast * 1000) / 1000, ratio: hRatio, trend: hTrend, pctile: hPctile, n: hArr.length };
        if (hRatio > hottestRatio) { hottestRatio = hRatio; hottestHr = h3; }
        if (hRatio < coolestRatio) { coolestRatio = hRatio; coolestHr = h3; }
        if (hTrend === 'EXPANDING') expandingCount++;
        if (hTrend === 'CONTRACTING') contractingCount++;
      }
      res.hourly_vol_regime = JSON.stringify({
        hours: hrRegime,
        hottest_hr: hottestHr, hottest_ratio: Math.round(hottestRatio * 100) / 100,
        coolest_hr: coolestHr, coolest_ratio: Math.round(coolestRatio * 100) / 100,
        expanding_hrs: expandingCount, contracting_hrs: contractingCount
      });

      // Low to Next High Swing %: prev hour low → next hour high
      var swingSums = {}; var swingCounts = {};
      // hrDayData keys are "h_date", group by date to get hour pairs
      var swingDays = {};
      var hdkAll = Object.keys(hrDayData);
      for (var si2 = 0; si2 < hdkAll.length; si2++) {
        var hdd = hrDayData[hdkAll[si2]];
        if (!swingDays[hdd.date]) swingDays[hdd.date] = {};
        swingDays[hdd.date][hdd.hr] = { high: hdd.high, low: hdd.low, close: hdd.close };
      }
      var swDayKeys = Object.keys(swingDays).sort(); // chronological order
      // Compute per-day per-hour swing data
      var swDaySwings = []; // [{date, swings: {4: pct, 5: pct, ...}}]
      for (var sdi = 0; sdi < swDayKeys.length; sdi++) {
        var dayHrs = swingDays[swDayKeys[sdi]];
        var daySwing = {};
        for (var h2 = 4; h2 < 19; h2++) {
          if (dayHrs[h2] && dayHrs[h2 + 1] && dayHrs[h2].low > 0) {
            daySwing[h2] = (dayHrs[h2 + 1].high - dayHrs[h2].low) / dayHrs[h2].low * 100;
          }
        }
        swDaySwings.push({ date: swDayKeys[sdi], swings: daySwing });
      }
      // Multi-lookback windows
      var swWindows = [2, 3, 5, 10];
      var hourlySwing = {};
      for (var swi = 0; swi < swWindows.length; swi++) {
        var w = swWindows[swi];
        var subset = swDaySwings.length > w ? swDaySwings.slice(-w) : swDaySwings;
        var wSums = {}; var wCounts = {};
        for (var si3 = 0; si3 < subset.length; si3++) {
          var ds = subset[si3].swings;
          for (var h3 = 4; h3 < 19; h3++) {
            if (ds[h3] !== undefined) {
              if (!wSums[h3]) { wSums[h3] = 0; wCounts[h3] = 0; }
              wSums[h3] += ds[h3]; wCounts[h3]++;
            }
          }
        }
        var wProfile = {};
        for (var h3 = 4; h3 < 20; h3++) {
          wProfile[h3] = wCounts[h3] ? Math.round(wSums[h3] / wCounts[h3] * 1000) / 1000 : 0;
        }
        wProfile._n = subset.length;
        hourlySwing[String(w)] = wProfile;
      }
      res.hourly_swing_profile = JSON.stringify(hourlySwing);

      // Minute Bar Low-to-Next-Bar-High: bar[i].low → bar[i+1].high per ET hour
      try {
        var minSwWindows = [2, 3, 5, 10];
        var minuteSwing = {};
        var minSwDayMap = {};
        var minTotalPairs = 0;
        for (var mbi = 0; mbi < bars5.length - 1; mbi++) {
          var mb = bars5[mbi], mb2 = bars5[mbi + 1];
          var mDate = etDateFmt.format(new Date(mb.t));
          var mDate2 = etDateFmt.format(new Date(mb2.t));
          if (mDate !== mDate2) continue;
          if (!mb.l || mb.l <= 0) continue;
          var mHr = etHrShared(mb.t);
          var mSwPct = (mb2.h - mb.l) / mb.l * 100;
          if (!minSwDayMap[mDate]) minSwDayMap[mDate] = {};
          if (!minSwDayMap[mDate][mHr]) minSwDayMap[mDate][mHr] = [];
          minSwDayMap[mDate][mHr].push(mSwPct);
          minTotalPairs++;
        }
        var minSwDays = Object.keys(minSwDayMap).sort();
        for (var mwi = 0; mwi < minSwWindows.length; mwi++) {
          var mw = minSwWindows[mwi];
          var mSubset = minSwDays.length > mw ? minSwDays.slice(-mw) : minSwDays;
          var mHrSums = {}; var mHrCounts = {};
          for (var msi = 0; msi < mSubset.length; msi++) {
            var mDay = minSwDayMap[mSubset[msi]];
            for (var mh = 0; mh < 24; mh++) {
              var mArr = mDay[mh];
              if (!mArr || !mArr.length) continue;
              if (!mHrSums[mh]) { mHrSums[mh] = 0; mHrCounts[mh] = 0; }
              for (var mai = 0; mai < mArr.length; mai++) { mHrSums[mh] += mArr[mai]; mHrCounts[mh]++; }
            }
          }
          var mProfile = {};
          for (var mh2 = 0; mh2 < 24; mh2++) {
            mProfile[mh2] = mHrCounts[mh2] ? Math.round(mHrSums[mh2] / mHrCounts[mh2] * 1000) / 1000 : 0;
          }
          mProfile._n = mSubset.length;
          mProfile._pairs = minTotalPairs;
          minuteSwing[String(mw)] = mProfile;
        }
        res.minute_swing_profile = JSON.stringify(minuteSwing);
        if (ri % 100 === 0) console.log('  [min_swing] ' + res.ticker + ': ' + minSwDays.length + ' days, ' + minTotalPairs + ' pairs → OK');
      } catch (eMin) { res.minute_swing_profile = null; console.log('  WARN: minute_swing_profile failed for ' + res.ticker + ': ' + eMin.message); }
      var chSums = {}; var chCounts = {};
      for (var sdi2 = 0; sdi2 < swDayKeys.length; sdi2++) {
        var dayHrs2 = swingDays[swDayKeys[sdi2]];
        for (var h3 = 4; h3 < 19; h3++) {
          if (dayHrs2[h3] && dayHrs2[h3 + 1] && dayHrs2[h3].close > 0) {
            var chPct = (dayHrs2[h3 + 1].high - dayHrs2[h3].close) / dayHrs2[h3].close * 100;
            if (!chSums[h3]) { chSums[h3] = 0; chCounts[h3] = 0; }
            chSums[h3] += chPct;
            chCounts[h3]++;
          }
        }
      }
      var hourlyCloseHigh = {};
      for (var h3 = 4; h3 < 20; h3++) {
        hourlyCloseHigh[h3] = chCounts[h3] ? Math.round(chSums[h3] / chCounts[h3] * 1000) / 1000 : 0;
      }
      res.hourly_close_high_profile = JSON.stringify(hourlyCloseHigh);

      // Compute per-hour ATR% averaged across days
      var hourlyAtr = {};
      for (var hh = 4; hh < 20; hh++) {
        var hourDayAtrs = [];
        var dkArr = Object.keys(dayBars);
        for (var dki2 = 0; dki2 < dkArr.length; dki2++) {
          var dayB = dayBars[dkArr[dki2]];
          // Filter bars for this hour using ET
          var hBars = [];
          for (var bi8 = 0; bi8 < dayB.length; bi8++) {
            var bTime2 = etFmt2.format(new Date(dayB[bi8].t));
            var bH2 = parseInt(bTime2.split(':')[0]) || 0;
            if (bH2 === hh) hBars.push(dayB[bi8]);
          }
          if (hBars.length >= 2) {
            var hHigh = -Infinity, hLow = Infinity;
            for (var bi9 = 0; bi9 < hBars.length; bi9++) {
              if (hBars[bi9].h > hHigh) hHigh = hBars[bi9].h;
              if (hBars[bi9].l < hLow) hLow = hBars[bi9].l;
            }
            var hOpen = hBars[0].o;
            if (hOpen > 0) hourDayAtrs.push(((hHigh - hLow) / hOpen) * 100);
          }
        }
        var avgHAtr = 0;
        if (hourDayAtrs.length > 0) { for (var j = 0; j < hourDayAtrs.length; j++) avgHAtr += hourDayAtrs[j]; avgHAtr /= hourDayAtrs.length; }
        hourlyAtr[hh] = Math.round(avgHAtr * 1000) / 1000;
      }

      // Recalculate Oscillation Score with intraday metrics weighted heavily
      var iHurstScore = Math.max(0, Math.min(100, (0.5 - iHurst) * 200 + 50));
      var dHurstScore = Math.max(0, Math.min(100, (0.5 - res.hurst) * 200 + 50));
      var atrS = Math.min(100, res.atr_pct * 20);
      var iOscS = Math.min(100, avgOscRatio * 8);
      var dOscS = Math.min(100, res.osc_drift_ratio * 10);
      var iRevS = Math.min(100, avgRevRate * 2);
      var crossS = Math.min(100, avgCrossings * 5);
      res.osc_score = Math.round((iHurstScore * 0.25 + dHurstScore * 0.10 + atrS * 0.15 + iOscS * 0.20 + dOscS * 0.05 + iRevS * 0.10 + crossS * 0.10 + Math.min(100, res.yz_vol * 1.5) * 0.05) * 10) / 10;

      processed5m++;
    } catch (e) { res.intraday_hurst = null; res.intraday_osc_ratio = null; res.intraday_reversal_rate = null; res.avg_vwap_crossings = null; res.avg_osc_pct = null; res.avg_osc_dollar = null; res.avg_up_osc_dollar = null; res.avg_up_osc_pct = null; res.avg_dn_osc_dollar = null; res.avg_dn_osc_pct = null; res.osc_per_day = null; res.session_metrics = null; res.hourly_atr_profile = null; res.hourly_swing_profile = null; res.hourly_close_high_profile = null; res.hourly_vol_regime = null; res.overlap_ratio = null; res.cycle_density = null; res.minute_swing_profile = null; }

    if (ri % 50 === 0) {
      console.log('  Intraday: ' + ri + '/' + results.length + ' (' + processed5m + ' with data)');
      var pct3 = 60 + Math.round((ri / results.length) * 30);
      await reportProgress({ mode: 'screener', ticker: 'ALL', status: 'running', progress_pct: pct3, message: 'Intraday 1-min: ' + ri + '/' + results.length + ' (' + processed5m + ' with data)' });
    }
    if (ri % 5 === 0) await sleep(100); // rate limiting
  }
  console.log('Intraday data: ' + processed5m + '/' + results.length + ' stocks');

  // Sort by oscillation score
  results.sort(function(a, b) { return b.osc_score - a.osc_score; });
  console.log('\nTop 20 Oscillation Candidates:');
  for (var ri = 0; ri < Math.min(20, results.length); ri++) {
    var r = results[ri];
    console.log('  ' + (ri + 1) + '. ' + r.ticker + ' $' + r.price + ' | Score: ' + r.osc_score + ' | dH: ' + r.hurst + ' iH: ' + (r.intraday_hurst||'--') + ' | ATR: ' + r.atr_pct + '% | iOsc: ' + (r.intraday_osc_ratio||'--') + ' | VWAP-X: ' + (r.avg_vwap_crossings||'--'));
  }

  // Step 4: Save to Supabase
  await reportProgress({ mode: 'screener', ticker: 'ALL', status: 'running', progress_pct: 90, message: 'Saving ' + results.length + ' results...' });
  var delR = await fetch(SB_URL + '/rest/v1/cached_oscillation_screener?scan_date=eq.' + scanDate, { method: 'DELETE', headers: Object.assign({}, sbHeaders(), { 'Prefer': 'return=minimal' }) });
  if (!delR.ok) {
    var delErr = await delR.text();
    console.log('WARN: DELETE failed (' + delR.status + '): ' + delErr.slice(0, 200) + ' — proceeding with upsert anyway');
    // Safe since Sep 25 2026: the saves below name on_conflict=ticker,scan_date. Before that, merge-duplicates
    // merged on the surrogate PK `id` (never in the payload), so a failed DELETE turned every insert into a
    // 409 against UNIQUE(ticker,scan_date); the 2,500 one-row retries then ran past the job timeout and the
    // run died at "running 90%" with no final status (Sep 25 02:23 run).
  } else {
    console.log('DELETE scan_date=' + scanDate + ' OK — cleared previous rows');
  }
  await sleep(500); // Give Supabase time to process DELETE before inserting
  // Clear previous run's debug log
  try { await fetch(SB_URL + '/rest/v1/extvol_debug_log?id=gt.0', { method: 'DELETE', headers: sbHeaders() }); } catch (e) {}
  var debugLog = async function (tk, step, detail) {
    try { await fetch(SB_URL + '/rest/v1/extvol_debug_log', { method: 'POST', headers: sbHeaders(), body: JSON.stringify({ ticker: tk, step: step, detail: detail.slice(0, 1500) }) }); } catch (e) {}
  };

  var savedCount = 0, failedCount = 0, batchFailures = 0, poisonLogged = 0;
  var minSwingCount = results.filter(function(r) { return r.minute_swing_profile != null; }).length;
  console.log('Save starting: ' + results.length + ' rows, ' + minSwingCount + ' with minute_swing_profile');
  var BATCH_SIZE = 50;
  for (var bi = 0; bi < results.length; bi += BATCH_SIZE) {
    var batch = results.slice(bi, bi + BATCH_SIZE);
    if (bi > 0) await sleep(100); // breathing room for Supabase between batches
    var saveR = await fetch(SB_URL + '/rest/v1/cached_oscillation_screener?on_conflict=ticker,scan_date', { method: 'POST', headers: Object.assign({}, sbHeaders(), { 'Prefer': 'resolution=merge-duplicates,return=minimal' }), body: JSON.stringify(batch) });
    if (saveR.ok) {
      savedCount += batch.length;
      continue;
    }

    // Batch failed - capture context
    var errTxt = await saveR.text();
    batchFailures++;
    var msg = 'Batch ' + bi + '-' + (bi + batch.length) + ' status=' + saveR.status + ' err=' + errTxt.slice(0, 800);
    console.log('  ' + msg);
    if (batchFailures <= 3) {
      await debugLog('BATCH', 'batch_fail', msg);
      // Log the first row's column names + value types to spot schema mismatches
      if (batch[0]) {
        var sampleKeys = Object.keys(batch[0]).map(function (k) { var v = batch[0][k]; var t = v === null ? 'null' : typeof v; var s = (t === 'string' && v.length > 40) ? (v.slice(0, 40) + '...') : v; return k + '=' + JSON.stringify(s) + '(' + t + ')'; }).join(', ');
        await debugLog('BATCH', 'batch_sample', 'firstTicker=' + batch[0].ticker + ' | ' + sampleKeys.slice(0, 1500));
      }
    }

    // ALWAYS retry one row at a time so failures don't block the rest of the batch
    for (var ri = 0; ri < batch.length; ri++) {
      var oneR = await fetch(SB_URL + '/rest/v1/cached_oscillation_screener?on_conflict=ticker,scan_date', { method: 'POST', headers: Object.assign({}, sbHeaders(), { 'Prefer': 'resolution=merge-duplicates,return=minimal' }), body: JSON.stringify([batch[ri]]) });
      if (oneR.ok) {
        savedCount++;
      } else {
        failedCount++;
        if (poisonLogged < 20) {
          var oneErr = await oneR.text();
          var poisonMsg = 'http=' + oneR.status + ' err=' + oneErr.slice(0, 600);
          console.log('  POISON: ' + batch[ri].ticker + ' ' + poisonMsg);
          await debugLog(batch[ri].ticker, 'poison', poisonMsg);
          poisonLogged++;
        }
      }
    }
  }
  console.log('Save complete: ' + savedCount + ' saved, ' + failedCount + ' failed of ' + results.length + ' (' + batchFailures + ' batch failures, ' + poisonLogged + ' poison rows logged)');
  await debugLog('SUMMARY', 'final', 'saved=' + savedCount + ' failed=' + failedCount + ' total=' + results.length + ' batchFailures=' + batchFailures + ' poisonLogged=' + poisonLogged);
  await reportProgress({ mode: 'screener', ticker: 'ALL', status: 'complete', progress_pct: 100, message: 'Screener complete: ' + savedCount + '/' + results.length + ' saved' + (failedCount > 0 ? ' (' + failedCount + ' failed - see extvol_debug_log)' : '') + '. Top: ' + (results[0] ? results[0].ticker + ' (' + results[0].osc_score + ')' : 'none') });
}

// ── BACKFILL MARKET CAP for existing screener data ──────
// ─────────────────────────────────────────────────────────────────────────────
// SECTOR REFRESH (nightly): refresh prices for the whole tradable universe in
// market_universe_full, recompute ETF/fund sizes (shares × fresh price), and
// re-anchor company market caps from Polygon detail. Universe membership, SIC
// codes, CIKs and GICS classification are treated as static (rebuilt separately).
//
// Cost profile: 1 grouped-bars call for all ~12k prices, then ~9 batches of 600
// detail calls for the ~5.3k companies (≈5-6 min). ETFs use stored shares, so no
// per-ETF calls. Reads the app via the get_sector_overview RPC afterward — no app
// change needed; the page just picks up fresh numbers on next (cache-busted) load.
// ─────────────────────────────────────────────────────────────────────────────
async function runSectorRefresh() {
  // Concurrent-run guard FIRST (before writing our own 'running' status, so we don't detect ourselves)
  try {
    var lockR = await fetch(SB_URL + '/rest/v1/pipeline_status?mode=eq.sector-refresh&status=eq.running&select=started_at&order=started_at.desc&limit=3', { headers: sbHeaders() });
    if (lockR.ok) {
      var lockRows = await lockR.json();
      for (var li = 0; li < lockRows.length; li++) {
        var ageSec = (Date.now() - new Date(lockRows[li].started_at).getTime()) / 1000;
        if (ageSec < 3600) {
          console.log('Another sector-refresh appears to be running (' + Math.round(ageSec) + 's ago). Aborting.');
          return;
        }
      }
    }
  } catch (e) { console.log('Concurrent-run check failed (continuing): ' + e.message); }

  await reportProgress({ mode: 'sector-refresh', ticker: 'ALL', status: 'running', progress_pct: 0, message: 'Starting sector universe refresh...' });

  // ── Step 1: fresh prices for the whole market via grouped daily bars ────────
  // Try the last few weekdays until one returns results (skips weekends/holidays;
  // Polygon Basic can 403 today's data, so start from yesterday).
  await reportProgress({ mode: 'sector-refresh', ticker: 'ALL', status: 'running', progress_pct: 5, message: 'Fetching grouped daily bars...' });
  var priceMap = {};        // ticker -> close
  var usedDate = null;
  var d = new Date(); d.setDate(d.getDate() - 1);
  for (var attempt = 0; attempt < 7 && !usedDate; attempt++) {
    var dow = d.getDay();
    if (dow === 0 || dow === 6) { d.setDate(d.getDate() - 1); continue; }
    var date = d.toISOString().slice(0, 10);
    try {
      var url = 'https://api.polygon.io/v2/aggs/grouped/locale/us/market/stocks/' + date + '?adjusted=true&apiKey=' + POLYGON_KEY;
      var ctrl = new AbortController();
      var timer = setTimeout(function () { ctrl.abort(); }, 30000);
      var r = await fetch(url, { signal: ctrl.signal });
      clearTimeout(timer);
      if (r.ok) {
        var body = await r.json();
        if (body.results && body.results.length > 100) {
          for (var i = 0; i < body.results.length; i++) {
            var bar = body.results[i];
            if (bar.T && bar.c) priceMap[bar.T] = bar.c;
          }
          usedDate = date;
          console.log('Grouped bars ' + date + ': ' + body.results.length + ' tickers priced');
        }
      } else {
        console.log('Grouped bars ' + date + ': HTTP ' + r.status);
      }
    } catch (e) { console.log('Grouped bars ' + date + ' error: ' + e.message); }
    d.setDate(d.getDate() - 1);
  }
  if (!usedDate) {
    await reportProgress({ mode: 'sector-refresh', ticker: 'ALL', status: 'error', progress_pct: 0, message: 'No grouped-bars data returned for any recent trading day.' });
    return;
  }
  var pricedTickers = Object.keys(priceMap);
  console.log('Priced ' + pricedTickers.length + ' tickers as of ' + usedDate);

  // ── Step 2: load the current universe (ticker, type, shares) ────────────────
  await reportProgress({ mode: 'sector-refresh', ticker: 'ALL', status: 'running', progress_pct: 20, message: 'Loading universe...' });
  var universe = await sbFetchPaginated('market_universe_full?select=ticker,type,shares_outstanding,shares_as_of,price');
  console.log('Universe rows: ' + universe.length);
  var byTicker = {};
  for (var u = 0; u < universe.length; u++) byTicker[universe[u].ticker] = universe[u];
  var writeFailed = 0;                          // rows PostgREST refused, across every step (reported at the end)
  var todayEt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());   // shares_as_of

  // ── Step 3: write fresh prices + recompute ETF/fund sizes (shares × price) ──
  // Companies get price now; their market_cap is re-anchored in Step 4.
  // PostgREST needs every object of a bulk insert to carry the same keys (PGRST102). Until Nov 25 2026 fund rows (with
  // market_cap) and price-only rows went out mixed in one list, and the failure count sbUpsert returns was ignored: from
  // 20 Oct no fund row with a share count was written at all (0 of 5,711), and the job still said "complete". Two
  // uniform lists now, failures counted.
  var ETF_TYPES = { ETF: 1, FUND: 1, ETV: 1, ETN: 1, ETS: 1, SP: 1 };
  var priceRows = [], fundRows = [];
  for (var t = 0; t < universe.length; t++) {
    var row = universe[t];
    var px = priceMap[row.ticker];
    if (px == null) continue;
    var nowIso = new Date().toISOString();
    if (ETF_TYPES[row.type] && row.shares_outstanding) {
      fundRows.push({ ticker: row.ticker, price: px, market_cap: Math.round(row.shares_outstanding * px), updated_at: nowIso });   // ≈ AUM
    } else {
      priceRows.push({ ticker: row.ticker, price: px, updated_at: nowIso });
    }
  }
  await reportProgress({ mode: 'sector-refresh', ticker: 'ALL', status: 'running', progress_pct: 35, message: 'Writing ' + (priceRows.length + fundRows.length) + ' prices + ETF sizes...' });
  writeFailed += await sbUpsert('market_universe_full', priceRows, 'ticker');
  writeFailed += await sbUpsert('market_universe_full', fundRows, 'ticker');
  console.log('Updated price for ' + (priceRows.length + fundRows.length) + ' tickers; ' + fundRows.length + ' ETF/fund sizes recomputed; ' + writeFailed + ' rows refused.');

  // ── Step 4: re-anchor company (CS/ADRC) market caps from Polygon detail ─────
  // These change with buybacks/issuance/splits, so re-fetch true market_cap.
  // Batched, throttled — ~5.3k companies.
  var companies = universe.filter(function (x) { return x.type === 'CS' || x.type === 'ADRC'; });
  console.log('Re-anchoring market cap for ' + companies.length + ' companies...');
  var mcapRows = [];
  var done = 0, updated = 0;
  for (var c = 0; c < companies.length; c++) {
    var tk = companies[c].ticker;
    try {
      var pr = await fetch('https://api.polygon.io/v3/reference/tickers/' + encodeURIComponent(tk) + '?apiKey=' + POLYGON_KEY);
      if (pr.ok) {
        var pd = await pr.json();
        var rr = pd && pd.results;
        if (rr) {
          var mc = null;
          // Whole-company share count (weighted_shares_outstanding covers every share class: GOOGL 12.29bn, BRK.B 2.12bn), so
          // a page can show a live market cap = shares × last trade (Stock Selection, v719). Kept with the date it was read.
          var sh = rr.weighted_shares_outstanding || rr.share_class_shares_outstanding || null;
          if (rr.market_cap) {
            mc = Math.round(rr.market_cap);
          } else {
            // multi-class fallback: shares × fresh price
            var px2 = priceMap[tk];
            if (sh && px2) mc = Math.round(sh * px2);
          }
          var prev = byTicker[tk] || {};
          if (mc != null) {
            mcapRows.push({ ticker: tk, market_cap: mc,
              shares_outstanding: sh != null ? sh : (prev.shares_outstanding != null ? prev.shares_outstanding : null),
              shares_as_of: sh != null ? todayEt : (prev.shares_as_of || null),
              updated_at: new Date().toISOString() });   // every row the same keys (PGRST102, Step 3)
            updated++;
          }
        }
      }
    } catch (e) {}
    done++;
    if (done % 10 === 0) await sleep(120);
    if (done % 300 === 0) {
      var pct = 40 + Math.round((done / companies.length) * 55);
      await reportProgress({ mode: 'sector-refresh', ticker: 'ALL', status: 'running', progress_pct: pct, message: 'Market cap: ' + done + '/' + companies.length + ' (' + updated + ' updated)' });
      // flush periodically so a crash near the end doesn't lose everything
      if (mcapRows.length >= 600) { writeFailed += await sbUpsert('market_universe_full', mcapRows, 'ticker'); mcapRows = []; }
    }
  }
  if (mcapRows.length) writeFailed += await sbUpsert('market_universe_full', mcapRows, 'ticker');
  console.log('Re-anchored market cap: ' + updated + '/' + companies.length + ' companies.');

  // ── Step 4b: fresh share counts for the funds on the four ADV lists ─────────
  // A fund's share count moves every day with creations and redemptions (SOXL: 136.4M stored in July, 317.8M on Polygon on
  // Nov 25), and Step 3 only multiplies the stored count by a new price. So the ~70 list funds are re-read every night
  // (share_class_shares_outstanding) and sized as shares × price ≈ net assets. Other funds keep their stored count. A fund
  // Polygon gives no count for (SNXX) is left as it is, and shares_as_of tells a reader how old its count is.
  // v757: and the funds in Stock Selection's Other and Shortlist (stock_selection_names: every name the page shows). A name whose
  // type is not known yet (not in this table) is left to Step 5, which adds it with its type for the next night.
  var FUND_T = { ETF: 1, ETV: 1, ETN: 1, ETS: 1, FUND: 1 };
  var fundsDone = 0, fundsNoCount = 0, listFunds = [];
  try {
    var lr = await fetch(SB_URL + '/rest/v1/stock_selection_names?select=ticker,asset_type', { headers: sbHeaders() });
    if (lr.ok) {
      var lrows = await lr.json(), seenF = {};
      for (var q = 0; q < lrows.length; q++) {
        var ft = lrows[q].ticker;
        if (FUND_T[lrows[q].asset_type] && !seenF[ft]) { seenF[ft] = 1; listFunds.push(ft); }
      }
    } else { console.log('stock_selection_names read HTTP ' + lr.status + ': list funds not refreshed'); }
  } catch (e) { console.log('stock_selection_names read failed: ' + e.message); }
  var fundShareRows = [];
  for (var fi = 0; fi < listFunds.length; fi++) {
    var ftk = listFunds[fi];
    try {
      var fr = await fetch('https://api.polygon.io/v3/reference/tickers/' + encodeURIComponent(ftk) + '?apiKey=' + POLYGON_KEY);
      var fj = fr.ok ? await fr.json() : null;
      var fsh = fj && fj.results && fj.results.share_class_shares_outstanding;
      var fpx = priceMap[ftk] != null ? priceMap[ftk] : (byTicker[ftk] && byTicker[ftk].price != null ? +byTicker[ftk].price : null);
      if (fsh && fpx) {
        fundShareRows.push({ ticker: ftk, shares_outstanding: fsh, shares_as_of: todayEt, market_cap: Math.round(fsh * fpx), updated_at: new Date().toISOString() });
        fundsDone++;
      } else { fundsNoCount++; }
    } catch (e) { fundsNoCount++; }
    if (fi % 10 === 9) await sleep(120);
  }
  if (fundShareRows.length) writeFailed += await sbUpsert('market_universe_full', fundShareRows, 'ticker');
  console.log('List funds: ' + fundsDone + '/' + listFunds.length + ' share counts refreshed, ' + fundsNoCount + ' without a count on Polygon.');

  // ── Step 5: SELF-HEAL — absorb new tickers seen in the market but not yet in the table ──
  // The grouped-bars call already returned every active ticker; anything priced but not in the
  // universe is new (recent listing / symbol change). Fetch its detail, classify, and insert.
  await reportProgress({ mode: 'sector-refresh', ticker: 'ALL', status: 'running', progress_pct: 96, message: 'Checking for new tickers...' });
  var classifier = require('./sector_classify.js');
  var newTickers = [];
  for (var p = 0; p < pricedTickers.length; p++) {
    if (!byTicker[pricedTickers[p]]) newTickers.push(pricedTickers[p]);
  }
  console.log('New tickers to absorb: ' + newTickers.length);
  var absorbed = 0, absErr = 0;
  var insertRows = [];
  for (var nt = 0; nt < newTickers.length; nt++) {
    var ntk = newTickers[nt];
    try {
      var dr = await fetch('https://api.polygon.io/v3/reference/tickers/' + encodeURIComponent(ntk) + '?apiKey=' + POLYGON_KEY);
      if (!dr.ok) { absErr++; continue; }
      var dd = await dr.json();
      var rr3 = dd && dd.results;
      if (!rr3) { absErr++; continue; }
      var type = rr3.type || 'CS';
      var sic = rr3.sic_code || null;
      var sicDesc = rr3.sic_description || null;
      var cik = rr3.cik || null;
      var shares = rr3.weighted_shares_outstanding || rr3.share_class_shares_outstanding || null;
      var px3 = priceMap[ntk];

      // SEC EDGAR SIC fallback (via edgar-proxy) for companies Polygon leaves without a SIC
      if (!sic && cik && (type === 'CS' || type === 'ADRC')) {
        try {
          var cikPad = ('0000000000' + cik).slice(-10);
          var sr = await fetch('https://edgar-proxy.alcharles1980.workers.dev?path=%2Fsubmissions%2FCIK' + cikPad + '.json&host=data.sec.gov');
          if (sr.ok) {
            var sj = await sr.json();
            if (sj && sj.sic) { sic = String(sj.sic); if (sj.sicDescription) sicDesc = sj.sicDescription; }
          }
        } catch (e) {}
      }

      var cl = classifier.classify(type, sic, sicDesc);

      // market cap: prefer Polygon's; else shares×price (companies), or shares×price for ETFs (≈AUM)
      var nmc = null;
      if (rr3.market_cap) nmc = Math.round(rr3.market_cap);
      else if (shares && px3) nmc = Math.round(shares * px3);

      insertRows.push({
        ticker: ntk,
        name: rr3.name || ntk,
        type: type,
        primary_exchange: rr3.primary_exchange || null,
        sic_code: cl.sic_code,
        sic_description: cl.sic_description,
        market_cap: nmc,
        gics_sector: cl.gics_sector,
        sector_source: cl.sector_source,
        cik: cik,
        price: px3 || null,
        shares_outstanding: shares,
        updated_at: new Date().toISOString()
      });
      absorbed++;
    } catch (e) { absErr++; }
    if (nt % 10 === 0) await sleep(120);
    if (insertRows.length >= 300) { writeFailed += await sbUpsert('market_universe_full', insertRows, 'ticker'); insertRows = []; }
    if (nt % 100 === 0 && newTickers.length > 0) {
      await reportProgress({ mode: 'sector-refresh', ticker: 'ALL', status: 'running', progress_pct: 96, message: 'Absorbing new tickers: ' + nt + '/' + newTickers.length + ' (' + absorbed + ' added)' });
    }
  }
  if (insertRows.length) writeFailed += await sbUpsert('market_universe_full', insertRows, 'ticker');
  console.log('Absorbed ' + absorbed + ' new tickers (' + absErr + ' errors/skipped).');

  // A refused write is a failed run: the old "complete" hid five weeks of refused fund rows (Step 3).
  var summary = (priceRows.length + fundRows.length) + ' priced (' + fundRows.length + ' fund sizes), ' + updated + ' mcaps re-anchored, ' +
    fundsDone + '/' + listFunds.length + ' list-fund share counts, ' + absorbed + ' new tickers absorbed (as of ' + usedDate + ')';
  await reportProgress({ mode: 'sector-refresh', ticker: 'ALL', status: writeFailed ? 'error' : 'complete', progress_pct: 100,
    message: writeFailed ? ('Sector refresh: ' + writeFailed + ' rows REFUSED by the database. ' + summary + '.') : ('Sector refresh complete: ' + summary + '.') });
}

async function backfillMcap() {
  console.log('Backfilling market cap for screener data...');
  // Get latest scan date
  var dateR = await fetch(SB_URL + '/rest/v1/cached_oscillation_screener?select=scan_date&order=scan_date.desc&limit=1', { headers: sbHeaders() });
  var dateRows = await dateR.json();
  if (!dateRows.length) { console.log('No screener data found'); return; }
  var sd = dateRows[0].scan_date;
  console.log('Scan date: ' + sd);

  // Get tickers missing market cap or ticker_type (include price for the fallback calc)
  var h = sbHeaders(); h['Range'] = '0-4999';
  var r = await fetch(SB_URL + '/rest/v1/cached_oscillation_screener?scan_date=eq.' + sd + '&or=(market_cap.is.null,ticker_type.is.null)&select=ticker,price', { headers: h });
  var rows = await r.json();
  console.log('Tickers missing market cap or type: ' + rows.length);
  if (!rows.length) { console.log('All tickers already have market cap and type'); return; }

  var updated = 0;
  for (var i = 0; i < rows.length; i++) {
    var tk = rows[i].ticker;
    try {
      var pr = await fetch('https://api.polygon.io/v3/reference/tickers/' + tk + '?apiKey=' + POLYGON_KEY);
      if (pr.ok) {
        var pd = await pr.json();
        var rr2 = pd && pd.results;
        if (rr2 && (rr2.market_cap || rr2.type || rr2.share_class_shares_outstanding || rr2.weighted_shares_outstanding)) {
          var patch = {};
          if (rr2.market_cap) {
            patch.market_cap = Math.round(rr2.market_cap);
          } else {
            // Fallback for multi-class stocks Polygon leaves null: price × shares.
            var sh2 = rr2.weighted_shares_outstanding || rr2.share_class_shares_outstanding;
            var px2 = rows[i].price;
            if (sh2 && px2) patch.market_cap = Math.round(sh2 * px2);
          }
          if (rr2.type) patch.ticker_type = rr2.type;
          if (Object.keys(patch).length) {
            await fetch(SB_URL + '/rest/v1/cached_oscillation_screener?ticker=eq.' + tk + '&scan_date=eq.' + sd, {
              method: 'PATCH', headers: Object.assign({}, sbHeaders(), { 'Prefer': 'return=minimal' }),
              body: JSON.stringify(patch)
            });
            updated++;
          }
        }
      }
    } catch (e) {}
    if (i % 5 === 0) await sleep(100);
    if (i % 100 === 0) console.log('  ' + i + '/' + rows.length + ' checked, ' + updated + ' updated');
  }
  console.log('Done: ' + updated + '/' + rows.length + ' updated with market cap');
}

async function runMFE() {
  await reportProgress({ mode: 'mfe', ticker: 'ALL', status: 'running', progress_pct: 0, message: 'Loading watchlist...' });

  // 1. Read watchlist
  var wlRes = await fetch(SB_URL + '/rest/v1/mfe_watchlist?order=ticker.asc', { headers: sbHeaders() });
  var watchlist = wlRes.ok ? await wlRes.json() : [];
  if (!watchlist.length) {
    await reportProgress({ mode: 'mfe', ticker: 'ALL', status: 'complete', progress_pct: 100, message: 'Watchlist empty — add tickers in the MFE Dashboard' });
    return;
  }
  var tickers = watchlist.map(function(w) { return w.ticker; });
  console.log('MFE watchlist: ' + tickers.join(', '));

  var scanDate = new Date().toISOString().slice(0, 10);

  for (var ti = 0; ti < tickers.length; ti++) {
    var ticker = tickers[ti];
    var pct = Math.round((ti / tickers.length) * 100);
    await reportProgress({ mode: 'mfe', ticker: ticker, status: 'running', progress_pct: pct, message: 'Fetching 1-sec bars: ' + ticker + ' (' + (ti + 1) + '/' + tickers.length + ')' });

    try {
      // 2. Fetch 10 days of 1-second bars
      var days = []; var d2 = new Date(); d2.setDate(d2.getDate() - 1);
      while (days.length < 15) { var dow = d2.getDay(); if (dow !== 0 && dow !== 6) days.push(d2.toISOString().slice(0, 10)); d2.setDate(d2.getDate() - 1); }
      var from2 = days[Math.min(days.length - 1, 9)]; var to2 = days[0];

      var bars = [];
      var nextUrl = 'https://api.polygon.io/v2/aggs/ticker/' + ticker + '/range/1/second/' + from2 + '/' + to2 + '?adjusted=true&sort=asc&limit=50000&apiKey=' + POLYGON_KEY;
      var pageNum = 0;
      while (nextUrl) {
        pageNum++;
        var r = await fetch(nextUrl);
        if (!r.ok) { console.log('Polygon error for ' + ticker + ': ' + r.status); break; }
        var d = await r.json();
        var batch = dayHoursOnly(d.results);
        for (var bi = 0; bi < batch.length; bi++) bars.push(batch[bi]);
        if (d.next_url) { nextUrl = d.next_url + '&apiKey=' + POLYGON_KEY; } else break;
        if (pageNum > 25) break;
        if (pageNum % 5 === 0) await sleep(200);
      }
      if (bars.length < 100) { console.log(ticker + ': insufficient data (' + bars.length + ' bars)'); continue; }
      var price = bars[bars.length - 1].c;
      console.log(ticker + ': ' + bars.length + ' 1-sec bars loaded');

      // 3. Compute MFE per day
      var etFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hour12: false });
      var etDayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' });
      var dayBars = {};
      for (var i = 0; i < bars.length; i++) { var bd = etDayFmt.format(new Date(bars[i].t)); if (!dayBars[bd]) dayBars[bd] = []; dayBars[bd].push(bars[i]); }
      var dayKeys = Object.keys(dayBars).sort();

      // Per-day MFE arrays
      var dayMFEs = {}; var dayHrMFEs = {};
      for (var di = 0; di < dayKeys.length; di++) {
        var dk = dayKeys[di];
        var db = dayBars[dk]; if (db.length < 5) continue;
        dayMFEs[dk] = []; dayHrMFEs[dk] = {};
        for (var hInit = 4; hInit < 20; hInit++) dayHrMFEs[dk][hInit] = [];
        var held = {};
        for (var bi2 = 0; bi2 < db.length; bi2++) {
          var bar = db[bi2];
          var lowC = Math.round(bar.l * 100);
          var highC = Math.round(bar.h * 100);
          var openC = Math.round(bar.o * 100);
          var closeC = Math.round(bar.c * 100);
          var isBullish = closeC >= openC;
          var bHr = parseInt(etFmt.format(new Date(bar.t))) || 0;

          if (isBullish) {
            var keys = Object.keys(held);
            for (var ki = 0; ki < keys.length; ki++) { var lvl = parseInt(keys[ki]); if (lvl >= lowC) { var mfe = (held[lvl] - lvl) / 100; if (mfe > 0) { dayMFEs[dk].push(mfe); if (dayHrMFEs[dk][bHr]) dayHrMFEs[dk][bHr].push(mfe); } delete held[lvl]; } }
            for (var lv = openC - 1; lv >= lowC; lv--) { if (held[lv] === undefined) held[lv] = highC; }
            keys = Object.keys(held);
            for (var ki2 = 0; ki2 < keys.length; ki2++) { var lvl2 = parseInt(keys[ki2]); if (highC > held[lvl2]) held[lvl2] = highC; }
          } else {
            var keys2 = Object.keys(held);
            for (var ki3 = 0; ki3 < keys2.length; ki3++) { var lvl3 = parseInt(keys2[ki3]); if (highC > held[lvl3]) held[lvl3] = highC; }
            keys2 = Object.keys(held);
            for (var ki4 = 0; ki4 < keys2.length; ki4++) { var lvl4 = parseInt(keys2[ki4]); if (lvl4 >= lowC) { var mfe2 = (held[lvl4] - lvl4) / 100; if (mfe2 > 0) { dayMFEs[dk].push(mfe2); if (dayHrMFEs[dk][bHr]) dayHrMFEs[dk][bHr].push(mfe2); } delete held[lvl4]; } }
            for (var lv2 = highC - 1; lv2 >= lowC; lv2--) { if (held[lv2] === undefined) held[lv2] = lv2; }
          }
        }
      }

      // Combine windows: 10d (all), 3d (last 3), 1d (last 1)
      var validDays = dayKeys.filter(function(dk2) { return dayMFEs[dk2]; });
      var last3 = validDays.slice(-3);
      var last1 = validDays.slice(-1);

      var combineMFEs = function(daysArr) {
        var all = []; for (var ci = 0; ci < daysArr.length; ci++) { var dm = dayMFEs[daysArr[ci]]; for (var j = 0; j < dm.length; j++) all.push(dm[j]); } return all;
      };
      var combineHrMFEs = function(daysArr) {
        var hr = {}; for (var h = 4; h < 20; h++) hr[h] = [];
        for (var ci = 0; ci < daysArr.length; ci++) { var dhm = dayHrMFEs[daysArr[ci]]; for (var h2 = 4; h2 < 20; h2++) { var a = dhm[h2]; if (a) for (var j = 0; j < a.length; j++) hr[h2].push(a[j]); } }
        return hr;
      };

      var allMFEs = combineMFEs(validDays);
      var mfes3d = combineMFEs(last3);
      var mfes1d = combineMFEs(last1);

      allMFEs.sort(function(a, b) { return a - b; });
      mfes3d.sort(function(a, b) { return a - b; });
      mfes1d.sort(function(a, b) { return a - b; });

      var hrMFEs = combineHrMFEs(validDays);
      var hrMFEs3d = combineHrMFEs(last3);
      var hrMFEs1d = combineHrMFEs(last1);

      // 4. Build threshold distributions for all 3 windows
      var thresholds = [0.03, 0.05, 0.07, 0.10, 0.15, 0.20, 0.25, 0.30, 0.40, 0.50, 0.75, 1.00, 1.50, 2.00];
      if (price > 200) thresholds = [0.10, 0.20, 0.30, 0.50, 0.75, 1.00, 1.50, 2.00, 3.00, 4.00, 5.00, 7.50, 10.00, 15.00];
      else if (price > 50) thresholds = [0.05, 0.10, 0.15, 0.20, 0.30, 0.40, 0.50, 0.75, 1.00, 1.50, 2.00, 3.00, 4.00, 5.00];

      var buildDist = function(arr) {
        var counts = [];
        for (var thi = 0; thi < thresholds.length; thi++) {
          var t = thresholds[thi]; var cnt = 0;
          for (var mi = 0; mi < arr.length; mi++) { if (arr[mi] >= t) { cnt = arr.length - mi; break; } }
          counts.push(cnt);
        }
        return counts;
      };
      var buildHrDist = function(hrMap) {
        var result = [];
        for (var h2 = 4; h2 < 20; h2++) {
          var hArr = hrMap[h2].slice().sort(function(a, b) { return a - b; });
          var hCounts = [];
          for (var thi2 = 0; thi2 < thresholds.length; thi2++) {
            var t2 = thresholds[thi2]; var cnt2 = 0;
            for (var mi2 = 0; mi2 < hArr.length; mi2++) { if (hArr[mi2] >= t2) { cnt2 = hArr.length - mi2; break; } }
            hCounts.push(cnt2);
          }
          result.push({ hour: h2, total: hArr.length, counts: hCounts });
        }
        return result;
      };

      var distCounts = buildDist(allMFEs);
      var dist3d = buildDist(mfes3d);
      var dist1d = buildDist(mfes1d);
      var hrDist = buildHrDist(hrMFEs);
      var hrDist3d = buildHrDist(hrMFEs3d);
      var hrDist1d = buildHrDist(hrMFEs1d);

      // Percentiles
      var getP = function(arr, pct) { if (!arr.length) return 0; var idx = Math.floor(arr.length * pct / 100); return arr[Math.min(idx, arr.length - 1)]; };
      var pctiles = { avg: 0, p25: Math.round(getP(allMFEs, 25) * 100) / 100, p50: Math.round(getP(allMFEs, 50) * 100) / 100, p75: Math.round(getP(allMFEs, 75) * 100) / 100, p90: Math.round(getP(allMFEs, 90) * 100) / 100 };
      if (allMFEs.length) { var s = 0; for (var j = 0; j < allMFEs.length; j++) s += allMFEs[j]; pctiles.avg = Math.round(s / allMFEs.length * 100) / 100; }

      // 5. Upsert to Supabase
      var row = {
        ticker: ticker, scan_date: scanDate, price: Math.round(price * 100) / 100,
        days_sampled: dayKeys.length, total_cycles: allMFEs.length, bars_count: bars.length,
        total_cycles_3d: mfes3d.length, total_cycles_1d: mfes1d.length,
        thresholds: JSON.stringify(thresholds), dist: JSON.stringify(distCounts),
        dist_3d: JSON.stringify(dist3d), dist_1d: JSON.stringify(dist1d),
        hr_dist: JSON.stringify(hrDist), hr_dist_3d: JSON.stringify(hrDist3d), hr_dist_1d: JSON.stringify(hrDist1d),
        percentiles: JSON.stringify(pctiles)
      };
      var saveR = await fetch(SB_URL + '/rest/v1/mfe_daily_optimal?on_conflict=ticker,scan_date', {
        method: 'POST',
        headers: Object.assign({}, sbHeaders(), { 'Content-Type': 'application/json', 'Prefer': 'resolution=merge-duplicates' }),
        body: JSON.stringify(row)
      });
      if (!saveR.ok) { var errBody = await saveR.text(); console.log('Save error for ' + ticker + ': ' + errBody); }
      else { console.log(ticker + ': saved (' + allMFEs.length + ' cycles, p50=$' + pctiles.p50 + ')'); }

    } catch (e) { console.log('Error processing ' + ticker + ': ' + e.message); }
  }

  await reportProgress({ mode: 'mfe', ticker: 'ALL', status: 'complete', progress_pct: 100, message: 'MFE scan complete: ' + tickers.length + ' stocks processed' });
}


async function runExtendedVolume() {
  var scanDate = new Date().toISOString().slice(0, 10);
  await reportProgress({ mode: 'extended-volume', ticker: 'ALL', status: 'running', progress_pct: 0, message: 'Loading universe from screener...' });

  // Load most recent screener tickers (paginate - PostgREST caps at 1000 rows)
  var allRows = [];
  var off = 0;
  var pageBatch = [];
  do {
    pageBatch = [];
    var screenerR = await fetch(SB_URL + '/rest/v1/cached_oscillation_screener?select=ticker,price,market_cap,ticker_type,scan_date&order=ticker.asc,scan_date.desc&limit=1000&offset=' + off, { headers: sbHeaders() });
    if (screenerR.ok) pageBatch = await screenerR.json();
    allRows = allRows.concat(pageBatch);
    off += 1000;
    if (off > 50000) break; // safety
  } while (pageBatch.length >= 1000);
  console.log('Screener rows loaded: ' + allRows.length);
  if (!allRows.length) {
    console.error('Could not load screener tickers');
    await reportProgress({ mode: 'extended-volume', ticker: 'ALL', status: 'error', progress_pct: 0, message: 'Could not load screener universe' });
    return;
  }
  var seen = {}, universe = [];
  for (var i = 0; i < allRows.length; i++) {
    var r = allRows[i];
    if (seen[r.ticker]) continue;
    seen[r.ticker] = true;
    universe.push(r);
  }
  console.log('Universe size (deduped): ' + universe.length);

  // 40-day calendar window ≈ 28 trading days, so the 20-day rolling average (which
  // excludes the current day, and drops half-days) is genuinely ~20 valid days even
  // with a holiday or two in range. A liquid name is ~950 1-min bars/day → ~27k over
  // the window, still one page (50k cap), so no extra cost.
  var endDate = new Date();
  var startDate = new Date(endDate); startDate.setDate(startDate.getDate() - 40);
  var startStr = startDate.toISOString().slice(0, 10);
  var endStr = endDate.toISOString().slice(0, 10);
  console.log('Date range: ' + startStr + ' to ' + endStr);

  var inserted = 0, skipped = 0, errored = 0;

  // Debug: write to extvol_debug_log so we can read without GH Action logs
  var debugLog = async function (tk, step, detail) {
    try { await fetch(SB_URL + '/rest/v1/extvol_debug_log', { method: 'POST', headers: sbHeaders(), body: JSON.stringify({ ticker: tk, step: step, detail: detail }) }); } catch (e) { }
  };
  // Clear old debug rows
  try { await fetch(SB_URL + '/rest/v1/extvol_debug_log?id=gt.0', { method: 'DELETE', headers: sbHeaders() }); } catch (e) { }

  for (var ti = 0; ti < universe.length; ti++) {
    var u = universe[ti];
    var tk = u.ticker;
    var verbose = ti < 10;
    if (ti % 50 === 0) {
      var pct = Math.round((ti / universe.length) * 100);
      await reportProgress({ mode: 'extended-volume', ticker: tk, status: 'running', progress_pct: pct, message: 'Processing ' + tk + ' (' + (ti + 1) + '/' + universe.length + ')' });
    }
    try {
      // ET offset for the scan date
      var testDate = new Date(scanDate + 'T12:00:00Z');
      var utcH = testDate.getUTCHours();
      var etStr = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hour12: false }).format(testDate);
      var etOff = utcH - parseInt(etStr); // 4 in EDT, 5 in EST

      // 1-MINUTE bars so the session windows can be defined to the exact minute
      // (PM 4:00-9:15 AM, RTH 9:30 AM-4:00 PM, AH 4:15-8:00 PM). Hour bars could not
      // separate the 4:00 closing auction from genuine after-hours trading. A liquid
      // name over the 30-day window can approach the 50k page cap, so paginate via
      // next_url (order-independent aggregation, so sort direction is irrelevant here).
      var allResults = [];
      var pageUrl = 'https://api.polygon.io/v2/aggs/ticker/' + tk + '/range/1/minute/' + startStr + '/' + endStr + '?adjusted=true&sort=asc&limit=50000&apiKey=' + POLYGON_KEY;
      var pageGuard = 0;
      var fetchErr = false;
      while (pageUrl && pageGuard < 6) {
        pageGuard++;
        var ctrl = new AbortController();
        var timer = setTimeout(function () { ctrl.abort(); }, 30000);
        var r = await fetch(pageUrl, { signal: ctrl.signal });
        clearTimeout(timer);
        if (verbose) { console.log('[DBG] ' + tk + ' HTTP ' + r.status + ' (page ' + pageGuard + ')'); await debugLog(tk, 'http', String(r.status) + ' p' + pageGuard); }
        if (!r.ok) {
          errored++;
          if (errored <= 10) console.log('HTTP ' + r.status + ' for ' + tk + (r.status === 401 || r.status === 403 ? ' [AUTH]' : (r.status === 429 ? ' [RATE]' : '')));
          fetchErr = true;
          break;
        }
        var pageBody = await r.json();
        if (pageBody.results && pageBody.results.length) allResults = allResults.concat(dayHoursOnly(pageBody.results));
        pageUrl = pageBody.next_url ? (pageBody.next_url + '&apiKey=' + POLYGON_KEY) : null;
      }
      if (fetchErr) continue;
      var body = { results: allResults };
      if (verbose) { console.log('[DBG] ' + tk + ' results count: ' + allResults.length + ' (pages ' + pageGuard + ')'); await debugLog(tk, 'results', 'count=' + allResults.length + ' pages=' + pageGuard); }
      if (!body.results || !body.results.length) {
        skipped++;
        if (skipped <= 5) console.log('No results for ' + tk);
        continue;
      }

      // Bucket by date and session
      var byDay = {}; // date -> { pm:{dv,tr,sh}, rth:{...}, ah:{...}, hours:[{label,session,dv,tr}] }
      for (var bi = 0; bi < body.results.length; bi++) {
        var bar = body.results[bi];
        var ms = bar.t;
        var dt = new Date(ms);
        var etTotalMin = dt.getUTCHours() * 60 + dt.getUTCMinutes() - etOff * 60;
        if (etTotalMin < 0) etTotalMin += 1440;
        var etHour = Math.floor(etTotalMin / 60); // kept for the hourly_breakdown label/detail
        // Date in ET
        var dtET = new Date(ms - etOff * 3600 * 1000);
        var dayKey = dtET.toISOString().slice(0, 10);

        // Exact minute-of-day session windows (ET). Auction-heavy boundary minutes are
        // deliberately EXCLUDED so they can't contaminate the extended-hours activity:
        //   PM  = 04:00-09:15  (240-555)  — drops 09:15-09:30 run-into-open
        //   RTH = 09:30-16:00  (570-960 inclusive) — regular session incl. the 16:00 closing print
        //   AH  = 16:15-20:00  (975-1200) — drops 16:00-16:15 closing-auction settle
        // Anything else (pre-4am, the two dropped boundary bands, overnight 20:00-04:00) is skipped.
        var session = null;
        if (etTotalMin >= 240 && etTotalMin < 555) session = 'PM';
        else if (etTotalMin >= 570 && etTotalMin <= 960) session = 'RTH';
        else if (etTotalMin >= 975 && etTotalMin < 1200) session = 'AH';
        else continue; // dropped boundary bands + overnight

        if (!byDay[dayKey]) byDay[dayKey] = { pm: { dv: 0, tr: 0, sh: 0 }, rth: { dv: 0, tr: 0, sh: 0 }, ah: { dv: 0, tr: 0, sh: 0 }, hours: [] };
        var dv = (bar.vw || bar.c || 0) * (bar.v || 0);
        var trades = bar.n || 0;
        var shares = bar.v || 0;
        var bucket = byDay[dayKey][session.toLowerCase()];
        bucket.dv += dv;
        bucket.tr += trades;
        bucket.sh += shares;

        byDay[dayKey].hours.push({
          label: (etHour < 10 ? '0' + etHour : etHour) + ':00',
          session: session,
          dv: dv,
          tr: trades,
          h: etHour
        });
      }

      var dayKeys = Object.keys(byDay).sort();
      if (verbose) { console.log('[DBG] ' + tk + ' dayKeys.length=' + dayKeys.length + ' bars=' + body.results.length); await debugLog(tk, 'bucket', 'dayKeys=' + dayKeys.length + ' bars=' + body.results.length); }
      if (!dayKeys.length) {
        skipped++;
        if (skipped <= 5) console.log('All bars OVN for ' + tk + ' (bars=' + body.results.length + ')');
        continue;
      }

      // Filter out half-days for averages only. day.hours now holds one entry per
      // MINUTE bar (not per hour), so count RTH minutes: a full session is ~390, an
      // early-close half-day ~210. Require >=120 RTH minutes with trades — filters out
      // genuine half-days and near-empty days without excluding thinly-traded names.
      var validDays = [];
      for (var dk = 0; dk < dayKeys.length; dk++) {
        var day = byDay[dayKeys[dk]];
        var rthMins = day.hours.filter(function (h) { return h.session === 'RTH'; }).length;
        if (rthMins >= 120) validDays.push(dayKeys[dk]);
      }

      // The displayed row represents ONE day. Prefer the bar-day that actually equals
      // scanDate (the calendar day the scan runs). If today has no bars yet (pre-market
      // run, holiday, or a name that hasn't traded today), fall back to the most recent
      // bar-day BUT stamp the row with that true date — never label yesterday's numbers
      // as today's. rowDate is what we write as scan_date.
      var rowDate = byDay[scanDate] ? scanDate : dayKeys[dayKeys.length - 1];
      var latestDay = byDay[rowDate];
      var pm = latestDay.pm, rth = latestDay.rth, ah = latestDay.ah;
      var totalDv = pm.dv + rth.dv + ah.dv;
      var totalTr = pm.tr + rth.tr + ah.tr;

      // Rolling averages: last N valid days excluding current scan date
      var hist = validDays.filter(function (d) { return d !== rowDate; });
      var calcAvg = function (days, sess, field) {
        if (!days.length) return null;
        var sum = 0;
        for (var i = 0; i < days.length; i++) sum += byDay[days[i]][sess][field];
        return sum / days.length;
      };

      var last5 = hist.slice(-5);
      var last20 = hist.slice(-20);

      var pm5dv = last5.length >= 3 ? calcAvg(last5, 'pm', 'dv') : null;
      var pm5tr = last5.length >= 3 ? calcAvg(last5, 'pm', 'tr') : null;
      var ah5dv = last5.length >= 3 ? calcAvg(last5, 'ah', 'dv') : null;
      var ah5tr = last5.length >= 3 ? calcAvg(last5, 'ah', 'tr') : null;
      var pm20dv = last20.length >= 10 ? calcAvg(last20, 'pm', 'dv') : null;
      var pm20tr = last20.length >= 10 ? calcAvg(last20, 'pm', 'tr') : null;
      var ah20dv = last20.length >= 10 ? calcAvg(last20, 'ah', 'dv') : null;
      var ah20tr = last20.length >= 10 ? calcAvg(last20, 'ah', 'tr') : null;

      // Hourly breakdown for detail modal: 5d avg per hour-of-day
      var hourMap = {};
      for (var hi = 0; hi < last5.length; hi++) {
        var hd = byDay[last5[hi]].hours;
        for (var hh = 0; hh < hd.length; hh++) {
          var hr = hd[hh];
          if (!hourMap[hr.h]) hourMap[hr.h] = { count: 0, dvSum: 0, trSum: 0, session: hr.session, label: hr.label };
          hourMap[hr.h].count++;
          hourMap[hr.h].dvSum += hr.dv;
          hourMap[hr.h].trSum += hr.tr;
        }
      }
      var hourlyArr = [];
      Object.keys(hourMap).sort(function (a, b) { return parseInt(a) - parseInt(b); }).forEach(function (k) {
        var hm = hourMap[k];
        hourlyArr.push({ label: hm.label, session: hm.session, dv: hm.dvSum / hm.count, tr: hm.trSum / hm.count });
      });

      var row = {
        ticker: tk, scan_date: rowDate,
        pm_dollar_volume: Math.round(pm.dv), pm_trades: Math.round(pm.tr), pm_volume_shares: Math.round(pm.sh),
        rth_dollar_volume: Math.round(rth.dv), rth_trades: Math.round(rth.tr), rth_volume_shares: Math.round(rth.sh),
        ah_dollar_volume: Math.round(ah.dv), ah_trades: Math.round(ah.tr), ah_volume_shares: Math.round(ah.sh),
        total_dollar_volume: Math.round(totalDv), total_trades: Math.round(totalTr),
        pm_pct_of_day: totalDv > 0 ? Math.round((pm.dv / totalDv) * 1000) / 10 : 0,
        ah_pct_of_day: totalDv > 0 ? Math.round((ah.dv / totalDv) * 1000) / 10 : 0,
        ext_pct_of_day: totalDv > 0 ? Math.round(((pm.dv + ah.dv) / totalDv) * 1000) / 10 : 0,
        pm_5d_avg_dv: pm5dv != null ? Math.round(pm5dv) : null,
        pm_5d_avg_trades: pm5tr != null ? Math.round(pm5tr) : null,
        ah_5d_avg_dv: ah5dv != null ? Math.round(ah5dv) : null,
        ah_5d_avg_trades: ah5tr != null ? Math.round(ah5tr) : null,
        pm_20d_avg_dv: pm20dv != null ? Math.round(pm20dv) : null,
        pm_20d_avg_trades: pm20tr != null ? Math.round(pm20tr) : null,
        ah_20d_avg_dv: ah20dv != null ? Math.round(ah20dv) : null,
        ah_20d_avg_trades: ah20tr != null ? Math.round(ah20tr) : null,
        hourly_breakdown: { hours: hourlyArr },
        price: u.price || null,
        market_cap: u.market_cap || null,
        ticker_type: u.ticker_type || null
      };

      // DELETE existing row for this (ticker, rowDate) then INSERT (PostgREST PATCH unreliable).
      // Must match rowDate — the day we're actually writing — not scanDate, which can differ
      // in the fallback case (today has no bars yet).
      await fetch(SB_URL + '/rest/v1/extended_hours_volume?ticker=eq.' + tk + '&scan_date=eq.' + rowDate, { method: 'DELETE', headers: sbHeaders() });
      var ir = await fetch(SB_URL + '/rest/v1/extended_hours_volume', { method: 'POST', headers: sbHeaders(), body: JSON.stringify(row) });
      if (verbose) { console.log('[DBG] ' + tk + ' INSERT status=' + ir.status + ' pm=' + Math.round(pm.dv) + ' rth=' + Math.round(rth.dv) + ' ah=' + Math.round(ah.dv)); var et2 = ir.ok ? 'ok' : (await ir.text()).slice(0, 400); await debugLog(tk, 'insert', 'http=' + ir.status + ' pm=' + Math.round(pm.dv) + ' rth=' + Math.round(rth.dv) + ' ah=' + Math.round(ah.dv) + ' body=' + et2); }
      if (ir.ok) inserted++;
      else { errored++; var et = await ir.text(); if (errored <= 10) console.log('Insert error ' + tk + ': HTTP ' + ir.status + ' ' + et.slice(0, 300)); if (errored <= 10) await debugLog(tk, 'insert_err', 'http=' + ir.status + ' body=' + et.slice(0, 400)); }

      // Rate limit
      if (ti % 100 === 99) await sleep(500);
      else if (ti % 10 === 9) await sleep(50);
    } catch (e) {
      errored++;
      if (errored < 5) console.log('Error ' + tk + ': ' + e.message);
    }
  }

  console.log('Extended Volume scan complete. Inserted: ' + inserted + ', Skipped: ' + skipped + ', Errored: ' + errored);
  await reportProgress({ mode: 'extended-volume', ticker: 'ALL', status: 'complete', progress_pct: 100, message: 'Complete. Inserted ' + inserted + ', errored ' + errored });
}


// ─── TRADE ANALYSIS ──────────────────────────────────────────────────────────
// Scans ~2,500 tickers from the SP500+R2000 universe and computes per-ticker
// trade microstructure metrics over the last 30 trading days:
//
//   adv_shares           = avg(v)           per day
//   adv_dollars          = avg(v * vw)      per day  (vw = VWAP)
//   avg_trades           = avg(n)           per day  (n = trade count)
//   avg_shares_per_trade = adv_shares / avg_trades
//   avg_dollar_per_trade = adv_dollars / avg_trades
//
// Data source: /v2/aggs/grouped/locale/us/market/stocks/{date} (same endpoint
// as the oscillation screener). The grouped daily endpoint returns v, vw, n
// for every active US equity in a single call per day — no per-ticker loop.
// Price and market cap are pulled from the latest cached_oscillation_screener.
//
// Results go into trade_analysis table, keyed by scan_date. The app reads the
// latest scan_date; running again replaces with fresh data.
async function runTradeAnalysis() {
  var scanDate = new Date().toISOString().slice(0, 10);

  // Concurrent-run guard
  try {
    var lockR = await fetch(SB_URL + '/rest/v1/pipeline_status?mode=eq.trade-analysis&status=eq.running&select=ticker,started_at&order=started_at.desc&limit=3', { headers: sbHeaders() });
    if (lockR.ok) {
      var lockRows = await lockR.json();
      for (var li = 0; li < lockRows.length; li++) {
        var ageSec = (Date.now() - new Date(lockRows[li].started_at).getTime()) / 1000;
        if (ageSec < 3600) {
          var msg = 'Another trade-analysis is already running (' + Math.round(ageSec) + 's ago). Aborting.';
          await reportProgress({ mode: 'trade-analysis', ticker: 'ALL', status: 'error', progress_pct: 0, message: msg });
          return;
        }
      }
    }
  } catch (e) { console.log('Concurrent-run check failed (continuing): ' + e.message); }

  await reportProgress({ mode: 'trade-analysis', ticker: 'ALL', status: 'running', progress_pct: 0, message: 'Starting trade analysis scan...' });

  // Step 1: Build last 30 trading days
  var LOOKBACK = 30;
  var days = [];
  var d = new Date(); d.setDate(d.getDate() - 1);
  while (days.length < LOOKBACK + 15) {
    var dow = d.getDay();
    if (dow !== 0 && dow !== 6) days.push(d.toISOString().slice(0, 10));
    d.setDate(d.getDate() - 1);
  }
  days = days.slice(0, LOOKBACK + 5);
  days.reverse();

  console.log('Fetching ' + days.length + ' days of grouped daily bars (v, vw, n per ticker)...');

  // Accumulator: ticker -> {vSum, dolSum, nSum, count}
  var acc = {};

  for (var di = 0; di < days.length; di++) {
    var date = days[di];
    var pct = Math.round((di / days.length) * 55);
    await reportProgress({ mode: 'trade-analysis', ticker: 'ALL', status: 'running', progress_pct: pct, message: 'Fetching grouped bars: ' + date + ' (' + (di + 1) + '/' + days.length + ')' });
    try {
      var url = 'https://api.polygon.io/v2/aggs/grouped/locale/us/market/stocks/' + date + '?adjusted=true&apiKey=' + POLYGON_KEY;
      var ctrl = new AbortController();
      var timer = setTimeout(function() { ctrl.abort(); }, 30000);
      var r = await fetch(url, { signal: ctrl.signal });
      clearTimeout(timer);
      if (!r.ok) { console.log('  Grouped daily ' + date + ': HTTP ' + r.status); continue; }
      var body = await r.json();
      if (!body.results) { console.log('  Grouped daily ' + date + ': no results (holiday?)'); continue; }
      for (var i = 0; i < body.results.length; i++) {
        var bar = body.results[i];
        var tk = bar.T;
        // Skip warrants, rights, preferred, multi-class shares
        if (!tk || tk.indexOf('.') >= 0 || tk.indexOf('/') >= 0 || tk.length > 5) continue;
        var v = bar.v || 0;       // shares traded
        var vw = bar.vw || bar.c || 0; // vwap (fallback to close)
        var n = bar.n || 0;       // number of transactions
        if (!acc[tk]) acc[tk] = { vSum: 0, dolSum: 0, nSum: 0, count: 0, lastClose: null };
        acc[tk].vSum  += v;
        acc[tk].dolSum += v * vw;
        acc[tk].nSum  += n;
        acc[tk].count += 1;
        if (bar.c) acc[tk].lastClose = bar.c;
      }
      console.log('  Day ' + date + ': ' + body.results.length + ' tickers');
    } catch (e) { console.log('  Grouped daily ' + date + ' error: ' + e.message); }
    await sleep(250);
  }

  var allTickers = Object.keys(acc);
  console.log('Tickers with data: ' + allTickers.length);

  // Step 2: Pull price + market cap from latest screener snapshot
  await reportProgress({ mode: 'trade-analysis', ticker: 'ALL', status: 'running', progress_pct: 58, message: 'Loading price + market cap from screener...' });
  var priceMap = {};
  var mcapMap = {};
  try {
    // Get the most recent scan_date in screener
    var scanR = await fetch(SB_URL + '/rest/v1/cached_oscillation_screener?select=scan_date&order=scan_date.desc&limit=1', { headers: sbHeaders() });
    if (scanR.ok) {
      var scanMeta = await scanR.json();
      if (scanMeta && scanMeta[0]) {
        var latestScan = scanMeta[0].scan_date;
        // Paginate screener for price + mcap
        var offset = 0;
        while (true) {
          var sr = await fetch(SB_URL + '/rest/v1/cached_oscillation_screener?select=ticker,price,market_cap&scan_date=eq.' + latestScan + '&limit=1000&offset=' + offset, { headers: sbHeaders() });
          if (!sr.ok) break;
          var sRows = await sr.json();
          sRows.forEach(function(row) { priceMap[row.ticker] = row.price; mcapMap[row.ticker] = row.market_cap; });
          if (sRows.length < 1000) break;
          offset += 1000;
        }
        console.log('Loaded price/mcap for ' + Object.keys(priceMap).length + ' tickers from screener');
      }
    }
  } catch (e) { console.log('Price/mcap load failed (continuing without): ' + e.message); }

  // Step 3: Compute metrics and filter to meaningful stocks
  var rows = [];
  allTickers.forEach(function(tk) {
    var a = acc[tk];
    if (a.count < 5) return; // need at least 5 trading days of data
    var adv = a.vSum / a.count;
    var addol = a.dolSum / a.count;
    var avgN = a.nSum / a.count;
    if (adv < 1000) return; // skip extremely illiquid
    var sppt = avgN > 0 ? adv / avgN : null;
    var dpt  = avgN > 0 ? addol / avgN : null;
    rows.push({
      ticker:                tk,
      price:                 priceMap[tk] || a.lastClose,
      market_cap:            mcapMap[tk] || null,
      adv_shares:            Math.round(adv),
      adv_dollars:           Math.round(addol),
      avg_trades:            Math.round(avgN),
      avg_shares_per_trade:  sppt != null ? Math.round(sppt * 100) / 100 : null,
      avg_dollar_per_trade:  dpt  != null ? Math.round(dpt  * 100) / 100 : null,
      days_sampled:          a.count,
      scan_date:             scanDate
    });
  });

  // Sort by adv_dollars desc for top 2500
  rows.sort(function(a, b) { return (b.adv_dollars || 0) - (a.adv_dollars || 0); });
  rows = rows.slice(0, 2500);
  console.log('Computed metrics for ' + rows.length + ' tickers');

  // Step 4: Delete today's previous data + insert fresh
  await reportProgress({ mode: 'trade-analysis', ticker: 'ALL', status: 'running', progress_pct: 72, message: 'Saving ' + rows.length + ' rows to trade_analysis...' });
  try {
    var delR = await fetch(SB_URL + '/rest/v1/trade_analysis?scan_date=eq.' + scanDate, { method: 'DELETE', headers: sbHeaders() });
    console.log('Deleted previous rows for ' + scanDate + ': HTTP ' + delR.status);
  } catch (e) { console.log('Delete failed (continuing): ' + e.message); }

  // Upsert in batches of 200
  var BATCH = 200;
  var inserted = 0;
  for (var bi = 0; bi < rows.length; bi += BATCH) {
    var batch = rows.slice(bi, bi + BATCH);
    var pct2 = 72 + Math.round((bi / rows.length) * 25);
    await reportProgress({ mode: 'trade-analysis', ticker: 'ALL', status: 'running', progress_pct: pct2, message: 'Inserting batch ' + Math.floor(bi / BATCH + 1) + '/' + Math.ceil(rows.length / BATCH) });
    try {
      var inR = await fetch(SB_URL + '/rest/v1/trade_analysis', {
        method: 'POST',
        headers: Object.assign({}, sbHeaders(), { 'Content-Type': 'application/json', 'Prefer': 'return=minimal' }),
        body: JSON.stringify(batch)
      });
      if (inR.ok) { inserted += batch.length; }
      else { console.log('Insert batch failed: HTTP ' + inR.status); }
    } catch (e) { console.log('Insert batch error: ' + e.message); }
    await sleep(100);
  }

  console.log('Trade Analysis complete. Inserted: ' + inserted + ' rows for ' + scanDate);
  await reportProgress({ mode: 'trade-analysis', ticker: 'ALL', status: 'complete', progress_pct: 100, message: 'Complete. ' + inserted + ' stocks saved for ' + scanDate + '.' });
}


// ─── ATR ANALYSIS ────────────────────────────────────────────────────────────
// Scans ~2,500 tickers and computes ATR% statistics over multiple lookback
// windows using Polygon grouped daily bars.
//
// ATR% per bar = (high - low) / close × 100
//
// For each ticker the last 30 bars are collected chronologically (sorted asc
// by date) then sliced to produce the window averages:
//
//   atr_30d  = mean(ATR% for all available days, up to 30)
//   atr_10d  = mean(ATR% for last 10 days)
//   atr_5d   = mean(ATR% for last 5 days)
//   atr_prev = ATR% for the most recent single day
//
// adv_dollars = avg(v × vw) per day over 30 days (same source, free compute).
// market_cap pulled from latest cached_oscillation_screener snapshot.
// Results sorted by atr_30d desc, top 2500 stored.
async function runAtrAnalysis() {
  var scanDate = new Date().toISOString().slice(0, 10);

  await reportProgress({ mode: 'atr-analysis', ticker: 'ALL', status: 'running', progress_pct: 0, message: 'Starting ATR analysis scan...' });

  // Build last 35 calendar trading days (buffer for holidays)
  var days = [];
  var d = new Date(); d.setDate(d.getDate() - 1);
  while (days.length < 45) {
    var dow = d.getDay();
    if (dow !== 0 && dow !== 6) days.push(d.toISOString().slice(0, 10));
    d.setDate(d.getDate() - 1);
  }
  days.reverse(); // chronological asc

  // acc[ticker] = array of {atrPct, dolNotional} in chronological order
  var acc = {};

  for (var di = 0; di < days.length; di++) {
    var date = days[di];
    var pct = Math.round((di / days.length) * 60);
    await reportProgress({ mode: 'atr-analysis', ticker: 'ALL', status: 'running', progress_pct: pct, message: 'Fetching day ' + (di + 1) + '/' + days.length + ': ' + date });
    try {
      var url = 'https://api.polygon.io/v2/aggs/grouped/locale/us/market/stocks/' + date + '?adjusted=true&apiKey=' + POLYGON_KEY;
      var ctrl = new AbortController();
      var timer = setTimeout(function() { ctrl.abort(); }, 30000);
      var r = await fetch(url, { signal: ctrl.signal });
      clearTimeout(timer);
      if (!r.ok) { console.log('  Day ' + date + ': HTTP ' + r.status); continue; }
      var body = await r.json();
      if (!body.results) { console.log('  Day ' + date + ': no results (holiday?)'); continue; }
      for (var i = 0; i < body.results.length; i++) {
        var bar = body.results[i];
        var tk = bar.T;
        if (!tk || tk.indexOf('.') >= 0 || tk.indexOf('/') >= 0 || tk.length > 5) continue;
        var h = bar.h, l = bar.l, c = bar.c, v = bar.v || 0, vw = bar.vw || bar.c || 0;
        if (!h || !l || !c || c === 0) continue;
        var atrPct = (h - l) / c * 100;
        if (!isFinite(atrPct) || atrPct <= 0) continue;
        if (!acc[tk]) acc[tk] = [];
        acc[tk].push({ atrPct: atrPct, dol: v * vw, h: h, l: l, c: c });
      }
      console.log('  Day ' + date + ': ' + body.results.length + ' tickers');
    } catch (e) { console.log('  Day ' + date + ' error: ' + e.message); }
    await sleep(250);
  }

  // Load price/mcap from screener
  await reportProgress({ mode: 'atr-analysis', ticker: 'ALL', status: 'running', progress_pct: 63, message: 'Loading market caps from screener...' });
  var mcapMap = {};
  var w52hMap = {};
  var w52lMap = {};
  try {
    var scanR = await fetch(SB_URL + '/rest/v1/cached_oscillation_screener?select=scan_date&order=scan_date.desc&limit=1', { headers: sbHeaders() });
    if (scanR.ok) {
      var scanMeta = await scanR.json();
      if (scanMeta && scanMeta[0]) {
        var latestScan = scanMeta[0].scan_date;
        var offset = 0;
        while (true) {
          // Note: cached_oscillation_screener does NOT have week_52_high / week_52_low
          // columns — those don't exist in the screener schema. We only pull market_cap
          // here; the 52W H/L values are computed from the 45-day bar window instead.
          var sr = await fetch(SB_URL + '/rest/v1/cached_oscillation_screener?select=ticker,market_cap&scan_date=eq.' + latestScan + '&limit=1000&offset=' + offset, { headers: sbHeaders() });
          if (!sr.ok) break;
          var sRows = await sr.json();
          sRows.forEach(function(row) {
            mcapMap[row.ticker] = row.market_cap;
          });
          if (sRows.length < 1000) break;
          offset += 1000;
        }
        console.log('Loaded market_cap for ' + Object.keys(mcapMap).length + ' tickers from screener');
      }
    }
  } catch (e) { console.log('Mcap/52W load failed: ' + e.message); }

  // Compute window averages
  var rows = [];
  var mean = function(arr) { return arr.length ? arr.reduce(function(a, b) { return a + b; }, 0) / arr.length : null; };

  Object.keys(acc).forEach(function(tk) {
    var bars = acc[tk]; // chronological asc
    if (bars.length < 3) return;
    var prevBar = bars[bars.length - 1];
    // Filter quality: skip warrants, rights, sub-$0.50 stocks (penny/OTC noise
    // dominates the top of the ATR% ranking without this check). Also skip
    // any ticker with less than $500K average daily dollar volume — these are
    // so illiquid they produce unreliable ATR readings from sporadic prints.
    if (!prevBar.c || prevBar.c < 0.50) return;
    var avgDol30 = bars.slice(-30).reduce(function(s, b) { return s + b.dol; }, 0) / Math.min(bars.length, 30);
    if (avgDol30 < 500000) return;
    var last30 = bars.slice(-30);
    var last10 = bars.slice(-10);
    var last5  = bars.slice(-5);
    var last3  = bars.slice(-3);
    var prev   = bars[bars.length - 1];

    // 52-week H/L from all collected bars (up to ~45 trading days here;
    // for true 52W we use the full bars array which covers ~45 days max.
    // The screener already has 52W values — we pull those from mcapMap
    // separately via a joined select if available, otherwise from bars.
    var allHighs = bars.map(function(b) { return b.h; }).filter(Boolean);
    var allLows  = bars.map(function(b) { return b.l; }).filter(Boolean);

    // L2H (Low to next-day High %) for each consecutive day pair.
    // L2H[i] = (bars[i+1].h - bars[i].l) / bars[i].l × 100
    // Measures the % move from yesterday's low to today's high — a proxy for
    // the upside capture available to a trader who bought the previous day's low.
    // l2h_prev = most recent single pair (yesterday's low → today's high).
    // Window averages use the last N L2H values (N-1 bar pairs from N bars).
    var l2hAll = [];
    for (var li = 0; li < bars.length - 1; li++) {
      var lo = bars[li].l, hi2 = bars[li + 1].h;
      if (lo && hi2 && lo > 0) l2hAll.push((hi2 - lo) / lo * 100);
    }
    var round4 = function(v) { return Math.round(v * 10000) / 10000; };
    var l2h_prev = l2hAll.length > 0 ? round4(l2hAll[l2hAll.length - 1]) : null;
    var l2h_3d   = l2hAll.length >= 3  ? round4(mean(l2hAll.slice(-3)))  : (l2hAll.length > 0 ? round4(mean(l2hAll)) : null);
    var l2h_5d   = l2hAll.length >= 5  ? round4(mean(l2hAll.slice(-5)))  : (l2hAll.length > 0 ? round4(mean(l2hAll)) : null);
    var l2h_10d  = l2hAll.length >= 10 ? round4(mean(l2hAll.slice(-10))) : (l2hAll.length > 0 ? round4(mean(l2hAll)) : null);

    rows.push({
      ticker:      tk,
      price:       prev.c || null,
      market_cap:  mcapMap[tk] || null,
      w52h:        w52hMap[tk] || (allHighs.length ? Math.max.apply(null, allHighs) : null),
      w52l:        w52lMap[tk] || (allLows.length  ? Math.min.apply(null, allLows)  : null),
      adv_dollars: Math.round(mean(last30.map(function(b) { return b.dol; }))),
      atr_30d:     round4(mean(last30.map(function(b) { return b.atrPct; }))),
      atr_10d:     round4(mean(last10.map(function(b) { return b.atrPct; }))),
      atr_5d:      round4(mean(last5.map(function(b) { return b.atrPct; }))),
      atr_prev:    round4(prev.atrPct),
      l2h_10d:     l2h_10d,
      l2h_5d:      l2h_5d,
      l2h_3d:      l2h_3d,
      l2h_prev:    l2h_prev,
      days_sampled: bars.length,
      scan_date:   scanDate
    });
  });

  // Sort by market_cap desc (largest companies first), keep top 2500.
  // This ensures large liquid stocks like ASML, NVDA, AAPL are always included
  // regardless of their ATR%. Tickers without a market_cap (not in screener)
  // sort to the end; among those, sort by adv_dollars desc as a proxy.
  rows.sort(function(a, b) {
    var ma = a.market_cap || 0, mb = b.market_cap || 0;
    if (mb !== ma) return mb - ma;
    return (b.adv_dollars || 0) - (a.adv_dollars || 0);
  });
  rows = rows.slice(0, 2500);
  console.log('ATR metrics computed for ' + rows.length + ' tickers');

  // Delete & insert
  await reportProgress({ mode: 'atr-analysis', ticker: 'ALL', status: 'running', progress_pct: 75, message: 'Saving ' + rows.length + ' rows to atr_analysis...' });
  try {
    await fetch(SB_URL + '/rest/v1/atr_analysis?scan_date=eq.' + scanDate, { method: 'DELETE', headers: sbHeaders() });
  } catch (e) { console.log('Delete failed: ' + e.message); }

  var BATCH = 200, inserted = 0;
  for (var bi = 0; bi < rows.length; bi += BATCH) {
    var batch = rows.slice(bi, bi + BATCH);
    await reportProgress({ mode: 'atr-analysis', ticker: 'ALL', status: 'running', progress_pct: 75 + Math.round((bi / rows.length) * 22), message: 'Inserting batch ' + (Math.floor(bi / BATCH) + 1) + '/' + Math.ceil(rows.length / BATCH) });
    try {
      var inR = await fetch(SB_URL + '/rest/v1/atr_analysis', {
        method: 'POST',
        headers: Object.assign({}, sbHeaders(), { 'Content-Type': 'application/json', 'Prefer': 'return=minimal' }),
        body: JSON.stringify(batch)
      });
      if (inR.ok) inserted += batch.length;
      else console.log('Insert failed: HTTP ' + inR.status);
    } catch (e) { console.log('Insert error: ' + e.message); }
    await sleep(100);
  }

  console.log('ATR Analysis complete. Inserted ' + inserted + ' rows for ' + scanDate);
  await reportProgress({ mode: 'atr-analysis', ticker: 'ALL', status: 'complete', progress_pct: 100, message: 'Complete. ' + inserted + ' stocks saved for ' + scanDate + '.' });
}


async function runBuildUniverse() {
  var snapshotDate = new Date().toISOString().slice(0, 10);
  await reportProgress({ mode: 'build-universe', ticker: 'ALL', status: 'running', progress_pct: 0, message: 'Fetching iShares holdings...' });

  // iShares holdings CSV URLs (publicly available, refreshed daily)
  var ivvUrl = 'https://www.ishares.com/us/products/239726/ishares-core-sp-500-etf/1467271812596.ajax?fileType=csv&fileName=IVV_holdings&dataType=fund';
  var iwmUrl = 'https://www.ishares.com/us/products/239710/ishares-russell-2000-etf/1467271812596.ajax?fileType=csv&fileName=IWM_holdings&dataType=fund';

  var fetchHoldings = async function (url, indexName) {
    console.log('Fetching ' + indexName + ' holdings...');
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, 60000);
    var r;
    try {
      r = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'Mozilla/5.0' } });
    } catch (e) {
      clearTimeout(timer);
      throw new Error('Network error fetching ' + indexName + ': ' + e.message);
    }
    clearTimeout(timer);
    if (!r.ok) throw new Error(indexName + ' HTTP ' + r.status);
    var csv = await r.text();
    console.log(indexName + ' CSV size: ' + csv.length + ' bytes');
    return parseHoldingsCsv(csv, indexName);
  };

  var parseHoldingsCsv = function (csv, indexName) {
    // iShares CSV format: header has metadata at top, then a blank line, then table header, then rows
    // Find the header row containing "Ticker"
    var lines = csv.split(/\r?\n/);
    var headerIdx = -1;
    for (var i = 0; i < lines.length; i++) {
      if (lines[i].indexOf('Ticker') >= 0 && lines[i].indexOf('Name') >= 0) { headerIdx = i; break; }
    }
    if (headerIdx === -1) throw new Error(indexName + ': could not find header row in CSV');
    var headerCols = parseCsvRow(lines[headerIdx]);
    var idxMap = {};
    for (var ci = 0; ci < headerCols.length; ci++) {
      var h = headerCols[ci].toLowerCase().trim();
      if (h === 'ticker') idxMap.ticker = ci;
      if (h === 'name') idxMap.name = ci;
      if (h === 'sector') idxMap.sector = ci;
      if (h === 'asset class') idxMap.asset_class = ci;
      if (h === 'weight (%)' || h === 'weight') idxMap.weight = ci;
      if (h === 'market value' || h === 'market value ($)') idxMap.mv = ci;
      if (h === 'shares' || h === 'shares held') idxMap.shares = ci;
    }
    if (idxMap.ticker === undefined) throw new Error(indexName + ': no Ticker column found. Headers: ' + headerCols.join(','));

    var holdings = [];
    for (var li = headerIdx + 1; li < lines.length; li++) {
      var line = lines[li];
      if (!line.trim()) continue;
      var cols = parseCsvRow(line);
      var tk = (cols[idxMap.ticker] || '').trim();
      if (!tk) continue;
      // Filter out cash and non-equity rows
      var assetClass = idxMap.asset_class !== undefined ? (cols[idxMap.asset_class] || '').trim() : '';
      if (assetClass && assetClass.toLowerCase() !== 'equity') continue;
      // Filter out tickers that are obviously not equity symbols (cash positions, futures, etc.)
      if (tk.length > 5) continue;
      if (tk.indexOf('-') >= 0) continue; // skip preferreds and similar
      var weight = idxMap.weight !== undefined ? parseFloat((cols[idxMap.weight] || '').replace(/[",]/g, '')) : null;
      var mv = idxMap.mv !== undefined ? parseFloat((cols[idxMap.mv] || '').replace(/[",]/g, '')) : null;
      var sh = idxMap.shares !== undefined ? parseFloat((cols[idxMap.shares] || '').replace(/[",]/g, '')) : null;
      var sector = idxMap.sector !== undefined ? (cols[idxMap.sector] || '').trim() : null;
      holdings.push({
        ticker: tk,
        index_name: indexName,
        snapshot_date: snapshotDate,
        weight_pct: isNaN(weight) ? null : weight,
        market_value: isNaN(mv) ? null : mv,
        shares: isNaN(sh) ? null : sh,
        sector: sector,
        asset_class: assetClass || 'Equity'
      });
    }
    return holdings;
  };

  var parseCsvRow = function (row) {
    var cols = [], cur = '', inQuotes = false;
    for (var i = 0; i < row.length; i++) {
      var ch = row[i];
      if (ch === '"') {
        if (inQuotes && row[i + 1] === '"') { cur += '"'; i++; }
        else inQuotes = !inQuotes;
      } else if (ch === ',' && !inQuotes) { cols.push(cur); cur = ''; }
      else cur += ch;
    }
    cols.push(cur);
    return cols;
  };

  var sp500, r2000;
  try {
    await reportProgress({ mode: 'build-universe', ticker: 'IVV', status: 'running', progress_pct: 10, message: 'Fetching IVV (S&P 500) holdings...' });
    sp500 = await fetchHoldings(ivvUrl, 'SP500');
    console.log('SP500 holdings parsed: ' + sp500.length);
    await reportProgress({ mode: 'build-universe', ticker: 'IVV', status: 'running', progress_pct: 30, message: 'Got ' + sp500.length + ' SP500 names. Fetching IWM...' });
    r2000 = await fetchHoldings(iwmUrl, 'R2000');
    console.log('R2000 holdings parsed: ' + r2000.length);
    await reportProgress({ mode: 'build-universe', ticker: 'IWM', status: 'running', progress_pct: 60, message: 'Got ' + r2000.length + ' R2000 names. Saving to DB...' });
  } catch (e) {
    console.error('Holdings fetch failed:', e.message);
    await reportProgress({ mode: 'build-universe', ticker: 'ALL', status: 'error', progress_pct: 0, message: 'Fetch failed: ' + e.message });
    return;
  }

  var allRows = sp500.concat(r2000);
  if (allRows.length < 100) {
    console.error('Suspiciously few holdings: ' + allRows.length + '. Aborting save.');
    await reportProgress({ mode: 'build-universe', ticker: 'ALL', status: 'error', progress_pct: 0, message: 'Only ' + allRows.length + ' holdings parsed - aborting' });
    return;
  }

  // DELETE existing rows for this snapshot_date so the run is idempotent
  await fetch(SB_URL + '/rest/v1/index_membership?snapshot_date=eq.' + snapshotDate, { method: 'DELETE', headers: sbHeaders() });
  await sleep(300);

  // INSERT in batches of 200
  var inserted = 0, errored = 0;
  for (var bi = 0; bi < allRows.length; bi += 200) {
    var batch = allRows.slice(bi, bi + 200);
    var ir = await fetch(SB_URL + '/rest/v1/index_membership', { method: 'POST', headers: sbHeaders(), body: JSON.stringify(batch) });
    if (ir.ok) inserted += batch.length;
    else {
      errored += batch.length;
      var et = await ir.text();
      console.log('Insert batch err: ' + et.slice(0, 300));
    }
    await reportProgress({ mode: 'build-universe', ticker: 'BATCH', status: 'running', progress_pct: 60 + Math.round((bi / allRows.length) * 35), message: 'Saved ' + inserted + '/' + allRows.length });
  }

  console.log('Build universe complete. SP500=' + sp500.length + ', R2000=' + r2000.length + ', inserted=' + inserted + ', errored=' + errored);
  await reportProgress({ mode: 'build-universe', ticker: 'ALL', status: 'complete', progress_pct: 100, message: 'Complete. SP500=' + sp500.length + ', R2000=' + r2000.length + ', inserted=' + inserted });
}


// ============================================================================
// Stage B: Minute oscillation + Optimal TP% per stock
// ============================================================================

function _percentile(arr, p) {
  if (!arr.length) return null;
  var sorted = arr.slice().sort(function(a,b){return a-b;});
  var idx = (sorted.length - 1) * p;
  var lo = Math.floor(idx), hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] * (hi - idx) + sorted[hi] * (idx - lo);
}

function _rollSpreadPct(closes) {
  // Roll's implied spread: 2 * sqrt(|cov(Δp_t, Δp_t-1)|), expressed as % of mean price
  var n = closes.length;
  if (n < 30) return null;
  var dp = [];
  for (var i = 1; i < n; i++) dp.push(closes[i] - closes[i-1]);
  if (dp.length < 2) return null;
  var meanDp = 0;
  for (var i = 0; i < dp.length; i++) meanDp += dp[i];
  meanDp /= dp.length;
  var cov = 0;
  for (var i = 1; i < dp.length; i++) cov += (dp[i] - meanDp) * (dp[i-1] - meanDp);
  cov /= Math.max(1, dp.length - 1);
  if (cov >= 0) return null; // Roll only valid when autocovariance is negative
  var spread = 2 * Math.sqrt(-cov);
  var meanPx = 0;
  for (var i = 0; i < closes.length; i++) meanPx += closes[i];
  meanPx /= closes.length;
  if (meanPx <= 0) return null;
  return (spread / meanPx) * 100;
}

function _bucketBarsByDay(bars, etOff) {
  // Group bars by ET trading day. Bars timestamped in UTC milliseconds.
  // Extended-hours scope: 4 AM ET to 8 PM ET. Bars outside this window are dropped.
  var byDay = {};
  for (var i = 0; i < bars.length; i++) {
    var b = bars[i];
    var ms = b.t;
    var dt = new Date(ms);
    var utcHr = dt.getUTCHours();
    var etHr = utcHr - etOff;
    if (etHr < 0) etHr += 24;
    if (etHr < 4 || etHr >= 20) continue; // outside extended hours
    var dtET = new Date(ms - etOff * 3600 * 1000);
    var dayKey = dtET.toISOString().slice(0, 10);
    if (!byDay[dayKey]) byDay[dayKey] = [];
    byDay[dayKey].push(b);
  }
  return byDay;
}

function _computeOscillationMetrics(bars, dayKey) {
  // Within a single day's bars: compute VWAP, count crossings, measure cycle amplitudes + periods
  if (bars.length < 10) return null;
  // VWAP for the day
  var sumPV = 0, sumV = 0;
  for (var i = 0; i < bars.length; i++) {
    var px = bars[i].vw || bars[i].c;
    sumPV += px * (bars[i].v || 0);
    sumV += (bars[i].v || 0);
  }
  if (sumV <= 0) return null;
  var vwap = sumPV / sumV;

  // Sign series: +1 above VWAP, -1 below. Crossings = transitions.
  // For each cycle (one full sign-segment), record max excursion and length.
  var cycles = [];
  var curSign = 0, cycleStartIdx = 0, cycleMaxExc = 0;
  for (var i = 0; i < bars.length; i++) {
    var px = bars[i].c;
    var sign = px > vwap ? 1 : (px < vwap ? -1 : 0);
    if (sign === 0) continue;
    if (curSign === 0) { curSign = sign; cycleStartIdx = i; cycleMaxExc = Math.abs(px - vwap); continue; }
    if (sign === curSign) {
      var exc = Math.abs(px - vwap);
      if (exc > cycleMaxExc) cycleMaxExc = exc;
    } else {
      // Sign flipped - close out the cycle
      cycles.push({ amp_dollar: cycleMaxExc, amp_pct: vwap > 0 ? (cycleMaxExc / vwap) * 100 : 0, period_min: i - cycleStartIdx, sign: curSign });
      curSign = sign; cycleStartIdx = i; cycleMaxExc = Math.abs(px - vwap);
    }
  }
  // Don't include the last in-flight cycle - it didn't close
  // (this is a deliberate choice: only completed cycles are oscillations)

  // Time-in-range: % of minutes within +/- 0.5 sigma of VWAP
  var sumDevSq = 0;
  for (var i = 0; i < bars.length; i++) {
    var d = bars[i].c - vwap;
    sumDevSq += d * d;
  }
  var sigma = Math.sqrt(sumDevSq / bars.length);
  var inRange = 0, trending = 0;
  for (var i = 0; i < bars.length; i++) {
    var d = Math.abs(bars[i].c - vwap);
    if (d <= 0.5 * sigma) inRange++;
    if (d > 1.0 * sigma) trending++;
  }

  return {
    dayKey: dayKey,
    vwap: vwap,
    sigma: sigma,
    cycles: cycles,
    pct_time_in_range: (inRange / bars.length) * 100,
    pct_time_trending: (trending / bars.length) * 100,
    bar_count: bars.length
  };
}

function _realizedPath(allBars) {
  // Sum of |close[i] - close[i-1]| across all bars. The "total $ traveled" metric.
  if (allBars.length < 2) return 0;
  var sum = 0;
  for (var i = 1; i < allBars.length; i++) sum += Math.abs(allBars[i].c - allBars[i-1].c);
  return sum;
}

function _multiGridSpacing(refPrice) {
  // 0.01% of price, rounded to nearest cent, floor of $0.01
  var raw = refPrice * 0.0001;
  var rounded = Math.round(raw * 100) / 100;
  return Math.max(0.01, rounded);
}

function _simMultiGrid(allBars, spacing, capitalPerLevel, spreadPct, commissionPerSide, MAX_LEVELS) {
  // Walk forward through bars maintaining armed buys + pending sells.
  // Levels are static, evenly spaced from min(low) to max(high) of full window.
  // Returns { fills_total, fills_per_day, profit_per_tp: { tp -> {fills, profit$} } }
  // SKIP if levels exceed MAX_LEVELS (returns null).
  if (allBars.length < 50) return null;

  var minLow = Infinity, maxHigh = -Infinity;
  for (var i = 0; i < allBars.length; i++) {
    if (allBars[i].l < minLow) minLow = allBars[i].l;
    if (allBars[i].h > maxHigh) maxHigh = allBars[i].h;
  }
  if (minLow <= 0 || maxHigh <= minLow) return null;

  // Snap min/max to spacing grid
  var firstLevel = Math.ceil(minLow / spacing) * spacing;
  var lastLevel = Math.floor(maxHigh / spacing) * spacing;
  var nLevels = Math.floor((lastLevel - firstLevel) / spacing) + 1;
  if (nLevels < 2) return null;
  if (nLevels > MAX_LEVELS) return { skipped: 'too_wide', levels: nLevels, spacing: spacing, range_dollar: maxHigh - minLow };

  // Build level prices
  var levels = new Array(nLevels);
  for (var i = 0; i < nLevels; i++) levels[i] = firstLevel + i * spacing;

  // Walk forward ONCE to record (level_idx, fill_bar_idx) pairs.
  // Tracks: armed[i] = true means level i can fill if low <= levels[i]
  // After fill: armed[i] becomes false until a TP fires at this level (which depends on TP%, evaluated later)
  // For multi-TP scoring, we record ALL armed-low touches per level — these are the candidate fills.
  // Then for each TP%, we simulate sell-sequencing per level: a level that fills at bar B and sells at bar B' can fill again from bar B'+1 onward.

  // For efficiency: per level, record list of bar indices where price touched the buy price.
  // We then process per-TP: for each level, walk through its candidate bar list, fill -> tp_target, search forward for the first bar where high >= tp_target, that's a complete cycle. Re-arm next bar after.

  // First pass: collect candidate bar indices per level
  var levelTouches = new Array(nLevels);
  for (var i = 0; i < nLevels; i++) levelTouches[i] = [];

  // Optimization: levels are sorted ascending. For each bar, find which levels its [low, high] crossed.
  // A level l is "touched as buy" if bar.low <= levels[l] AND levels[l] <= bar.high (price passed through it during the bar)
  // But honestly grid bots fire when low <= limit, so we use that
  for (var bi = 0; bi < allBars.length; bi++) {
    var b = allBars[bi];
    // Binary search: find highest level <= bar.high (limit price the bar's high touches)
    if (b.h < firstLevel || b.l > lastLevel) continue;
    var lo = Math.max(0, Math.ceil((b.l - firstLevel) / spacing));
    var hi = Math.min(nLevels - 1, Math.floor((b.h - firstLevel) / spacing));
    for (var li = lo; li <= hi; li++) {
      levelTouches[li].push(bi);
    }
  }

  // For each TP%, simulate per level using the candidate touch list
  // Returns map of tp -> { fills, profit_dollar }
  var simResultsByTp = function(tpPctList) {
    var results = {};
    for (var ti = 0; ti < tpPctList.length; ti++) {
      var tpPct = tpPctList[ti];
      var totalFills = 0;
      // For each level: replay touches with sell-blocking
      for (var li = 0; li < nLevels; li++) {
        var touches = levelTouches[li];
        if (!touches.length) continue;
        var levelPx = levels[li];
        var tpPx = levelPx * (1 + tpPct / 100);
        var blockedUntil = -1;
        for (var ti2 = 0; ti2 < touches.length; ti2++) {
          var fillBar = touches[ti2];
          if (fillBar <= blockedUntil) continue;
          // Fill at levelPx. Find first bar from fillBar onwards where high >= tpPx.
          var sellBar = -1;
          for (var sb = fillBar; sb < allBars.length; sb++) {
            if (allBars[sb].h >= tpPx) { sellBar = sb; break; }
          }
          if (sellBar === -1) break; // no exit found in window, stop counting fills for this level
          totalFills++;
          blockedUntil = sellBar; // can't refill until next bar after sell
        }
      }
      // Profit per fill = $1 * (TP% - spread%) - commission cost (negligible at $1/level)
      // Cost: 2 * 0.0025 / fillPrice in $/share, but with $1 capital/level the share count = 1/fillPrice
      // So commission per fill in $ = 2 * 0.0025 * (1/fillPrice) = 0.005/fillPrice. Negligible vs $1 * TP%.
      // Approximation: profit_per_fill = capital * (TP% - spread%) / 100, and we ignore comm (always tiny)
      var profitPerFill = capitalPerLevel * (tpPct - spreadPct) / 100;
      var totalProfit = totalFills * profitPerFill;
      results[tpPct.toFixed(1)] = { fills: totalFills, profit_dollar: totalProfit };
    }
    return results;
  };

  return {
    skipped: null,
    levels: nLevels,
    spacing: spacing,
    first_level: firstLevel,
    last_level: lastLevel,
    range_dollar: maxHigh - minLow,
    simResultsByTp: simResultsByTp
  };
}

function _walkForwardOptimalTP(bars, tpPct, refPrice, spreadPct, commissionPerSide) {
  // Single-level walk-forward: buy at first bar's open, TP = buy * (1 + tpPct/100).
  // When TP fills, restart from the bar's low. End-of-extended-hours: cancel any open buy.
  // Returns { fills, total_profit_pct, total_profit_dollar }
  var fills = 0;
  var totalProfitPct = 0;
  var buyPx = null;
  var tpPx = null;
  for (var i = 0; i < bars.length; i++) {
    var b = bars[i];
    if (buyPx === null) {
      buyPx = b.o;
      tpPx = buyPx * (1 + tpPct / 100);
      // Check if TP also hits within this bar (immediate fill scenario)
      if (b.h >= tpPx) {
        fills++;
        totalProfitPct += tpPct;
        // Restart from this bar's low (next "buy")
        buyPx = b.l;
        tpPx = buyPx * (1 + tpPct / 100);
      }
      continue;
    }
    // Buy is open, check if TP fills this bar
    if (b.h >= tpPx) {
      fills++;
      totalProfitPct += tpPct;
      // Restart from this bar's low
      buyPx = b.l;
      tpPx = buyPx * (1 + tpPct / 100);
    }
  }
  // Net out costs: each fill pays spread + 2*commission
  // commissionPerSide is in $/share, so $-cost per fill = 2 * commissionPerSide
  // We're computing per-share profit, so $-profit per fill = (tpPct/100) * buyPx - 2*commission - (spreadPct/100)*buyPx
  // For aggregate profit: sum over fills, but since buyPx changes, approximate using refPrice
  var dollarProfitPerFill = (tpPct / 100) * refPrice - 2 * commissionPerSide - (spreadPct / 100) * refPrice;
  var totalDollarProfit = fills * dollarProfitPerFill;
  return {
    fills: fills,
    total_profit_pct: totalProfitPct,
    total_profit_dollar: totalDollarProfit,
    dollar_profit_per_fill: dollarProfitPerFill
  };
}

async function fetchMinuteBars(ticker, fromStr, toStr) {
  var url = "https://api.polygon.io/v2/aggs/ticker/" + ticker + "/range/1/minute/" + fromStr + "/" + toStr + "?adjusted=true&sort=asc&limit=50000&apiKey=" + POLYGON_KEY;
  var ctrl = new AbortController();
  var timer = setTimeout(function () { ctrl.abort(); }, 60000);
  try {
    var r = await fetch(url, { signal: ctrl.signal });
    clearTimeout(timer);
    if (!r.ok) return { ok: false, status: r.status };
    var body = await r.json();
    return { ok: true, results: dayHoursOnly(body.results) };
  } catch (e) {
    clearTimeout(timer);
    return { ok: false, error: e.message };
  }
}

async function processOneTickerMinuteOsc(u, scanDate, fromStr, toStr, etOff) {
  var tk = u.ticker;
  var refPrice = u.price;
  var fr = await fetchMinuteBars(tk, fromStr, toStr);
  if (!fr.ok) return { ticker: tk, status: 'fetch_error', detail: fr.status || fr.error };
  if (!fr.results.length) return { ticker: tk, status: 'no_data' };

  var byDay = _bucketBarsByDay(fr.results, etOff);
  var dayKeys = Object.keys(byDay).sort();
  if (dayKeys.length < 5) return { ticker: tk, status: 'too_few_days', detail: dayKeys.length };

  // Per-day metrics
  var allCyclesPerDay = [];
  var allAmpDollar = [];
  var allAmpPct = [];
  var allPeriods = [];
  var totalInRange = 0, totalTrending = 0, totalBars = 0;
  var hourlyBuckets = {}; // hour-of-day -> { cycles: count, days: count }

  for (var di = 0; di < dayKeys.length; di++) {
    var dk = dayKeys[di];
    var dayBars = byDay[dk];
    var m = _computeOscillationMetrics(dayBars, dk);
    if (!m) continue;
    allCyclesPerDay.push(m.cycles.length);
    for (var ci = 0; ci < m.cycles.length; ci++) {
      allAmpDollar.push(m.cycles[ci].amp_dollar);
      allAmpPct.push(m.cycles[ci].amp_pct);
      allPeriods.push(m.cycles[ci].period_min);
    }
    totalInRange += m.pct_time_in_range * m.bar_count / 100;
    totalTrending += m.pct_time_trending * m.bar_count / 100;
    totalBars += m.bar_count;

    // Hourly breakdown - bucket cycles by their start-bar's ET hour
    for (var ci = 0; ci < m.cycles.length; ci++) {
      // Approximate cycle hour as start of cycle
      // (m.cycles[ci] doesn't currently track timestamp - skip detailed hourly)
    }
  }
  // Rough hourly density: count bars per hour-of-day across all days
  for (var di = 0; di < dayKeys.length; di++) {
    var dayBars = byDay[dayKeys[di]];
    for (var bi = 0; bi < dayBars.length; bi++) {
      var b = dayBars[bi];
      var dt = new Date(b.t);
      var etHr = dt.getUTCHours() - etOff;
      if (etHr < 0) etHr += 24;
      if (!hourlyBuckets[etHr]) hourlyBuckets[etHr] = { bar_count: 0, day_set: {} };
      hourlyBuckets[etHr].bar_count++;
      hourlyBuckets[etHr].day_set[dayKeys[di]] = true;
    }
  }
  var hourlyArr = [];
  Object.keys(hourlyBuckets).sort(function(a,b){return parseInt(a)-parseInt(b);}).forEach(function(h){
    var hb = hourlyBuckets[h];
    var nDays = Object.keys(hb.day_set).length;
    hourlyArr.push({ hour: parseInt(h), bars_per_day: nDays > 0 ? hb.bar_count / nDays : 0 });
  });

  // Spread: Roll's implied on minute closes (across all bars)
  var allCloses = [];
  for (var i = 0; i < fr.results.length; i++) allCloses.push(fr.results[i].c);
  var rollSpread = _rollSpreadPct(allCloses);
  var spreadUsed = (rollSpread != null && rollSpread > 0 && rollSpread < 5) ? rollSpread : 0.05; // fallback 5 bps

  var oscRow = {
    ticker: tk, scan_date: scanDate, lookback_days: 30,
    bars_count: fr.results.length,
    trading_days: dayKeys.length,
    spread_pct: Math.round(spreadUsed * 1000) / 1000,
    cycles_per_day_mean: allCyclesPerDay.length ? (allCyclesPerDay.reduce(function(a,b){return a+b;},0) / allCyclesPerDay.length) : null,
    cycles_per_day_p25: _percentile(allCyclesPerDay, 0.25),
    cycles_per_day_p50: _percentile(allCyclesPerDay, 0.50),
    cycles_per_day_p75: _percentile(allCyclesPerDay, 0.75),
    cycles_per_day_p90: _percentile(allCyclesPerDay, 0.90),
    amp_dollar_mean: allAmpDollar.length ? (allAmpDollar.reduce(function(a,b){return a+b;},0) / allAmpDollar.length) : null,
    amp_dollar_p25: _percentile(allAmpDollar, 0.25),
    amp_dollar_p50: _percentile(allAmpDollar, 0.50),
    amp_dollar_p75: _percentile(allAmpDollar, 0.75),
    amp_dollar_p90: _percentile(allAmpDollar, 0.90),
    amp_dollar_p95: _percentile(allAmpDollar, 0.95),
    amp_pct_mean: allAmpPct.length ? (allAmpPct.reduce(function(a,b){return a+b;},0) / allAmpPct.length) : null,
    amp_pct_p25: _percentile(allAmpPct, 0.25),
    amp_pct_p50: _percentile(allAmpPct, 0.50),
    amp_pct_p75: _percentile(allAmpPct, 0.75),
    amp_pct_p90: _percentile(allAmpPct, 0.90),
    amp_pct_p95: _percentile(allAmpPct, 0.95),
    period_min_mean: allPeriods.length ? (allPeriods.reduce(function(a,b){return a+b;},0) / allPeriods.length) : null,
    period_min_p25: _percentile(allPeriods, 0.25),
    period_min_p50: _percentile(allPeriods, 0.50),
    period_min_p75: _percentile(allPeriods, 0.75),
    pct_time_in_range: totalBars > 0 ? (totalInRange / totalBars) * 100 : null,
    pct_time_trending: totalBars > 0 ? (totalTrending / totalBars) * 100 : null,
    hourly_breakdown: { hours: hourlyArr },
    adv_dollars: u.adv_dollars != null ? Math.round(u.adv_dollars) : null
  };
  // Round all numerics to clean precision
  ['cycles_per_day_mean','cycles_per_day_p25','cycles_per_day_p50','cycles_per_day_p75','cycles_per_day_p90','period_min_mean','period_min_p25','period_min_p50','period_min_p75','pct_time_in_range','pct_time_trending'].forEach(function(k){if(oscRow[k]!=null)oscRow[k]=Math.round(oscRow[k]*100)/100;});
  ['amp_dollar_mean','amp_dollar_p25','amp_dollar_p50','amp_dollar_p75','amp_dollar_p90','amp_dollar_p95'].forEach(function(k){if(oscRow[k]!=null)oscRow[k]=Math.round(oscRow[k]*10000)/10000;});
  ['amp_pct_mean','amp_pct_p25','amp_pct_p50','amp_pct_p75','amp_pct_p90','amp_pct_p95'].forEach(function(k){if(oscRow[k]!=null)oscRow[k]=Math.round(oscRow[k]*1000)/1000;});

  // Optimal TP%: scan 0.1% to 5.0% in 0.1% steps
  // Walk-forward each day independently (TIF=day+ext_hours), sum across days
  var commission = 0.0025; // per side per share
  var scoreCurve = [];
  var bestTp = null, bestProfit = -Infinity;
  var bestFills = 0, bestProfitPct = 0;
  // TP% search range: 0.1% to 10.0% in 0.1% steps (100 candidates)
  // Wider than typical grid range to surface high-amp opportunities on micro-caps
  for (var tpStep = 1; tpStep <= 100; tpStep++) {
    var tpPct = tpStep / 10;
    var totalFills = 0, totalDollarProfit = 0, totalProfitPct = 0;
    for (var di = 0; di < dayKeys.length; di++) {
      var sim = _walkForwardOptimalTP(byDay[dayKeys[di]], tpPct, refPrice, spreadUsed, commission);
      totalFills += sim.fills;
      totalDollarProfit += sim.total_profit_dollar;
      totalProfitPct += sim.total_profit_pct;
    }
    var profitPerDay = totalDollarProfit / dayKeys.length;
    scoreCurve.push({ tp: tpPct, fills: totalFills, profit_dollar: Math.round(totalDollarProfit * 100) / 100, profit_per_day: Math.round(profitPerDay * 100) / 100 });
    if (profitPerDay > bestProfit) {
      bestProfit = profitPerDay;
      bestTp = tpPct;
      bestFills = totalFills;
      bestProfitPct = totalProfitPct;
    }
  }

  // Find local maxima in score curve (top 3)
  var localPeaks = [];
  for (var i = 1; i < scoreCurve.length - 1; i++) {
    if (scoreCurve[i].profit_per_day >= scoreCurve[i-1].profit_per_day && scoreCurve[i].profit_per_day >= scoreCurve[i+1].profit_per_day && scoreCurve[i].profit_per_day > 0) {
      localPeaks.push({ tp: scoreCurve[i].tp, profit: scoreCurve[i].profit_per_day });
    }
  }
  localPeaks.sort(function(a,b){return b.profit - a.profit;});
  var top3Tps = localPeaks.slice(0, 3).map(function(p){return p.tp;});

  var dollarPerFillAtBest = (bestTp / 100) * refPrice - 2 * commission - (spreadUsed / 100) * refPrice;

  // ============================================================
  // Multi-level grid simulation (0.01% spacing rounded to penny, $1/level)
  // ============================================================
  var allBarsForGrid = fr.results; // use full window across all sessions
  var realizedPath = _realizedPath(allBarsForGrid);
  var pennyTouchesPerDayMean = (realizedPath / 0.01) / dayKeys.length;
  var priceRange30d = 0;
  if (allBarsForGrid.length) {
    var pmin = Infinity, pmax = -Infinity;
    for (var pi = 0; pi < allBarsForGrid.length; pi++) {
      if (allBarsForGrid[pi].l < pmin) pmin = allBarsForGrid[pi].l;
      if (allBarsForGrid[pi].h > pmax) pmax = allBarsForGrid[pi].h;
    }
    priceRange30d = pmax - pmin;
  }

  var multiSpacing = _multiGridSpacing(refPrice);
  var multiResult = _simMultiGrid(allBarsForGrid, multiSpacing, 1.0, spreadUsed, commission, 5000);

  var multiFields = {
    multi_grid_spacing_dollar: Math.round(multiSpacing * 10000) / 10000,
    multi_grid_spacing_pct: 0.01,
    multi_grid_levels: null,
    multi_grid_capital_total: null,
    multi_grid_tp_pct: null,
    multi_grid_fills_per_day: null,
    multi_grid_profit_dollar_per_day: null,
    multi_grid_return_pct_per_day: null,
    multi_grid_score_curve: null,
    multi_grid_skipped: null
  };

  if (multiResult && multiResult.skipped === 'too_wide') {
    multiFields.multi_grid_levels = multiResult.levels;
    multiFields.multi_grid_capital_total = multiResult.levels;
    multiFields.multi_grid_skipped = 'too_wide';
  } else if (multiResult && multiResult.simResultsByTp) {
    var tpList = [];
    for (var ts = 1; ts <= 100; ts++) tpList.push(ts / 10);
    var simRes = multiResult.simResultsByTp(tpList);
    var bestMtp = null, bestMprofit = -Infinity, bestMfills = 0;
    var mScoreCurve = [];
    for (var ts2 = 0; ts2 < tpList.length; ts2++) {
      var tpKey = tpList[ts2].toFixed(1);
      var sr = simRes[tpKey];
      var profitPerDay = sr.profit_dollar / dayKeys.length;
      mScoreCurve.push({ tp: tpList[ts2], fills: sr.fills, profit_dollar: Math.round(sr.profit_dollar * 100) / 100, profit_per_day: Math.round(profitPerDay * 100) / 100 });
      if (profitPerDay > bestMprofit) {
        bestMprofit = profitPerDay;
        bestMtp = tpList[ts2];
        bestMfills = sr.fills;
      }
    }
    var capitalTotal = multiResult.levels * 1.0;
    multiFields.multi_grid_levels = multiResult.levels;
    multiFields.multi_grid_capital_total = Math.round(capitalTotal * 100) / 100;
    multiFields.multi_grid_tp_pct = bestMtp;
    multiFields.multi_grid_fills_per_day = Math.round((bestMfills / dayKeys.length) * 100) / 100;
    multiFields.multi_grid_profit_dollar_per_day = Math.round(bestMprofit * 100) / 100;
    multiFields.multi_grid_return_pct_per_day = capitalTotal > 0 ? Math.round((bestMprofit / capitalTotal) * 10000) / 100 : null;
    multiFields.multi_grid_score_curve = mScoreCurve;
  }

  var tpRow = {
    ticker: tk, scan_date: scanDate, lookback_days: 30, trading_days: dayKeys.length,
    tp_pct: bestTp,
    tp_dollar: refPrice ? Math.round(refPrice * (bestTp / 100) * 100) / 100 : null,
    expected_fills_per_day: Math.round((bestFills / dayKeys.length) * 100) / 100,
    expected_profit_pct_per_day: Math.round((bestProfitPct / dayKeys.length) * 100) / 100,
    expected_profit_dollar_per_day: Math.round(bestProfit * 100) / 100,
    total_fills_in_window: bestFills,
    spread_pct_used: Math.round(spreadUsed * 1000) / 1000,
    cost_dollars_per_fill: Math.round((2 * commission + (spreadUsed / 100) * refPrice) * 10000) / 10000,
    top_3_tps: top3Tps,
    score_curve: scoreCurve,
    ref_price: refPrice,
    adv_dollars: u.adv_dollars != null ? Math.round(u.adv_dollars) : null,
    market_cap: u.market_cap != null ? Math.round(u.market_cap) : null,
    realized_path_30d_dollar: Math.round(realizedPath * 100) / 100,
    penny_touches_per_day_mean: Math.round(pennyTouchesPerDayMean),
    price_range_30d_dollar: Math.round(priceRange30d * 100) / 100,
    multi_grid_spacing_dollar: multiFields.multi_grid_spacing_dollar,
    multi_grid_spacing_pct: multiFields.multi_grid_spacing_pct,
    multi_grid_levels: multiFields.multi_grid_levels,
    multi_grid_capital_total: multiFields.multi_grid_capital_total,
    multi_grid_tp_pct: multiFields.multi_grid_tp_pct,
    multi_grid_fills_per_day: multiFields.multi_grid_fills_per_day,
    multi_grid_profit_dollar_per_day: multiFields.multi_grid_profit_dollar_per_day,
    multi_grid_return_pct_per_day: multiFields.multi_grid_return_pct_per_day,
    multi_grid_score_curve: multiFields.multi_grid_score_curve,
    multi_grid_skipped: multiFields.multi_grid_skipped
  };

  return { ticker: tk, status: 'ok', oscRow: oscRow, tpRow: tpRow };
}

async function runMinuteOsc() {
  var scanDate = new Date().toISOString().slice(0, 10);

  // Concurrent-run guard
  try {
    var lockR = await fetch(SB_URL + "/rest/v1/pipeline_status?mode=eq.minute-osc&status=eq.running&select=started_at&limit=5", { headers: sbHeaders() });
    if (lockR.ok) {
      var lockRows = await lockR.json();
      var nowMs = Date.now();
      for (var li = 0; li < lockRows.length; li++) {
        var ageSec = (nowMs - new Date(lockRows[li].started_at).getTime()) / 1000;
        if (ageSec < 3600) {
          await reportProgress({ mode: "minute-osc", ticker: "ALL", status: "error", progress_pct: 0, message: "Another minute-osc is running (started " + Math.round(ageSec) + "s ago). Aborting." });
          return;
        }
      }
    }
  } catch (e) {}

  await reportProgress({ mode: 'minute-osc', ticker: 'ALL', status: 'running', progress_pct: 0, message: 'Loading universe from screener...' });

  // Load universe (latest screener scan, paginated)
  var universe = [];
  var seen = {};
  var off = 0;
  var batch = [];
  do {
    batch = [];
    var r = await fetch(SB_URL + '/rest/v1/cached_oscillation_screener?scan_date=eq.' + (await getLatestScreenerDate()) + '&select=ticker,price,market_cap,adv_dollars&order=ticker.asc&limit=1000&offset=' + off, { headers: sbHeaders() });
    if (r.ok) batch = await r.json();
    for (var i = 0; i < batch.length; i++) {
      if (!seen[batch[i].ticker]) { seen[batch[i].ticker] = true; universe.push(batch[i]); }
    }
    off += 1000;
  } while (batch.length >= 1000);

  console.log('Universe size: ' + universe.length);
  if (!universe.length) {
    await reportProgress({ mode: 'minute-osc', ticker: 'ALL', status: 'error', progress_pct: 0, message: 'No screener universe found' });
    return;
  }

  // Compute date range: 30 calendar days back from scanDate
  var endDate = new Date(scanDate + 'T12:00:00Z');
  var startDate = new Date(endDate); startDate.setDate(startDate.getDate() - 45); // 45 cal days = ~30 trading
  var fromStr = startDate.toISOString().slice(0, 10);
  var toStr = scanDate;

  // ET offset for scanDate
  var testDate = new Date(scanDate + 'T12:00:00Z');
  var utcH = testDate.getUTCHours();
  var etStr = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hour12: false }).format(testDate);
  var etOff = utcH - parseInt(etStr);

  // Clear today's rows
  await fetch(SB_URL + '/rest/v1/minute_oscillation_results?scan_date=eq.' + scanDate, { method: 'DELETE', headers: sbHeaders() });
  await fetch(SB_URL + '/rest/v1/optimal_tp_minute?scan_date=eq.' + scanDate, { method: 'DELETE', headers: sbHeaders() });
  await sleep(300);

  // Process 2-wide. Use a shared index pointer.
  var nextIdx = 0;
  var processed = 0, succeeded = 0, errored = 0, noData = 0;
  var oscBuffer = [], tpBuffer = [];
  var totalCount = universe.length;

  async function worker(workerIdx) {
    while (true) {
      var myIdx = nextIdx++;
      if (myIdx >= totalCount) return;
      var u = universe[myIdx];
      try {
        var res = await processOneTickerMinuteOsc(u, scanDate, fromStr, toStr, etOff);
        if (res.status === 'ok') {
          oscBuffer.push(res.oscRow);
          tpBuffer.push(res.tpRow);
          succeeded++;
        } else if (res.status === 'no_data' || res.status === 'too_few_days') {
          noData++;
        } else {
          errored++;
        }
      } catch (e) {
        errored++;
        console.log('Crash on ' + u.ticker + ': ' + e.message);
      }
      processed++;
      if (processed % 25 === 0) {
        var pct = Math.round((processed / totalCount) * 90); // save phase = remaining 10%
        await reportProgress({ mode: 'minute-osc', ticker: u.ticker, status: 'running', progress_pct: pct, message: 'Processed ' + processed + '/' + totalCount + ' (' + succeeded + ' ok, ' + noData + ' no-data, ' + errored + ' err)' });
        // Periodic flush of buffers to avoid memory pressure
        if (oscBuffer.length >= 100) {
          await flushBuffers();
        }
      }
    }
  }

  async function flushBuffers() {
    if (oscBuffer.length === 0 && tpBuffer.length === 0) return;
    var oscBatch = oscBuffer.splice(0, oscBuffer.length);
    var tpBatch = tpBuffer.splice(0, tpBuffer.length);
    // Save in chunks of 50
    for (var bi = 0; bi < oscBatch.length; bi += 50) {
      var chunk = oscBatch.slice(bi, bi + 50);
      var sr = await fetch(SB_URL + '/rest/v1/minute_oscillation_results', { method: 'POST', headers: Object.assign({}, sbHeaders(), { 'Prefer': 'return=minimal' }), body: JSON.stringify(chunk) });
      if (!sr.ok) console.log('osc save batch err: ' + sr.status + ' ' + (await sr.text()).slice(0, 200));
      await sleep(100);
    }
    for (var bi = 0; bi < tpBatch.length; bi += 50) {
      var chunk = tpBatch.slice(bi, bi + 50);
      var sr = await fetch(SB_URL + '/rest/v1/optimal_tp_minute', { method: 'POST', headers: Object.assign({}, sbHeaders(), { 'Prefer': 'return=minimal' }), body: JSON.stringify(chunk) });
      if (!sr.ok) console.log('tp save batch err: ' + sr.status + ' ' + (await sr.text()).slice(0, 200));
      await sleep(100);
    }
  }

  await Promise.all([worker(0), worker(1)]);
  await flushBuffers();

  await reportProgress({ mode: 'minute-osc', ticker: 'ALL', status: 'complete', progress_pct: 100, message: 'Complete. ' + succeeded + ' classified, ' + noData + ' no-data, ' + errored + ' errors of ' + totalCount });
  console.log('Minute-osc complete: ' + succeeded + ' ok / ' + noData + ' no-data / ' + errored + ' err / ' + totalCount + ' total');
}

async function getLatestScreenerDate() {
  var r = await fetch(SB_URL + '/rest/v1/cached_oscillation_screener?select=scan_date&order=scan_date.desc&limit=1', { headers: sbHeaders() });
  if (r.ok) {
    var rows = await r.json();
    if (rows.length) return rows[0].scan_date;
  }
  return new Date().toISOString().slice(0, 10);
}

// ═══════════════════════════════════════════════════════════════════════════════
// TipRanks Daily Sync — fetches TipRanks data for the watchlist tickers and (Nov 28 2026) every stock on
// the four ADV lists, via the CF Worker proxy, saves to tipranks_cache (+ stocks_glance_cache for
// watchlist tickers). Since Nov 28 2026 at a quarter of the old speed: 10 s between calls (was 2.5 s).
// v757 (2 Dec 2026): also every stock in Stock Selection's Other and Shortlist (stock_selection_names); and onlyTickers (the
// workflow's tickers input, sent by the catch-up ops.tracked_fill for names just added) reads TipRanks for just those stocks into
// tipranks_cache, at the same pace, with no watchlist, Polygon or Stocks at a Glance step.
// ═══════════════════════════════════════════════════════════════════════════════
async function runTipRanksSync(onlyTickers) {
  var subset = Array.isArray(onlyTickers) && onlyTickers.length > 0;
  console.log(subset ? '\n=== TIPRANKS CATCH-UP for ' + onlyTickers.length + ' names ===\n' : '\n=== DAILY DATA SYNC (Polygon + TipRanks) ===\n');
  await reportProgress({ mode: 'tipranks-sync', ticker: 'ALL', status: 'running', progress_pct: 0, message: subset ? 'Catch-up for ' + onlyTickers.length + ' names just added (' + onlyTickers.join(' ') + ')' : 'Starting daily sync' });

  // 1. Get all unique tickers across all watchlists (not for a catch-up)
  var allRows = [];
  var offset = 0;
  while (!subset) {
    var r = await sbFetch('stocks_watchlist?select=ticker&order=ticker.asc&limit=1000&offset=' + offset);
    if (!r.length) break;
    allRows = allRows.concat(r);
    if (r.length < 1000) break;
    offset += 1000;
  }

  // Deduplicate
  var seen = {};
  var tickers = [];
  allRows.forEach(function(row) {
    if (!seen[row.ticker]) { seen[row.ticker] = true; tickers.push(row.ticker); }
  });

  console.log('Unique watchlist tickers: ' + tickers.length);
  if (tickers.length === 0 && !subset) { console.log('No tickers found.'); return; }

  // Nov 28 2026 (user request): TipRanks is also read for every STOCK on the four ADV lists that no watchlist holds, so Stock
  // Selection and the cycles reports have TipRanks figures for the whole list; and funds are no longer asked at all.
  //   - funds (ETF / ETV / ETN / ETS in market_universe_full, or asset_type in segmented_lists): TipRanks answers 404 for them
  //     every day (44 of the 45 daily "no coverage" answers were ETFs / ETVs), so asking cost a request and 10 s each. Stocks at
  //     a Glance still re-checks its own no-coverage rows weekly (v699), so its funds keep their marker.
  //   - list-only stocks: TipRanks only (no Polygon phase) and only tipranks_cache, not stocks_glance_cache, which belongs to
  //     the watchlists. Watchlist tickers go first, as before.
  // A failed read of either table leaves the old behaviour for that part (all watchlist tickers asked / no list stocks added).
  var FUND_TYPES = { ETF: 1, ETV: 1, ETN: 1, ETS: 1 };
  var fundSkip = {};
  try {
    for (var fi = 0; fi < tickers.length; fi += 100) {
      var fq = encodeURIComponent('(' + tickers.slice(fi, fi + 100).map(function(t) { return '"' + t + '"'; }).join(',') + ')');
      var frows = await sbFetch('market_universe_full?select=ticker,type&ticker=in.' + fq);
      frows.forEach(function(r0) { if (FUND_TYPES[r0.type]) fundSkip[r0.ticker] = true; });
    }
  } catch (e) { fundSkip = {}; console.log('market_universe_full read failed (' + e.message + '): watchlist funds asked as before'); }
  var listOnly = [], listErr = null;
  if (subset) {   // v757: the catch-up's names, as given (the catch-up sends stocks only)
    var sseen = {};
    onlyTickers.forEach(function(t0) { var t1 = String(t0 || '').trim().toUpperCase(); if (t1 && !sseen[t1]) { sseen[t1] = true; listOnly.push(t1); } });
  } else try {
    // v757: every stock Stock Selection shows (the lists, Other, Shortlist), not only the lists
    var lrows = await sbFetchPaginated('stock_selection_names?select=ticker,asset_type&order=ticker.asc');
    var lseen = {};
    lrows.forEach(function(r0) {
      if (!r0.ticker || lseen[r0.ticker] || seen[r0.ticker]) return;
      lseen[r0.ticker] = true;
      if (!FUND_TYPES[r0.asset_type]) listOnly.push(r0.ticker);
    });
  } catch (e) { listErr = e.message; console.log('stock_selection_names read failed (' + e.message + '): list stocks not added today'); }
  var trTickers = tickers.filter(function(t) { return !fundSkip[t]; }).concat(listOnly);
  var glanceOf = {}; tickers.forEach(function(t) { glanceOf[t] = true; });
  console.log('TipRanks tickers: ' + trTickers.length + ' (' + (tickers.length - Object.keys(fundSkip).length) + ' watchlist, ' +
    Object.keys(fundSkip).length + ' watchlist funds skipped, ' + listOnly.length + ' list-only stocks' + (listErr ? '; LIST READ FAILED' : '') + ')');

  // ═══════════════════════════════════════════════════════════════════════
  // PHASE 1: POLYGON DATA (price, mkt cap, ranges, ATR)
  // Batches of 10, 1s between batches. ~13 seconds for 130 tickers.
  // ═══════════════════════════════════════════════════════════════════════
  console.log('\n--- Phase 1: Polygon refresh ---');
  var etFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' });
  var today = new Date();
  var toStr = etFmt.format(today);
  var d52 = new Date(today); d52.setDate(d52.getDate() - 365);
  var from52 = etFmt.format(d52);
  var epoch90 = new Date(today); epoch90.setDate(epoch90.getDate() - 90); var ep90 = epoch90.getTime();
  var epoch30 = new Date(today); epoch30.setDate(epoch30.getDate() - 30); var ep30 = epoch30.getTime();
  var epoch7 = new Date(today); epoch7.setDate(epoch7.getDate() - 7); var ep7 = epoch7.getTime();

  var polyOk = 0, polyFail = 0;
  var BATCH_SIZE = 10;

  for (var bi = 0; bi < tickers.length; bi += BATCH_SIZE) {
    var batch = tickers.slice(bi, bi + BATCH_SIZE);
    var promises = batch.map(async function(tk) {
      try {
        var base = 'https://api.polygon.io';
        var [refR, aggR, snapR] = await Promise.all([
          fetch(base + '/v3/reference/tickers/' + tk + '?apiKey=' + POLYGON_KEY),
          fetch(base + '/v2/aggs/ticker/' + tk + '/range/1/day/' + from52 + '/' + toStr + '?adjusted=true&sort=asc&limit=300&apiKey=' + POLYGON_KEY),
          fetch(base + '/v2/snapshot/locale/us/markets/stocks/tickers/' + tk + '?apiKey=' + POLYGON_KEY)
        ]);
        var refD = await refR.json(), aggD = await aggR.json(), snapD = await snapR.json();

        var mc = (refD.results && refD.results.market_cap) || null;
        var dayC = snapD.ticker && snapD.ticker.day ? snapD.ticker.day.c : null;
        var prevC = snapD.ticker && snapD.ticker.prevDay ? snapD.ticker.prevDay.c : null;
        var price = (dayC && dayC > 0) ? dayC : (prevC || null);
        var bars = aggD.results || [];

        var w52h = null, w52l = null, d90h = null, d90l = null;
        var d30h = null, d30l = null, d7h = null, d7l = null;
        bars.forEach(function(b) {
          if (b.h != null) {
            if (w52h == null || b.h > w52h) w52h = b.h;
            if (w52l == null || b.l < w52l) w52l = b.l;
            if (b.t >= ep90) { if (d90h == null || b.h > d90h) d90h = b.h; if (d90l == null || b.l < d90l) d90l = b.l; }
            if (b.t >= ep30) { if (d30h == null || b.h > d30h) d30h = b.h; if (d30l == null || b.l < d30l) d30l = b.l; }
            if (b.t >= ep7) { if (d7h == null || b.h > d7h) d7h = b.h; if (d7l == null || b.l < d7l) d7l = b.l; }
          }
        });

        // ATR computation
        var atr30p = null, atr30d = null, atr5p = null, atr5d = null;
        if (bars.length >= 2) {
          var trVals = [];
          for (var ti = 1; ti < bars.length; ti++) {
            var hi = bars[ti].h, lo = bars[ti].l, pc = bars[ti - 1].c;
            if (hi != null && lo != null && pc != null) {
              trVals.push(Math.max(hi - lo, Math.abs(hi - pc), Math.abs(lo - pc)));
            }
          }
          var lastC = bars[bars.length - 1].c;
          if (trVals.length >= 5 && lastC > 0) {
            var t5 = trVals.slice(-5);
            var a5 = t5.reduce(function(a, b) { return a + b; }, 0) / t5.length;
            atr5d = Math.round(a5 * 100) / 100;
            atr5p = Math.round(a5 / lastC * 10000) / 100;
          }
          if (trVals.length >= 30 && lastC > 0) {
            var t30 = trVals.slice(-30);
            var a30 = t30.reduce(function(a, b) { return a + b; }, 0) / t30.length;
            atr30d = Math.round(a30 * 100) / 100;
            atr30p = Math.round(a30 / lastC * 10000) / 100;
          } else if (trVals.length >= 5 && lastC > 0) {
            var aAll = trVals.reduce(function(a, b) { return a + b; }, 0) / trVals.length;
            atr30d = Math.round(aAll * 100) / 100;
            atr30p = Math.round(aAll / lastC * 10000) / 100;
          }
        }

        // Save via RPC
        await fetch(SB_URL + '/rest/v1/rpc/save_glance_polygon', {
          method: 'POST',
          headers: sbHeaders(),
          body: JSON.stringify({
            p_ticker: tk, p_price: price, p_market_cap: mc,
            p_w52h: w52h, p_w52l: w52l, p_d90h: d90h, p_d90l: d90l,
            p_d30h: d30h, p_d30l: d30l, p_d7h: d7h, p_d7l: d7l,
            p_atr30_pct: atr30p, p_atr30_dol: atr30d,
            p_atr5_pct: atr5p, p_atr5_dol: atr5d
          })
        });

        polyOk++;
        return tk + ':OK';
      } catch (e) {
        polyFail++;
        return tk + ':FAIL(' + e.message + ')';
      }
    });

    var results = await Promise.all(promises);
    console.log('  Batch ' + Math.floor(bi / BATCH_SIZE + 1) + ': ' + results.join(', '));

    // 1s between batches
    if (bi + BATCH_SIZE < tickers.length) await sleep(1000);
  }

  console.log('Polygon complete: ' + polyOk + ' ok, ' + polyFail + ' fail');
  await reportProgress({ mode: 'tipranks-sync', ticker: 'ALL', status: 'running', progress_pct: 30, message: subset ? 'Catch-up: TipRanks for ' + trTickers.length + ' names...' : 'Polygon done (' + polyOk + '/' + tickers.length + '). Starting TipRanks...' });

  // ═══════════════════════════════════════════════════════════════════════
  // PHASE 2: TIPRANKS DATA (Smart Score, PT, B/H/S)
  // Sequential, 19 s between calls (Nov 28 2026). Each call itself takes ~3 s, so a ticker takes ~22 s: one request every
  // ~22 s against ~5.5 s at the old 2.5 s pace, a quarter of the request rate. ~380 tickers ~140 min.
  // (10 s, the first step that day, measured a median 12.9 s between writes: only 2.4x slower, because of the ~3 s per call.)
  // ═══════════════════════════════════════════════════════════════════════
  console.log('\n--- Phase 2: TipRanks refresh ---');
  var PROXY_URL = 'https://tipranks-proxy.alcharles1980.workers.dev';
  // Nov 28 2026 (user request): a quarter of the old request rate (was 2.5 s / 15 s / 60 s, then 10 s / 60 s / 240 s).
  var DELAY_MS = 19000;         // after a success or a 404
  var FAIL_DELAY_MS = 120000;   // after a refusal: back off before asking again
  var RETRY_WAIT_MS = 480000;   // refused tickers get one more pass after this
  var success = 0, failed = 0, nocov = 0, retried = 0;
  var refused = [];

  // v699 (Oct 30 2026): a ticker's outcome is one of three, and they are handled differently.
  //   'ok'   TipRanks data saved.
  //   'none' TipRanks 404s the symbol (ETFs and funds: no analyst coverage). Marked with
  //          mark_glance_tipranks_nocoverage so Stocks at a Glance stops re-requesting it on every
  //          open. The marker only touches rows that hold no TipRanks data.
  //   'fail' refused (403/429/5xx, non-JSON "likely blocked") or a network error. NEVER marked and
  //          never written, so cached data is not overwritten; retried once after the main pass.
  // Before this, all three were counted as "skip" and the refusals were simply lost until tomorrow.
  async function syncOne(tk, label) {
    var glance = !!glanceOf[tk];   // list-only stocks: tipranks_cache only
    try {
      // Fetch from CF Worker proxy
      var resp = await fetch(PROXY_URL + '?ticker=' + tk + '&endpoint=getData');
      var data = await resp.json();

      if (data && data.error && (data.status === 404 || resp.status === 404)) {
        if (glance) await fetch(SB_URL + '/rest/v1/rpc/mark_glance_tipranks_nocoverage', {
          method: 'POST', headers: sbHeaders(), body: JSON.stringify({ p_ticker: tk })
        }).catch(function() {});
        console.log('  ' + label + ' ' + tk + ': no TipRanks coverage (404)' + (glance ? ', marked' : ''));
        return 'none';
      }
      if (!data || data.error || !data.experts) {
        console.log('  ' + label + ' ' + tk + ': REFUSED (' + (data && data.status || resp.status) + ' ' + (data && data.message || 'no experts') + ')');
        return 'fail';
      }

      // Extract Smart Score
      var smartScore = (data.tipranksStockScore && data.tipranksStockScore.score != null) ? data.tipranksStockScore.score : null;

      // Extract consensus: Wall Street analysts only, 12-month window, 1 per analyst
      var cutoff = new Date();
      cutoff.setFullYear(cutoff.getFullYear() - 1);
      var cutStr = cutoff.toISOString().slice(0, 10);

      // Get current price for outlier filter
      var curPrice = (data.prices && data.prices.length > 0) ? data.prices[data.prices.length - 1].p : null;
      var ptMaxFilter = curPrice ? curPrice * 5 : Infinity;

      var buys = 0, holds = 0, sells = 0;
      var ptHi = null, ptLo = null, ptSum = 0, ptN = 0;

      data.experts.forEach(function(ex) {
        if (!ex.includedInConsensus) return;
        if (ex.aiModel && typeof ex.aiModel === 'object' && ex.aiModel.modelName) return;
        if (!ex.ratings || !ex.ratings.length) return;

        // Find most recent rating within 12 months
        var latest = null;
        for (var ri = 0; ri < ex.ratings.length; ri++) {
          var rd = (ex.ratings[ri].date || ex.ratings[ri].rD || '').slice(0, 10);
          if (rd >= cutStr) {
            if (!latest || rd > ((latest.date || latest.rD || '').slice(0, 10))) latest = ex.ratings[ri];
          }
        }
        if (!latest) return;

        var rid = latest.ratingId;
        if (rid === 1) buys++;
        else if (rid === 2) holds++;
        else if (rid === 3) sells++;

        var pt = latest.priceTarget || latest.convertedPriceTarget || null;
        if (pt && pt > ptMaxFilter) pt = null; // outlier filter
        if (pt && pt > 0) {
          ptN++; ptSum += pt;
          if (ptHi == null || pt > ptHi) ptHi = pt;
          if (ptLo == null || pt < ptLo) ptLo = pt;
        }
      });

      var ptAvg = ptN > 0 ? Math.round(ptSum / ptN * 100) / 100 : null;

      // Save to stocks_glance_cache via RPC (watchlist tickers only)
      if (glance) await fetch(SB_URL + '/rest/v1/rpc/save_glance_tipranks', {
        method: 'POST',
        headers: sbHeaders(),
        body: JSON.stringify({
          p_ticker: tk,
          p_smart_score: smartScore,
          p_pt_hi: ptHi,
          p_pt_avg: ptAvg,
          p_pt_lo: ptLo,
          p_buy: buys,
          p_hold: holds,
          p_sell: sells
        })
      });

      // Save full JSON to tipranks_cache
      await fetch(SB_URL + '/rest/v1/tipranks_cache?on_conflict=ticker', {
        method: 'POST',
        headers: Object.assign({}, sbHeaders(), { 'Prefer': 'resolution=merge-duplicates' }),
        body: JSON.stringify({
          ticker: tk,
          data: data,
          fetched_at: new Date().toISOString()
        })
      });

      console.log('  ' + label + ' ' + tk + ': OK (score=' + smartScore + ', PT=' + ptAvg + ', B/H/S=' + buys + '/' + holds + '/' + sells + ')');
      return 'ok';

    } catch (e) {
      console.log('  ' + label + ' ' + tk + ': ERROR ' + e.message);
      return 'fail';
    }
  }

  for (var i = 0; i < trTickers.length; i++) {
    var tk = trTickers[i];
    var pct = 30 + Math.round((i / trTickers.length) * 65);
    var res = await syncOne(tk, '[' + (i+1) + '/' + trTickers.length + ']');
    if (res === 'ok') success++; else if (res === 'none') nocov++; else refused.push(tk);

    // Progress update every 10 tickers
    if (i % 10 === 0) {
      await reportProgress({ mode: 'tipranks-sync', ticker: tk, status: 'running', progress_pct: pct, message: (i+1) + '/' + trTickers.length + ' (' + success + ' ok, ' + refused.length + ' refused, ' + nocov + ' no coverage)' });
    }

    // Delay between calls; longer after a refusal so a burst limit can clear
    if (i < trTickers.length - 1) await sleep(res === 'fail' ? FAIL_DELAY_MS : DELAY_MS);
  }

  // One retry pass for refusals, after a pause. A ticker refused twice is left for tomorrow.
  if (refused.length > 0) {
    console.log('\n--- Retry pass: ' + refused.length + ' refused ticker(s), after ' + (RETRY_WAIT_MS / 1000) + 's ---');
    await reportProgress({ mode: 'tipranks-sync', ticker: 'ALL', status: 'running', progress_pct: 96, message: 'Retrying ' + refused.length + ' refused ticker(s)' });
    await sleep(RETRY_WAIT_MS);
    for (var ri2 = 0; ri2 < refused.length; ri2++) {
      var res2 = await syncOne(refused[ri2], '[retry ' + (ri2+1) + '/' + refused.length + ']');
      if (res2 === 'ok') { success++; retried++; } else if (res2 === 'none') { nocov++; retried++; } else failed++;
      if (ri2 < refused.length - 1) await sleep(res2 === 'fail' ? FAIL_DELAY_MS : DELAY_MS);
    }
  }

  console.log('\nDaily sync complete:');
  console.log('  Polygon:  ' + polyOk + ' ok, ' + polyFail + ' fail');
  console.log('  TipRanks: ' + success + ' ok, ' + nocov + ' no coverage, ' + failed + ' refused (' + retried + ' recovered on retry)');
  await reportProgress({ mode: 'tipranks-sync', ticker: 'ALL', status: 'done', progress_pct: 100, message: (subset ? 'Catch-up · TipRanks ' + success + '/' + trTickers.length + ' (' + trTickers.join(' ') + '; ' : 'Polygon ' + polyOk + '/' + tickers.length + ' · TipRanks ' + success + '/' + trTickers.length + ' (' + listOnly.length + ' list-only' + (listErr ? ', LIST READ FAILED' : '') + ', ' + Object.keys(fundSkip).length + ' funds skipped; ') + failed + ' fail, ' + nocov + ' no coverage, ' + retried + ' recovered on retry)' });
}

async function main() {
  if (!POLYGON_KEY) { console.error('Missing POLYGON_API_KEY'); process.exit(1); }
  if (!SB_URL) { console.error('Missing SUPABASE_URL'); process.exit(1); }
  if (!SB_KEY) { console.error('Missing SUPABASE_KEY'); process.exit(1); }

  var args = process.argv.slice(2);
  var mode = args.includes('--earnings-edgar') ? 'earnings-edgar' : args.includes('--sector-refresh') ? 'sector-refresh' : args.includes('--yahoo-ratings') ? 'yahoo-ratings' : args.includes('--chop-screener') ? 'chop-screener' : args.includes('--tipranks-sync') ? 'tipranks-sync' : args.includes('--minute-osc') ? 'minute-osc' : args.includes('--build-universe') ? 'build-universe' : args.includes('--extended-volume') ? 'extended-volume' : args.includes('--trade-analysis') ? 'trade-analysis' : args.includes('--atr-analysis') ? 'atr-analysis' : args.includes('--backfill-mcap') ? 'backfill-mcap' : args.includes('--mfe') ? 'mfe' : args.includes('--screener') ? 'screener' : args.includes('--autotune') ? 'autotune' : args.includes('--backfill') ? 'backfill' : args.includes('--hourly') ? 'hourly' : args.includes('--nightly') ? 'nightly' : 'nightly';
  var tickerIdx = args.indexOf('--tickers');
  var tickers = tickerIdx >= 0 && args[tickerIdx + 1] ? args[tickerIdx + 1].split(',') : ['ONON'];
  var startIdx = args.indexOf('--start');
  var startDate = startIdx >= 0 && args[startIdx + 1] ? args[startIdx + 1] : null;
  var endIdx = args.indexOf('--end');
  var endDate = endIdx >= 0 && args[endIdx + 1] ? args[endIdx + 1] : null;
  var skipExisting = !args.includes('--force');

  console.log(`\n${'='.repeat(50)}`);
  console.log(`Alpha Quant Pipeline: ${mode.toUpperCase()}`);
  console.log(`Tickers: ${tickers.join(', ')}`);
  if (startDate) console.log(`Range: ${startDate} to ${endDate}`);
  console.log(`Time: ${new Date().toISOString()}`);
  console.log(`${'='.repeat(50)}`);

  if (mode === 'backfill') {
    if (!startDate || !endDate) { console.error('Backfill requires --start and --end dates'); process.exit(1); }
    try { await runBackfill(tickers, startDate, endDate, skipExisting); } catch (e) {
      console.error('BACKFILL CRASHED:', e.message, e.stack);
    }
  } else if (mode === 'nightly') {
    try { await runNightly(tickers); } catch (e) {
      console.error('NIGHTLY CRASHED:', e.message, e.stack);
      await reportProgress({ mode: 'nightly', ticker: 'ALL', status: 'error', progress_pct: 0, message: 'Crashed: ' + e.message });
    }
  } else if (mode === 'autotune') {
    try { await runAutotune(tickers); } catch (e) {
      console.error('AUTOTUNE CRASHED:', e.message, e.stack);
    }
  } else if (mode === 'screener') {
    try { await runScreener(); } catch (e) {
      console.error('SCREENER CRASHED:', e.message, e.stack);
      await reportProgress({ mode: 'screener', ticker: 'ALL', status: 'error', progress_pct: 0, message: 'Crashed: ' + e.message });
    }
  } else if (mode === 'yahoo-ratings') {
    try {
      var yr = require('./yahoo_ratings.js');
      var yrTickers = (tickers.length === 1 && (tickers[0] === 'ALL' || tickers[0] === 'ONON' || tickers[0] === 'SP500')) ? null : tickers;
      var yrLimit = parseInt((args.find(function (a) { return a.indexOf('--limit=') === 0; }) || '--limit=3000').split('=')[1], 10) || 3000;
      await yr.runYahooRatings({ SB_URL, sbHeaders, sbUpsert, reportProgress }, { tickers: yrTickers, limit: yrLimit });
    } catch (e) {
      console.error('YAHOO-RATINGS CRASHED:', e.message, e.stack);
      await reportProgress({ mode: 'yahoo-ratings', ticker: 'ALL', status: 'error', progress_pct: 0, message: 'Crashed: ' + e.message });
    }
  } else if (mode === 'earnings-edgar') {
    // v748: last earnings release per ADV-list stock from SEC EDGAR (8-K Item 2.02) -> cached_earnings
    try {
      var ee = require('./earnings_edgar.js');
      var eeTickers = (tickers.length === 1 && (tickers[0] === 'ALL' || tickers[0] === 'ONON' || tickers[0] === 'SP500')) ? null : tickers;
      await ee.runEarningsEdgar({ SB_URL, sbHeaders, sbUpsert, reportProgress }, { tickers: eeTickers });
    } catch (e) {
      console.error('EARNINGS-EDGAR CRASHED:', e.message, e.stack);
      await reportProgress({ mode: 'earnings-edgar', ticker: 'ALL', status: 'error', progress_pct: 0, message: 'Crashed: ' + e.message });
      process.exitCode = 1;
    }
  } else if (mode === 'chop-screener') {
    try {
      var chop = require('./chop_pipeline.js');
      // tickers === ['ALL'] (cron) or a single 'ONON' default → full universe.
      // An explicit list (e.g. RVI,MSTR,JNJ) restricts to a test subset.
      var chopTickerOverride = (tickers.length === 1 && (tickers[0] === 'ALL' || tickers[0] === 'ONON' || tickers[0] === 'SP500')) ? null : tickers;
      await chop.runChopScreener({ POLYGON_KEY, SB_URL, sbHeaders, sbUpsert, sbFetchPaginated, reportProgress, tickerOverride: chopTickerOverride });
    } catch (e) {
      console.error('CHOP-SCREENER CRASHED:', e.message, e.stack);
      await reportProgress({ mode: 'chop-screener', ticker: 'ALL', status: 'error', progress_pct: 0, message: 'Crashed: ' + e.message });
    }
  } else if (mode === 'mfe') {
    try { await runMFE(); } catch (e) {
      console.error('MFE CRASHED:', e.message, e.stack);
      await reportProgress({ mode: 'mfe', ticker: 'ALL', status: 'error', progress_pct: 0, message: 'Crashed: ' + e.message });
    }
  } else if (mode === 'minute-osc') {
    try { await runMinuteOsc(); } catch (e) {
      console.error('MINUTE-OSC CRASHED:', e.message, e.stack);
      await reportProgress({ mode: 'minute-osc', ticker: 'ALL', status: 'error', progress_pct: 0, message: 'Crashed: ' + e.message });
    }
  } else if (mode === 'build-universe') {
    try { await runBuildUniverse(); } catch (e) {
      console.error('BUILD-UNIVERSE CRASHED:', e.message, e.stack);
      await reportProgress({ mode: 'build-universe', ticker: 'ALL', status: 'error', progress_pct: 0, message: 'Crashed: ' + e.message });
    }
  } else if (mode === 'extended-volume') {
    try { await runExtendedVolume(); } catch (e) {
      console.error('EXTENDED-VOLUME CRASHED:', e.message, e.stack);
      await reportProgress({ mode: 'extended-volume', ticker: 'ALL', status: 'error', progress_pct: 0, message: 'Crashed: ' + e.message });
    }
  } else if (mode === 'trade-analysis') {
    try { await runTradeAnalysis(); } catch (e) {
      console.error('TRADE-ANALYSIS CRASHED:', e.message, e.stack);
      await reportProgress({ mode: 'trade-analysis', ticker: 'ALL', status: 'error', progress_pct: 0, message: 'Crashed: ' + e.message });
    }
  } else if (mode === 'atr-analysis') {
    try { await runAtrAnalysis(); } catch (e) {
      console.error('ATR-ANALYSIS CRASHED:', e.message, e.stack);
      await reportProgress({ mode: 'atr-analysis', ticker: 'ALL', status: 'error', progress_pct: 0, message: 'Crashed: ' + e.message });
    }
  } else if (mode === 'tipranks-sync') {
    // v757: --tickers A,B (the catch-up for names just added) reads TipRanks for just those; ALL (the daily run) reads everything
    var trOnly = (tickers.length === 1 && (tickers[0] === 'ALL' || tickers[0] === 'ONON' || tickers[0] === 'SP500')) ? null : tickers;
    try { await runTipRanksSync(trOnly); } catch (e) {
      console.error('TIPRANKS-SYNC CRASHED:', e.message, e.stack);
      await reportProgress({ mode: 'tipranks-sync', ticker: 'ALL', status: 'error', progress_pct: 0, message: 'Crashed: ' + e.message });
    }
  } else if (mode === 'backfill-mcap') {
    try { await backfillMcap(); } catch (e) {
      console.error('BACKFILL-MCAP CRASHED:', e.message, e.stack);
    }
  } else if (mode === 'sector-refresh') {
    try { await runSectorRefresh(); } catch (e) {
      console.error('SECTOR-REFRESH CRASHED:', e.message, e.stack);
      await reportProgress({ mode: 'sector-refresh', ticker: 'ALL', status: 'error', progress_pct: 0, message: 'Crashed: ' + e.message });
    }
  } else {
    try { await runHourly(tickers); } catch (e) {
      console.error('HOURLY CRASHED:', e.message, e.stack);
      await reportProgress({ mode: 'hourly', ticker: 'ALL', status: 'error', progress_pct: 0, message: 'Crashed: ' + e.message });
    }
  }

  console.log('\nPipeline complete.');
}

main().catch(e => { console.error('Pipeline error:', e); process.exit(1); });

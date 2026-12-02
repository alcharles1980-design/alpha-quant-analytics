import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { run } from "./core.js";

// earnings-crosscheck (AQA v749, 30 Nov 2026): every Monday, Wednesday and Friday (pg_cron job earnings-crosscheck, 11:47 am ET)
// checks the earnings dates Stock Selection shows (SEC EDGAR's last results 8-K and Yahoo's calendar) against Finnhub's earnings
// calendar and the companies' own announcements of their next report day (Alpaca news), and stores what each source says in
// public.earnings_crosscheck, which the page reads for its check marks. Logic in core.js; the page's own rules in ssearn.js
// (generated from the app source by scripts/build-ssearn.js).
//
// Keys are read from app_config with the service-role key the platform provides; none leaves the function:
//   finnhub_api_key, alpaca_key, alpaca_secret, and dispatch_secret, which callers must send as the x-dispatch-secret header
//   (the database scheduler reads it in SQL; the public anon key cannot read app_config).
// Body: {} = run and write.  {dry_run: true} = run, write nothing, return the rows.  {tickers: [...]} = only these stocks (v757:
// in a real run too: the catch-up ops.tracked_fill sends the names just added to Stock Selection).  {now: ISO} = pretend it is that
// moment (dry run only, for tests).
// v757 (2 Dec 2026): the stocks are every stock Stock Selection shows (public.stock_selection_names: the four ADV lists plus its
// Other and Shortlist names), not the lists alone.
// Writes: earnings_crosscheck (one upsert, every row the same keys), pipeline_status (mode earnings-crosscheck), integrity_log
// (check 'earnings dates cross-check': OK or WARN), and a phone push (ops_push) when a stock needs a look.

const SB = Deno.env.get("SUPABASE_URL")!, SRK = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const H = { apikey: SRK, Authorization: `Bearer ${SRK}` };
const FUND = new Set(["ETF", "ETV", "ETN", "ETS", "FUND"]);
const enc = new TextEncoder();

function sameSecret(a: string | null, b: string) {
  const x = enc.encode(String(a || "")), y = enc.encode(String(b || ""));
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] || 0) ^ (y[i] || 0);
  return d === 0 && x.length > 0;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

// a full read through PostgREST's 1,000-row windows (CLAUDE.md 5.1b), retried, never a silent short read
async function readAll(path: string): Promise<any[]> {
  const out: any[] = [];
  for (let off = 0; off < 20000; off += 1000) {
    let r: Response | null = null;
    for (let a = 0; a < 3; a++) {
      r = await fetch(`${SB}/rest/v1/${path}`, { headers: { ...H, "Range-Unit": "items", Range: `${off}-${off + 999}` } });
      if (r.ok) break;
      await new Promise((res) => setTimeout(res, 1500 * (a + 1)));
    }
    if (!r || !r.ok) throw new Error(`read ${path.split("?")[0]} rows ${off}-${off + 999}: HTTP ${r ? r.status : "?"}`);
    const rows = await r.json();
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
  throw new Error(`read ${path.split("?")[0]}: more than 20,000 rows`);
}

async function inChunks(table: string, select: string, keys: string[]): Promise<any[]> {
  const out: any[] = [];
  for (let i = 0; i < keys.length; i += 100) {
    const list = encodeURIComponent("(" + keys.slice(i, i + 100).map((k) => `"${k}"`).join(",") + ")");
    out.push(...await readAll(`${table}?select=${select}&ticker=in.${list}`));
  }
  return out;
}

async function status(runId: string, row: Record<string, unknown>, first: boolean) {
  const body = JSON.stringify({ run_id: runId, mode: "earnings-crosscheck", ticker: "ALL", updated_at: new Date().toISOString(), ...(first ? { started_at: new Date().toISOString() } : {}), ...row });
  const url = first ? `${SB}/rest/v1/pipeline_status` : `${SB}/rest/v1/pipeline_status?run_id=eq.${runId}`;
  try { await fetch(url, { method: first ? "POST" : "PATCH", headers: { ...H, "Content-Type": "application/json", Prefer: "return=minimal" }, body }); } catch (_) { /* best effort */ }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "POST only" });
  let keys: Record<string, string> = {};
  try {
    const r = await fetch(`${SB}/rest/v1/app_config?select=key,value&key=in.(dispatch_secret,finnhub_api_key,alpaca_key,alpaca_secret)`, { headers: H });
    if (r.ok) for (const x of await r.json()) keys[x.key] = x.value;
  } catch (_) { /* treated as missing */ }
  if (!keys.dispatch_secret) return json(500, { error: "app_config.dispatch_secret is not set or could not be read" });
  if (!sameSecret(req.headers.get("x-dispatch-secret"), keys.dispatch_secret)) return json(401, { error: "not authorised" });
  let body: { dry_run?: boolean; tickers?: string[]; now?: string } = {};
  try { body = await req.json(); } catch (_) { body = {}; }
  const dry = body.dry_run === true;
  const nowMs = dry && body.now ? Date.parse(body.now) : Date.now();
  if (!isFinite(nowMs)) return json(400, { error: "now is not a date" });
  for (const k of ["finnhub_api_key", "alpaca_key", "alpaca_secret"]) if (!keys[k]) return json(500, { error: `app_config.${k} is not set` });

  const runId = "earnings-crosscheck-" + new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14);
  if (!dry) await status(runId, { status: "running", progress_pct: 0, message: "Reading the lists and the stored dates..." }, true);
  try {
    // every stock on Stock Selection (funds have no earnings), the SEC rows, Yahoo's rows and the previous check
    const lists = await readAll("stock_selection_names?select=ticker,asset_type,name");
    let tickers = [...new Set(lists.filter((x) => !FUND.has(String(x.asset_type || "").toUpperCase())).map((x) => x.ticker))].sort();
    const only = Array.isArray(body.tickers) && body.tickers.length ? body.tickers.map((t) => String(t).trim().toUpperCase()) : null;
    if (only) tickers = tickers.filter((t) => only.includes(t));
    if (only && !tickers.length) {   // the names were removed from the page meanwhile: nothing to check
      if (!dry) await status(runId, { status: "complete", progress_pct: 100, message: `Earnings dates cross-check (catch-up): none of ${only.join(" ")} is on Stock Selection now` }, false);
      return json(200, { ok: true, skipped: "none of these names is on Stock Selection" });
    }
    if (!tickers.length) throw new Error("no list stocks");
    const names: Record<string, string> = {};
    for (const x of lists) if (x.name && !names[x.ticker]) names[x.ticker] = x.name;
    const qs = [...new Set(tickers.flatMap((t) => (t.includes(".") ? [t, t.replace(/\./g, "-")] : [t])))];
    const E: Record<string, any> = {}, Y: Record<string, any> = {}, prev: Record<string, any> = {};
    for (const r of await inChunks("cached_earnings", "ticker,cik,filer,last_at,last_filed,last_acc,prev_at,prev_filed,prev_acc,rep_at,rep_filed,rep_form,rep_acc,rep_period,checked_at", qs)) E[r.ticker] = r;
    for (const r of await inChunks("yahoo_ratings", "ticker,earn_next_start,earn_next_est,earn_call_at,q_earn_ts,fetched_at", qs)) Y[String(r.ticker).replace(/-/g, ".")] = r;
    for (const r of await inChunks("earnings_crosscheck", "ticker,ann_date,ann_sess,ann_at,ann_src,ann_head,ann_url", tickers)) prev[r.ticker] = r;

    const res = await run({ fetch, fhKey: keys.finnhub_api_key, alpKey: keys.alpaca_key, alpSecret: keys.alpaca_secret, nowMs, tickers, names, E, Y, prev });
    const s = res.summary;
    const msg = `Earnings dates cross-check${only ? " (catch-up for names just added)" : ""}: ${s.stocks} stocks · last ${JSON.stringify(s.last)} · next ${JSON.stringify(s.next)} · ` +
      `Finnhub ${s.finnhub.calls} calls (history from ${s.finnhub.history_from}${s.finnhub.cut_days.length ? ", CUT days " + s.finnhub.cut_days.join(" ") : ""}) · ` +
      `news ${s.news.scanned} stocks, ${s.news.announcements} announcements (${s.news.filled_missing} filled a missing Yahoo date${s.news.company_differs.length ? "; the company differs: " + s.news.company_differs.join(" ") : ""})` +
      (s.news.failed.length ? ` · news NOT read for ${s.news.failed.join(" ")}` : "") + ` · ${s.alerts.length} to look at`;
    if (dry) return json(200, { dry_run: true, summary: s, rows: res.rows });

    const up = await fetch(`${SB}/rest/v1/earnings_crosscheck?on_conflict=ticker`, {
      method: "POST", headers: { ...H, "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(res.rows),
    });
    if (!up.ok) throw new Error(`earnings_crosscheck write refused: HTTP ${up.status} ${(await up.text()).slice(0, 200)}`);
    const warn = s.alerts.length > 0 || s.news.failed.length > 0 || s.finnhub.cut_days.length > 0;
    await fetch(`${SB}/rest/v1/integrity_log`, {
      method: "POST", headers: { ...H, "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({ check_name: "earnings dates cross-check", severity: warn ? "WARN" : "OK", detail: (msg + (s.alerts.length ? " :: " + s.alerts.join(" | ") : "")).slice(0, 4000) }),
    });
    if (s.alerts.length) {
      await fetch(`${SB}/rest/v1/rpc/ops_push`, {
        method: "POST", headers: { ...H, "Content-Type": "application/json" },
        body: JSON.stringify({ p_title: `Earnings dates: ${s.alerts.length} to look at`, p_body: s.alerts.slice(0, 8).join("\n").slice(0, 1500), p_priority: "default" }),
      });
    }
    await status(runId, { status: "complete", progress_pct: 100, message: msg.slice(0, 2000) }, false);
    return json(200, { ok: true, summary: s });
  } catch (e) {
    const m = "Earnings dates cross-check failed: " + (e as Error).message;
    if (!dry) {
      await status(runId, { status: "error", progress_pct: 100, message: m.slice(0, 2000) }, false);
      try {
        await fetch(`${SB}/rest/v1/integrity_log`, { method: "POST", headers: { ...H, "Content-Type": "application/json", Prefer: "return=minimal" }, body: JSON.stringify({ check_name: "earnings dates cross-check", severity: "FAIL", detail: m.slice(0, 4000) }) });
      } catch (_) { /* best effort */ }
    }
    return json(500, { error: m });
  }
});

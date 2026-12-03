# In flight

**Purpose:** what is underway *right now*, so a session that loses context can resume instead of
rediscovering. Committed work is already safe — every version survives in its commit message.
**This file covers the gap between "measured" and "committed".**

**Update it when you start something non-trivial. Clear it when you ship.** If it looks stale,
trust `git log` over it.

---

## IN PROGRESS — Dec 3 2026 03:40 UTC: why the database freezes, and the clean-up (Albert, 2 Dec 22:15 ET)

**Request:** "see what was causing the problems for the database to freeze and what we can do to reduce this issue and clean up
things and remove old data."

**Measured (the db-watchdog Worker now records memory: commit 2224dc3; it had stored CPU and disk only, because every series in the
scrape carries labels and the parser dropped labelled lines):** at 03:25 UTC, 73 min after the 02:12 restart:
- MemTotal **426 MB**; MemFree 3 MB; swap used **525 MB of 1 GB**; Committed_AS 1.43 GB > CommitLimit 1.29 GB.
- Since boot: **6.9 GB swapped in, 6.6 GB swapped out, 1.02M major page faults (233/s)**, 46 GB read from disk (10.5 MB/s).
- Postgres shared memory 270 MB (shared_buffers 224 MB, mmap, huge pages off, so swappable). `pg_buffercache_summary()` (extension
  added for this): **159 MB of buffers in use, usage count 4.0, while resident Shmem was 8 MB**: Postgres's own buffer cache is
  almost entirely in swap, so a buffer "hit" is a disk read.
- Postgres's own reads (pg_stat_io, 18 h since Dec 2 09:17): 660 MB, i.e. **0.1% of the host's reads**; writes ~2 GB of the host's
  ~84 GB. Host writes ~1.5 MB/s are mostly swap-out.
- Host reads per 5 min since Nov 25 (KV m:*): 6-15 MB/s every hour of every day, never below the ~5 MB/s disk baseline; ~20-28 MB/s
  in the 30-60 min before each freeze. A 10-minute pattern: windows :X0:34-:X5:34 read ~10.5 MB/s, :X5:34-:X0:34 ~6.8 MB/s (no
  pg_cron job matches; a platform daemon waking every 10 min is the likely source).
- Inside Postgres everything is calm up to the freeze (db_watchdog 01:30-01:57 UTC Dec 3: 20 connections, 1 active, no waits).
**Cause:** the 0.4 GB machine is over-committed (Postgres 270 MB shared + backends + PostgREST, GoTrue, pgbouncer, exporters...),
so it swaps and re-reads program pages all day at ~2x the disk's sustained limit; the burst budget drains, and when a busy hour
(evening jobs, pre-market) hits an empty budget, IO is throttled and everything stalls.

**Planned (not done yet; the first delete asked Albert for confirmation through the connector and got no answer):**
1. Lower `shared_buffers` 224 MB -> 128 MB (Supabase CLI / Management API `postgres-config update`, restart): needs Albert's yes.
2. Deactivate job 40 alert-dispatcher (dormant, 288 runs a day); db-watchdog snap */3 -> */5 and count running cron jobs from
   pg_stat_activity instead of scanning cron.job_run_details.
3. Remove unread data: universe_adv_snapshots (Oct 26-30, 4.6 MB), universe_members (2.1 MB), signal_chains (Jul, 2.2 MB),
   nrs_tp_stats (1.7 MB), nrs_grid_stats (Aug, 0.3 MB), chop_scan_debug (Jun). None has a reader (app, jobs, functions, lab).
4. signal_rth_bars: keep the newest 60 sessions (from 2026-09-08; 66,336 of 119,148 rows), plus a purge job. predictor_outcomes_fill
   only recomputes 14 days (Oct 31), shortlist_signal needs 20 sessions.
5. prev_rth_closes retention 14 -> 7 days (get_prev_rth_closes reads one date).
6. tipranks_cache: drop the JSON keys nothing reads (insiders, notRankedExperts, hedgeFundData, consensusOverTime,
   bestConsensusOverTime, portfolioHoldingData, corporateInsiderTransactions, topStocksBySector, similarStocks, ...; ~35% of the
   text) with a trigger on write. Read: experts, prices, consensuses, ptConsensus, tipranksStockScore, momentum, description.
7. VACUUM FULL the trimmed tables and nrs_bars_daily (48 MB heap).
8. Later: upsert_aftermarket_actives does 3.1 GB of buffer reads per call (79 calls, 2.5 s each); premarket 175 MB, overnight 1 GB.

## Status: SHIPPED, watch items — Dec 2 2026 (v760 GEX & gamma and Options implied volatility; v759 live checked)

v760 shipped (CLAUDE.md §9 v760): Stock Selection's GEX & gamma and Options implied volatility groups (the two nearest expiries), from a
verbatim copy of the lab's gamma code (`gammalab/`, quant-research-lab f4e84db5) run by `gamma.yml`, dispatched by pg_cron job 99
`gamma-dispatch` (`ops.gamma_dispatch`, slots `ops.gamma_slots`), written through the Edge Function `gamma-publish` to `gamma_levels` /
`gamma_meta` / `gamma_runs`, read by rpc `gamma_read`, judged by `data_freshness` row `gamma`. First run by hand Wed 21:30 ET (after-close
quotes, for Thu 3 Dec); the page checked on the live site (7,056 cells, 0 mismatches). v759 live (DB back at 02:15 UTC): a phone on the
Shortlist saw the table at 10.4 s and every figure at 11.9 s; All with 300 ms / 4 Mbit/s: first figure 17.9 s, all 38.6 s (as the build);
the page's own whole day so far = the night job's rows on 336 of 336.
**Watch:**
1. **The first scheduled runs, Thu 3 Dec:** 9:12 ET (14:12 UTC) with the close's quotes, 9:42 ET the first with live quotes ("live (last
   10 minutes)"). `select l.at, s.status_code from workflow_dispatch_log l left join workflow_dispatch_status s on s.log_id = l.id where
   l.workflow = 'gamma.yml' order by l.id desc limit 5;` (204 each), `select made, session, quotes, counts, seconds from gamma_meta;`,
   `select * from gamma_runs order by id desc limit 5;` (~331 of ~336 with figures, ~4½ min). A run in regular hours reads live option
   quotes: check that it still finishes within 30 minutes (job limit 25).
2. **The page through the day:** the GEX columns reload by themselves after each run (data_freshness ver); "flip crossed" appears as
   prices cross; the health row "Options gamma" stays green.
3. **Lab-side defect (reported to Albert, not fixed here):** the lab's `daily/data.calendar_sessions()` reads a calendar file that ends
   31 Dec 2026, so for an implied-move expiry in 2027 the lab's own EXP-0235 W is too high (IWF, PH, SHW on 2 Dec; more names as December
   goes on). AQA's copy reads Alpaca's calendar and is right.

## Status: SHIPPED, watch items — Dec 2 2026 (v757 Other and ★ Shortlist on Stock Selection; v758 TipRanks placeholder)

v757 shipped (CLAUDE.md §9 v757): Stock Selection's Other (names not on the four lists, worked out like list names) and ★ Shortlist
(any names), table `stock_selector_names`, view `stock_selection_names` (every job reads the page's names from it), the catch-up
`ops.tracked_fill` (pg_cron job 98 `tracked-fill`, :13 :28 :43 :58), `data_freshness` judged over the page's names. Live test:
BBW added through the page was filled by the catch-up within 15 minutes (§9 v757), then removed. v758 (§9): TipRanks' placeholder
rating for a name with no ratings is no longer shown, and blank analyst cells say why.
**Watch:**
1. **The first scheduled runs that read the view** (cross-check Wed 2 Dec 16:47 UTC, Yahoo 15:40 UTC, TipRanks 16:10 UTC, SEC 18:17 ET,
   whole-day 01:23 UTC, sector-refresh 02:45 UTC): each completes with the same counts as before (255 stocks / 336 names) while Other and
   the Shortlist hold no names off the lists.
2. **When Albert adds a name off the lists:** `select * from ops.tracked_fill_log order by id desc limit 10;` shows the starts within
   15 minutes; `select * from ops.tracked_fill(now(), false);` shows what is still missing (nothing, once filled).
3. **Saturday 5 Dec list rebuild:** names that leave the lists keep their SEC and cross-check rows; `data_freshness` now ignores them
   (it judges only the page's names), so the health line stays green.

## Status: SHIPPED, watch items — Dec 2 2026 (v756 live prices and data freshness)

v756 shipped (CLAUDE.md §9 v756): the Live line and the data-health line on Stock Selection, `data_freshness()`, pg_cron job 97
`freshness-check` (`ops.freshness_check`, every 15 min), device copies of the daily bars and the whole day so far, and the app split into
a 4 KB page + `assets/app.<hash>.js` (cached a year) + `version.json`.
**Watch:**
1. **Pre-market Wed 2 Dec (from 04:00 ET):** a live pull outside 8 pm–4 am is 4 requests (no Blue Ocean); the Live line green; a reopen in
   the same session reads only the new part of the whole day so far.
2. **Job 97 over the next days:** `select src, incident, state, rerun_at, rerun_note, failed_at, pushed from ops.freshness_state where
   incident is not null;` should stay empty unless a job really was late; any push "AQA data late" names a real miss. First runs (01:34,
   01:49 ET) were clean.
3. **The first scheduled runs it judges** (wholeday 01:23 UTC, usual 01:53, EDGAR 9:17 ET, Yahoo 15:40 UTC, TipRanks 16:10 UTC): each turns
   green on the page's health line when its copy lands, with no reload of the page.

## Status: SHIPPED, watch items — Nov 28 2026 (v740 Back and forth; v739 Returns; TipRanks sync)

v740 shipped: the Back-and-forth group on Stock Selection (path ÷ range 4 am–8 pm and 0.5 / 1 / 1.5 / 2% swings), with the night job and
`wholeday_ranges` columns behind it (CLAUDE.md §9 v740). v739 shipped: the Returns group (§9 v739). TipRanks sync (§9 OPS entry, Nov 28):
381 tickers; the hand-dispatched run at 10 s finished 380/381, 0 refused, 82 min; then set to 19 s between calls (job limit 300 min).
Watch: the first scheduled run at 19 s (pg_cron Mon 30 Nov 16:10 UTC): done in ~140 min, write gaps ~22 s, 0 refusals; and, during
pre-market, which session the snapshot's daily bar holds (it sets the Last session for the Returns group and every Last session column).

### v736, whole-day ATR (Nov 27 2026)

Shipped: the Whole-day ATR group on Stock Selection, table `wholeday_ranges`, Edge Function `wholeday-publish`, workflow `wholeday.yml`,
pg_cron jobs 92 (`wholeday-nightly`, `23 1 * * 2-6`) and 93 (`purge_wholeday_ranges`, `53 3 * * *`). CLAUDE.md §9 v736.
**Watch:** the first scheduled run, Tue 1 Dec 01:23 UTC (Mon 30 Nov session): `workflow_dispatch_status` 204, the run green, and
`select session_date, count(*), count(path5) from wholeday_ranges group by 1 order by 1 desc limit 2` shows 30 Nov with every list name
and a path on every row (v740) (the lists
are rebuilt Sat 28 Nov, so names new to them get their 25 sessions in that run too).

## Status: WATCH ONLY — Nov 22 2026, late (chop retention fix shipped, commit bb86c34)

### Watch items
1. **Job 91 `cleanup_chop_screener`, first run Tue 24 Nov 03:43 UTC.** Expect `succeeded` in `cron.job_run_details`
   and exactly 2 scan dates in `cached_chop_screener` (20 and 23 Nov). §9 OPS FIX entry (Nov 22).
2. ~~Cycles `full` run dispatched by hand~~ **DONE**, 04:37 → 04:48 UTC Nov 23 (pipeline_status id 1638, complete, ~11 min):
   day / roll5 / roll22 / w52 all snap 2026-11-20, w52 2025-11-24 → 2026-11-20. Day report 562 ranked rows, 413 with an
   analyst rating (old lists: 561 / 422), so the v703 TipRanks fix held. The next scheduled `full` is Sat 28 Nov 13:11 UTC.
3. **After-market 18 Nov is still `is_partial` on all 2,645 rows**: the last live write was 19:57 ET and the 20:05 settle
   wrote nothing. The DB was quiet then (db_watchdog: 1 active connection, no lock waits; the 20:06 snapshot is missing)
   and the cron run history is already pruned, so the cause is unknown. A re-run would be one call to
   `aftermarket-actives` with `{"session_date":"2026-11-18","force":true}` (a writer: one at a time, §5.2a). Not done;
   waiting on the user. Nov 4, 5 and 11 each have 337–444 partial rows (names that left the scan before the settle, the
   known §10 item).

### Cleared on Nov 22: the Oct 29 watch item below (first EST sessions)
Verified on 2–4 Nov and every session since: pre-market last write 09:33 ET, after-market 20:05 ET, overnight 04:05 ET,
and `is_partial` cleared by each settle (pre-market and overnight: 0 partial rows across 15 sessions).

## Status (previous): WATCH ONLY — Oct 29 2026 (work 04:48 → 06:25 UTC, all shipped)

Everything is shipped and verified. §8y of CLAUDE.md is the durable write-up, and the OPS CHANGE
(Oct 29) and v698 entries in §9 are the record. The catch-up screener (34.8 min, 2,500/2,500) and
sector-refresh (4.8 min, 12,595 priced) both completed, and all four dispatches recorded 204.

### One watch item
**The first EST sessions:** overnight from Sun Nov 1 20:00 EST, then pre-market and after-market on
Mon Nov 2. The queries are at the end of §8y. Expected: last writes at 03:59 / 09:29 / 19:59 ET,
`is_partial` false after each settle, and each of the 13 ET-guarded jobs running once at its ET time.
Clear this file once that checks out.

### Done (all verified; detail in CLAUDE.md §8y)
- Storage 413.7 → 386.8 MB (REINDEX CONCURRENTLY); `actives_baseline` retention `td-7` → `td-1` via a DO
  block (not in migration history: disclosed).
- GitHub `schedule:` removed from all four workflows; 7 pg_cron dispatch jobs + `workflow-dispatch-check`.
  Positive (204) and negative (404 → alert) controls passed.
- `ops.chop_scan_integrity_check` (20:15 ET + 150 min) on job 53; controls passed.
- Scanners: `et.ts` session clock; premarket v3, aftermarket v2, overnight v7 deployed; 15,443 checks;
  first live overnight run on v7 matched v6.
- 13 ET-timed cron jobs: both UTC hours + ET-hour guard; simulated across both 2026–27 changes.
- App v698: five research pages' session windows made DST-safe (`etIso`).

Previous status (Jul 30) kept below for history.

## Status (previous): IDLE

Last cleared: 2026-07-30, after a documentation-reconciliation pass (no app change).

**App at v681.** Two commands cover the checks — `system-check.sh` already runs `handoff-gap-check`
and `preflight` inside it, so there is no need to run those separately:

```bash
./scripts/system-check.sh    # code + DB objects + cron + Edge Function (wraps gap-check + preflight)
./scripts/prod-check.sh      # the running app: version, every RPC, Edge Function, table row counts
```

See **§11e** for what each catches and is blind to. **Neither verifies behaviour** — that needs
`scripts/verify-app.js` (§5.7a).

### Where to pick up

**§10 item 1: revisit alerting.** Read **§9c** for the subsystem and **§8a** for the existing alert
tables before planning anything. Two constraints established Jul 30:

- **The scaffolding only half fits.** `alert_recipients` and `alert_log` are reusable.
  `alert_schedules` and cron job 40 are **not** — they are schedule-shaped (`send_at_et`,
  `days_of_week`), this is event-shaped, and job 40's 5-minute cadence is far too slow for bursts
  with a 0.66s median. Table in §8a.
- **The counter it depends on was broken and is now fixed** (Jul 30, §9c). `visits` counted scanner
  re-detections: 90% of recorded revisits were artifacts of the 150s lookback overlapping the 120s
  cadence. Fixed in `register_level()`, historical rows repaired, invariant
  `sum(visits) == count(hidden_level_visits)` now exact.
- **The threshold still cannot be calibrated.** Post-fix: 340 levels, 350 visits, 9 revisited,
  max 3 — one night. §5.6a: ship the mechanism, leave the threshold unset until §10 item 2 has
  several nights behind it. Genuine revisit gaps ran 179s–2,391s, median ~486s; no artifact
  exceeded 96.4s.
- **Clear the duplicate `alert_recipient_upsert` / `alert_recipient_delete` overloads first** —
  still live as of Jul 30, and directly in this path (§8a).

**Second: §10 item 4, the size ladder.** One night of 1/5/10/25/100-share probes answers whether
this scales past a curiosity. Cheapest unanswered question in the subsystem.

### Running unattended right now

| job | schedule | what |
|---|---|---|
| **pg_cron 51** | `*/2 0-9 * * *` | `overnight-level-scan` → fills `hidden_levels` (§9c) |
| **pg_cron 40** | `*/5 * * * *` | `alert_dispatch_due()` — dormant no-op, 0 schedules/recipients |

44 cron jobs total, all active, all succeeded in the last 24h. Job 51: 66 runs, zero failures.
Storage **251 MB / 49%** of the 512 MB free-plan cap (§5.2).

### Read first

**§9c** for the hidden-liquidity subsystem. **§10** for what is open *and* for the four directional
strategies already tested and rejected — do not re-run those without new evidence.

# In flight

**Purpose:** what is underway *right now*, so a session that loses context can resume instead of
rediscovering. Committed work is already safe — every version survives in its commit message.
**This file covers the gap between "measured" and "committed".**

**Update it when you start something non-trivial. Clear it when you ship.** If it looks stale,
trust `git log` over it.

---

## Status: IN FLIGHT — Dec 2 2026 (v757 Other and ★ Shortlist on Stock Selection) — on branch `wip/v757-own-lists`, NOT on main

**Asked** (Albert, 2 Dec 03:12 ET): a list of names that are not on the four lists, added and removed from the page, with every column
worked out as for list names ("Other shortlisted stocks"); and a separate Shortlist of preferred names (any name).
**Built** (all on the branch; main is still v756 and must stay so until the database step is applied, because the jobs on the branch
read the new view):
- Table `stock_selector_names` (list 'other' | 'shortlist', ticker, name, added_at; anon read / insert / delete), trigger
  `ops.stock_selector_names_check` (BRK-B → BRK.B, format, inverse funds, Other refuses list names, 100 a list), view
  `stock_selection_names` (list names + names off the lists, every job reads it), `ops.tracked_fill` every 15 min (job `tracked-fill`,
  minutes 13, 28, 43, 58): whole-day ranges, the usual day, Yahoo, SEC, TipRanks and the cross-check for a name just added, once per name
  per 20 h. SQL: `docs/sql/2026-12-02-stock-selection-own-lists-v757.sql` (PART A1, A2 before the push; PART B with it), revert beside it.
- Jobs: `wholeday.py`, `yahoo_ratings.js`, `earnings_edgar.js`, `pipeline.js` (sector-refresh Step 4b, TipRanks subset mode),
  `earnings-crosscheck` Edge Function (subset; deploy after the database step), `tipranks-pipeline.yml` (input `tickers`).
- Page: tabs Other (6) and ★ Shortlist (7); add with the page's checks, then Alpaca's asset check (active US equity, not OTC), then the
  database's own check; remove with Undo; only the new names' daily bars are read; the whole day so far of a name added mid-session is
  read from 4 am; the names table read every 10 minutes and when shown again; the device copy if the table fails.
**Measured (build at the live origin, the table played by the test, no database writes):**
- `own.js` 1280 and 390 px: all checks passed (refusals, adds, rows, only new bars read, band rows kept, remove / Undo, reopen, table failing).
- Independent recompute with 5 names off the lists (AFRM, RGTI, BBW, BF.B, JEPI) + 336 list names: 64,662 values, 0 mismatches except
  the 5 live whole-day values, which equal the night job's own `compute_session` exactly (control: raw extremes flag 2).
- `fmtcheck.py` on the Shortlist tab: 522 cells, 0 mismatches, links 6/6. `unit.js` 55/55. `reg.js` 1280 vs deployed v756: 0 cell
  differences (before two small text edits: "1 name", the fund market-cap note). `dev.js` 9 devices, 0 failures (the laptop and desktop
  sizes re-run after the ninth freeze stopped the first run). `forced.js usualver` (new) 6/6; deployed v756 fails 2 (reads the usual day
  again for an unchanged date/count version and shows it amber), so PART B must ship with the app, not before.
- SQL: every statement and function body parses (pglast); every column the functions name exists (information_schema, read only);
  `ops.dispatch_workflow` returns bigint. The three steps ready in the scratchpad (`v757/partA1.sql`, `partA2.sql`, `partB.sql`).
  Re-take the `data_freshness` md5 at the fixed p_now just before A2 (tables move), then again after it.
**Blocked:** the database step. The connector's approval prompt for PART A1 timed out unanswered (nothing applied, checked); Albert was
asked to reply "go ahead". Do not re-send it or work around it before he does.
**Then:** apply A1, A2 (check `data_freshness` unchanged: md5 at p_now '2026-12-02 08:40:00+00' = 70c2963e85bbd15d0beebb3fdbc0cfbf),
test the trigger and RLS as anon over REST, `ops.tracked_fill(now(), false)`; merge the branch to main and push; apply PART B; deploy
`earnings-crosscheck`; live test with a real name (add, watch the catch-up fill it, remove); §9 v757 entry, §8y and §10a rows.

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

# In flight

**Purpose:** what is underway *right now*, so a session that loses context can resume instead of
rediscovering. Committed work is already safe — every version survives in its commit message.
**This file covers the gap between "measured" and "committed".**

**Update it when you start something non-trivial. Clear it when you ship.** If it looks stale,
trust `git log` over it.

---

## Status: DONE — Dec 14 2026, handoff refresh (no app version)

CLAUDE.md §9 entries v770 and older (and the old summary paragraph) moved verbatim to `docs/CHANGELOG-ARCHIVE.md` (879 → 395 KB); new short "Current" summary at the top of §9; stale header facts fixed; README (repo public, signposts) and a new `AGENTS.md` for non-Claude agents. Nothing pending.

## Status: SHIPPED — Dec 14 2026 (v796 intraday trend windows calibrated, lab EXP-0322 / D-398)

v796: Chart Pattern Scan's 30m / 1h / 4h trend windows 13 / 35 / 20 with time-of-day random paths for 30m and 1h (`patternscan/container/mtf.py`).
Nothing pending. Lead noted in the lab (not tested): 4h trends faded over the next week in both periods.

## Status: SHIPPED — Dec 13 2026, evening (v794 Chart Pattern Scan connected)

v794: the scanner (`patternscan/`: Worker `aqa-pattern-scan` + Cloudflare Container running the lab's chart scan, lab `602e9cf2` without
stock_pattern; KV until 4 am ET; 50 scans a day) and the page are live (CLAUDE.md §9 v794). Nothing pending.
**When the lab changes its scan code:** copy the files again (patternscan/README.md), update the commit, compare a scan with the lab's own run.

## Status: SHIPPED — Dec 12 2026, evening (v791)

v791: Stock Selection has a "Select a stock list" heading under the title with one line on how the lists are segmented (CLAUDE.md §9 v791). Nothing pending.


v790: Home left the menu; the app opens on Multi View Charts after login (Back buttons and `#home` lead there); Most Important Tools =
Stock Selection, Special Charts & Export, Multi View Charts (CLAUDE.md §9 v790). Nothing pending.

## Status: SHIPPED — Dec 12 2026, 16:45 ET (v778-v789) — handover point

Albert is moving this work to a new chat (12 Dec, 16:43 ET). Everything is committed and live: live `version.json` = v789,
hash `8b62a2f9b8f2` (= the local build), gap check none, preflight 0 / 0, working tree clean.
- **v778-v784:** new menu section Most Important Tools; segments move whole (chooser + headings); Options implied moves (nearest
  expiry + weeks 1-4); Standard order Market cap, Beta, Optimal profit taker, Options implied moves, Price range; audit fixes;
  intro folded into "How this list is made"; view box under the table.
- **v785:** source notes at the foot removed. **v786:** stray late TRF prints removed from bars (`cycles/strays.py`,
  `wholeday.py side()`, `ssWdLive`); all stored Beta / profit taker / whole-day / cycles figures restated.
- **v787:** Live line, data-health line and failure lines under the table. **v788:** prop-types backup source (unpkg).
- **v789:** no Back button on Stock Selection or Special Charts & Export.
- Skill `.claude/skills/stock-selection-page/` brought to v789 in the repo; a `.skill` package was sent to Albert (his saved
  account copy was v783 until he saves it).
- **Decided, do not offer again unasked:** no back-fill of stray cleaning before 22 Oct (Albert: "No need", "Let it naturally rebuild").

**Nothing pending.** Next chat: wait for Albert's next request.

---

## Status: SHIPPED — Dec 10 2026, evening (v774-v777; NVDA switch retired; load cuts; AI Predictor rebuilt) — handover point

Albert is moving this work to a new chat (10 Dec, 21:33 ET). Everything below is committed and live; the repo, the skill and the
lab repo were checked clean at 21:40 ET (gap check none, preflight 0 / 0, prod-check all green, 17 of 17 sources current, DB 253 MB).
- **v777** live: Beta return v3 (ranges entered from 5% above the previous session's 4 am-8 pm high, nothing bought above); the
  Optimal profit taker and the hourly current day use the same top range; all 25 stored bot days restated (§9 v777).
- **v776**: Narrow Range, Band Prediction, Evening Swing removed with their jobs and data. **NVDA 200/20 switch** retired (OPS entry).
- **Load cuts** (OPS entry of 10 Dec): jobs removed / slowed, job 105 retention, overnight scanner v9 (one-call stock list), prior-close
  index, pre/after-market stock-list cache (`ops.scan_universe_cache`), `shortlist_signal` rebuilt with LATERAL (same picks).
- Freeze at ~19:42 ET (§10), auto-restarted, nothing lost. Scratch tables (`_prof_*`, `_beta_v2_snap`) dropped 21:31 ET.

**To check next (the old chat has a reminder for 09:32 ET 11 Dec; the new chat should do these itself):**
1. ~~Pre-market's first scan recomputed the stock list once, then read the cache.~~ **Done 11 Dec 09:35 ET, all clear**: built at
   the first scan and again at 04:06 ET after the overnight settle, reused to 09:33 (CLAUDE.md §9 OPS entry of 10 Dec).
2. ~~Predictor snapshots at 9:15 / 9:25 ET (jobs 44, 45).~~ **Done 11 Dec 09:35 ET**: succeeded in 1.31 s / 0.89 s (cold cache; 16-21 s
   before), 20 rows each for 2026-12-11.
3. ~~The 02:11 UTC nightly cycles run computed Beta for 10 Dec under v3; the hourly `beta-live.yml` stores the 11 Dec bot day with a
   top range in each note.~~ **Done 10 Dec 21:4x ET, all clear** (CLAUDE.md §9 OPS entry of 10 Dec).
4. ~~Then update the "Still to check" line of the 10 Dec OPS entry in CLAUDE.md §9.~~ **Done 11 Dec 09:35 ET.**

**Undecided, Albert's call:** retire Holy Grail; AI Predictor options 2-4; Yahoo's `averageAnalystRating` fallback (§10).
**Saturday 12 Dec:** the full cycles run rebuilds the lists and the 52-week report (a failure alerts and re-runs, job 104).

## Status: SHIPPED — Dec 10 2026 (v765-v773; the cycles failure check; the skill updated in full)

v773 is live (bond funds out of the lists; CLAUDE.md §9 v773). The cycles failure check (`ops.cycles_failure_check`, job 104) is live
(§9 OPS entry of 10 Dec). The stock-selection-page skill is current to both (§4 step 10: update it in full with every change).
**To watch:** the first chop % "so far" run (10:33 ET, 10 Dec); the Saturday 12 Dec full cycles run (rebuilds the lists and the
52-week report; a failure now alerts and re-runs). Nothing else in flight.

## Status: SHIPPED — Dec 7 2026 (v764 audit fixes; the stock-selection-page skill)

v764 (CLAUDE.md §9 v764): blank cells say why (Yahoo consensus where Yahoo sends no label, a young listing's 20-session columns, Days in
regime without a label), a list fund's market-cap note; live at 19:54 ET (app file `62d778737305` = the tested build). The skill
`.claude/skills/stock-selection-page/` describes the page and its whole backend for a rebuild. **Open, needs Albert:** take Yahoo's
label from the v7 quote's `averageAnalystRating` when `financialData` says "none" (CLAUDE.md §10). Nothing else in flight.

## Status: SHIPPED — Dec 7 2026 (v763 Choppiness check-over; v762 Choppiness in place of Back and forth)

v763: wording, Usual sorted by overlap, short-history hovers, BIL / SGOV greyed, packages pinned; the whole-day back-and-forth part paused
(`PATH_ON = False`); `ops.tracked_fill` covers list names for the whole-day ranges and usual day. The first scheduled choppiness run
(Mon 7 Dec 10:33 am ET) checked at 10:52-11:05: cache restored, read back 0 mismatches, 306 of 306 equal to the lab's engine, page
checks pass, freshness green (CLAUDE.md §9 v762).

v762 (CLAUDE.md §9 v762): `choplab/` = lab `657ba0c9` (`engine/choppiness.py` v1, D-360), run by `chop.yml` (pg_cron `chop-dispatch`,
job 101) every 30 minutes from 10:33 am ET to 33 minutes after the close, stored through `chop-publish` into `chop_levels`. The first run
was dispatched by hand at 01:27 ET Mon 7 Dec (306 names, read back 0 mismatches). **Watch:** (the 10:33 run: done, all clear; the 16:03 / 16:33 runs: complete on 306 of 306, checked 18:4x ET) and that the bar
cache is restored (log line "0 names fetched in full"). When the lab changes its choppiness code (v2 ...), copy the file again and re-run
the comparison (`choplab/README.md`).

## Status: SHIPPED — Dec 3 2026 (v761 call levels 1–3 and put levels 1–3 in GEX & gamma)

v761 (CLAUDE.md §9 v761): `gammalab/` = lab `9033a494` (D-279); Stock Selection shows Call / Put level 1–3 for both expiries, the wall
columns out of Standard (= level 1). Published by a hand-dispatched `gamma.yml` run at 23:51 ET (dispatch 503, 204). **Watch:** the
first scheduled run Thu 9:12 ET carries `C1` etc. in `gamma_levels.r`; when the lab changes its gamma code again, copy the three files
and re-run the comparison (README in `gammalab/`).

## Status: DONE, watch items — Dec 3 2026 (why the database freezes; shared_buffers 224 → 128 MB; 49 MB removed)

Done the night of 2 Dec (Albert: "Yes"); write-up in CLAUDE.md §9 OPS entry of Dec 3 and §10 top block; SQL and reverts in
`docs/sql/2026-12-03-freeze-load-reduction.sql`. Cause: the 426 MB instance swaps all day and Postgres's buffer cache sat in swap.
**Watch:**
1. **Did it help? Checked 3 Dec 10:30 ET (11½ hours): partly.** Swap-in 1.67 → 1.10 MB/s, major faults 230 → 172/s, swap used
   501 → 442 MB; host reads unchanged (median 8.8 MB/s vs 6.9-10.2 on each day before at 04-15 UTC); all 16,384 buffers used, resident
   shared memory 7-18 MB; no freeze, 788 of 788 cron runs ok. Method (Cloudflare connector, KV bulk/get on `m:YYYY-MM-DDTHH`, namespace
   35c8732ac55e441b947c60bec18dfff0): rates from consecutive samples ≤ 7 min apart, counter resets skipped. Next: count freezes over the
   coming days (6 VM restarts Nov 25-Dec 3); the reads did not fall, so expect more.
2. If reads do not fall: next levers are fewer PostgREST connections (Management API `PATCH /v1/projects/{ref}/postgrest`, db_pool) and
   shared_buffers 96 MB; the real fix stays the 1 GB Micro instance.
3. Revert shared_buffers: KV `pgcfg_req` = {"set":{"shared_buffers":"224MB"},"restart":true}.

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

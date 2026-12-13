# Verifying the page and its backend

A build that compiles proves nothing about what the page shows (`CLAUDE.md` §4a, §5.1a). Verify in three layers, in this order, and
give every check a positive control (break the input on purpose and watch it fail) before believing it passes.

## 1. Backend present and running

```sql
-- every object the page needs, present / missing (run with the Supabase connector or psql as the owner)
\i .claude/skills/stock-selection-page/scripts/doctor.sql
select src, state, level, as_of, busy, note from data_freshness() order by sort;      -- every source current?
select * from ops.freshness_check(now(), false);                                       -- what the server check would do now
select jobname, schedule, active from cron.job where jobname in
  ('wholeday-nightly','purge_wholeday_ranges','wholeday-usual-refresh','pipeline-earnings-edgar','earnings-crosscheck','freshness-check',
   'tracked-fill','gamma-dispatch','chop-dispatch','cycles-weekly','cycles-nightly','pipeline-sector-refresh','pipeline-yahoo-ratings',
   'pipeline-tipranks','workflow-dispatch-check','purge_beta_returns','beta-live-dispatch','cycles-failure-check');
select * from ops.cycles_failure_check(now(), false);                                  -- a failed cycles run waiting for its re-run?
select chain, state, attempts, mode, inputs->>'day' day, next_at, what from ops.cycles_retry order by chain desc limit 10;
select l.at, l.workflow, s.status_code from workflow_dispatch_log l left join workflow_dispatch_status s on s.log_id = l.id
 order by l.id desc limit 20;                                                         -- every dispatch should reach 204
```

Then `./scripts/system-check.sh` and `./scripts/prod-check.sh` (repo root): deployed version, one signature per RPC, cron jobs
succeeding, the live app file. Test every view a page reads **with the public key**, not only through the connector (a
`security_invoker` view filters with the reader's rights: `CLAUDE.md` §8).

## 2. The page against independent recomputes: `scripts/ss-audit/`

Run from a scratch folder, one browser script at a time (each page load reads ~3 MB from the database; the free instance has frozen
under load). Add `dist` to test the local build served at the live origin (real reads, writes blocked) before pushing.

| script | proves | passing |
|---|---|---|
| `cap.js 1280 cap.json [dist]` | captures every row value, every rendered cell, headers, payloads of one moment | `errs 0`, `blocked 0` |
| `check.py cap.json` (`--control`) | every value recomputed from its definition with Python's own reads and Alpaca bars; inverse ETFs and bond funds left out like the page (v773) | mismatches only in `wcs` (checked by `wdlive.py`); 75,642 values on 292 names on 10 Dec 2026 |
| `fmtcheck.py cap.json` (`--control`) | every rendered cell from an independent formatter with JS rounding; colours; links; header date lines (v783: week spans too) | 0 mismatches; the formats of the newer groups (gamma, implied moves, Beta, profit taker, chop %) are listed as "left to their own page scripts" (v783: they used to be counted as mismatches) |
| `ZBACK=1 wdlive.py cap.json` (`raw` = control) | the whole day so far against the night job's own code at the page's moment | `mismatches 0`; minute bounds inside except Form T prints |
| `gxpage.js [dist] gx.json` + `gxcheck.py gx.json` (`CONTROL=1`) | every gamma / implied-vol cell from the `gamma_read` reply the page used | 37 checks; 0 mismatches |
| `xp.js [dist] [390\|1280]` (run without `dist` on a build before v770 = the control: it fails) | the explainer: closed with a +, groups in order and closed, one group alone, Open all = every column word for word from the source's `SS_XP` / `SS_COLS` / `ssXpHow`, no history notes, every group's plain words, the page notes, the "in this view" tags = Only this view = the view's columns, search and no match, Close all, no sideways scroll | 28 checks, `fails 0` |
| `btpage.js [dist] bt.json` (`W=390`; `CONTROL=swap`, `CONTROL=win`) | every Beta return cell (v771: the 20 / 10 / 5 / 3-day windows from `hsessions` / `hist`, the current day from `live` with the bot day worked out from the page's own calendar read, Relative) against the `beta_read` reply the page used: return and cycles, hover, dates, colours, late-run greying, sort; `hist` = the stored rows; every stored and live row's fees = $0.70 × cycles | 23 checks, 2,448 cells (12 on a phone); controls 1,096 / 2,639 mismatches |
| `btunit.js [app.jsx]` (v771) | the shipped `ssRow`'s Beta logic in every current-day state (in progress fresh / late, before the first hourly run, Friday 9 pm, Saturday, Sunday 8:30 pm, Christmas, no calendar) and every window case, Relative, failed and loading reads | 35 checks; v770 fails (the control) |
| `betarun.py out.json D1 D2` + `betacheck.py out.json` (`CYCLE_FEE=0`) | Beta return recomputed without the simulator's code, on the same bars, 10 fields a name-day; compare the stored rows with the run too. v771 current day: `cycles/beta_live.py --day D --now "D HH:MM:SS" --out live.json --bars live.parquet` then `betacheck.py live.json live.parquet`, and compare `live.json` with `beta_read`'s `live` rows | 0 mismatches (9 Dec 2026: 918 name-days; control 1,160; 10 Dec 00:26 ET run: 118 name-days, stored = local 306 of 306) |
| `midnight.py D1 D2` (`CONTROL=nocond`) | the 00:00 ET minute built from the tape equals Alpaca's own bar once it arrives (nights a day old); the cycles kit's and the night job's copies of the rule agree | every name with both equal; 0 between the copies |
| `cppunit.js [app.jsx]` (v772) | the shipped `ssRow`'s Chop % logic: windows (all figures, a new listing, a session not read, none), Last / Previous with the dollars, Relative, every current-session state (so far, thin, read error, complete, half day, not started, no session today), a row kept from an earlier run, failed / loading reads, the ranks | 31 checks; v771 fails (the control) |
| `cpppage.js [dist] cpp.json` (`W=390`; `CPREPLY=file`; `CONTROL=flip`) | every Chop % cell against its own mapping of the `chop_read` reply (`r.aqa_cpct`, `meta.bars.min1`): figure, rank, colour, greying (bond funds, short windows, an earlier run), hover dollars and the usual so far; order between Usual efficiency and Beta return (20 days), date lines, fold heading, plain words, footer, sorts | 19 checks at 1280 px, 2,448 cells (8 on a phone) |
| `btnote.js [dist]` (`W=390`) (v774) | the Beta group's settings line: only while open, word for word, inside its heading cell, the whole text visible at 1280 px, heading row 40 px, column widths unchanged (compare `/tmp/btnote_*_1280.json` with a live run) | 13 checks at 1280 px, 11 at 390 px |
| `pounit.js [app.jsx]` (v775) | the shipped `ssRow`'s Optimal profit taker logic: windows (all days, 'u' / 'z' days left out, more than half without, no bars, not worked out, missing, too few days, no history), Last / Previous (the best, the Beta return at 1.5% in the hover, the edge flag at 0.5% / 3%, 'u', 'z', a row before v775, an error row), Relative, every current-day state, a failed read and one still loading | 37 checks, 0 fails; v774 fails (the control) |
| `popage.js [dist] po.json` (`W=390` opens the group; `BTREPLY=file`; `CONTROL=swap`, `CONTROL=win`) (v775) | every Optimal profit taker cell against its own mapping of the `beta_read` reply (rows [23..27], hist [4..7]): both lines, hover, the edge colour, the late-run greying, date lines, the heading and its settings line, plain words, footer, sorts by the profit taker, hist = the stored rows | 23 of 23 at 1280 px (2,336 cells, 159 edge cells), 19 of 19 at 390 px, on the build and live (10 Dec 2026); `CONTROL=swap` 1,367 mismatches, `CONTROL=win` 2,589 |
| `betacheck.py out.json` top range (v777; `TOPRANGE=0` = the control: the old both-ways rule) | finds each name's top range itself from the previous session's 1-minute bars (betarun.py pulls that minutes file) and builds the ladder down from it | 9 Dec: 292 name-days, 0 mismatches, sweep 0; the control 1,977 mismatches |
| `SWEEP=1 betacheck.py out.json` (`PTSHIFT=0.05` = the control) (v775) | the 26-profit-taker sweep and the best recomputed with the grid rules written again (not botsim), on the run's own bars | 0 mismatches on 292 name-days (9 Dec); the control flags ~290 |
| `cyclespage.js [dist] [width]` (v773) | the Cycles Returns page: no inverse ETF or bond fund in any list of any stored report; reports stored with one show the hidden-rows note naming exactly those | `all 50 reports clean` |
| `oepage.js [dist] oe.json` (`W=390`; `CONTROL=flip`) | every Overlap / Efficiency cell against its own ranks from `chop_read`: figure, rank, colour, greying, hover; order, sorts | 23 checks (11 on a phone) |
| `smooth.js [dist]` | phone at 4x slower CPU: no blocking touch listener, no long task, main thread mostly idle | 6 checks; live v767 fails 4 |
| `unit.js`, `gamma.js`, `wdmarks.js`, `wdnight.js`, `wdstray.js` | the shipped `ssRow` / `ssWdLive` / `ssWdSession` under a fake clock in every time state; `wdnight.js` the 23/5 night session; `wdstray.js` (v786) late-reported TRF prints left out of the whole day so far | 62 / 34 / 26 / 16 / 6 checks, 0 fails |
| `seg.js [dist] [1280\|390]` (v779) | whole segments moved from the chooser (top, up, down, bottom, the ends doing nothing) and from the table headings (◂ ▸), an added column joining its segment; each step's header order worked out by the script from the band row; writes blocked; live v778 fails (control) | `checks 23, fails 0` at both widths; ~2 min |
| `im.js [dist]` (v780; `W=390` phone, `GXREPLY=file` a dry run's reply) | Options implied moves: every cell recomputed from the `gamma_read` reply and Last (move = vol to the close × √(sessions/252), day = the week's own vol × √(1.3/252), ± dollars, upper / lower), weeks 1-4 re-derived independently from `aqa_term` (dates: consecutive Mon-Fri weeks; each week's own vol and the vol to its close), the 15 columns in Standard order after Straddle move, second expiry, date lines ("Mon 14 – Fri 18 Dec"), sort, plain words, writes blocked | `all 25 checks passed` (laptop), 9 (phone); on rows stored before the weekly job change the week checks fail by design (blank with a hover) |
| `ui.js [dist]` | every control: tabs, sorting every column, folds, chooser, saved views, filter, Refresh, the explainer, hidden tab, no Back button (v789) | `fails 0`; ~20 min: background it, read the summary line |
| `how.js [dist] [390\|1280]` | v784-v787 layout: no introduction at the top, Live / data-health lines and the view box under the table, "How this list is made" folded at the foot | 15 checks, 0 fails |
| `head791.js [dist] [390\|1280]` | v791: the "Select a stock list" heading and its line sit between the title and the tabs; fits the screen | 8 checks, 0 fails (live v790 fails 4: the control) |
| `home790.js [dist] [390\|1280]` | v790: after login the app opens on Multi View Charts (hash `#multiviewcharts`, no Back button there); no Home in the menu; Most Important Tools = Stock Selection, Special Charts & Export, Multi View Charts, then Essential Tools; Back on Most Actives and an old `#home` lead to Multi View Charts; deep links work; logout and login | 19 checks, 0 fails (live v789 fails 10: the control) |
| `noback.js [dist] [390\|1280]` | v789: no Back button on Stock Selection or Special Charts & Export, titles shown, no sideways scroll | 7 checks, 0 fails (live v788 fails 2: the control) |
| `ptfallback.js [dist\|live]` | v788: prop-types blocked on jsdelivr → loaded from unpkg, the charts library loads; both blocked → the app still starts | 3 cases pass (live v787 fails the jsdelivr case: the control) |
| `dev.js [dist]` (`ONLY=se320,lap1280`) | nine devices: no sideways scroll, folds, Market cap first, sticky rows, frozen columns | `fails 0` |
| `fail.js [dist] lists,bars,...` | each source failing on purpose: status lines, Live line, health line, cells | each names what failed, 0 page errors |
| `forced.js <scenario>` | timed fail-safes with a fake clock (hang, err500, stall, bowin, version, health, newer, ...) | 0 failures |
| `reg.js 1280` | deployed page vs the build on the same recorded Alpaca replies, every cell | only the intended cells differ |
| `own.js`, `reopen.js`, `wdlre.js`, `refresh.js`, `phone.js`, `soak.js`, `contrast.js` | Other / Shortlist, device copies, Refresh request counts, phones, left open, contrast | see `scripts/ss-audit/README.md` |

`ui.js`, the views test, writes to `stock_selector_views` and deletes its rows: check the table is empty afterwards.

## 3. Live

After `git push origin main` (Actions deploys in ~1 minute): `prod-check.sh`, then `cap.js` / `check.py` / `fmtcheck.py` and
`oepage.js live`, `gxpage.js live`, `btpage.js live`, `smooth.js live` on the live site; `dev.js` on a phone and a laptop. Check that
the live app file is the tested build: `curl .../version.json` gives the same hash `build.js` printed.

## Traps already paid for (read before trusting a red or a green)

- **A button placed in the middle of a tap target takes the tap** (v783): `space-between` put the ◂ ▸ segment moves at the centre of
  every open group heading, so `ui.js`'s centre click (and a finger) moved the group instead of folding it. When a control is added to
  something the page tells the user to tap, click that thing's centre in a probe and check what happened.
- **Rows are rebuilt twice after a live pull** (in slices, committed in a transition: at ~0.3-0.8 s and ~1.2-1.6 s, measured 11 Dec
  2026 with 160 columns). `cap.js` read them at a fixed 1.5 s and got the previous pull's prices on 45 names (Last, Bid, Ask, and all
  that follows from Last); since v783 it waits until the rows have stopped changing for 1.5 s. Any probe of live cells should do the same.
- **Overnight Alpaca can still revise the last session's daily bar** (11 Dec 2026, 03:29 vs 03:31 ET: Thu 10 Dec's volume moved by
  2-3 trades on 276 names, e.g. AKAM 5,293,010 → 5,268,009 shares). `check.py` prints `HIST DIFF` for every such name; re-run it a few
  minutes later before calling the page's history wrong.
- **The checker can be the defect.** After the close `wdlive.py` used to read after-hours minutes into the regular bounds (54 false
  flags, v764); a probe that clicked the summary table's header of the same name; a regex on `textContent`, which has no spaces.
  Explain every failure before dismissing it.
- **A blocked read passes the format checks**: a failure state renders blanks and a blank formats as a blank. When a page gains a
  source, add its RPC to every script's allow list and keep one independent check that reads it itself.
- **Live columns move between captures**: read rows and DOM order in one `evaluate`; freeze the payload capture when rows are read;
  compare two builds on recorded and replayed proxy replies (`reg.js`).
- **Expected orders must follow the page's sort key** (Usual choppiness sorts by the usual overlap since v763).
- **A harness under `timeout` can be killed silently**; `cmd; tail` reports exit 0. Read the summary line.
- **The snapshot's daily bar is the previous session before 9:30 am**, its high / low come from completed minutes only, and it
  leaves out Form T prints at 09:30:00 that minute bars include (`CLAUDE.md` §5.9).
- **The newest night's 00:00 ET bar is missing the same evening** (Alpaca adds it about a day later): a check that pulls the night
  itself sees that minute on one side only. Compare stored figures with a pull of the same age, or a day later.
- **Alpaca revises bars after the fact** (a low moved by a fraction of a cent, a minute bar dropped): a stored row computed on 8 Dec
  and a fresh pull on 9 Dec differed on 2 of 918 Beta name-days (a price, a bar count; no return or cycle count) and 2 of 918
  whole-day rows. Explain such differences by pulling both sides before calling them defects.
- **doctor.sql's cron check reads `cron.job_run_details`, which keeps about 4 days**: `cycles-weekly` (Saturdays) and a job created
  today show "no finished run kept"; look at `cron.job` and the job's own output before treating that as a failure.
- **One page load = ~3 MB of database reads** (wholeday_recent2 ~0.9 MB, gamma_read ~0.65 MB, chop_read ~0.45 MB, TipRanks JSON).
  Several loads in a few minutes have coincided with freezes of the free instance; space them out and stop when a read times out.

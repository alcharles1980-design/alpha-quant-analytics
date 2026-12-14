---
name: stock-selection-page
description: Rebuild, extend, audit or explain AQA's Stock Selection & Opportunities page (#stockselection) and its whole backend; the tables, functions, jobs, Edge Functions and checks it needs.
---

# Stock Selection & Opportunities: the page and everything behind it

Use this skill to **rebuild the page from scratch** (a new Supabase project, a new app, or another agent's codebase), to **add or
change a column or data source** without breaking what is there, to **audit** it, or to **explain** what any number on it means.
It describes the page as of **v796 (14 Dec 2026)** (v796: Chart Pattern Scan's intraday trend windows calibrated by the lab's EXP-0322, elsewhere in the app; nothing on this page changed, but its lines moved by one; v795: Chart Pattern Scan shows seven time frames, chart first, elsewhere in the app; nothing on this page changed, but its lines moved; v794: Chart Pattern Scan connected to its scanner elsewhere in the app; nothing on this page changed, but its lines moved; v793: Chart Pattern Scan moved to the end of Most Important Tools, after Multi View Charts; nothing on this page changed; v792: the old Chart Pattern Detection page was removed and a new Chart Pattern Scan page added elsewhere in the app; nothing on this page changed, but its lines moved up; v791: a "Select a stock list" heading under the title with one line on how the lists are segmented; v790: the app opens on Multi View Charts after login, Home is gone from the menu, and Most Important Tools holds Stock Selection, Special Charts & Export and Multi View Charts; nothing on the page changed; v789: no Back button (the menu does it); v788: the app shell loads prop-types from unpkg when jsdelivr fails, so the charts library still loads; v787: the Live line, the data-health line and the failure lines sit under the table, above the view box; v786: stray prints out of the bars: off-exchange trades reported late at the price of hours earlier are left out of the bars behind Beta return, Optimal profit taker, the cycles reports and the whole-day ranges (`cycles/strays.py`, `wholeday.py side()`, the page's `ssWdLive`; device copy v4); v785: the source notes under the table removed; v784: the introduction moved from the top into a folded box "How this list is made" at the foot, before Every column explained, and the view box (view picker, Columns, Save) with the column chooser moved below the table; v783: the audit of 11 Dec; the ◂ ▸ segment moves sit beside Fold at the right end of an open heading, so a tap in its middle folds instead of moving the group; the gamma failure messages and the footer name the Options implied moves too; v782: Options implied moves moved between Optimal profit taker and Price range; v781: the Standard view starts Market cap, Beta return, Optimal profit taker, Price range; v780: an Options implied moves group: the implied vol, its daily move and the ± move and upper / lower range around Last to the nearest expiry and weeks 1-4, each week dated (its own forward vol, so a report week stands out), from the gamma run's term structure (`gammalab/run.py term_structure`); v779: whole segments move in the chooser (⤒ ▲ ▼ ⤓) and from the table headings (◂ ▸), saved with the view; v778: the page moved to the top of the menu, under its new first heading Most Important Tools; Beta return v3: ranges from 5% above the previous day's high; the Optimal profit taker group v775; the cycles failure check the same day; v776 and the database load cuts changed nothing on the page); the code is the source of truth. Read `CLAUDE.md` §1, §4, §4a and §5 first when
working in the AQA repo, and check `git log` for versions newer than this skill.

## What the page is

One table of 292 US stocks and ETFs on 10 Dec 2026 (no inverse ETFs, no bond funds, v773): the four **ADV segmented lists** (20-day average daily $ volume bands $10bn+, $5bn-10bn,
$1bn-5bn, $500m-1bn; the lists are nested, the tabs are bands), plus **All**, **Other** (names the user adds, not on the lists) and
**★ Shortlist** (any names). 240 columns in 21 chooser groups (19 of them fold up on the table: v768; Chop % v772; Optimal profit taker v775; Options implied moves v780); the built-in **Standard** view shows 160 of them, the user picks, orders,
renames and saves the rest as named views. Every column has a written definition (`SS_COLS[].d`, shown as the header hover) and, in
**"Every column explained"** at the foot of the page (v770, closed by default behind a +), what it means and how to use it (`SS_XP`). Live prices every 30 s; every stored source is checked for freshness every 10 minutes and read
again by itself when a newer copy is stored. Since Nasdaq went 23/5 (Sun 6 Dec 2026) the night counts too: live prices follow one
feed rule (below) and the whole day runs from 9 pm ET the evening before.

| group (fold id), in the Standard view's order | columns in Standard | source |
|---|---|---|
| Market cap | Market cap (always first after Stock: the user's standing rule) | `market_universe_full` share counts × live Last |
| Beta return (`bt`) | 20 / 10 / 5 / 3 bot days (the average daily return, cycles a day), previous day, last session, current day so far, relative (v771) | `beta_returns` + `beta_live` (the bot day in progress, every hour at :26 by `beta-live.yml`, `cycles/beta_live.py`) via rpc `beta_read` (`cycles/beta_rank.py` v3 in `cycles.yml`: the cycles bot simulator unchanged, 0.5% increment, 1.5% profit taker, $500 a level, 8 pm → 8 pm ET bot day, fee **$0.70 a completed cycle**, Beta only, v769; **ranges entered from a top range 5% above the previous session's high** (highest 1-hour SIP bar 4 am-8 pm ET, as traded; split-adjusted on a split day) and hanging down every 0.5%, **nothing bought above it** (botsim `starting_price`), v777, Albert 10 Dec 2026; until v776 the levels ran both ways from the 8 pm price; each row's `note` names its top range and says when the price traded above it); expanded, the group's heading carries the line "0.5% increment, 1.5% profit taker, ranges from 5% above the prior day’s high · $500 a level, $0.70 a cycle" (v774, reworded v777; "prior" v783, so it fits the narrower columns at 1280 px); every Beta header sorts by the return %, never the cycles |
| Optimal profit taker (`po`) | 20 / 10 / 5 / 3 bot days (the average of each day's best profit taker, with the average return and cycles at those), previous day, last session, current day so far, relative (v775) | the same Beta runs: `cycles/beta_rank.py` `pt_sweep()` (and `beta_live.py` hourly) repeat each bot day with every profit taker from 0.5% to 3% in 0.1% steps (Beta settings otherwise) and store the one with the highest return after fees in hindsight beside the Beta row (`beta_returns` / `beta_live` `opt_pt`, `opt_net`, `opt_cyc`, `opt_exp`, `opt_why` 'u' / 'z', the sweep `sw_net` / `sw_cyc`); rpc `beta_read` rows [23..27], hist [4..7]; cell = the profit taker on top (gold at 0.5% or 3%, the edge of the range), its return after fees · cycles under it; headers sort by the profit taker; heading line "0.5% increment, $500 a level, $0.70 fee a cycle · profit takers 0.5%–3% in 0.1% steps, best in hindsight · headers sort by profit taker" |
| Options implied moves (`im`, v780) | implied vol, daily move, ± move and upper / lower range around Last to the nearest expiry and to the end of weeks 1-4 (each week's own vol, its dates under the header) | the same `gamma_read` rows: `aqa_wk` and `aqa_term`, AQA's additions in `gammalab/run.py term_structure` |
| Price range (`px`) | Last, From peak, 52w/6m/3m/20d/5d/3d/previous day/today high-low | daily bars + live |
| Whole-day ATR (`wd`) | ATR20/5/3, previous day, last session, current session so far, relative | `wholeday_ranges` (night job: 9 pm ET the evening before to 8 pm since 7 Dec 2026, 4 am-8 pm before; 3 trades or $100k rule outside regular hours) + the page's own tape read for the session in progress |
| $ volume (`vol`), Trades (`tc`) | 20/5/3-day averages, previous day, last session, relative | Alpaca daily bars (`split,spin-off`) + the live snapshot |
| Close → next-day high (`ch`) | 20/5/3 days, previous day, last session, relative | `wholeday_ranges` |
| Overlap (`ov`), Efficiency (`ef`) | 20/10/5/3 days, previous day, last session, current session, usual (each group; across-days figures in the chooser) | `chop_levels` via rpc `chop_read` (lab code `choplab/`, job `chop.yml`); raw figures, coloured by rank among the page names, bond and cash funds greyed (v768) |
| Chop % (`cpp`) | 20/10/5/3 days, previous day, last session, current session so far, relative (v772) | `chop_levels` `r.aqa_cpct` + `chop_meta.bars.min1` via rpc `chop_read` (Albert's chop-percent skill: `choplab/chopct.py` in the same `chop.yml` run, 1-minute SIP bars of each full regular session, its own bar cache); raw %, coloured by rank among the page names, bond and cash funds greyed |
| Moving averages (`ma`) | 200/100/50/20/10/5/3-day | daily bars + live Last |
| Returns (`ret`) | 12m/6m/3m/20d/10d/5d/3d, previous day, last session | daily bars + live |
| Volatility regime (`rg`) | Regime, Days in regime, Last session × usual, Current regime × usual | `cached_regime_labels` (written by the research lab) + `wholeday_usual_cache` |
| GEX & gamma (`gx`), Options implied volatility (`iv`) | state, flip, gamma/call/put levels 1-3, net gamma, IV, 1 SD and straddle moves, two expiries | `gamma_levels` via rpc `gamma_read` (lab code `gammalab/`, job `gamma.yml`) |
| Earnings dates (`ed`) | Next, Last (with ✓n / ≠ cross-check marks) | `cached_earnings` (SEC EDGAR job), `yahoo_ratings` dates, `earnings_crosscheck` (Finnhub + company announcements) |
| Yahoo analysts (`ya`), TipRanks analysts (`tpa`) | consensus, ratings, buy/hold/sell, avg/low/high target, upside | `yahoo_ratings`, `tipranks_cache` (the app's own daily jobs) |

The full catalogue (every key, header, format, fold group and definition) is **`references/columns.md`**, generated from the code by
`scripts/catalog.mjs`.

## Where everything lives

| piece | where |
|---|---|
| page code | `app_vN.jsx` (highest N): `StockSelectionPage` and the block above it from the header comment `// ===== Stock Selection` (constants `SS_*`, helpers `ss*`, `ssRow`, `ssWdLive`, `ssEarn*`, `SsLiveLine`, `SsHealthLine`); route `stockselection`, menu "Stock Selection & Opportunities", the first entry of the menu, under its first heading Most Important Tools (v778; Home left the menu in v790); lines 15684-18570 of `app_v796.jsx` (2,887 lines; `scripts/extract_page.mjs` prints the current range); props `alpKey`, `alpSecret`, `onBack` (unused since v789: no Back button) |
| shared app helpers it uses | `C` / `THEMES` / `CURRENT_THEME` (colours), `F` (font), `SB_URL`, `SB_KEY`, `sbRpcRetry`, `etIso`, `getETOffset`, `getETHourFromMs`, `_etFmt`, `cxEt`, `cxAddDays`, `cxCandleWhen`, `cxDm`, `CX_*`, `aqaLiveFeed`, `AQA_235_MS` (21 at v774); `sbAll` is defined inside the page; `scripts/extract_page.mjs` lists and slices them |
| database objects | `references/backend.md` (every table, view, function, policy, cron job, with the `docs/sql/` file that creates each) |
| jobs | `.github/workflows/` (`wholeday.yml`, `gamma.yml`, `chop.yml`, `cycles.yml`, `beta-live.yml`, `pipeline.yml`, `tipranks-pipeline.yml`), Edge Functions in `supabase/functions/`, pg_cron in the database; the cycles kit's bars (`cycles/pull_boats.py`) also feed Beta return; a failed `cycles.yml` run (lists, reports, Beta return) is alerted and re-run by `ops.cycles_failure_check` (job 104, 10 Dec 2026) |
| lab code copies | `gammalab/` (lab commit `9033a494`), `choplab/` (lab commit `657ba0c9`), copied verbatim with shims: never edit the copied files |
| night job | `wholeday/wholeday.py` |
| audit suite | `scripts/ss-audit/` (README there) |
| history and lessons | `CLAUDE.md` §9 entries v771-v796 and `docs/CHANGELOG-ARCHIVE.md` for v718-v770 and the OPS entries (10 Dec 2026: the cycles failure check; the database load cuts), §5 (failure modes; §5.9 "Nasdaq 23/5", late-reported off-exchange prints and the late 00:00 ET bar), §8y (schedule), §10 (open items) |

## Rebuilding from scratch

Follow **`references/rebuild.md`** step by step: it is ordered so that every step only needs what the steps before it built, and each
step ends with a check. In short:

1. **Accounts and keys**: Supabase project, Cloudflare account (Workers Paid), GitHub repo with Actions, Alpaca **Algo Trader Plus**
   (SIP + Blue Ocean + OPRA; GET only), Polygon, Finnhub (free plan). Keys go into `app_config` (never the repo); GitHub secrets
   `SUPABASE_URL`, `SUPABASE_KEY` (the public anon key), `POLYGON_API_KEY`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`.
2. **Core database** (`sql/MANIFEST.md`: `sql/base.sql` first, then the `docs/sql/` files in order): `app_config` +
   `get_app_client_keys`, `ops_push`, `pipeline_status`, the `ops` schema (`ops.dispatch_workflow`, `workflow_dispatch_log/_status`,
   `ops.workflow_dispatch_check`), `ops.market_calendar` (Alpaca calendar rows).
3. **Universe**: `adv_tier_lists`, `adv_list_exclusions`, view `segmented_lists`, `market_universe_full`; the weekly list build
   (`cycles.yml` mode full → Edge Function `adv-lists-publish`); `stock_selector_names` + view `stock_selection_names`;
   `stock_selector_views`.
4. **Each stored source** with its table, writer, Edge Function (GitHub OIDC for the protected tables), job and cron schedule, in the
   order of `references/data-sources.md`.
5. **Freshness, catch-up and failed runs**: `ops.freshness_rules`, `ops.last_slot`, `public.data_freshness`, `ops.freshness_check` (cron
   every 15 min), `ops.tracked_fill` (cron every 15 min), `ops.cycles_failure_check` (cron every 15 min: a failed `cycles.yml` run →
   push and a re-run with its own inputs; MANIFEST 30).
6. **The proxy**: Cloudflare Worker `alpaca-proxy` (`alpaca-proxy-worker.js`, `wrangler-alpaca.toml`). The browser cannot call
   Alpaca directly (CORS), so it sends the request path in `X-Alpaca-Path`, `X-Alpaca-Base: data` for market data (none = the trading
   API, e.g. `/v2/calendar`, `/v2/assets`), and the keys it read from `get_app_client_keys` in the `APCA-API-*` headers; the Worker
   forwards and adds CORS headers. It refuses clients without a browser User-Agent (Cloudflare 1010), so server jobs call Alpaca
   directly, never through it.
7. **The page**: copy the block (`scripts/extract_page.mjs`), wire the route and menu, build, deploy.
8. **Verify** with `references/verify.md`: `scripts/doctor.sql` (every object present, grants right, jobs succeeding), then the
   audit suite on the build before pushing, then on the live site.

## Changing the page (the rules that keep it right)

- **Update this skill in full in the same pass, with every change to the page or anything behind it** (Albert, 10 Dec 2026: "update
  the skill for this page entirely every time you do an update"; `CLAUDE.md` §4 step 10): SKILL.md (version, counts, line range,
  history, rules), every `references/*.md` the change touches, `references/columns.md` regenerated (`node
  .claude/skills/stock-selection-page/scripts/catalog.mjs > .claude/skills/stock-selection-page/references/columns.md`),
  `sql/MANIFEST.md` (each new SQL file, in order), `scripts/doctor.sql` (each new table, function and cron job) and `sql/live_md5.txt`
  (run doctor.sql and record every md5). Backend-only changes (lists, jobs, Edge Functions, cron) count too.
- **Full sweep on every app change** (`CLAUDE.md` §4): copy `app_vN.jsx` to `app_vN+1.jsx`, bump `build.js`'s banner,
  `package.json` and both versions in `package-lock.json`, build, `npm run preflight`, verify, push with a full commit message, write
  the §9 entry in the same pass.
- **Market cap is always the first column after Stock.** Anything asked to go "first" goes right after it.
- **Phone** (screen's shortest side under 600 px): every group folded to its lead column; laptop and iPad open. Header rows sticky,
  `#` and Stock frozen; no sideways page scroll.
- A new column: add it to `SS_COLS` (key, header, group, format, **definition**), to `ssRow` (value, plus a `k+'Note'` hover for a
  blank cell: loading / could not be loaded / not there / needs N sessions), to `ssSortVal` if it does not sort by its own value, to
  `SS_STD` and `SS_FOLD` if it belongs there, and its plain-English **what it means** and **how to use it** to `SS_XP` (`ssXp('key', m, u)`;
  the explainer shows "No explanation yet" and `xp.js` fails without it), then run `scripts/catalog.mjs` and the audit suite. A blank cell
  must always say why.
- **Keep it light** (v768, `CLAUDE.md` §9 v768): build `Intl` formatters once (`ssNf`, `ssDtf`), never per call; rows are built in 8 ms
  slices with a per-name cache and committed in a transition; the row component `SsTr` is memoised, so give it stable props (no row
  copies, no new objects for unchanged data); nothing in the app shell may change text every second (the clock is a canvas); no
  blocking touch listener. Run `smooth.js` after any change that adds work per row or per pull.
- A new data source: a read with a time limit (`ssFetchJson` / `sbRpcRetry`), a status line on failure, a row in
  `ops.freshness_rules` so the health line and the server check cover it, the read added to every audit script's allow list
  (`grep -l 'chop_read' scripts/ss-audit/*`), and its reload on a newer stored copy (`data_freshness` `ver`).
- Writers of protected tables: GitHub OIDC → Edge Function → SECURITY INVOKER writer, additive (no DELETE), RLS read-only
  (`CLAUDE.md` §8). Writer RPCs never anon-executable. Reads the page cannot lose get their own `statement_timeout` and a retry.
- Times: never a fixed UTC offset; ET from `Intl` (`cxEt`, `etIso`); trading days and early closes from the calendar
  (`ops.market_calendar` server side, Alpaca `/v2/calendar` on the page); every pg_cron job written for both UTC offsets.
- Inverse ETFs and bond funds never appear (Albert's standing rules: inverse since 17 Nov, bond funds since 10 Dec 2026, v773):
  `adv_list_exclusions` (the view drops those tickers), the name rules for funds in `cycles/exclusions.py` (INV_NAME, BOND_NAME; the weekly
  list build), `ops.stock_selector_names_check` (Other and Shortlist) and the page's second guard (`SS_INV_T` / `SS_INV`, `SS_BOND_T` /
  `SS_BOND` / `ssBondFund`); the three name rules are kept identical (checked on every fund in `market_universe_full`). Prices as traded (`adjustment=split,spin-off`).
- **Nasdaq 23/5 feed rule (v765): never add Blue Ocean to the SIP.** The exchanges trade 21:00-04:00 ET and the SIP carries every
  overnight trade (each Blue Ocean trade from 21:00 is also a SIP TRF print); 20:00-20:59 only the ATSs trade, and the SIP reports
  their trades in one burst at 21:00. Live: Blue Ocean 20:00-20:59, the SIP otherwise (`aqaLiveFeed`); quotes 21:00-04:00 = the best
  of the SIP NBBO and Blue Ocean's book; totals and counts from the SIP alone, the 21:00 minute's TRF burst left out where a minute
  matters. Details and measurements: `CLAUDE.md` §5.9.
- **Alpaca's SIP bar for 00:00 ET arrives about a day late.** Anything that reads the newest night's 1-minute bars the same evening
  must build that minute from the tape when the bar is missing (done since v769 in `cycles/pull_boats.py` and `wholeday/wholeday.py`;
  `scripts/ss-audit/midnight.py` checks the rule). The page's live whole day so far (`ssWdLive`) does not yet (`CLAUDE.md` §10).
- Research figures (gamma, choppiness, regime) come from the research lab's code copied verbatim; their definitions change only
  when Albert asks, with a new lab version recorded in both repos. Beta return's settings (increment, profit taker, lot, fee, bot day, top range)
  live in `cycles/beta_rank.py` (`BETA`, `LOT`, `CYCLE_FEE`, `HEADROOM`, `start_cfg`, `VERSION`): change them only when Albert asks, then bump `VERSION`, re-run
  the stored days (`cycles.yml` mode `beta`, `day` = `D1,D2,...`) and update the page's definitions, `SS_BT_EXPLAIN` and the `bt` group's
  heading line (`SS_FOLD` `note`, v774); `botsim.py` itself never changes. The Optimal profit taker (v775) uses the same settings with the
  profit taker swept over `PTS` (0.5%-3%, 0.1% steps) in `beta_rank.py`; a change of `PTS` or of the Beta settings means re-running the
  stored days and updating `SS_PO_EXPLAIN`, the `po` definitions and the `po` heading line; the writers check every sweep
  (`public.beta_sweep_bad`: 26 values, the 1.5% entry = the Beta row, the best = the first highest).

## Auditing

`references/verify.md` lists every check, what passing looks like and the known traps. The core loop, run from a scratch folder:

```bash
R=/home/claude/alpha-quant-analytics/scripts/ss-audit
node $R/cap.js 1280 cap.json [dist] && python3 $R/check.py cap.json && python3 $R/fmtcheck.py cap.json && ZBACK=1 python3 $R/wdlive.py cap.json
node $R/gxpage.js [dist] gx.json && python3 $R/gxcheck.py gx.json;  node $R/oepage.js [dist] oe.json;  node $R/smooth.js [dist]
node $R/xp.js [dist] 390;  node $R/btpage.js [dist] bt.json;  node $R/btunit.js;  python3 $R/betarun.py out.json D1 D2 && python3 $R/betacheck.py out.json   # Beta return
node $R/unit.js; node $R/gamma.js; node $R/wdmarks.js; node $R/wdnight.js;  python3 $R/midnight.py D1 D2;  node $R/reg.js 1280
node $R/cyclespage.js [dist] 390   # the Cycles Returns page: no inverse ETF or bond fund in any stored report (v773)
node $R/btnote.js [dist]; W=390 node $R/btnote.js [dist]   # the Beta group's settings line (v774)
node $R/pounit.js;  node $R/popage.js [dist] po.json;  W=390 node $R/popage.js [dist];  SWEEP=1 python3 $R/betacheck.py out.json   # Optimal profit taker (v775)
```

One browser run at a time (each page load reads ~3 MB from the database; the free instance freezes under load, `CLAUDE.md` §10).

## Reference files

- `references/architecture.md`: how the page works inside (state, loaders, row builder, rendering, views, own lists, live and
  health lines, device copies, time rules).
- `references/columns.md`: every column (generated).
- `references/data-sources.md`: every source: table or RPC, writer, schedule, freshness rule, what the page selects, failure text.
- `references/backend.md`: every database object, Edge Function, workflow, Worker and key, with the file that creates it.
- `references/rebuild.md`: the ordered runbook from empty accounts to the live page.
- `references/verify.md`: the checks, the audit suite and the traps.
- `sql/MANIFEST.md`: which SQL to apply, in order (30 rows); `sql/base.sql`: the objects older than the `docs/sql/` change files (dumped
  from the live database); `sql/live_md5.txt`: the live function bodies' md5 (38 functions, all recomputed and matching on 10 Dec 2026).
- `scripts/doctor.sql`: one read-only query, every object present / missing, access rules, cron jobs (10 Dec 2026 03:2x ET: 93 rows,
  all `ok` but two cron jobs with no finished run in the kept history: `cycles-weekly`, Saturdays only, and `cycles-failure-check`,
  created that night);
  `scripts/catalog.mjs`: regenerates `references/columns.md`; `scripts/extract_page.mjs`: the page block and its helpers for a port.

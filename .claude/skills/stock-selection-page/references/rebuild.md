# Rebuilding the page and its backend from nothing

Ordered so each step needs only the steps before it. Every step ends with a check; do not go on until it passes. Steps 0-3 are
shared with the rest of AQA; on the existing project they are already done (check them, skip them). Research only throughout: Alpaca
GET only, no orders, the cycles bot never touched. Keys are typed by the user into the database or GitHub secrets, never into chat,
files or commits; report key lengths, never values.

## 0. Accounts

| what | why | check |
|---|---|---|
| Supabase project (free plan works; Micro compute recommended: the free instance freezes under load, `CLAUDE.md` §10) | database, pg_cron, pg_net, Edge Functions | `select version()` |
| Cloudflare account, **Workers Paid** ($5 a month: the page makes ~25 proxy requests a minute while open) | the app, `alpaca-proxy`, `tipranks-proxy` Workers | `wrangler whoami` in Actions |
| GitHub repo with Actions (public: free minutes) | jobs, deploy | a test `workflow_dispatch` |
| Alpaca **Algo Trader Plus** (SIP, Blue Ocean `boats`, OPRA options) | prices, tape, calendar, options, news | `/v2/stocks/AAPL/trades/latest?feed=sip` answers 200 |
| Polygon (Stocks plan with grouped daily + ticker details) | the lists' universe, share counts | `/v2/aggs/grouped/...` |
| Finnhub (free) | the earnings cross-check | `/calendar/earnings` 200 |
| SEC EDGAR (no key; a company User-Agent) | last earnings | `data.sec.gov/submissions/CIK0000320193.json` |

## 1. Repo and secrets

Clone the repo (`CLAUDE.md` §0), `npm install`, `npm run build`, `npm run preflight`. GitHub secrets: `SUPABASE_URL`, `SUPABASE_KEY`
(the **anon** key, public by design), `POLYGON_API_KEY`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`. Set `SB_URL` / `SB_KEY` in the
app source to the new project. Check: `deploy.yml` succeeds and the app opens with access code `BT`.

## 2. Core database (`sql/MANIFEST.md` steps 1-2, 10)

`app_config` + `get_app_client_keys()` / `set_app_client_key()`, key history and validation, `pipeline_status`, the `ops` schema,
`ops_push` (ntfy), `ops.dispatch_workflow` + `workflow_dispatch_log` / `_status` + `ops.workflow_dispatch_check` (cron every 30 min since 10 Dec 2026, was 10).
Then the user saves the keys in **Settings** (Alpaca pair, GitHub token with Actions read/write on this repo; Settings checks each with
its provider before saving, v742) and, through SQL they type themselves, `finnhub_api_key`, `dispatch_secret` (64 hex), `ops_ntfy_topic`.
Check: `select count(*) from app_config` shows the keys (lengths only), and
`select ops.dispatch_workflow('wholeday.yml', '{}')` reaches status 204 in `workflow_dispatch_status` within 30 minutes (the check runs at :08 and :38).

## 3. Calendar (MANIFEST 15-16)

`ops.market_calendar` filled from Alpaca `/v2/calendar` (2024-2029, early closes; the rows file shows the method). Check:
`select count(*) from ops.market_calendar` ~1,500 and 27 Nov 2026 closes at 13:00.

## 4. Universe and lists (MANIFEST 1, 5-7, 17)

`adv_tier_lists`, `adv_list_exclusions` (SOXS, SQQQ, RWM, PSQ, QID, NVD, SPDN and any Bear / Inverse / Short fund; since v773 also the bond funds AGG, BIL, BND, EMB, GOVT, HYG, IEF, LQD, MUB, SGOV, TLT, USHY, VCIT, VTEB and any fund whose name says it holds bonds), view
`segmented_lists` (security_invoker; anon read policy on every table it joins), `adv_lists_publish`, Edge Function
**`adv-lists-publish`** (`supabase/functions/adv-lists-publish`, verify_jwt off, checks the GitHub OIDC token: audience `aqa-adv-lists`,
repository, `workflow_ref` = `cycles.yml@refs/heads/main`), the cycles cron jobs. Then `market_universe_full` and a first
`pipeline.yml` mode `sector-refresh` run. Then `stock_selector_names`, `stock_selector_views`, view `stock_selection_names`.
Run `cycles.yml` mode `full` once (18 min on an empty cache). Check: `select list, count(*) from segmented_lists group by 1` gives
four nested lists **with the public key** (no inverse ETF, no bond fund; 15 / 24 / 138 / 292 on 10 Dec 2026), and `stock_selection_names`
has one row per list name plus Other / Shortlist (~292-300). `select * from ops.stock_selector_names_check` is a trigger: test it by
inserting TLT into Other in a rolled-back block (refused: "is a bond fund").

## 5. Stored sources, one at a time (each: SQL, then its Edge Function / job, then one run, then its check)

| # | apply | deploy / run | check |
|---|---|---|---|
| a | MANIFEST 8, 9, 13, 14 | Edge Function `wholeday-publish` (audience `aqa-wholeday`, workflow `wholeday.yml`); dispatch `wholeday.yml` with `sessions=260` (~35 min the first time); `select ops.wholeday_usual_refresh()` | `wholeday_recent2(22)` returns one row per name; tape check misses 0 in the run log |
| b | (none) | `pipeline.yml` mode `yahoo-ratings` | `yahoo_ratings` fetched today for every page stock |
| c | MANIFEST 3, 19 | `tipranks-pipeline.yml` (`tipranks-proxy` Worker deployed by `deploy.yml`) | `tipranks_cache` rows for every page stock (404 = no coverage, ETFs) |
| d | MANIFEST 11 | `pipeline.yml` mode `earnings-edgar` | `cached_earnings` ~255 rows |
| e | MANIFEST 12 | Edge Function `earnings-crosscheck` (rebuild `ssearn.js` with `node scripts/build-ssearn.js` first); call once with `{"dry_run":true}` | `earnings_crosscheck` rows after a real call |
| f | MANIFEST 4 | the research lab's `regime/aqa.py` publish with its token (store only the token's sha256 in `app_config.regime_writer_sha256`) | `cached_regime_meta.asof` = the last session; without the lab, skip: the columns say why they are blank |
| g | MANIFEST 18 | Edge Function `gamma-publish` (audience `aqa-gamma`); dispatch `gamma.yml` (`dry=yes` first) | `gamma_read()` ~0.6 MB, ~98% of names with figures |
| h | MANIFEST 20, 21 | Edge Function `chop-publish` (audience `aqa-chop`); dispatch `chop.yml` (`dry=yes` first; the first run fills the bar cache, ~2.5 min) | `chop_read()` one row per page name (292 on 10 Dec 2026), 0 errors; equal to the lab's own engine on a sample |
| i | MANIFEST 23, 24 | Edge Function `beta-publish` (audience `aqa-beta`, workflow `cycles.yml`; reads the body before any reply); dispatch `cycles.yml` mode `beta` (no `day`: the last two finished bot days; ~1.5 min) | `beta_read()` shows the two newest bot days with one row per page name each; every row's `fees` = 0.70 × `cycles`; `scripts/ss-audit/betarun.py` + `betacheck.py` 0 mismatches |
| j | MANIFEST 26, 27 (v771) | Edge Function `beta-publish` v2 (also `beta-live.yml`, `live: true`); `beta-live.yml` by hand with `day` = the bot day in progress; then cron `beta-live-dispatch` (`26 * * * *`, `select ops.beta_live_dispatch();`); fill the windows: `cycles.yml` mode `beta` with `day` = the 20 newest bot days | `beta_read()` `live` has a row per page name and `hist` 20 days per name; `ops.tracked_fill_beta(now(), false)` returns nothing |
| k | MANIFEST 31 (v775) | nothing new to deploy (`beta-publish` passes the rows through); dispatch `cycles.yml` mode `beta` with `day` = the 20 newest stored bot days, 10 at a time (292 names x 10 = 2,920 rows, under the writer's 3,000), one run after the other | `beta_read()` hist [4] has no 'n' in the last 20 days; `pounit.js`, `popage.js` pass |

Every writer of a protected table follows one pattern (`CLAUDE.md` §8): the job sends its GitHub OIDC token to an Edge Function that
verifies it against GitHub's JWKS (audience, repository, workflow_ref, ref) and calls a SECURITY INVOKER, additive writer with the
service role; the table's RLS allows reads only. No secret in the repo or the workflow. An Edge Function that takes a large upload
reads the body before any early reply (`CLAUDE.md` §5.4).

## 6. Freshness and catch-up (MANIFEST 16, 17, 21, 22)

`ops.freshness_rules` (a row per source: its job's UTC slot, due offset, re-run workflow / function, budget, `page` flag),
`data_freshness`, `ops.freshness_check` (cron at :04 :19 :34 :49), `ops.tracked_fill` (cron at :13 :28 :43 :58), and for the cycles
jobs `ops.cycles_failure_check` (MANIFEST 30, cron at :01 :16 :31 :46; revoke execute from anon / authenticated after creating: the
ops default privileges do not cover new functions). Check:
`select src, state, level from data_freshness() order by sort` all green after the first runs; `ops.freshness_check(now(), false)` and
`ops.tracked_fill(now(), false)` report nothing to do, and `ops.cycles_failure_check(now(), false)` returns no rows.

## 7. Schedule (pg_cron, `CLAUDE.md` §8y)

| job | UTC | does |
|---|---|---|
| `wholeday-nightly` | 01:23 Tue-Sat | dispatch `wholeday.yml` |
| `wholeday-usual-refresh` | 01:53, 04:53 | `ops.wholeday_usual_refresh()` |
| `purge_wholeday_ranges` | 03:53 | keep 270 sessions, raise if more |
| `pipeline-sector-refresh` | 02:45 Tue-Sat | share counts |
| `cycles-nightly` / `cycles-weekly` | 02:11 Tue-Sat / 13:11 Sat | reports and Beta return / lists (weekly publishes the lists) |
| `purge_beta_returns` | 03:51 | keep 60 bot days of `beta_returns`, raise if more |
| `beta-live-dispatch` (v771) | :26 hourly | `beta-live.yml`: the bot day in progress so far into `beta_live` (nothing while none is in progress) |
| `pipeline-yahoo-ratings` | 15:40 daily | Yahoo |
| `pipeline-tipranks` | 16:10 Mon-Fri | TipRanks (~140 min) |
| `pipeline-earnings-edgar` | 13:17 / 14:17 and 22:17 / 23:17 Mon-Fri, ET-guarded | SEC at 9:17 am and 6:17 pm ET |
| `earnings-crosscheck` | 16:47 Mon, Wed, Fri | Edge Function |
| `gamma-dispatch` | :12 :14 :22 :24 :42 :44 of 13-21, Mon-Fri | `ops.gamma_dispatch()` on `ops.gamma_slots` |
| `chop-dispatch` | :03 :05 :33 :35 of 14-21, Mon-Fri | `ops.chop_dispatch()` on `ops.chop_slots` |
| `freshness-check` | :04 :19 :34 :49 | `ops.freshness_check()` |
| `tracked-fill` | :13 :28 :43 :58 | `ops.tracked_fill()` |
| `workflow-dispatch-check` | every 30 min (`8,38 * * * *`, since 10 Dec 2026) | alerts on a dispatch GitHub did not accept |
| `cycles-failure-check` (10 Dec 2026, job 104) | :01 :16 :31 :46 | `ops.cycles_failure_check()`: a failed `cycles.yml` run → push, re-run with its own inputs 15 min later (twice at most), recovered / still failing pushes (MANIFEST 30) |

When adding a job, check what else fires in that minute (`:00` is the busiest) and write ET times for both UTC offsets with an
ET-hour guard (`CLAUDE.md` §5.3).

## 7b. Overnight data since Nasdaq 23/5 (Sun 6 Dec 2026)

Every job that reads the night must follow the feed rule (`CLAUDE.md` §5.9 "Nasdaq 23/5"): Blue Ocean 20:00-20:59 ET, the SIP
21:00-03:59 (every venue), never both for one minute; the SIP's 21:00 minute holds the dark venues' 8-9 pm trades in one burst of TRF
prints (left out where a minute's range matters: `cycles/pull_boats.py` rebuilds that bar, `wholeday.py` skips those prints); and
Alpaca's 00:00 ET bar arrives about a day late, so build that minute from the tape when it is missing (`pull_boats.rebuild_minute`,
`wholeday.minute_bars`; check with `scripts/ss-audit/midnight.py`). Sessions before Mon 7 Dec 2026 keep Blue Ocean 20:00-04:00.

## 8. The page

In the AQA app the page already exists. Into another React app: `node .claude/skills/stock-selection-page/scripts/extract_page.mjs
--out stock_selection.jsx` gives the block and every helper it uses (colours `C`, font `F`, the Supabase URL / key, the ET helpers,
`sbRpcRetry`); provide `React`'s `useState` / `useEffect` / `useRef` as globals or imports, the props `alpKey`, `alpSecret` (from
`get_app_client_keys`) and `onBack`, a route `#stockselection`, and the `alpaca-proxy` Worker URL (`PROXY` inside the component).
Then build, preflight, deploy (`CLAUDE.md` §3, §4).

## 9. Verify

`references/verify.md`, all three layers. Done when: doctor all present, every source green, the audit suite passes on the build and
on the live site, phone and laptop checked.

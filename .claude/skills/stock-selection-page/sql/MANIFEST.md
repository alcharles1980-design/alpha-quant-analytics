# Database setup: which SQL to apply, in order

Apply with the Supabase connector (`apply_migration` for DDL) or `psql` as the owner. The `docs/sql/` files are the change records
written when each piece shipped; each holds complete `create or replace` bodies, so applying them in this order reproduces the live
definitions. `base.sql` (this folder) holds the objects that predate the change files (dumped from the live database on 7 Dec 2026:
tables, views and functions with no change file). Revert files (`*.revert.sql`) are never part of a rebuild.

**Before applying**: read each file; several were written against data that existed then (for example the market calendar rows file
is data, the freeze file deletes old rows); skip the parts marked as one-off data operations. Never paste secrets into SQL files:
keys are set afterwards with `set_app_client_key` or an `update app_config` typed by the user.

| # | file | creates (for the page) |
|---|---|---|
| 1 | `sql/base.sql` | extensions pg_cron, pg_net; `app_config` (structure only) + `get_app_client_keys` / `set_app_client_key`, `ops_push`, `pipeline_status`, `adv_tier_lists`, `adv_list_exclusions` (+ its 7 rows), view `segmented_lists`, `market_universe_full`, `yahoo_ratings`, `tipranks_cache`, the cycles cron jobs |
| 2 | `docs/sql/2026-10-29-dispatch-and-schedule.sql` | the `ops` schema, `workflow_dispatch_log` / `_status`, `ops.dispatch_workflow`, `ops.workflow_dispatch_check`, the dispatch cron jobs (sector-refresh, yahoo-ratings, tipranks, screener ...). **Not** `2026-11-29-github-app-dispatch.sql`: staged, never applied (§10) |
| 3 | `docs/sql/2026-10-30-glance-tipranks-nocoverage.sql` | `mark_glance_tipranks_nocoverage` |
| 4 | `docs/sql/2026-11-22-cached-regime-labels.sql` | `cached_regime_labels`, `cached_regime_meta`, `regime_labels_publish` |
| 5 | `docs/sql/2026-11-25-adv-lists-publish.sql` | `adv_lists_publish`, `adv_lists_rows` |
| 6 | `docs/sql/2026-11-25-market-universe-shares-as-of.sql` | `market_universe_full.shares_as_of` |
| 7 | `docs/sql/2026-11-25-stock-selector-views.sql` | `stock_selector_views` + policy; `adv_list_exclusions_read` |
| 8 | `docs/sql/2026-11-27-wholeday-ranges.sql` | `wholeday_ranges`, `wholeday_publish`, `wholeday_recent`, the wholeday cron jobs |
| 9 | `docs/sql/2026-11-28-wholeday-path-swings.sql` | path / swing columns, `wholeday_recent2` |
| 10 | `docs/sql/2026-11-29-app-config-history.sql`, `2026-11-29-app-config-validate.sql` | key history and validation on `app_config` |
| 11 | `docs/sql/2026-11-30-earnings-dates-v748.sql` | `cached_earnings` + policies, cron `pipeline-earnings-edgar` |
| 12 | `docs/sql/2026-11-30-earnings-crosscheck-v749.sql` | `earnings_crosscheck`, cron `earnings-crosscheck` |
| 13 | `docs/sql/2026-11-30-wholeday-usual-v751.sql` | `wholeday_usual_cache`, `ops.wholeday_usual_compute` / `_refresh`, `wholeday_usual`, `pc` column |
| 14 | `docs/sql/2026-12-01-wholeday-reads-timeout.sql` | 15 s `statement_timeout` on the two whole-day reads |
| 15 | `docs/sql/2026-12-02-market-calendar-rows.sql` (data) after 16 creates the table | `ops.market_calendar` rows |
| 16 | `docs/sql/2026-12-02-data-freshness-v756.sql` | `ops.market_calendar`, `ops.freshness_rules` / `_state`, `ops.last_slot`, `ops.last_session`, `data_freshness`, `ops.freshness_check`, cron `freshness-check` |
| 17 | `docs/sql/2026-12-02-stock-selection-own-lists-v757.sql` | `stock_selector_names`, `ops.stock_selector_names_check`, view `stock_selection_names`, `ops.tracked_fill` (+ log), cron `tracked-fill`, `data_freshness` v757 |
| 18 | `docs/sql/2026-12-02-gamma-levels-v760.sql` | `gamma_levels` / `_meta` / `_runs`, `gamma_publish`, `gamma_read`, `ops.gamma_slots`, `ops.gamma_dispatch`, cron `gamma-dispatch`, `data_freshness` v760 |
| 19 | `docs/sql/2026-12-03-freeze-load-reduction.sql` (the trigger part only) | `ops.tipranks_strip_unread` |
| 20 | `docs/sql/2026-12-07-choppiness-v762.sql` | `chop_levels` / `_meta` / `_runs`, `chop_publish`, `chop_read`, `ops.chop_slots`, `ops.chop_dispatch`, cron `chop-dispatch` |
| 21 | `docs/sql/2026-12-07-choppiness-v762-freshness.sql` | `data_freshness` with the choppiness rule (the live version) |
| 22 | `docs/sql/2026-12-07-tracked-fill-list-names.sql` | `ops.tracked_fill` (the live version) |
| 23 | `docs/sql/2026-12-09-beta-return-v767.sql` | `beta_returns` / `beta_meta`, `beta_publish` (execute revoked from public/anon/authenticated), `beta_read`, cron `purge_beta_returns`; PART B: the `beta` freshness rule, `ops.tracked_fill_beta`, the `tracked-fill` cron command running both |
| 24 | `docs/sql/2026-12-09-beta-return-v767-freshness.sql` | `data_freshness` with the Beta rule (the live version; revert = row 21's file) |
| 25 | `docs/sql/2026-12-09-stock-selector-views-cols-250.sql` | `stock_selector_views_cols_check`: a saved view may hold up to 250 columns (was 120; the Standard view has 123 since v768) |
| 26 | `docs/sql/2026-12-10-beta-windows-live-v771.sql` | `beta_live` / `beta_live_meta`, `beta_live_publish`, `beta_read` (hsessions, hist, live), `ops.beta_live_day`, `ops.beta_live_dispatch`, the `beta_live` freshness rule and branch (the live `data_freshness` is the source: `pg_get_functiondef`), cron `beta-live-dispatch` (revert beside it) |
| 27 | `docs/sql/2026-12-10-tracked-fill-beta-20-days-v771.sql` | `ops.tracked_fill_beta`: a new name's 20 newest stored bot days (`cycles.yml` mode `beta` with `names`) |
| 28 | `docs/sql/2026-12-10-chop-pct-v772.sql` | v772 Chop %: no new object (chop % rides in `chop_levels.r.aqa_cpct` and `chop_meta.bars.min1`, written by the choppiness run); only the freshness rule's label "Choppiness and chop %" |
| 29 | `docs/sql/2026-12-10-bond-funds-out-v773.sql` | v773: the 14 bond funds on the lists into `adv_list_exclusions` (reason 'bond fund ...'); `ops.stock_selector_names_check` refuses bond funds (table or name rule, funds only) with their own message |
| 30 | `docs/sql/2026-12-10-cycles-failure-retry.sql` | not v773 itself (10 Dec 2026, for the cycles jobs behind the lists and Beta return): `ops.cycles_retry_log` / view `ops.cycles_retry` / `ops.cycles_retry_seen` / sequence `ops.cycles_retry_chain`, `ops.cycles_run_inputs`, `ops.cycles_failure_check` (execute revoked from public / anon / authenticated: the ops default privileges did not cover them), cron `cycles-failure-check` (job 104) |
| 31 | `docs/sql/2026-12-10-optimal-pt-v775.sql` | v775 Optimal profit taker: seven columns on `beta_returns` and `beta_live` (`opt_pt`, `opt_net`, `opt_cyc`, `opt_exp`, `opt_why`, `sw_net` numeric[26], `sw_cyc` int[26]); `public.beta_sweep_bad` (service role only: checks a row's sweep); `beta_publish` / `beta_live_publish` store and check them (a row without a sweep is still accepted); `beta_read` adds rows [22..27] and hist [4..7]. Applied as three migrations (columns, grants, functions); revert beside it |
| 32 | `docs/sql/2026-12-10-load-cuts.sql` | not a page change (10 Dec 2026, database load cuts): `ops.workflow_dispatch_check` every 30 min (was 10); cron `purge_small_logs` (job 105) keeps 180 days of `workflow_dispatch_log` / `_status`, `gamma_runs`, `chop_runs`; the rest (removed jobs, overnight / pre-market scanner lists, prior-close index) is outside the page (revert beside it) |

v768, v769 and v774 added no SQL beyond row 25; v775 is row 31 (v769's Beta fee and midnight minute are in `cycles/` and `wholeday/`).

After applying: `scripts/doctor.sql` must report every row `ok` (a weekly or brand-new cron job can show "no finished run kept"). Its
detail column carries each function's md5; `sql/live_md5.txt` holds the md5s of the live functions (recomputed 10 Dec 2026 after v773 and row 30). On the original project a different md5 means the function changed since (find its file
in `docs/sql/`, or dump the live body with `pg_get_functiondef` and add one); on a rebuilt project it means a file was skipped or
edited.

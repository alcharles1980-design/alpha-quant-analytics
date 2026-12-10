# Backend inventory: every object the page depends on

Supabase project `haeqzegdlwryvaecanrn` ("oscillation-analytics") at v769 (v769 changed no database object: the live function md5s
equal `sql/live_md5.txt`, checked 9 Dec 2026). "File" = where the definition lives (`sql/MANIFEST.md`
gives the order; `sql/base.sql` holds the objects older than the change files). `scripts/doctor.sql` checks all of it.

## Tables

| table | rows (7 Dec 2026) | RLS / access | written by | file |
|---|---|---|---|---|
| `app_config` | ~13 keys | RLS forced, owner and service role only; `get_app_client_keys()` returns the Alpaca pair and GitHub token to the app | Settings (`set_app_client_key`), the user | base, 2026-11-29 |
| `ops.app_config_history` | per change | owner only | trigger | 2026-11-29-app-config-history |
| `pipeline_status` | per run | RLS off (jobs report progress with the anon key) | every job | base |
| `adv_tier_lists` | one row per (snapshot, list, ticker) | RLS read-only | `adv_lists_publish` (service role) | base, 2026-11-25-adv-lists-publish |
| `adv_list_exclusions` | 7 | anon read policy (the view joins it) | by hand | base, 2026-11-25-stock-selector-views |
| `market_universe_full` | ~12,600 | RLS off (the jobs write with the anon key) | sector-refresh, build-universe | base, 2026-11-25-market-universe-shares-as-of |
| `stock_selector_names` | user's names | anon read / insert / delete; trigger check | the page | 2026-12-02-stock-selection-own-lists-v757 |
| `stock_selector_views` | user's views | anon read / write | the page | 2026-11-25-stock-selector-views |
| `wholeday_ranges` | ~88,000 (270 sessions × ~330) | RLS read-only | `wholeday_publish` | 2026-11-27, 2026-11-28, 2026-11-30 |
| `wholeday_usual_cache` | ~340 per refresh | read-only | `ops.wholeday_usual_refresh` | 2026-11-30-wholeday-usual-v751 |
| `cached_regime_labels`, `cached_regime_meta` | ~645 / 1 | read-only | `regime_labels_publish` (lab token) | 2026-11-22-cached-regime-labels |
| `yahoo_ratings` | ~1,770 | RLS off (the job writes with the anon key) | `yahoo_ratings.js` | base |
| `tipranks_cache` | ~400 (jsonb ~55 KB each) | RLS off; trigger `tipranks_strip_unread` | tipranks sync | base, 2026-12-03 |
| `cached_earnings` | ~255 | anon select / insert / update, no delete | `earnings_edgar.js` | 2026-11-30-earnings-dates-v748 |
| `earnings_crosscheck` | ~255 | read; service role writes | Edge Function `earnings-crosscheck` | 2026-11-30-earnings-crosscheck-v749 |
| `gamma_levels`, `gamma_meta`, `gamma_runs` | ~306 / 1 / ~15 a day | read-only | `gamma_publish` | 2026-12-02-gamma-levels-v760 |
| `chop_levels`, `chop_meta`, `chop_runs` | ~306 / 1 / ~13 a day | read-only | `chop_publish` | 2026-12-07-choppiness-v762 |
| `beta_live`, `beta_live_meta` (v771) | one per page name / 1 | read-only (anon select) | `beta_live_publish` | 2026-12-10-beta-windows-live-v771 |
| `beta_returns`, `beta_meta` | ~306 a bot day (60 kept) / 1 | read-only (anon select) | `beta_publish` (fee $0.70 a cycle since v769: every stored row restated on 9 Dec) | 2026-12-09-beta-return-v767 |
| `ops.market_calendar` | 2024-01-02 to 2029-12-24 | owner | rows file (from Alpaca `/v2/calendar`) | 2026-12-02-data-freshness-v756, -market-calendar-rows |
| `ops.freshness_rules`, `ops.freshness_state` | one per source | owner | the SQL file / `ops.freshness_check` | 2026-12-02-data-freshness-v756 (+ v757, v760, v762) |
| `ops.tracked_fill_log` | 60 days | owner | `ops.tracked_fill` | v757 |
| `workflow_dispatch_log`, `workflow_dispatch_status` | per dispatch | RLS on, no policy (nothing readable with the public key) | `ops.dispatch_workflow`, `ops.workflow_dispatch_check` | 2026-10-29-dispatch-and-schedule |

## Views

| view | what |
|---|---|
| `segmented_lists` | security_invoker: `adv_tier_lists` at the latest `snapshot_date` minus `adv_list_exclusions`, with list order and rank |
| `stock_selection_names` | security_invoker: every name the page shows (the lists' names first, then Other and Shortlist names not on them), `on_lists`, type and name from `market_universe_full` |

## Functions (public = reachable through PostgREST; ops = not exposed, not executable by anon)

| function | kind | called by |
|---|---|---|
| `get_app_client_keys()`, `set_app_client_key(k, v)` | definer, anon-executable (a known open item: `CLAUDE.md` §10) | the app |
| `adv_lists_publish(p_payload, p_dry_run)`, `adv_lists_rows()` | invoker | Edge Function `adv-lists-publish` |
| `wholeday_publish(...)` | invoker | Edge Function `wholeday-publish` |
| `wholeday_recent2(p_n)`, `wholeday_recent(p_n)` | invoker read (RLS lets anon read), `statement_timeout` 15 s on recent2 | the page |
| `wholeday_usual(p_n)` | invoker read, 15 s | the page |
| `ops.wholeday_usual_compute(n)`, `ops.wholeday_usual_refresh()` | owner | cron |
| `regime_labels_publish(p_token, p_payload)` | definer, anon-executable, token-checked | the research lab |
| `mark_glance_tipranks_nocoverage(ticker)` | definer | tipranks sync |
| `gamma_publish(...)`, `gamma_read()` | invoker writer / invoker read (15 s) | Edge Function / the page |
| `chop_publish(...)`, `chop_read()` | invoker writer / invoker read (15 s) | Edge Function / the page |
| `beta_publish(...)`, `beta_read()` | invoker writer (execute revoked from anon) / invoker read (15 s; v771 adds `hsessions`, `hist`, `live`) | Edge Function / the page |
| `beta_live_publish(meta, rows, dry)` (v771) | invoker writer (execute revoked from anon) | Edge Function `beta-publish` (live) |
| `ops.beta_live_day(t)`, `ops.beta_live_dispatch(t, act)` (v771) | owner | cron `beta-live-dispatch` (job 103, :26 hourly) |
| `ops.tracked_fill_beta(t, act)` | owner (v771: fills a new name's 20 newest stored bot days, `cycles.yml` mode `beta` with `names`) | cron `tracked-fill` (with `ops.tracked_fill`) |
| `data_freshness(p_now)` | definer read (dates, counts, times only; reads `ops`), 10 s | the page |
| `ops.freshness_check(p_now, p_act)`, `ops.last_slot(...)`, `ops.last_session(...)`, `ops.et_fmt`, `ops.d_fmt` | owner | cron |
| `ops.gamma_slots(day)`, `ops.gamma_dispatch(t, act)`, `ops.chop_slots(day)`, `ops.chop_dispatch(t, act)` | owner | cron |
| `ops.tracked_fill(t, act)`, `ops.tracked_fill_untried(...)` | owner | cron |
| `ops.stock_selector_names_check()` | trigger, definer | inserts into `stock_selector_names` |
| `ops.dispatch_workflow(workflow, inputs)`, `ops.workflow_dispatch_check()` | owner | cron |
| `public.ops_push(title, body, priority)` | definer; owner and service role only | checks, jobs (ntfy) |
| `ops.app_config_validate()`, `ops.app_config_audit()`, `ops.app_config_no_truncate()` | triggers | `app_config` |
| `ops.tipranks_strip_unread()` | trigger | `tipranks_cache` |

Grants: Postgres grants EXECUTE to PUBLIC by default. Every `ops` function and every SECURITY DEFINER writer has PUBLIC / anon /
authenticated revoked and `service_role` granted (`CLAUDE.md` §8). The publish functions are SECURITY INVOKER on RLS read-only tables:
anon may call them, RLS refuses its writes, only the service role (the Edge Functions) passes. `scripts/doctor.sql` checks each rule.

## Edge Functions (`supabase/functions/`, deploy with the Supabase connector or CLI; verify_jwt off where noted)

| function | auth | does |
|---|---|---|
| `adv-lists-publish` | GitHub OIDC (aud `aqa-adv-lists`, `cycles.yml` on main) | calls `adv_lists_publish` |
| `wholeday-publish` | GitHub OIDC (aud `aqa-wholeday`, `wholeday.yml`) | calls `wholeday_publish` |
| `gamma-publish` | GitHub OIDC (aud `aqa-gamma`, `gamma.yml`) | calls `gamma_publish`; reads the body before any reply |
| `chop-publish` | GitHub OIDC (aud `aqa-chop`, `chop.yml`) | calls `chop_publish` |
| `beta-publish` | GitHub OIDC (aud `aqa-beta`, `cycles.yml`; v2 also `beta-live.yml` for a body with `live: true`) | calls `beta_publish` (or `beta_live_publish` when live); reads the body before any reply |
| `earnings-crosscheck` | header `x-dispatch-secret` = `app_config.dispatch_secret` | Finnhub + Alpaca news → `earnings_crosscheck`; `ssearn.js` = the page's rules |

## GitHub workflows (`.github/workflows/`; none has a `schedule:`, pg_cron dispatches them)

| workflow | runs | needs |
|---|---|---|
| `cycles.yml` | `cycles/run_cycles.py` (nightly / full / lists / backfill / beta; nightly and beta publish Beta return; `beta` with `day` = `D1,D2,...` re-runs stored days, v771 `names` = `A,B` for named names; `beta_live` the bot day in progress, from `beta-live.yml`) | `id-token: write`, Polygon key, Supabase URL + anon key |
| `wholeday.yml` | `wholeday/wholeday.py` | `id-token: write` |
| `gamma.yml` | `gammalab/run.py` | `id-token: write` |
| `chop.yml` | `choplab/run.py` (+ `choplab/chopct.py` for chop %, v772; Actions cache `chop-bars-*` holds both bar caches) | `id-token: write` |
| `pipeline.yml` | `pipeline.js` modes `sector-refresh`, `yahoo-ratings`, `earnings-edgar` (and others for other pages) | Polygon key |
| `tipranks-pipeline.yml` | `pipeline.js --tipranks-sync` | Polygon key |
| `deploy.yml` | build + `wrangler deploy` of the app and the Workers on every push to main | Cloudflare secrets |

Jobs read the Alpaca key at run time from `get_app_client_keys()` with the anon key (never a secret in GitHub).

## Cloudflare Workers

| Worker | file | role |
|---|---|---|
| `alpha-quant-analytics` | `dist/` (built) | the app; `dist/_headers` caches the content-named app file for a year |
| `alpaca-proxy` | `alpaca-proxy-worker.js`, `wrangler-alpaca.toml` | browser → Alpaca (data API with `X-Alpaca-Base: data`, trading API otherwise); CORS |
| `tipranks-proxy` | `tipranks-proxy-worker.js`, `wrangler-proxy.toml` | the TipRanks sync's requests |
| `db-watchdog` | `db-watchdog-worker.js`, `wrangler-dbwatch.toml` | restarts a frozen database (`CLAUDE.md` §10a); secret `SUPABASE_ACCESS_TOKEN` |

## Outside the repo

- **The research lab** (`alcharles1980-design/quant-research-lab`): writes the regime labels; owns the gamma and choppiness code that
  `gammalab/` and `choplab/` copy (commit hashes in their READMEs). A change of definitions happens there first.
- Alpaca, Polygon, Finnhub, SEC, Yahoo (only through the app's job), TipRanks (only through the proxy and the sync job).

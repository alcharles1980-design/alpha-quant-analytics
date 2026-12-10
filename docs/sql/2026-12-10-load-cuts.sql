-- Database load cuts, 10 Dec 2026 (Albert, 17:49 ET: "Yes go ahead" to the six changes listed after the load audit).
-- Record of what was applied, in order. Revert: 2026-12-10-load-cuts.revert.sql.
-- Context: the free Nano instance (426 MB RAM) swaps all day; every freeze since Nov is the host running out of
-- memory / disk budget (CLAUDE.md section 10). These remove work that bought nothing, not features.

-- 1. Jobs removed (nothing reads what they kept or did) --------------------------------------------------------
--    2  cleanup_optimal_tp_hourly   35 3 * * *   DELETE FROM optimal_tp_hourly ... < CURRENT_DATE - 90 days   (table empty since Sep 25)
--    3  cleanup_daily_optimal_tp    36 3 * * *   DELETE FROM cached_daily_optimal_tp ... (table empty since Sep 25)
--    10 vacuum_optimal_tp_hourly    weekly (Sunday 04:00 UTC era job), vacuum of the same empty table
--    11 vacuum_daily_optimal_tp     weekly, vacuum of the same empty table
--    22 regime-classify-daily       0 2 * * *    net.http_post to Edge Function regime-classify (writes market_regime, 14 ETFs; nothing reads it)
select cron.unschedule(2);
select cron.unschedule(3);
select cron.unschedule(10);
select cron.unschedule(11);
select cron.unschedule(22);

-- 2. Checks and snapshots less often --------------------------------------------------------------------------------
select cron.alter_job(38, schedule := '7 */3 * * *');          -- data_integrity_check: hourly -> every 3 h
select cron.alter_job(49, schedule := '25 */3 * * *');         -- ladder_integrity_check: hourly -> every 3 h
select cron.alter_job(54, schedule := '2,17,32,47 * * * *');   -- db_watchdog_snap: every 5 min -> every 15 min
select cron.alter_job(69, schedule := '8,38 * * * *');         -- ops.workflow_dispatch_check: every 10 min -> every 30 min

-- 3. Retention for the small run logs (nothing deleted them before) ----------------------------------------------------
--    Kept: predictor_snapshots, iv_history (history Albert keeps).
select cron.schedule('purge_small_logs', '57 3 * * *', $job$
-- Keep 180 days of the small run logs (Albert approved, 10 Dec 2026). Not predictor_snapshots or iv_history (kept as history).
delete from public.workflow_dispatch_status s using public.workflow_dispatch_log l where s.log_id = l.id and l.at < now() - interval '180 days';
delete from public.workflow_dispatch_log where at < now() - interval '180 days';
delete from public.gamma_runs where session < current_date - 180;
delete from public.chop_runs where session < current_date - 180;
delete from public.db_size_history where checked_at < now() - interval '180 days';
$job$);   -- job 105

-- 4. Overnight scanner reads its stock list with one call (Edge Function overnight-actives v9) ---------------------
--    v8 paged market_universe_full through PostgREST (~12 pages a run, ~700 MB of buffer work a run). v9 calls this
--    first and falls back to paging if it fails. Same names in the same order (checked: 11,738 names, identical array).
create or replace function public.overnight_scan_universe()
 returns text[]
 language sql
 stable
 set search_path to 'public'
as $function$
  select coalesce(array_agg(ticker order by ticker || ''), '{}') from market_universe_full
  where type in ('CS','ADRC','ETF') and ticker is not null;
$function$;
revoke execute on function public.overnight_scan_universe() from public, anon, authenticated;
grant execute on function public.overnight_scan_universe() to service_role;
-- ("ticker || ''" makes the sort a plain sort instead of a walk of the ticker index: 834 buffers instead of 13,735.)

-- 5. Prior closes: index-only lookups ---------------------------------------------------------------------------------
--    get_prev_rth_closes(for_date) (called by the pre- and after-market scanners every run) read ~9,366 buffers; with
--    this index it reads 47 (index-only scan), same output.
create index concurrently if not exists prev_rth_closes_date_cover on public.prev_rth_closes (trade_date, ticker) include (close);
vacuum (analyze) public.prev_rth_closes;

-- 6. Pre/after-market stock list cached between calls -------------------------------------------------------------------
--    premarket_scan_universe() rebuilt the same ~2,800 names every 3 minutes (683 ms, 2,679 buffers). It now keeps the
--    last answer in ops.scan_universe_cache and recomputes only when an input changes: a new screener scan, a new
--    overnight session, rows added to / removed from overnight_actives (the latest session grows through the night), or
--    any write to market_universe_full (market caps). Cached call: 4.6 ms. Output identical to the old query (checked).
create table if not exists ops.scan_universe_cache (k text primary key, tickers text[], built_at timestamptz default now());
create or replace function public.premarket_scan_universe()
 returns text[]
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare v_key text; v text[];
begin
  v_key := coalesce((select max(scan_date)::text || '/' || count(*)::text from cached_oscillation_screener), '')
        || '|' || coalesce((select max(session_date)::text from overnight_actives), '')
        || '|' || pg_stat_get_tuples_inserted('public.overnight_actives'::regclass)::text
        || '/' || pg_stat_get_tuples_deleted('public.overnight_actives'::regclass)::text
        || '|' || pg_stat_get_tuples_inserted('public.market_universe_full'::regclass)::text
        || '/' || pg_stat_get_tuples_updated('public.market_universe_full'::regclass)::text
        || '/' || pg_stat_get_tuples_deleted('public.market_universe_full'::regclass)::text;
  select c.tickers into v from ops.scan_universe_cache c where c.k = v_key;
  if found then return v; end if;
  select array_agg(m.ticker order by m.ticker) into v
  from market_universe_full m
  where m.type in ('CS','ADRC','ETF')
    and (m.type = 'ETF' or m.market_cap >= 500000000)
    and m.ticker in (
      select ticker from cached_oscillation_screener
      union
      select ticker from overnight_actives
      where session_date = (select max(session_date) from overnight_actives)
    );
  insert into ops.scan_universe_cache (k, tickers) values (v_key, v)
    on conflict (k) do update set tickers = excluded.tickers, built_at = now();
  delete from ops.scan_universe_cache where k <> v_key;
  return v;
end $function$;
revoke execute on function public.premarket_scan_universe() from public, anon, authenticated;
grant execute on function public.premarket_scan_universe() to service_role;
-- The first version (applied 17:5x ET) keyed only on the screener and the overnight session date; replaced at 18:11 ET
-- (migration premarket_scan_universe_cache_key_v2) before any pre-market run used it.

-- 7. After-market save: measured, not changed ------------------------------------------------------------------------------
--    The audit's figure (234k buffers a call, 10x pre-market) is the average since 2 Dec. Three live calls measured on
--    10 Dec 18:00-18:06 ET: 38.5k buffers a call (pre-market 22.5k, overnight 41k), about 1.7 s. Code identical to the
--    pre-market save (md5 of live = repo file). No forward recomputes, no extra baseline rebuilds seen. So no change.
--    Tried in a rolled-back test: fillfactor 70 + dropping idx_am_actives_date_trades makes ~46% of updates HOT and cuts
--    WAL ~29%, which is small against the host's disk traffic; not applied.

-- Checks ------------------------------------------------------------------------------------------------------------------------
-- select jobid, jobname, schedule, active from cron.job order by jobid;                       -- 67 jobs, 65 active
-- select k, cardinality(tickers), built_at from ops.scan_universe_cache;                          -- one row, the current key
-- select substring(query from 'upsert_[a-z]+_actives') fn, calls, (shared_blks_hit+shared_blks_read)/calls blks
--   from pg_stat_statements where query ilike '%upsert_%_actives%' and calls > 1;

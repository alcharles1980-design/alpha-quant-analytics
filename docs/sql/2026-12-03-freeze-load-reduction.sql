-- Dec 3 2026 (Albert, 2 Dec 22:41 ET: "Yes"): why the database freezes, and what was changed. CLAUDE.md §10 and the §9 OPS entry.
--
-- Cause (measured with the db-watchdog Worker's memory counters, commit 2224dc3): the instance has 426 MB of memory and swaps all
-- day. Postgres's shared memory was 270 MB (shared_buffers 224 MB, mmap, huge pages off, so swappable); 159 MB of buffers were in
-- use while 8 MB of shared memory was resident, i.e. most of Postgres's own cache lived in swap. The host read 6-15 MB/s every hour
-- (233 major page faults a second, 1-4 MB/s swapped in) against a ~5 MB/s sustained disk limit; Postgres's own reads were 0.1% of
-- that. The burst budget drains and a busy hour on an empty budget stalls everything.
--
-- 1. shared_buffers 224 MB -> 128 MB. NOT SQL: the Management API (PUT /v1/projects/{ref}/config/database/postgres,
--    {"shared_buffers":"128MB","restart_database":true}), sent by the db-watchdog Worker from KV pgcfg_req at 03:55:34 UTC
--    (answer 200; Postgres restarted 03:55:46 UTC, a few seconds). Revert: KV pgcfg_req = {"set":{"shared_buffers":"224MB"},
--    "restart":true}, or `supabase --experimental --project-ref haeqzegdlwryvaecanrn postgres-config delete --config shared_buffers`.
--    Check: select setting from pg_settings where name = 'shared_buffers';  -- 16384 (x 8 kB)

-- 2. Migration freeze_load_reduction_dec3 (applied 03:4x UTC):
select cron.alter_job(40, active := false);                       -- alert-dispatcher: 0 schedules, 0 recipients; 288 empty runs a day
select cron.alter_job(54, schedule := '*/5 * * * *');             -- db-watchdog snapshot: every 5 min (was 3)
-- db_watchdog_snap(): cron_running now counted from pg_stat_activity (pg_cron sessions) instead of a scan of cron.job_run_details
-- (9 MB, no index on status) on every snapshot: 0.12 s a run (was 0.5-0.7 s, 17 MB of buffer reads).
select cron.alter_job(33, command := 'delete from prev_rth_closes where trade_date < current_date - interval ''7 days'';');  -- was 14
select cron.schedule('purge_signal_rth_bars', '46 3 * * *', $cmd$
delete from public.signal_rth_bars
 where trade_date < (select min(trade_date) from (select distinct trade_date from public.signal_rth_bars order by trade_date desc limit 60) x);
do $$ begin
  if (select count(distinct trade_date) from public.signal_rth_bars) > 60 then
    raise exception 'signal_rth_bars still holds more than 60 sessions';
  end if;
end $$;
$cmd$);                                                            -- job 100
create or replace function ops.tipranks_strip_unread() returns trigger language plpgsql as $f$
begin
  if new.data is not null and jsonb_typeof(new.data) = 'object' then
    new.data := new.data - array['insiders','notRankedExperts','hedgeFundData','consensusOverTime','bestConsensusOverTime',
      'portfolioHoldingData','corporateInsiderTransactions','topStocksBySector','similarStocks','relatedListings',
      'corporateInsiderActivity','bloggerArticleDistribution','bpBloggers','bloggerSentiment','insidrConfidenceSignal'];
  end if;
  return new;
end $f$;
create trigger tipranks_strip_unread before insert or update of data on public.tipranks_cache
  for each row execute function ops.tipranks_strip_unread();
-- Read by something (kept): experts, prices (Stocks at a Glance timeline), consensuses, ptConsensus (Stock Selection, cycles kit),
-- tipranksStockScore, momentum, description and the small company fields.

-- 3. Deletes (one statement, confirmed by Albert in the connector, 03:4x UTC): rows removed
--    chop_scan_debug 1,310 (last written Jun) · universe_adv_snapshots 7,329 (Oct 26-30, the ADV lists' precursor)
--    universe_members 2,903 (Oct 23-26) · signal_chains 5,672 (Jul 8-23 research) · nrs_tp_stats 16,877 · nrs_grid_stats 2,233
--    (v693 research, unread since v694) · signal_rth_bars 66,336 (before 2026-09-08; 60 sessions kept) · prev_rth_closes 56,437
--    (older than 7 days) · tipranks_cache: the 15 unread sections dropped from all 399 rows (set data = data through the trigger).
--    None of the emptied tables has a reader in the app, the jobs, the SQL functions, the views or the lab (checked).
-- 4. VACUUM (FULL, ANALYZE) on tipranks_cache, signal_rth_bars, prev_rth_closes, the six emptied tables and nrs_bars_daily.
--    Database 396 MB -> 347 MB: nrs_bars_daily 68 -> 57 MB, tipranks_cache 25 -> 16, signal_rth_bars 14.5 -> 6, prev_rth_closes
--    14.5 -> 3.6, the six research tables ~11 MB -> 0.
-- 5. Extension pg_buffercache (schema extensions; execute revoked from public/anon/authenticated), for
--    select * from extensions.pg_buffercache_summary();   -- how much of shared_buffers is in use

-- Revert of 2: select cron.alter_job(40, active := true); select cron.alter_job(54, schedule := '*/3 * * * *');
-- select cron.alter_job(33, command := 'delete from prev_rth_closes where trade_date < current_date - interval ''14 days'';');
-- select cron.unschedule('purge_signal_rth_bars'); drop trigger tipranks_strip_unread on public.tipranks_cache;

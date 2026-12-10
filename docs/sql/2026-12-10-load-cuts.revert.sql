-- Revert of 2026-12-10-load-cuts.sql. Run only the parts you want back.

-- 1. Removed jobs (all five did nothing useful; re-create only with a reason).
-- select cron.schedule('cleanup_optimal_tp_hourly', '35 3 * * *', $$DELETE FROM optimal_tp_hourly WHERE trade_date < CURRENT_DATE - INTERVAL '90 days';$$);
-- select cron.schedule('cleanup_daily_optimal_tp',  '36 3 * * *', $$DELETE FROM cached_daily_optimal_tp WHERE trade_date::date < CURRENT_DATE - INTERVAL '90 days'$$);
-- select cron.schedule('vacuum_optimal_tp_hourly',  '0 4 * * 0', 'VACUUM (ANALYZE) optimal_tp_hourly');        -- exact old text/time not kept
-- select cron.schedule('vacuum_daily_optimal_tp',   '5 4 * * 0', 'VACUUM (ANALYZE) cached_daily_optimal_tp');  -- exact old text/time not kept
-- regime-classify-daily: '0 2 * * *', select net.http_post(url := '<SB_URL>/functions/v1/regime-classify', body := '{}'::jsonb,
--   headers := '{"Content-Type":"application/json","Authorization":"Bearer <anon key>","apikey":"<anon key>"}'::jsonb,
--   timeout_milliseconds := 120000);   (anon key = SB_KEY in the app source)

-- 2. Schedules (previous values).
select cron.alter_job(38, schedule := '7 * * * *');
select cron.alter_job(49, schedule := '25 * * * *');
select cron.alter_job(54, schedule := '*/5 * * * *');
select cron.alter_job(69, schedule := '*/10 * * * *');

-- 3. Retention job.
select cron.unschedule('purge_small_logs');

-- 4. Overnight stock list: redeploy overnight-actives v8 (git: supabase/functions/overnight-actives/index.ts before
--    10 Dec 2026), then: drop function public.overnight_scan_universe();
--    (v9 falls back to paging by itself if the function is missing, so dropping it alone is safe.)

-- 5. drop index concurrently public.prev_rth_closes_date_cover;

-- 6. Previous premarket_scan_universe (no cache), with its old grants:
create or replace function public.premarket_scan_universe()
 returns text[]
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  select array_agg(m.ticker order by m.ticker)
  from market_universe_full m
  where m.type in ('CS','ADRC','ETF')
    and (m.type = 'ETF' or m.market_cap >= 500000000)
    and m.ticker in (
      select ticker from cached_oscillation_screener
      union
      select ticker from overnight_actives
      where session_date = (select max(session_date) from overnight_actives)
    );
$function$;
grant execute on function public.premarket_scan_universe() to public, anon, authenticated, service_role;
-- drop table ops.scan_universe_cache;

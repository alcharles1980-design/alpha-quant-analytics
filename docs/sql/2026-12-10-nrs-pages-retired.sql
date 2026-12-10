-- Narrow Range Screener, Band Prediction and Evening Swing Screen retired with all their data (Albert, 10 Dec 2026 17:36 ET:
-- "I dont use or need" them). Applied ~17:38-17:45 ET through the Supabase connector, in this order. Not reversible.
select cron.unschedule(j) from unnest(array['nrs-purge','nrs-refresh-dispatch']) j;
-- migration retire_narrow_range_band_prediction_evening_swing:
delete from ops.freshness_state where src = 'nrs';
delete from ops.freshness_rules where src = 'nrs';
drop function public.band_prediction(text,integer);
drop function public.evening_swing_screen(integer,numeric,numeric,numeric);
drop function public.narrow_range_view(text,numeric,numeric,numeric,numeric,numeric,numeric,numeric,boolean,numeric);
drop function public.nrs_bars_bulk(integer,integer);
drop function public.nrs_bars_bulk_h(integer,integer);
drop function public.nrs_compute(text);
drop function public.nrs_enrich_scan(date);
drop function public.nrs_fresh_tickers(text,date);
drop function public.nrs_purge();
drop function public.nrs_refresh_scan(text);
drop function public.nrs_size_report();
drop table public.narrow_range_screener;
drop table public.nrs_bars_daily;
drop table public.nrs_bars_hourly;
drop table public.nrs_hold_stats;
drop table public.nrs_tp_stats;
drop table public.nrs_grid_stats;
delete from cron.job_run_details where jobid in (52,62);

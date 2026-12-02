-- Revert v756 data freshness (docs/sql/2026-12-02-data-freshness-v756.sql). The app's data-health line then shows
-- "could not be checked"; nothing else depends on these objects.
select cron.unschedule('freshness-check');
drop function if exists ops.freshness_check(timestamptz, boolean);
drop function if exists public.data_freshness(timestamptz);
drop function if exists ops.last_session(timestamptz, time);
drop function if exists ops.last_slot(timestamptz, time, int[], text);
drop function if exists ops.et_fmt(timestamptz);
drop function if exists ops.d_fmt(date);
drop table if exists ops.freshness_state;
drop table if exists ops.freshness_rules;
drop table if exists ops.market_calendar;

-- Revert of docs/sql/2026-12-10-beta-windows-live-v771.sql (AQA v771): unschedule, drop the new objects, restore beta_read and data_freshness.
select cron.unschedule('beta-live-dispatch');
delete from ops.freshness_rules where src = 'beta_live';
-- data_freshness: apply docs/sql/2026-12-09-beta-return-v767-freshness.sql again (md5 15f87b8736b981a8f7a2e8c793d41b5e)
-- beta_read: the v767 definition in docs/sql/2026-12-09-beta-return-v767.sql (create or replace)
drop function if exists ops.beta_live_dispatch(timestamptz, boolean);
drop function if exists ops.beta_live_day(timestamptz);
drop function if exists public.beta_live_publish(jsonb, jsonb, boolean);
drop table if exists public.beta_live;
drop table if exists public.beta_live_meta;

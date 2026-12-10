-- NVDA 200/20 switch alerts retired (Albert, 10 Dec 2026 17:30 ET: "No dont need it - cancel it and delete all its data").
-- Applied 10 Dec 2026 ~17:35 ET through the Supabase connector, in this order. Not reversible (no backup kept, as asked).
select cron.unschedule(j) from unnest(array['nvda-switch-plan','nvda-switch-preview','nvda-switch-decision','nvda-switch-close']) j;
-- migration retire_nvda_switch_tables:
drop table public.nvda_switch_events;
drop table public.nvda_switch_daily;
drop table public.nvda_switch_state;
delete from public.app_config where key in ('nvda_switch_token','telegram_bot_token','telegram_chat_id');
delete from ops.app_config_history where key in ('nvda_switch_token','telegram_bot_token','telegram_chat_id');
delete from cron.job_run_details where jobid in (57,58,59,60);
-- Edge Function nvda-switch: version 4 = a stub answering 410 {"retired":"2026-12-10"}.
-- Check: all counts 0.
select (select count(*) from cron.job where command ilike '%nvda%') jobs,
       (select count(*) from pg_class where relname like 'nvda_switch%') tables,
       (select count(*) from public.app_config where key ilike '%nvda%' or key ilike '%telegram%') keys,
       (select count(*) from ops.app_config_history where key ilike '%nvda%' or key ilike '%telegram%') key_history;

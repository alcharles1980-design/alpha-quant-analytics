-- Stock Selection page: is every backend object present, readable by the right roles and scheduled?
-- Read-only. Run as the owner (Supabase connector execute_sql, or psql). Every row should say ok; anything else is what to fix.
-- md5 = the live function body; compare with sql/live_md5.txt (the bodies at the skill's writing) to spot changes made without a file.
with
want_rel(kind, name, anon_read) as (values
  ('table','public.app_config',false), ('table','public.pipeline_status',true), ('table','public.adv_tier_lists',true),
  ('table','public.adv_list_exclusions',true), ('table','public.market_universe_full',true), ('table','public.stock_selector_names',true),
  ('table','public.stock_selector_views',true), ('table','public.wholeday_ranges',true), ('table','public.wholeday_usual_cache',true),
  ('table','public.cached_regime_labels',true), ('table','public.cached_regime_meta',true), ('table','public.yahoo_ratings',true),
  ('table','public.tipranks_cache',true), ('table','public.cached_earnings',true), ('table','public.earnings_crosscheck',true),
  ('table','public.gamma_levels',true), ('table','public.gamma_meta',true), ('table','public.gamma_runs',true),
  ('table','public.chop_levels',true), ('table','public.chop_meta',true), ('table','public.chop_runs',true),
  ('table','ops.market_calendar',false), ('table','ops.freshness_rules',false), ('table','ops.freshness_state',false),
  ('table','ops.tracked_fill_log',false), ('table','ops.app_config_history',false),
  ('table','public.workflow_dispatch_log',false), ('table','public.workflow_dispatch_status',false),
  ('view','public.segmented_lists',true), ('view','public.stock_selection_names',true)),
rel as (
  select w.kind, w.name, w.anon_read, c.oid is not null as present,
         case when c.oid is null then null else has_table_privilege('anon', c.oid, 'select') end as anon_can_select,
         c.relrowsecurity as rls
  from want_rel w
  left join pg_class c on c.oid = to_regclass(w.name)),
want_fn(name, anon_exec) as (values
  ('public.get_app_client_keys',true), ('public.set_app_client_key',true), ('public.adv_lists_publish',false), ('public.adv_lists_rows',false),
  ('public.wholeday_publish',false), ('public.wholeday_recent2',true), ('public.wholeday_usual',true), ('public.regime_labels_publish',true),
  ('public.mark_glance_tipranks_nocoverage',null), ('public.gamma_publish',false), ('public.gamma_read',true), ('public.chop_publish',false),
  ('public.chop_read',true), ('public.data_freshness',true), ('ops.freshness_check',false), ('ops.last_slot',false),
  ('ops.last_session',false), ('ops.gamma_slots',false), ('ops.gamma_dispatch',false), ('ops.chop_slots',false), ('ops.chop_dispatch',false),
  ('ops.tracked_fill',false), ('ops.stock_selector_names_check',false), ('ops.dispatch_workflow',false), ('ops.workflow_dispatch_check',false),
  ('ops.wholeday_usual_compute',false), ('ops.wholeday_usual_refresh',false), ('ops.app_config_validate',false),
  ('ops.tipranks_strip_unread',false), ('public.ops_push',false)),
fn as (
  select w.name, w.anon_exec, count(p.oid) as signatures,
         bool_or(has_function_privilege('anon', p.oid, 'execute')) as anon_can_exec,
         string_agg(md5(pg_get_functiondef(p.oid)), ',') as md5
  from want_fn w
  left join pg_proc p on p.oid in (select oid from pg_proc where proname = split_part(w.name,'.',2)
                                    and pronamespace = split_part(w.name,'.',1)::regnamespace)
  group by w.name, w.anon_exec),
want_job(name) as (values ('wholeday-nightly'),('purge_wholeday_ranges'),('wholeday-usual-refresh'),('pipeline-earnings-edgar'),
  ('earnings-crosscheck'),('freshness-check'),('tracked-fill'),('gamma-dispatch'),('chop-dispatch'),('cycles-weekly'),('cycles-nightly'),
  ('pipeline-sector-refresh'),('pipeline-yahoo-ratings'),('pipeline-tipranks'),('workflow-dispatch-check')),
job as (
  select w.name, j.jobid, j.active, j.schedule,
         (select d.status from cron.job_run_details d where d.jobid = j.jobid order by d.start_time desc limit 1) as last_status
  from want_job w left join cron.job j on j.jobname = w.name)
select 'relation' as what, name, case when not present then 'MISSING'
         when anon_read and not anon_can_select then 'anon cannot read'
         when not anon_read and anon_can_select and name not like 'public.%view%' then 'anon CAN read (should not)'
         else 'ok' end as status, concat('rls=', rls) as detail
from rel
union all
select 'function', name, case when signatures = 0 then 'MISSING' when signatures > 1 then signatures || ' signatures (PGRST203 risk)'
         when anon_exec is true and not anon_can_exec then 'anon cannot execute'
         when anon_exec is false and anon_can_exec then 'anon CAN execute (should not)' else 'ok' end, md5
from fn
union all
select 'cron', name, case when jobid is null then 'MISSING' when not active then 'inactive'
         when last_status is distinct from 'succeeded' then 'last run: ' || coalesce(last_status, 'never') else 'ok' end, schedule
from job
order by 1, 3 desc, 2;

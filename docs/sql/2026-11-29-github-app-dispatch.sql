-- 2026-11-29: the scheduler starts GitHub workflows through the github-dispatch Edge Function, signed in as the user's own
-- GitHub App, instead of calling GitHub with app_config.github_pat (a personal token that stopped working on 28/29 Nov and that
-- get_app_client_keys returned to anyone holding the public anon key). CLAUDE.md §8y, §10.
--
-- Done already (29 Nov, 03:15 ET):
--   * Edge Function github-dispatch deployed (verify_jwt off: it checks x-dispatch-secret itself; sources in
--     supabase/functions/github-dispatch/, tests in scripts/test-github-dispatch.mjs).
--   * app_config.dispatch_secret made in SQL, never shown:
--       insert into app_config (key, value, updated_at)
--       select 'dispatch_secret', encode(extensions.gen_random_bytes(32), 'hex'), now()
--       where not exists (select 1 from app_config where key = 'dispatch_secret');
--   * Checked: anon reads of app_config 401; get_app_client_keys does not return it; the function answers 401 without it and,
--     called from the database with it, "GH_APP_ID or GH_APP_PRIVATE_KEY is not set" (the gate passes).
--
-- Still to do, in order, once the user has created and installed the app and saved GH_APP_PRIVATE_KEY:
--   1. set the GH_APP_ID secret on the function;
--   2. {"check": true} from the database must return 200 with permissions.actions = "write";
--   3. apply the function below; the next scheduled dispatch must reach 204 in workflow_dispatch_status.

create or replace function ops.dispatch_workflow(p_workflow text, p_inputs jsonb default '{}'::jsonb)
returns bigint language plpgsql security definer set search_path to 'public' as $function$
-- Generic GitHub workflow_dispatch from pg_cron (Oct 29 2026; v2 29 Nov 2026). Replaces GitHub's own `schedule:` triggers,
-- which ran 3-6.5 HOURS late. v2 goes through the github-dispatch Edge Function, which signs in as the user's own GitHub App
-- (no personal token to expire) and passes GitHub's answer back unchanged: 204 on acceptance. ops.workflow_dispatch_check()
-- reads that status and alerts on anything else, as before.
declare sec text := (select value from app_config where key = 'dispatch_secret'); rid bigint;
begin
  if sec is null then
    insert into integrity_log (check_name, severity, detail)
    values ('workflow dispatch', 'critical', 'dispatch_secret missing from app_config; could not dispatch ' || p_workflow);
    return null;
  end if;
  rid := net.http_post(
    url := 'https://haeqzegdlwryvaecanrn.supabase.co/functions/v1/github-dispatch',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-dispatch-secret', sec),
    body := jsonb_build_object('workflow', p_workflow, 'inputs', coalesce(p_inputs, '{}'::jsonb)),
    timeout_milliseconds := 20000);
  insert into workflow_dispatch_log (workflow, inputs, req_id) values (p_workflow, p_inputs, rid);
  return rid;
end $function$;

-- Revert (the Oct 29 definition, as read from pg_get_functiondef on 29 Nov 2026):
-- create or replace function ops.dispatch_workflow(p_workflow text, p_inputs jsonb default '{}'::jsonb)
-- returns bigint language plpgsql security definer set search_path to 'public' as $function$
-- declare pat text := (select value from app_config where key = 'github_pat'); rid bigint;
-- begin
--   if pat is null then
--     insert into integrity_log (check_name, severity, detail)
--     values ('workflow dispatch', 'critical', 'github_pat missing from app_config; could not dispatch ' || p_workflow);
--     return null;
--   end if;
--   rid := net.http_post(
--     url := 'https://api.github.com/repos/alcharles1980-design/alpha-quant-analytics/actions/workflows/'
--            || p_workflow || '/dispatches',
--     headers := jsonb_build_object('Authorization', 'Bearer ' || pat, 'Accept', 'application/vnd.github+json',
--                                   'User-Agent', 'aqa-pgcron-dispatch', 'Content-Type', 'application/json'),
--     body := jsonb_build_object('ref', 'main', 'inputs', coalesce(p_inputs, '{}'::jsonb)),
--     timeout_milliseconds := 15000);
--   insert into workflow_dispatch_log (workflow, inputs, req_id) values (p_workflow, p_inputs, rid);
--   return rid;
-- end $function$;

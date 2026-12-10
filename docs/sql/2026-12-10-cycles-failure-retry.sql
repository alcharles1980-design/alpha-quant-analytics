-- AQA (10 Dec 2026): a failed cycles run raises a phone alert and is re-run by itself (Albert, 03:05 ET: "when a cycle run fails, I want
-- you to alert, but also schedule a follow-up to run it again").
--
-- Why: the Saturday 5 Dec full run failed (a date the TipRanks read could not parse, fixed in v773) and nothing alerted: the 4 Dec lists
-- were published, no 52-week report was made and the week's nightly reports ranked on the 27 Nov lists. ops.freshness_check covers only
-- the nightly reports being late (one quiet re-run, a push only if that fails), not the weekly run, Beta runs or backfills, and not a
-- run that failed after its report was already in place.
--
-- ops.cycles_failure_check (pg_cron cycles-failure-check, minutes 1, 16, 31, 46):
--   1. every cycles.yml run (pipeline_status mode 'cycles') that ended in 'error' since this went live: an alert "AQA cycles run
--      failed (<mode> <day>)" with the reason and when it runs again; integrity_log WARN 'cycles run failed'. Its inputs are the ones
--      it was dispatched with (workflow_dispatch_log, the latest cycles.yml dispatch in the 30 minutes before it started); a nightly run
--      started without a day is pinned to the session it was ranking (the last one finished before it started, ops.market_calendar),
--      so a re-run after midnight ranks the same session. A run with no known inputs (started by hand on GitHub with a mode the status
--      message does not name, or a backfill without days) is alerted and left for a person.
--   2. the re-run: 15 minutes after the failure, never 02:00-02:45 UTC (the instance's freeze window: moved to 02:45), and never while
--      another cycles run is writing (checked again 10 minutes later). If a cycles.yml run of the same mode was dispatched after the
--      failure by anything else (ops.freshness_check, a person), that one counts as the re-run.
--   3. the outcome: a run of the same mode and day that completes after the re-run was sent: "AQA cycles run recovered" and the chain
--      closes. Failed again: one more re-run 60 minutes later ("failed again"); after 2 re-runs: "AQA cycles run still failing", urgent,
--      integrity_log FAIL, and nothing more is tried (a code bug does not fix itself). Nothing finished 4 hours after a re-run was sent
--      (the job's own limit is 180 minutes; a run left 'running' is marked stopped by ops.freshness_check after an hour, which step 1
--      then sees as a failure): urgent "has not finished".
--   ops.cycles_failure_check(now(), false) reports what it would do and changes nothing.
-- State: ops.cycles_retry_log, insert only (each change of a failure chain is a new row; the connector refuses UPDATE in a migration),
-- the view ops.cycles_retry = the newest row of each chain; ops.cycles_retry_seen = failed runs already handled. ops only, no API access.

create sequence if not exists ops.cycles_retry_chain;
create table if not exists ops.cycles_retry_log (
  id         bigserial primary key,
  chain      bigint not null,                -- one failure chain: the failure, its re-runs, the outcome
  at         timestamptz not null,
  state      text not null check (state in ('waiting', 'sent', 'recovered', 'gave_up')),
  key        text not null,                 -- the re-run's inputs as text (jsonb, keys sorted), or 'unknown:<run id>'
  mode       text,
  inputs     jsonb,                         -- what a re-run is dispatched with; null = cannot be re-run by itself
  attempts   int not null default 0,        -- re-runs sent so far
  first_run  bigint,                        -- pipeline_status id of the first failure
  last_run   bigint,                        -- pipeline_status id of the latest failure (or of the run that recovered)
  msg        text,
  next_at    timestamptz,                   -- when the next re-run is due (state waiting)
  sent_at    timestamptz,
  sent_after bigint,                        -- the highest pipeline_status id when the re-run was sent: its run comes after
  what       text
);
create index if not exists cycles_retry_log_chain on ops.cycles_retry_log (chain, id desc);
create or replace view ops.cycles_retry as
  select distinct on (chain) * from ops.cycles_retry_log order by chain, id desc;
create table if not exists ops.cycles_retry_seen (run_id bigint primary key, chain bigint, seen_at timestamptz not null default now());

create or replace function ops.cycles_run_inputs(p_run bigint)
 returns jsonb
 language sql stable
 set search_path to 'public', 'ops'
as $function$
  -- the inputs a cycles run was started with: the latest cycles.yml dispatch in the 30 minutes before it started; else the mode named at
  -- the start of its status message; a nightly run without a day pinned to the session it ranked; a backfill without days: null
  with p as (select coalesce(started_at, updated_at) t, message from pipeline_status where id = p_run),
  i as (
    select coalesce(
      (select l.inputs from workflow_dispatch_log l, p where l.workflow = 'cycles.yml' and l.at <= p.t and l.at > p.t - interval '30 minutes'
       order by l.at desc limit 1),
      (select jsonb_build_object('mode', m[1]) from p, regexp_match(p.message, '^(nightly|full|weekly52|beta)\M') m where m is not null)) j),
  d as (select max(c.d) as sday from ops.market_calendar c, p where (c.d + c.session_close_et) at time zone 'America/New_York' <= p.t)
  select case
    when i.j is null then null
    when coalesce(i.j->>'mode', 'nightly') = 'backfill' and coalesce(i.j->>'day', '') = '' then null
    when coalesce(i.j->>'mode', 'nightly') = 'nightly' and coalesce(i.j->>'day', '') = '' and d.sday is not null
      then i.j || jsonb_build_object('mode', 'nightly', 'day', d.sday::text)
    else i.j || jsonb_build_object('mode', coalesce(i.j->>'mode', 'nightly')) end
  from i, d
$function$;

create or replace function ops.cycles_failure_check(p_now timestamptz default now(), p_act boolean default true,
                                                    p_since timestamptz default '2026-12-10 08:30:00+00')
 returns table(action text, detail text)
 language plpgsql
 security definer
 set search_path to 'public', 'ops'
as $function$
declare
  MAXR constant int := 2;                                     -- re-runs before giving up
  r record; c record; o record;
  v_in jsonb; v_key text; v_next timestamptz; v_t timestamp; v_label text; v_chain bigint; v_disp record; v_busy boolean; v_lbl text;
  et constant text := 'America/New_York';
begin
  -- 1. failed runs not yet handled
  for r in select p.id, p.message, p.updated_at from pipeline_status p
           where p.mode = 'cycles' and p.status = 'error' and p.updated_at >= p_since and p.updated_at <= p_now
             and p.updated_at > p_now - interval '36 hours'
             and not exists (select 1 from ops.cycles_retry_seen s where s.run_id = p.id)
           order by p.id loop
    v_in := ops.cycles_run_inputs(r.id);
    v_key := coalesce(v_in::text, 'unknown:' || r.id);
    v_label := coalesce(v_in->>'mode', 'run') || coalesce(' ' || left(v_in->>'day', 40), '');
    select * into c from ops.cycles_retry x where x.key = v_key and x.state in ('waiting', 'sent') and x.at > p_now - interval '24 hours'
     order by x.chain desc limit 1;
    v_next := p_now + case when c.chain is null then interval '15 minutes' else interval '60 minutes' end;
    v_t := v_next at time zone 'UTC';
    if v_t::time >= time '02:00' and v_t::time < time '02:45' then v_next := (v_t::date + time '02:45') at time zone 'UTC'; end if;
    v_chain := c.chain;
    if c.chain is null and v_in is null then
      action := 'failed, cannot re-run'; detail := 'run ' || r.id || ': ' || left(r.message, 160); return next;
      if p_act then
        v_chain := nextval('ops.cycles_retry_chain');
        insert into ops.cycles_retry_log (chain, at, state, key, first_run, last_run, msg, what)
        values (v_chain, p_now, 'gave_up', v_key, r.id, r.id, left(r.message, 500), 'failed; inputs unknown');
        perform ops_push('AQA cycles run failed', left(r.message, 200) || '. It cannot be re-run by itself (its inputs are not known): start it again by hand.', 'urgent');
        insert into integrity_log (check_name, severity, detail) values ('cycles run failed', 'FAIL', 'run ' || r.id || ' (inputs unknown): ' || left(r.message, 300));
      end if;
    elsif c.chain is null then
      action := 'failed: re-run at ' || to_char(v_next at time zone et, 'HH24:MI') || ' ET'; detail := v_label || ' (run ' || r.id || '): ' || left(r.message, 140); return next;
      if p_act then
        v_chain := nextval('ops.cycles_retry_chain');
        insert into ops.cycles_retry_log (chain, at, state, key, mode, inputs, attempts, first_run, last_run, msg, next_at, what)
        values (v_chain, p_now, 'waiting', v_key, v_in->>'mode', v_in, 0, r.id, r.id, left(r.message, 500), v_next, 'failed');
        perform ops_push('AQA cycles run failed (' || v_label || ')',
                         left(r.message, 200) || '. Running it again at ' || to_char(v_next at time zone et, 'HH24:MI') || ' ET.', 'high');
        insert into integrity_log (check_name, severity, detail) values ('cycles run failed', 'WARN', v_label || ' (run ' || r.id || '): ' || left(r.message, 300));
      end if;
    elsif c.state = 'waiting' then                            -- another failure of the same run before ours was sent (e.g. started by hand)
      action := 'failed again, re-run already planned'; detail := v_label || ' (run ' || r.id || ')'; return next;
      if p_act then
        insert into ops.cycles_retry_log (chain, at, state, key, mode, inputs, attempts, first_run, last_run, msg, next_at, what)
        values (c.chain, p_now, 'waiting', c.key, c.mode, c.inputs, c.attempts, c.first_run, r.id, left(r.message, 500), c.next_at, 'failed while a re-run was planned');
      end if;
    elsif c.attempts >= MAXR then
      action := 'failed again: giving up'; detail := v_label || ' (run ' || r.id || ', ' || c.attempts || ' re-runs): ' || left(r.message, 140); return next;
      if p_act then
        insert into ops.cycles_retry_log (chain, at, state, key, mode, inputs, attempts, first_run, last_run, msg, what)
        values (c.chain, p_now, 'gave_up', c.key, c.mode, c.inputs, c.attempts, c.first_run, r.id, left(r.message, 500), 'failed again; gave up');
        perform ops_push('AQA cycles run still failing (' || v_label || ')',
                         left(r.message, 200) || '. Failed ' || (c.attempts + 1) || ' times; not re-run again: needs a look.', 'urgent');
        insert into integrity_log (check_name, severity, detail) values ('cycles run failed', 'FAIL', v_label || ' failed ' || (c.attempts + 1) || ' times; last: ' || left(r.message, 300));
      end if;
    else
      action := 'failed again: re-run at ' || to_char(v_next at time zone et, 'HH24:MI') || ' ET'; detail := v_label || ' (run ' || r.id || ')'; return next;
      if p_act then
        insert into ops.cycles_retry_log (chain, at, state, key, mode, inputs, attempts, first_run, last_run, msg, next_at, what)
        values (c.chain, p_now, 'waiting', c.key, c.mode, c.inputs, c.attempts, c.first_run, r.id, left(r.message, 500), v_next, 'failed again');
        perform ops_push('AQA cycles run failed again (' || v_label || ')',
                         left(r.message, 200) || '. One more try at ' || to_char(v_next at time zone et, 'HH24:MI') || ' ET.', 'high');
        insert into integrity_log (check_name, severity, detail) values ('cycles run failed', 'WARN', v_label || ' failed again (run ' || r.id || '): ' || left(r.message, 300));
      end if;
    end if;
    if p_act then insert into ops.cycles_retry_seen (run_id, chain, seen_at) values (r.id, v_chain, p_now) on conflict do nothing; end if;
  end loop;

  -- 2. re-runs sent: the outcome is the first run of the same mode and day after it
  for c in select * from ops.cycles_retry where state = 'sent' order by chain loop
    v_lbl := c.mode || coalesce(' ' || left(c.inputs->>'day', 40), '');
    select p.id, p.status, p.message into o from pipeline_status p
     where p.mode = 'cycles' and p.id > c.sent_after and p.updated_at <= p_now and p.status = 'complete'
       and coalesce(ops.cycles_run_inputs(p.id)->>'mode', '') = c.mode
       and (c.inputs->>'day') is not distinct from (ops.cycles_run_inputs(p.id)->>'day')
     order by p.id limit 1;
    if o.id is not null then
      action := 'recovered'; detail := v_lbl || ' (run ' || o.id || ')'; return next;
      if p_act then
        insert into ops.cycles_retry_log (chain, at, state, key, mode, inputs, attempts, first_run, last_run, msg, sent_at, sent_after, what)
        values (c.chain, p_now, 'recovered', c.key, c.mode, c.inputs, c.attempts, c.first_run, o.id, left(o.message, 500), c.sent_at, c.sent_after, 'recovered');
        perform ops_push('AQA cycles run recovered (' || v_lbl || ')', 'The re-run succeeded: ' || left(o.message, 200), 'default');
        insert into integrity_log (check_name, severity, detail) values ('cycles run failed', 'INFO', 'recovered on re-run (run ' || o.id || '): ' || left(o.message, 200));
      end if;
    elsif o.id is null and c.sent_at < p_now - interval '4 hours' then
      action := 're-run has not finished'; detail := v_lbl; return next;
      if p_act then
        insert into ops.cycles_retry_log (chain, at, state, key, mode, inputs, attempts, first_run, last_run, msg, sent_at, sent_after, what)
        values (c.chain, p_now, 'gave_up', c.key, c.mode, c.inputs, c.attempts, c.first_run, c.last_run, c.msg, c.sent_at, c.sent_after, 're-run has not finished in 4 hours');
        perform ops_push('AQA cycles re-run has not finished (' || v_lbl || ')',
                         'The re-run sent at ' || to_char(c.sent_at at time zone et, 'HH24:MI') || ' ET has not finished in 4 hours: check GitHub Actions.', 'urgent');
        insert into integrity_log (check_name, severity, detail) values ('cycles run failed', 'FAIL', 're-run of ' || c.key || ' has not finished in 4 hours');
      end if;
    end if;                                                   -- still running, or failed (step 1 handles it)
  end loop;

  -- 3. re-runs due
  v_busy := exists (select 1 from pipeline_status p where p.mode = 'cycles' and p.status = 'running' and p.updated_at > p_now - interval '15 minutes');
  for c in select * from ops.cycles_retry where state = 'waiting' and next_at <= p_now order by chain loop
    v_t := p_now at time zone 'UTC';
    -- dispatched by something else after the failure (ops.freshness_check, a person): that run is the re-run
    select l.at into v_disp from workflow_dispatch_log l, pipeline_status f
     where f.id = c.last_run and l.workflow = 'cycles.yml' and l.at > f.updated_at and l.at <= p_now
       and coalesce(l.inputs->>'mode', 'nightly') = c.mode and coalesce(l.inputs->>'day', c.inputs->>'day', '') = coalesce(c.inputs->>'day', '')
     order by l.at limit 1;
    if v_disp.at is not null then
      action := 're-run already started by something else'; detail := c.key; return next;
      if p_act then
        insert into ops.cycles_retry_log (chain, at, state, key, mode, inputs, attempts, first_run, last_run, msg, sent_at, sent_after, what)
        values (c.chain, p_now, 'sent', c.key, c.mode, c.inputs, c.attempts + 1, c.first_run, c.last_run, c.msg, v_disp.at, c.last_run,
                'a cycles.yml run dispatched at ' || v_disp.at || ' counts as the re-run');
      end if;
    elsif v_t::time >= time '02:00' and v_t::time < time '02:45' then
      action := 'waiting (02:00-02:45 UTC)'; detail := c.key; return next;
      if p_act then
        insert into ops.cycles_retry_log (chain, at, state, key, mode, inputs, attempts, first_run, last_run, msg, next_at, what)
        values (c.chain, p_now, 'waiting', c.key, c.mode, c.inputs, c.attempts, c.first_run, c.last_run, c.msg, (v_t::date + time '02:45') at time zone 'UTC', 'moved past the 02:00-02:45 UTC window');
      end if;
    elsif v_busy then
      action := 'waiting (a cycles run is writing)'; detail := c.key; return next;
      if p_act then
        insert into ops.cycles_retry_log (chain, at, state, key, mode, inputs, attempts, first_run, last_run, msg, next_at, what)
        values (c.chain, p_now, 'waiting', c.key, c.mode, c.inputs, c.attempts, c.first_run, c.last_run, c.msg, p_now + interval '10 minutes', 'another cycles run is writing');
      end if;
    else
      action := 're-run sent'; detail := c.key; return next;
      if p_act then
        perform ops.dispatch_workflow('cycles.yml', c.inputs);
        insert into ops.cycles_retry_log (chain, at, state, key, mode, inputs, attempts, first_run, last_run, msg, sent_at, sent_after, what)
        values (c.chain, p_now, 'sent', c.key, c.mode, c.inputs, c.attempts + 1, c.first_run, c.last_run, c.msg, p_now,
                (select max(id) from pipeline_status), 're-run sent');
        v_busy := true;                                       -- one re-run at a time (the workflow's concurrency group queues them anyway)
      end if;
    end if;
  end loop;
end
$function$;

-- Grants (migration cycles_failure_retry_grants, applied on its own). The Oct 30 2026 default privileges did NOT cover these: right
-- after creation both functions were executable by anon and authenticated (has_function_privilege, 10 Dec 2026), so they are revoked
-- explicitly, as every other ops function is. The tables and the view carry no grants (checked). ops is not exposed through PostgREST.
revoke all on function ops.cycles_failure_check(timestamptz, boolean, timestamptz) from public, anon, authenticated;
revoke all on function ops.cycles_run_inputs(bigint) from public, anon, authenticated;
grant execute on function ops.cycles_failure_check(timestamptz, boolean, timestamptz) to service_role;
grant execute on function ops.cycles_run_inputs(bigint) to service_role;

-- Tested 10 Dec 2026 in rolled-back blocks with made-up runs on 14-19 Dec (pipeline_status + workflow_dispatch_log rows): a nightly
-- failure pinned to its session, re-run 15 minutes later, recovered; a beta run failing three times (re-run, re-run 60 minutes later,
-- gave up, urgent); a failure at 02:10 UTC re-run at 02:45; a busy wait; a re-run started by something else counted; a backfill with
-- unknown inputs left for a person; a re-run that never finishes given up after 4 hours; a second failure of a waiting chain only
-- logged; a failure before p_since ignored. 5 GitHub dispatches and 13 pushes queued, exactly the expected ones; nothing sent.
-- Job 104, minutes 1, 16, 31, 46 (clear of the */3, */5, */10 jobs and of freshness-check 4/19/34/49 and tracked-fill 13/28/43/58).

select cron.schedule('cycles-failure-check', '1,16,31,46 * * * *', $$select count(*) from ops.cycles_failure_check()$$);

-- Revert:
--   select cron.unschedule('cycles-failure-check');
--   drop function ops.cycles_failure_check(timestamptz, boolean, timestamptz); drop function ops.cycles_run_inputs(bigint);
--   drop view ops.cycles_retry; drop table ops.cycles_retry_seen; drop table ops.cycles_retry_log; drop sequence ops.cycles_retry_chain;

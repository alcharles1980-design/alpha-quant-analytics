-- 10 Dec 2026 (AQA, v771): ops.tracked_fill_beta fills the 20 newest stored bot days for names just added, so their Beta return window
-- columns (20 / 10 / 5 / 3 bot days, Relative) are complete; it used to start cycles.yml mode=beta for every page name and the last two
-- bot days only, which would have left a new name's windows blank for up to four weeks.
-- A page name counts as missing when it has fewer rows than there are bot days among the 20 newest stored (a day with no 1-minute bars
-- for it is stored as an error row, so a name listed recently is not asked again every 20 hours). At most 140 names a run (140 x 20 =
-- 2,800 rows, under beta_publish's 3,000 a call); the rest the next time. Needs cycles.yml with the `names` input (on main 10 Dec 2026).
-- Previous definition: docs/sql/2026-12-09-beta-return-v767.sql (live md5 before this change b317b6ed78c92939388152c99205bcc4).
-- Applied 10 Dec 2026 as migration tracked_fill_beta_20_days_v771; live md5 after 091abaa0b19a18da8b3688d46e317746. Checked: nothing to
-- start now (all 306 names complete); with BBW added (rolled back) 'start' at 16:00 UTC, 'wait' at 02:20 UTC, before the 02:11 run and
-- within 30 minutes of a cycles dispatch; anon and authenticated cannot execute it.
create or replace function ops.tracked_fill_beta(p_now timestamptz default now(), p_act boolean default true)
returns table(src text, tickers text[], action text, note text)
language plpgsql
security definer
set search_path = public, ops
as $$
#variable_conflict use_column
declare
  u_hm int := (extract(hour from p_now at time zone 'UTC') * 60 + extract(minute from p_now at time zone 'UTC'))::int;
  u_dow int := extract(isodow from p_now at time zone 'UTC')::int;
  v_days date[]; v_miss text[]; v_rid bigint;
begin
  v_days := array(select distinct b.session from beta_returns b order by b.session desc limit 20);
  if cardinality(v_days) = 0 then return; end if;
  v_miss := ops.tracked_fill_untried('beta', array(select distinct t.ticker from stock_selection_names t
              where (select count(*) from beta_returns b where b.sym = t.ticker and b.session = any(v_days)) < cardinality(v_days)
              order by 1), p_now);
  if cardinality(v_miss) = 0 then return; end if;
  v_miss := v_miss[1:140];
  src := 'beta'; tickers := v_miss;
  if u_hm >= 120 and u_hm < 165 then
    action := 'wait'; note := 'nothing starts 02:00-02:45 UTC (the database freeze window)';
  elsif exists (select 1 from pipeline_status ps where ps.mode = 'cycles' and ps.status = 'running' and ps.updated_at > p_now - interval '15 minutes') then
    action := 'wait'; note := 'a cycles run is going';
  elsif exists (select 1 from workflow_dispatch_log d where d.workflow = 'cycles.yml' and d.at > p_now - interval '30 minutes') then
    action := 'wait'; note := 'a cycles run started in the last 30 minutes';
  elsif (u_dow between 2 and 6 and u_hm >= 101 and u_hm < 131) or (u_dow = 6 and u_hm >= 761 and u_hm < 791) then
    action := 'wait'; note := 'the cycles run (02:11 UTC Tue-Sat, 13:11 UTC Sat) is due within 30 minutes';
  else
    action := 'start'; note := 'cycles.yml mode=beta for these names, the ' || cardinality(v_days) || ' newest stored bot days';
    if p_act then
      v_rid := ops.dispatch_workflow('cycles.yml', jsonb_build_object('mode', 'beta',
                 'day', (select string_agg(d::text, ',' order by d) from unnest(v_days) d),
                 'names', array_to_string(v_miss, ',')));
      insert into ops.tracked_fill_log (at, src, tickers, how, req_id) values (p_now, 'beta', v_miss, 'cycles.yml beta, 20 bot days', v_rid);
    end if;
  end if;
  return next;
end $$;
revoke all on function ops.tracked_fill_beta(timestamptz, boolean) from public, anon, authenticated;
grant execute on function ops.tracked_fill_beta(timestamptz, boolean) to service_role;

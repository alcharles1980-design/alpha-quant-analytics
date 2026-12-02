-- v756 (Dec 2 2026): data freshness, one definition shared by the page and the server.
--
-- (a) public.data_freshness(p_now): for every source Stock Selection reads, plus the nightly scans, whether the newest copy is
--     current against when it is due (UTC cron slots for the jobs; ops.market_calendar for trading days, holidays and early closes,
--     so weekends, holidays and the clock change need nothing special). Anon-readable, metadata only (dates, counts, times). The page
--     shows it as its data-health line and reloads a source whose newest version (`ver`) differs from the one it loaded.
-- (b) ops.freshness_check(p_now, p_act): every 15 minutes (pg_cron job freshness-check). A late, half-finished or dead source opens an
--     incident: logged once (integrity_log 'freshness: <src>', WARN), its job re-run ONCE by itself (heavy jobs only 03:15-08:00 UTC
--     and one heavy job at a time; nothing between 02:00 and 02:45 UTC, when the database has been freezing), and a phone push only
--     when that re-run also fails (FAIL), plus one push when the source is current again. Runs that stopped writing their progress
--     for an hour are marked as stopped in pipeline_status.
-- (c) ops.market_calendar: US trading days from Alpaca /v2/calendar (2024-01-02 .. 2029-12-24), filled by
--     docs/sql/2026-12-02-market-calendar-rows.sql. data_freshness flags it ('calendar') when fewer than 60 days remain.
-- Revert: docs/sql/2026-12-02-data-freshness-v756.revert.sql

create table if not exists ops.market_calendar (
  d date primary key,
  open_et time not null,
  close_et time not null,            -- 13:00 on early-close days
  session_open_et time not null,     -- 04:00
  session_close_et time not null     -- 20:00 (17:00 on early-close days)
);
comment on table ops.market_calendar is 'v756: US equity trading days from Alpaca /v2/calendar (filled 2 Dec 2026). Read by data_freshness.';

create table if not exists ops.freshness_rules (
  src text primary key,
  sort int not null,
  label text not null,
  page boolean not null,             -- shown on Stock Selection's data-health line
  mode text,                         -- pipeline_status.mode of the job that writes it
  kind text not null check (kind in ('gh', 'sql', 'edge', 'none')),
  wf text,                           -- GitHub workflow file (kind gh)
  inputs jsonb,                      -- its workflow_dispatch inputs
  heavy boolean not null default false,
  budget_min int not null default 30, -- how long a re-run may take before it counts as failed
  schedule text not null             -- plain words, shown on the page
);
comment on table ops.freshness_rules is 'v756: the sources data_freshness judges and how ops.freshness_check re-runs each one.';

insert into ops.freshness_rules (src, sort, label, page, mode, kind, wf, inputs, heavy, budget_min, schedule) values
 ('lists',      1, 'Lists',                 true,  'cycles',              'gh',   'cycles.yml',            '{"mode":"full"}',                                false,  60, 'rebuilt Saturdays at 8:11 am ET (9:11 in summer)'),
 ('shares',     2, 'Share counts',          true,  'sector-refresh',      'gh',   'pipeline.yml',          '{"mode":"sector-refresh","tickers":"ALL"}',     true,   30, 'nightly at 9:45 pm ET (10:45 in summer), Mon-Fri sessions'),
 ('wholeday',   3, 'Whole-day ranges',      true,  'wholeday',            'gh',   'wholeday.yml',          '{}',                                             false,  30, 'nightly at 8:23 pm ET (9:23 in summer), Mon-Fri sessions'),
 ('usual',      4, 'Usual day',             true,  null,                  'sql',  null,                    null,                                             false,   5, 'after the whole-day ranges, 8:53 pm and 11:53 pm ET (an hour later in summer)'),
 ('regime',     5, 'Regime labels',         true,  null,                  'none', null,                    null,                                             false,   0, 'published by the research lab after each session, about 4:45 pm ET'),
 ('yahoo',      6, 'Yahoo analysts',        true,  'yahoo-ratings',       'gh',   'pipeline.yml',          '{"mode":"yahoo-ratings","tickers":"ALL"}',      false,  45, 'daily at 10:40 am ET (11:40 in summer)'),
 ('tipranks',   7, 'TipRanks analysts',     true,  'tipranks-sync',       'gh',   'tipranks-pipeline.yml', '{}',                                             false, 200, 'weekdays from 11:10 am ET (12:10 in summer), about 2 1/2 hours'),
 ('earnings',   8, 'SEC earnings',          true,  'earnings-edgar',      'gh',   'pipeline.yml',          '{"mode":"earnings-edgar","tickers":"ALL"}',     false,  20, 'weekdays at 9:17 am and 6:17 pm ET'),
 ('crosscheck', 9, 'Earnings cross-check',  true,  'earnings-crosscheck', 'edge', null,                    null,                                             false,  15, 'Mon, Wed and Fri at 11:47 am ET (12:47 in summer)'),
 ('screener',  10, 'Oscillation screener',  false, 'screener',            'gh',   'pipeline.yml',          '{"mode":"screener","tickers":"SP500"}',         true,   75, 'nightly at 7:30 pm ET (8:30 in summer), Mon-Fri sessions'),
 ('chop',      11, 'Chop scan',             false, 'chop-screener',       'gh',   'pipeline.yml',          '{"mode":"chop-screener","tickers":"ALL"}',      true,   75, 'nightly at 8:30 pm ET (9:30 in summer), Mon-Fri sessions'),
 ('cycles',    12, 'Cycles reports',        false, 'cycles',              'gh',   'cycles.yml',            '{"mode":"nightly"}',                             false,  30, 'nightly at 9:11 pm ET (10:11 in summer), Mon-Fri sessions'),
 ('nrs',       13, 'NRS scans',             false, null,                  'gh',   'nrs-refresh.yml',       '{}',                                             true,   30, 'weekdays at 5:40 pm ET (6:40 in summer)'),
 ('calendar',  14, 'Market calendar',       false, null,                  'none', null,                    null,                                             false,   0, 'Alpaca calendar stored to the end of 2029; flagged 60 days before it runs out')
on conflict (src) do update set sort = excluded.sort, label = excluded.label, page = excluded.page, mode = excluded.mode, kind = excluded.kind,
  wf = excluded.wf, inputs = excluded.inputs, heavy = excluded.heavy, budget_min = excluded.budget_min, schedule = excluded.schedule;

create table if not exists ops.freshness_state (
  src text primary key,
  incident text,                     -- what was expected when the incident opened (a date or a slot); null = no incident
  opened_at timestamptz,
  state text,                        -- late | partial | dead
  note text,
  rerun_at timestamptz,              -- when the automatic re-run was started
  rerun_ref text,                    -- workflow_dispatch_log id / pg_net request id
  rerun_note text,                   -- why it has not started yet, or how it went
  failed_at timestamptz,             -- when the re-run was judged failed
  pushed boolean not null default false,  -- a failure push went out (by this check, or by workflow_dispatch_check for a refused dispatch)
  last_ok_at timestamptz,
  updated_at timestamptz not null default now()
);
comment on table ops.freshness_state is 'v756: one open incident per source, kept by ops.freshness_check.';

revoke all on ops.market_calendar, ops.freshness_rules, ops.freshness_state from public, anon, authenticated;

-- 'Tue 1 Dec' / 'Tue 1 Dec 8:23 pm ET'
create or replace function ops.d_fmt(p_d date) returns text language sql immutable as $$
  select case when p_d is null then '–' else to_char(p_d, 'Dy FMDD Mon') end $$;
create or replace function ops.et_fmt(p_t timestamptz) returns text language sql stable as $$
  select case when p_t is null then '–' else to_char(p_t at time zone 'America/New_York', 'Dy FMDD Mon FMHH12:MI ') ||
    lower(to_char(p_t at time zone 'America/New_York', 'am')) || ' ET' end $$;
-- the latest time <= p_t at p_hm (local to p_tz) on a day whose ISO weekday (in p_tz) is in p_dows
create or replace function ops.last_slot(p_t timestamptz, p_hm time, p_dows int[], p_tz text default 'UTC') returns timestamptz
language sql stable as $$
  select max(ts) from (
    select ((dd::date + p_hm) at time zone p_tz) ts, extract(isodow from dd)::int dw
    from generate_series((p_t at time zone p_tz)::date - 8, (p_t at time zone p_tz)::date, interval '1 day') dd) z
  where ts <= p_t and dw = any(p_dows) $$;
-- the latest trading day whose p_finish (ET) is at or before p_t
create or replace function ops.last_session(p_t timestamptz, p_finish time default '20:00') returns date language sql stable as $$
  select max(c.d) from ops.market_calendar c where c.d <= (p_t at time zone 'America/New_York')::date + 1
    and ((c.d + p_finish) at time zone 'America/New_York') <= p_t $$;

create or replace function public.data_freshness(p_now timestamptz default now())
returns table(src text, label text, page boolean, sort int, state text, level text, as_of text, ver text, busy boolean,
              expect text, due_at timestamptz, note text, rerun text, schedule text, checked_at timestamptz)
language plpgsql stable security definer
set search_path = public, ops
set statement_timeout = '10s'
as $$
#variable_conflict use_column
declare
  ET constant text := 'America/New_York';
  OKS constant text[] := array['complete', 'completed', 'done', 'ok'];
  r record; f record;
  n_list int; n_have int; n int; n_prev int;
  slot timestamptz; slot2 timestamptz; exp_d date; lat_d date; lat_d2 date; lat_t timestamptz; lat_t2 timestamptz;
  v_state text; v_note text; v_asof text; v_ver text; v_busy boolean; v_due timestamptz; v_exp text; v_level text; v_rerun text;
begin
  select count(distinct s.ticker) into n_list from segmented_lists s;
  for r in select * from ops.freshness_rules fr order by fr.sort loop
    v_state := 'ok'; v_note := null; v_asof := null; v_ver := null; v_due := null; v_exp := null; v_rerun := null;
    v_busy := r.mode is not null and exists (select 1 from pipeline_status ps where ps.mode = r.mode and ps.status = 'running'
                                             and ps.updated_at > p_now - interval '15 minutes');

    if r.src = 'lists' then
      slot := ops.last_slot(p_now - interval '75 minutes', time '13:11', array[6], 'UTC');
      exp_d := (select max(c.d) from ops.market_calendar c where c.d < (slot at time zone ET)::date);
      lat_d := (select max(a.snapshot_date) from adv_tier_lists a);
      v_ver := lat_d::text; v_asof := ops.d_fmt(lat_d); v_exp := exp_d::text; v_due := slot + interval '75 minutes';
      if lat_d is null or lat_d < exp_d then v_state := 'late';
        v_note := 'the Saturday rebuild should have published the lists of ' || ops.d_fmt(exp_d) || ' by ' || ops.et_fmt(v_due); end if;

    elsif r.src = 'shares' then
      slot := ops.last_slot(p_now - interval '45 minutes', time '02:45', array[2,3,4,5,6], 'UTC');
      select count(*), count(*) filter (where m.updated_at >= slot - interval '2 minutes'), max(m.updated_at)
        into n_have, n, lat_t
        from (select distinct s.ticker from segmented_lists s) l join market_universe_full m on m.ticker = l.ticker;
      v_ver := floor(extract(epoch from lat_t))::bigint::text; v_asof := ops.et_fmt(lat_t); v_exp := slot::text; v_due := slot + interval '45 minutes';
      if n = 0 then v_state := 'late';
        v_note := 'the nightly refresh due by ' || ops.et_fmt(v_due) || ' has not written them';
      elsif n < 0.95 * n_have then v_state := 'partial';
        v_note := 'only ' || n || ' of ' || n_have || ' names refreshed since ' || ops.et_fmt(slot); end if;

    elsif r.src = 'wholeday' then
      slot := ops.last_slot(p_now - interval '30 minutes', time '01:23', array[2,3,4,5,6], 'UTC');
      exp_d := ops.last_session(slot, time '20:00');
      lat_d := (select max(w.session_date) from wholeday_ranges w);
      n := (select count(*) from wholeday_ranges w where w.session_date = exp_d);
      n_prev := (select count(*) from wholeday_ranges w where w.session_date = lat_d);
      v_ver := lat_d::text || '/' || n_prev; v_asof := ops.d_fmt(lat_d); v_exp := exp_d::text; v_due := slot + interval '30 minutes';
      if lat_d is null or lat_d < exp_d then v_state := 'late';
        v_note := ops.d_fmt(exp_d) || ' not stored yet (due by ' || ops.et_fmt(v_due) || ')';
      elsif n < 0.95 * n_list then v_state := 'partial';
        v_note := ops.d_fmt(exp_d) || ' stored for ' || n || ' of ' || n_list || ' names'; end if;

    elsif r.src = 'usual' then
      lat_d := (select max(w.session_date) from wholeday_ranges w);
      lat_t := (select max(w.computed_at) from wholeday_ranges w where w.session_date = lat_d);
      lat_d2 := (select max(u.last_d) from wholeday_usual_cache u where u.refreshed_at = (select max(u2.refreshed_at) from wholeday_usual_cache u2));
      v_ver := lat_d2::text; v_asof := 'to ' || ops.d_fmt(lat_d2); v_exp := lat_d::text; v_due := lat_t + interval '45 minutes';
      if (lat_d2 is null or lat_d2 < lat_d) and p_now > lat_t + interval '45 minutes' then v_state := 'late';
        v_note := 'not refreshed with ' || ops.d_fmt(lat_d) || ' (due by ' || ops.et_fmt(v_due) || ')'; end if;

    elsif r.src = 'regime' then
      exp_d := (select max(c.d) from ops.market_calendar c where c.d <= (p_now at time zone ET)::date
                  and ((c.d + time '18:00') at time zone ET) <= p_now);
      select m.asof, m.published_at into lat_d, lat_t from cached_regime_meta m where m.id = 1;
      v_ver := floor(extract(epoch from lat_t))::bigint::text; v_asof := ops.d_fmt(lat_d); v_exp := exp_d::text;
      v_due := (exp_d + time '18:00') at time zone ET;
      if lat_d is null or lat_d < exp_d then v_state := 'late';
        v_note := 'the research lab has not published ' || ops.d_fmt(exp_d) || ' (due by ' || ops.et_fmt(v_due) || ')'; end if;

    elsif r.src in ('yahoo', 'tipranks') then
      if r.src = 'yahoo' then
        slot := ops.last_slot(p_now - interval '45 minutes', time '15:40', array[1,2,3,4,5,6,7], 'UTC'); v_due := slot + interval '45 minutes';
        select count(*), count(*) filter (where y.fetched_at >= slot - interval '2 minutes'), max(y.fetched_at) into n_have, n, lat_t
          from (select distinct s.ticker from segmented_lists s where s.asset_type not in ('ETF','ETV','ETN','ETS')) l
          join yahoo_ratings y on y.ticker = replace(l.ticker, '.', '-');
      else
        slot := ops.last_slot(p_now - interval '200 minutes', time '16:10', array[1,2,3,4,5], 'UTC'); v_due := slot + interval '200 minutes';
        select count(*), count(*) filter (where t.fetched_at >= slot - interval '2 minutes'), max(t.fetched_at) into n_have, n, lat_t
          from (select distinct s.ticker from segmented_lists s where s.asset_type not in ('ETF','ETV','ETN','ETS')) l
          join tipranks_cache t on t.ticker = l.ticker;
      end if;
      v_ver := floor(extract(epoch from lat_t))::bigint::text; v_asof := ops.et_fmt(lat_t); v_exp := slot::text;
      if n = 0 then v_state := 'late';
        v_note := 'the run due by ' || ops.et_fmt(v_due) || ' has not written them';
      elsif n < (case when r.src = 'yahoo' then 0.95 else 0.9 end) * n_have then v_state := 'partial';
        v_note := 'only ' || n || ' of ' || n_have || ' stocks read since ' || ops.et_fmt(slot); end if;

    elsif r.src = 'earnings' then
      slot := greatest(ops.last_slot(p_now - interval '30 minutes', time '09:17', array[1,2,3,4,5], ET),
                       ops.last_slot(p_now - interval '30 minutes', time '18:17', array[1,2,3,4,5], ET));
      select count(*), count(*) filter (where e.checked_at >= slot - interval '2 minutes'), max(e.checked_at) into n_have, n, lat_t from cached_earnings e;
      v_ver := floor(extract(epoch from lat_t))::bigint::text; v_asof := ops.et_fmt(lat_t); v_exp := slot::text; v_due := slot + interval '30 minutes';
      if n = 0 then v_state := 'late';
        v_note := 'the SEC read due by ' || ops.et_fmt(v_due) || ' has not run';
      elsif n < 0.95 * n_have then v_state := 'partial';
        v_note := 'only ' || n || ' of ' || n_have || ' stocks read since ' || ops.et_fmt(slot); end if;

    elsif r.src = 'crosscheck' then
      slot := ops.last_slot(p_now - interval '30 minutes', time '16:47', array[1,3,5], 'UTC');
      select count(*), count(*) filter (where x.checked_at >= slot - interval '2 minutes'), max(x.checked_at) into n_have, n, lat_t from earnings_crosscheck x;
      v_ver := floor(extract(epoch from lat_t))::bigint::text; v_asof := ops.et_fmt(lat_t); v_exp := slot::text; v_due := slot + interval '30 minutes';
      if n = 0 then v_state := 'late';
        v_note := 'the cross-check due by ' || ops.et_fmt(v_due) || ' has not run';
      elsif n < 0.95 * n_have then v_state := 'partial';
        v_note := 'only ' || n || ' of ' || n_have || ' stocks checked since ' || ops.et_fmt(slot); end if;

    elsif r.src in ('screener', 'chop') then
      if r.src = 'screener' then
        slot := ops.last_slot(p_now - interval '75 minutes', time '00:30', array[2,3,4,5,6], 'UTC');
        lat_d := (select max(o.scan_date) from cached_oscillation_screener o)::date;   -- scan_date is text (YYYY-MM-DD) in both scan tables
        n := (select count(*) from cached_oscillation_screener o where o.scan_date = lat_d::text);
        n_prev := 2500;
      else
        slot := ops.last_slot(p_now - interval '75 minutes', time '01:30', array[2,3,4,5,6], 'UTC');
        lat_d := (select max(c.scan_date) from cached_chop_screener c)::date;
        n := (select count(*) from cached_chop_screener c where c.scan_date = lat_d::text);
        n_prev := coalesce(nullif((select count(*) from cached_chop_screener c
                             where c.scan_date = (select max(c2.scan_date) from cached_chop_screener c2 where c2.scan_date < lat_d::text)), 0), 2400);
      end if;
      v_due := slot + interval '75 minutes'; v_exp := slot::text; v_ver := lat_d::text || '/' || n; v_asof := ops.d_fmt(lat_d) || ', ' || n || ' rows';
      if not exists (select 1 from pipeline_status ps where ps.mode = r.mode and ps.status = any(OKS) and ps.started_at >= slot - interval '2 minutes') then
        v_state := 'late'; v_note := 'no finished run since ' || ops.et_fmt(slot) || ' (due by ' || ops.et_fmt(v_due) || ')';
      elsif n < (case when r.src = 'screener' then 0.95 else 0.9 end) * n_prev then v_state := 'partial';
        v_note := 'the scan of ' || ops.d_fmt(lat_d) || ' holds ' || n || ' rows (normally about ' || n_prev || ')'; end if;

    elsif r.src = 'cycles' then
      slot := ops.last_slot(p_now - interval '40 minutes', time '02:11', array[2,3,4,5,6], 'UTC');
      exp_d := ops.last_session(slot, time '20:00');
      lat_d := (select max(c.period_end) from cached_cycles_reports c where c.kind = 'day');
      v_ver := lat_d::text; v_asof := ops.d_fmt(lat_d); v_exp := exp_d::text; v_due := slot + interval '40 minutes';
      if lat_d is null or lat_d < exp_d then v_state := 'late';
        v_note := 'the report of ' || ops.d_fmt(exp_d) || ' is missing (due by ' || ops.et_fmt(v_due) || ')'; end if;

    elsif r.src = 'nrs' then
      slot := ops.last_slot(p_now - interval '40 minutes', time '22:40', array[1,2,3,4,5], 'UTC');
      exp_d := (select max(c.d) from ops.market_calendar c where c.d <= (slot at time zone ET)::date);
      lat_d := (select max(x.scan_date) from narrow_range_screener x where x.timeframe = 'D');
      lat_d2 := (select max(x.scan_date) from narrow_range_screener x where x.timeframe = 'H');
      v_ver := lat_d::text || '/' || lat_d2::text; v_asof := ops.d_fmt(least(lat_d, lat_d2)); v_exp := exp_d::text; v_due := slot + interval '40 minutes';
      if least(lat_d, lat_d2) is null or least(lat_d, lat_d2) < exp_d then v_state := 'late';
        v_note := 'the scans of ' || ops.d_fmt(exp_d) || ' are missing (due by ' || ops.et_fmt(v_due) || ')'; end if;

    elsif r.src = 'calendar' then
      lat_d := (select max(c.d) from ops.market_calendar c);
      v_ver := lat_d::text; v_asof := 'to ' || ops.d_fmt(lat_d) || ' ' || to_char(lat_d, 'YYYY'); v_exp := coalesce(lat_d::text, 'empty');
      if lat_d is null or lat_d < (p_now at time zone ET)::date + 60 then v_state := 'late';
        v_note := 'the stored market calendar ends ' || coalesce(lat_d::text, 'empty') || ': refill ops.market_calendar from Alpaca /v2/calendar'; end if;
    end if;

    -- a job of this source still writing: not judged until it stops (a run that stops writing for an hour is marked stopped)
    if v_state <> 'ok' and v_busy then v_state := 'running'; v_note := 'updating now (' || coalesce(v_note, '') || ')'; end if;

    select * into f from ops.freshness_state fs where fs.src = r.src;
    if v_state in ('ok') then v_level := 'green';
    elsif v_state = 'running' then v_level := case when p_now > v_due + interval '3 hours' then 'amber' else 'green' end;
    elsif f.failed_at is not null and f.incident is not distinct from v_exp then v_level := 'red';
    elsif r.kind = 'none' and p_now > v_due + interval '3 hours' then v_level := 'red';
    else v_level := 'amber'; end if;
    if v_state not in ('ok', 'running') then
      v_rerun := case when f.incident is distinct from v_exp then 'checked every 15 minutes'
                      when f.failed_at is not null then 'the automatic re-run ' || coalesce(f.rerun_note, '') || ' did not fix it'
                      when f.rerun_at is not null then 're-run started ' || ops.et_fmt(f.rerun_at)
                      else coalesce(f.rerun_note, 'checked every 15 minutes') end;
    end if;

    src := r.src; label := r.label; page := r.page; sort := r.sort; state := v_state; level := v_level; as_of := v_asof; ver := v_ver;
    busy := v_busy; expect := v_exp; due_at := v_due; note := v_note; rerun := v_rerun; schedule := r.schedule; checked_at := p_now;
    return next;
  end loop;
end $$;

revoke all on function public.data_freshness(timestamptz) from public;
grant execute on function public.data_freshness(timestamptz) to anon, authenticated, service_role;

-- The server check (every 15 minutes, pg_cron job freshness-check). p_act = false reports what it would do and changes nothing.
create or replace function ops.freshness_check(p_now timestamptz default now(), p_act boolean default true)
returns table(src text, state text, level text, action text)
language plpgsql security definer
set search_path = public, ops, net
as $$
#variable_conflict use_column
declare
  r record; f record; rl record;
  t_utc time := (p_now at time zone 'UTC')::time;
  HEAVY_MODES constant text[] := array['screener', 'chop-screener', 'sector-refresh'];
  v_action text; v_wait text; rid bigint; lid bigint; v_dead int := 0; v_why text;
begin
  -- 1. runs that stopped writing their progress an hour ago (a database freeze or a killed job leaves them 'running' for good)
  if p_act then
    with d as (update pipeline_status ps set status = 'error',
                 message = left('stopped: no progress since ' || ops.et_fmt(ps.updated_at) || ' (marked by the freshness check). ' || coalesce(ps.message, ''), 1000)
               where ps.status = 'running' and ps.updated_at < p_now - interval '60 minutes' returning ps.id)
    select count(*) into v_dead from d;
    if v_dead > 0 then
      insert into integrity_log (check_name, severity, detail)
      values ('freshness: stopped runs', 'WARN', v_dead || ' pipeline run(s) marked running with no progress for an hour were marked stopped');
    end if;
  end if;

  for r in select * from public.data_freshness(p_now) loop
    select * into rl from ops.freshness_rules fr where fr.src = r.src;
    select * into f from ops.freshness_state fs where fs.src = r.src;
    v_action := 'none';

    if r.state in ('ok', 'running') then
      if r.state = 'ok' and f.incident is not null then
        v_action := 'fixed';
        if p_act then
          if f.pushed then
            perform ops_push('AQA data current again: ' || r.label, r.label || ' is current again (' || coalesce(r.as_of, '') || ').', 'default');
          end if;
          insert into integrity_log (check_name, severity, detail) values ('freshness: ' || r.src, 'INFO', 'current again: ' || coalesce(r.as_of, ''));
          update ops.freshness_state fs set incident = null, opened_at = null, state = null, note = null, rerun_at = null, rerun_ref = null,
            rerun_note = null, failed_at = null, pushed = false, last_ok_at = p_now, updated_at = p_now where fs.src = r.src;
        end if;
      elsif r.state = 'ok' and p_act then
        insert into ops.freshness_state as fs (src, last_ok_at, updated_at) values (r.src, p_now, p_now)
        on conflict on constraint freshness_state_pkey do update set last_ok_at = p_now, updated_at = p_now where fs.incident is null;
      end if;

    else
      -- 2. late or half-finished: one incident per expected copy
      if f.incident is distinct from r.expect then
        v_action := 'opened';
        if p_act then
          insert into ops.freshness_state as fs (src, incident, opened_at, state, note, rerun_at, rerun_ref, rerun_note, failed_at, pushed, updated_at)
          values (r.src, r.expect, p_now, r.state, r.note, null, null, null, null, false, p_now)
          on conflict on constraint freshness_state_pkey do update set incident = excluded.incident, opened_at = excluded.opened_at, state = excluded.state, note = excluded.note,
            rerun_at = null, rerun_ref = null, rerun_note = null, failed_at = null, pushed = false, updated_at = p_now;
          insert into integrity_log (check_name, severity, detail) values ('freshness: ' || r.src, 'WARN', r.state || ': ' || coalesce(r.note, ''));
          select * into f from ops.freshness_state fs where fs.src = r.src;
        else
          f.rerun_at := null; f.failed_at := null; f.pushed := false; f.rerun_ref := null;
        end if;
      end if;

      -- 3. the one automatic re-run
      if f.rerun_at is null and f.failed_at is null and rl.kind <> 'none' then
        v_wait := case
          when t_utc >= time '02:00' and t_utc < time '02:45' then 'waiting: 02:00-02:45 UTC is kept free (the database has frozen then)'
          when rl.heavy and not (t_utc >= time '03:15' and t_utc < time '08:00') then 'waiting for the quiet window, 03:15-08:00 UTC'
          when rl.heavy and exists (select 1 from pipeline_status ps where ps.mode = any(HEAVY_MODES) and ps.status = 'running'
                                    and ps.updated_at > p_now - interval '15 minutes') then 'waiting: another heavy job is running'
          when rl.heavy and exists (select 1 from ops.freshness_state x join ops.freshness_rules y on y.src = x.src
                                    where y.heavy and x.src <> r.src and x.incident is not null and x.failed_at is null
                                      and x.rerun_at > p_now - make_interval(mins => y.budget_min)) then 'waiting: another heavy re-run is running'
          else null end;
        if v_wait is null then
          v_action := 'rerun';
          if p_act then
            begin
              if rl.kind = 'gh' then
                rid := ops.dispatch_workflow(rl.wf, coalesce(rl.inputs, '{}'::jsonb));
                lid := (select max(l.id) from workflow_dispatch_log l where l.req_id = rid);
                update ops.freshness_state fs set rerun_at = p_now, rerun_ref = 'dispatch ' || coalesce(lid::text, '?'),
                  rerun_note = 'started ' || ops.et_fmt(p_now), updated_at = p_now where fs.src = r.src;
              elsif rl.kind = 'sql' then
                if r.src = 'usual' then perform ops.wholeday_usual_refresh(); end if;
                update ops.freshness_state fs set rerun_at = p_now, rerun_ref = 'sql', rerun_note = 'run ' || ops.et_fmt(p_now), updated_at = p_now
                  where fs.src = r.src;
              elsif rl.kind = 'edge' then
                rid := net.http_post(url := 'https://haeqzegdlwryvaecanrn.supabase.co/functions/v1/earnings-crosscheck', body := '{}'::jsonb,
                  headers := jsonb_build_object('Content-Type', 'application/json',
                                                'x-dispatch-secret', (select a.value from public.app_config a where a.key = 'dispatch_secret')),
                  timeout_milliseconds := 140000);   -- as pg_cron job 95
                update ops.freshness_state fs set rerun_at = p_now, rerun_ref = 'request ' || rid, rerun_note = 'started ' || ops.et_fmt(p_now),
                  updated_at = p_now where fs.src = r.src;
              end if;
              insert into integrity_log (check_name, severity, detail) values ('freshness: ' || r.src, 'WARN', 're-run started: ' || coalesce(r.note, ''));
            exception when others then
              update ops.freshness_state fs set rerun_at = p_now, rerun_note = 'could not be started (' || left(sqlerrm, 120) || ')', updated_at = p_now
                where fs.src = r.src;
            end;
            select * into f from ops.freshness_state fs where fs.src = r.src;
          end if;
        else
          v_action := 'wait';
          if p_act then
            update ops.freshness_state fs set rerun_note = v_wait, updated_at = p_now where fs.src = r.src and fs.rerun_note is distinct from v_wait;
          end if;
        end if;
      end if;

      -- 4. judge the re-run: failed when GitHub refused it, when it could not start, or when its time is up and the source is still not current
      if f.failed_at is null and f.rerun_at is not null then
        v_why := null;
        if f.rerun_ref like 'dispatch %' and exists (select 1 from workflow_dispatch_status s
             where s.log_id = nullif(split_part(f.rerun_ref, ' ', 2), '?')::bigint and s.status_code <> 204) then
          v_why := 'refused';   -- ops.workflow_dispatch_check has already pushed this one
        elsif f.rerun_note like 'could not be started%' then v_why := 'not started';
        elsif p_now > f.rerun_at + make_interval(mins => rl.budget_min) then v_why := 'still late';
        end if;
        if v_why is not null then
          v_action := 'failed';
          if p_act then
            insert into integrity_log (check_name, severity, detail)
            values ('freshness: ' || r.src, 'FAIL', 'the automatic re-run did not fix it (' || v_why || '): ' || coalesce(r.note, ''));
            if v_why <> 'refused' then
              perform ops_push('AQA data late: ' || r.label,
                coalesce(r.note, r.label || ' is not current') || '. The automatic re-run (' || coalesce(f.rerun_note, '') || ') did not fix it.', 'high');
            end if;
            update ops.freshness_state fs set failed_at = p_now, pushed = true, updated_at = p_now where fs.src = r.src;
          end if;
        end if;
      end if;

      -- 5. nothing to re-run here (the research lab's regime labels): one push once it is three hours late
      if rl.kind = 'none' and r.level = 'red' and f.failed_at is null then
        v_action := 'failed';
        if p_act then
          insert into integrity_log (check_name, severity, detail) values ('freshness: ' || r.src, 'FAIL', 'still late, nothing to re-run here: ' || coalesce(r.note, ''));
          perform ops_push('AQA data late: ' || r.label, coalesce(r.note, '') || '. Nothing to re-run from here: ' || rl.schedule || '.', 'high');
          update ops.freshness_state fs set failed_at = p_now, pushed = true, updated_at = p_now where fs.src = r.src;
        end if;
      end if;
    end if;

    src := r.src; state := r.state; level := r.level; action := v_action;
    return next;
  end loop;
end $$;

revoke all on function ops.freshness_check(timestamptz, boolean) from public, anon, authenticated;
revoke all on function ops.last_slot(timestamptz, time, int[], text) from public, anon, authenticated;
revoke all on function ops.last_session(timestamptz, time) from public, anon, authenticated;
revoke all on function ops.d_fmt(date) from public, anon, authenticated;
revoke all on function ops.et_fmt(timestamptz) from public, anon, authenticated;

-- pg_cron job (migration freshness_check_cron_v756): every 15 minutes, clear of the */3, */5 and */10 jobs and of :00.
select cron.schedule('freshness-check', '4,19,34,49 * * * *', $$select count(*) from ops.freshness_check();$$);

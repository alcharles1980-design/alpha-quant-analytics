-- 10 Dec 2026 (AQA, v771): Beta return windows (20 / 10 / 5 / 3 bot days, relative) and the current bot day so far.
-- Albert, 9 Dec 2026 23:25 ET: "expand the beta returns section to have our standard time frame look back, so 20 days, 10 days, 5 days, 3 days,
-- current day, and the relative column also"; his choices: the windows are averages of the daily runs (beta_returns, one fresh run a bot day,
-- backfilled to 4 Nov 2026 by cycles.yml mode=beta), the current day updates every hour, round the clock.
--  1. beta_live: one row per name, the bot day in progress so far (cycles/beta_live.py, .github/workflows/beta-live.yml), RLS read-only;
--     beta_live_meta: the run (one row, k = 'live'; beta_meta's check allows only k = 'latest', so a table of its own);
--     writer beta_live_publish (SECURITY INVOKER: only the service role, i.e. the Edge Function beta-publish after its OIDC check; additive).
--     The service role has no usage on schema ops, so the writer checks a weekday, not ops.market_calendar (found testing, 10 Dec).
--     Applied 10 Dec 2026 as migrations beta_live_and_beta_read_windows_v771, beta_live_publish_no_ops_v771, beta_live_meta_v771;
--     live md5: beta_live_publish 6653cfe684e977689f149acf808e4c0d, beta_read 7409dd732296d7dfbc782e52cf7300a6,
--     ops.beta_live_day 35a6598e3977f40551440a5c3dfd16bd, ops.beta_live_dispatch 2b108cc44134aaf161f699b1069832fa.
--     Parts 4 and 5 (freshness rule, data_freshness branch, cron job 103 beta-live-dispatch) applied 10 Dec 2026 after beta-live.yml was on
--     main and its first run (dispatched by hand, run 48474735488) had published 306 rows: migration beta_live_freshness_v771 inserted the
--     branch into the live definition (replace() before the 'calendar' branch, so nothing else changed: data_freshness of every other
--     source identical before and after at two fixed moments); live md5 d0772995b81fd1a5f5c3ff55c80b926a. The full definition below is the
--     plan it came from (the v767 definition plus this branch, which is the one applied); the live one is the source:
--     select pg_get_functiondef('public.data_freshness(timestamptz)'::regprocedure).
--  2. beta_read: adds hsessions (the 20 newest stored bot days), hist (per page name: a status string, '-' no row, 'e' no bars, 'u' under
--     $250 in use, 'r' a return; nets; cycles; aligned to hsessions) and live ({meta: beta_live_meta, rows}). Existing keys unchanged.
--  3. ops.beta_live_day(t): the trading day whose bot day (its previous calendar day 20:00 ET -> its 20:00 ET) contains t; ops.beta_live_dispatch:
--     starts beta-live.yml for it (pg_cron beta-live-dispatch, minute 26 of every hour; nothing when no bot day is in progress).
--  4. data_freshness: the beta_live branch (from docs/sql/2026-12-09-beta-return-v767-freshness.sql, live md5 15f87b8736b981a8f7a2e8c793d41b5e
--     checked before this change) and its ops.freshness_rules row. Revert: docs/sql/2026-12-10-beta-windows-live-v771.revert.sql.

create table if not exists public.beta_live (
  sym text primary key,
  session date not null,                  -- the bot day in progress: 20:00 ET the evening before -> 20:00 ET on this date
  upto timestamptz not null,              -- the figures cover the bot day from its start to this minute
  net numeric, ret numeric, cycles int, profit numeric, fees numeric,
  exposure numeric,                       -- the average capital in use so far (so ret x exposure = profit, as in beta_returns)
  peak numeric, open_lots int, open_cost numeric, unreal numeric,
  first_px numeric, last_px numeric, low_px numeric, high_px numeric, bars int, levels int, start_t timestamp, end_t timestamp,
  note text, err text, run_made timestamptz not null,
  constraint beta_live_one check ((err is null) <> (cycles is null))
);
alter table public.beta_live enable row level security;
drop policy if exists beta_live_read on public.beta_live;
create policy beta_live_read on public.beta_live for select to anon, authenticated using (true);

create table if not exists public.beta_live_meta (
  k text primary key check (k = 'live'),
  made timestamptz not null, sessions date[] not null, version text, settings jsonb, counts jsonb, seconds numeric,
  published_at timestamptz not null default now()
);
alter table public.beta_live_meta enable row level security;
drop policy if exists beta_live_meta_read on public.beta_live_meta;
create policy beta_live_meta_read on public.beta_live_meta for select to anon, authenticated using (true);

create or replace function public.beta_live_publish(p_meta jsonb, p_rows jsonb, p_dry_run boolean default false)
returns jsonb
language plpgsql
set search_path = public
set statement_timeout to '60s'
as $$
-- AQA v771. One current-day run (cycles/beta_live.py): its meta (beta_live_meta) and one row per name. SECURITY INVOKER: only the
-- service role (the Edge Function beta-publish with live=true, after its OIDC check) can write; any other caller is refused by RLS.
-- (The service role has no access to schema ops, so the bot day is checked as a weekday, as beta_publish does; the dispatcher
-- ops.beta_live_dispatch starts a run only for a trading day from ops.market_calendar.)
declare
  v_made timestamptz; v_d date; v_upto timestamptz; v_bad text; v_n int; v_prev timestamptz;
  v_et timestamp;
begin
  if p_meta is null or jsonb_typeof(p_meta) <> 'object' then raise exception 'beta_live_publish: meta missing'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'beta_live_publish: rows missing'; end if;
  if jsonb_array_length(p_rows) > 1500 then raise exception 'beta_live_publish: more than 1,500 rows in one call'; end if;
  v_made := (p_meta->>'made')::timestamptz;
  if v_made is null or v_made > now() + interval '5 minutes' or v_made < now() - interval '3 hours' then
    raise exception 'beta_live_publish: meta.made % is not a current run', v_made; end if;
  if coalesce(jsonb_typeof(p_meta->'sessions'), '') <> 'array' or jsonb_array_length(p_meta->'sessions') <> 1 then
    raise exception 'beta_live_publish: meta.sessions must hold the one bot day in progress'; end if;
  v_d := (p_meta->'sessions'->>0)::date;
  v_upto := (p_meta->'counts'->>'upto')::timestamptz;
  if extract(isodow from v_d) > 5 then raise exception 'beta_live_publish: % is a weekend day', v_d; end if;
  v_et := v_upto at time zone 'America/New_York';
  if v_upto is null or v_upto > now() + interval '5 minutes' or v_et <= (v_d - 1) + time '20:00' or v_et > v_d + time '20:00' then
    raise exception 'beta_live_publish: counts.upto % is not inside the bot day of % or is in the future', v_upto, v_d; end if;
  select m.made into v_prev from beta_live_meta m where m.k = 'live';
  if v_prev is not null and v_prev > v_made then raise exception 'beta_live_publish: a newer run (%) is already stored', v_prev; end if;
  select string_agg(coalesce(x.sym, '?'), ', ') into v_bad
  from jsonb_to_recordset(p_rows) as x(sym text, session date, err text, net numeric, ret numeric, cycles int, profit numeric, fees numeric,
       exposure numeric, peak numeric, open_lots int, open_cost numeric, first_px numeric, last_px numeric, low_px numeric, high_px numeric, bars int)
  where x.sym is null or x.sym !~ '^[A-Z0-9][A-Z0-9.\-]{0,11}$' or x.session is distinct from v_d
     or (x.err is null) = (x.cycles is null)
     or (x.err is null and (x.cycles < 0 or coalesce(x.profit, -1) < 0 or coalesce(x.fees, -1) < 0 or coalesce(x.exposure, -1) < 0
         or coalesce(x.peak, -1) < 0 or coalesce(x.open_lots, -1) < 0 or coalesce(x.open_cost, -1) < 0 or coalesce(x.first_px, 0) <= 0
         or coalesce(x.last_px, 0) <= 0 or coalesce(x.low_px, 0) <= 0 or x.low_px > x.high_px or coalesce(x.bars, 0) < 10
         or abs(coalesce(x.fees, -1) - 0.70 * x.cycles) > 0.0001
         or (x.ret is null) <> (x.exposure < 250) or (x.net is null) <> (x.ret is null)
         or (x.ret is not null and (abs(x.ret * x.exposure - x.profit) > 0.01 or abs(x.net * x.exposure - (x.profit - x.fees)) > 0.01))));
         -- coalesce: a missing value gives null, and a null test would let the row through (CLAUDE.md 5.4, v740, v762)
  if v_bad is not null then raise exception 'beta_live_publish: bad rows: %', left(v_bad, 400); end if;
  select string_agg(y.sym, ', ') into v_bad from (
    select x.sym from jsonb_to_recordset(p_rows) as x(sym text) group by x.sym having count(*) > 1) y;
  if v_bad is not null then raise exception 'beta_live_publish: duplicate rows: %', left(v_bad, 300); end if;
  if p_dry_run then
    return jsonb_build_object('ok', true, 'dry_run', true, 'rows', jsonb_array_length(p_rows), 'session', v_d, 'upto', v_upto,
      'with_figures', (select count(*) from jsonb_to_recordset(p_rows) as x(err text) where x.err is null));
  end if;
  insert into beta_live as t (sym, session, upto, net, ret, cycles, profit, fees, exposure, peak, open_lots, open_cost, unreal,
                              first_px, last_px, low_px, high_px, bars, levels, start_t, end_t, note, err, run_made)
  select x.sym, x.session, v_upto, x.net, x.ret, x.cycles, x.profit, x.fees, x.exposure, x.peak, x.open_lots, x.open_cost, x.unreal,
         x.first_px, x.last_px, x.low_px, x.high_px, x.bars, x.levels, x.start_t, x.end_t, x.note, x.err, v_made
  from jsonb_to_recordset(p_rows) as x(sym text, session date, net numeric, ret numeric, cycles int, profit numeric, fees numeric, exposure numeric,
       peak numeric, open_lots int, open_cost numeric, unreal numeric, first_px numeric, last_px numeric, low_px numeric, high_px numeric,
       bars int, levels int, start_t timestamp, end_t timestamp, note text, err text)
  on conflict (sym) do update set
    session = excluded.session, upto = excluded.upto, net = excluded.net, ret = excluded.ret, cycles = excluded.cycles, profit = excluded.profit,
    fees = excluded.fees, exposure = excluded.exposure, peak = excluded.peak, open_lots = excluded.open_lots, open_cost = excluded.open_cost,
    unreal = excluded.unreal, first_px = excluded.first_px, last_px = excluded.last_px, low_px = excluded.low_px, high_px = excluded.high_px,
    bars = excluded.bars, levels = excluded.levels, start_t = excluded.start_t, end_t = excluded.end_t, note = excluded.note, err = excluded.err,
    run_made = excluded.run_made
  where excluded.err is null or t.cycles is null or t.session <> excluded.session;   -- a name the run could not read keeps the figures it had for the same bot day
  get diagnostics v_n = row_count;
  insert into beta_live_meta as m (k, made, sessions, version, settings, counts, seconds, published_at)
  values ('live', v_made, array[v_d], p_meta->>'version', p_meta->'settings', p_meta->'counts', (p_meta->>'seconds')::numeric, now())
  on conflict (k) do update set made = excluded.made, sessions = excluded.sessions, version = excluded.version, settings = excluded.settings,
    counts = excluded.counts, seconds = excluded.seconds, published_at = excluded.published_at;
  return jsonb_build_object('ok', true, 'rows', v_n, 'made', v_made, 'session', v_d, 'upto', v_upto);
end $$;
revoke all on function public.beta_live_publish(jsonb, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.beta_live_publish(jsonb, jsonb, boolean) to service_role;

-- The page's read, v771: the v767 keys unchanged (meta, sessions = the two newest stored bot days, rows) plus hsessions / hist (the 20
-- newest stored bot days for the window columns) and live (the bot day in progress). ~0.3 MB.
create or replace function public.beta_read()
returns jsonb
language sql stable
set search_path = public
set statement_timeout to '15s'
as $$
  with s as (select distinct b.session from beta_returns b order by b.session desc limit 2),
       h as (select distinct b.session from beta_returns b order by b.session desc limit 20),
       nm as (select distinct t.ticker from stock_selection_names t)
  select jsonb_build_object(
    'meta', (select to_jsonb(m) - 'k' from beta_meta m where k = 'latest'),
    'sessions', coalesce((select jsonb_agg(s.session order by s.session) from s), '[]'::jsonb),
    'rows', coalesce((select jsonb_agg(jsonb_build_array(b.sym, b.session, b.net, b.ret, b.cycles, b.profit, b.fees, b.exposure, b.peak,
                        b.open_lots, b.open_cost, b.unreal, b.first_px, b.last_px, b.low_px, b.high_px, b.start_t, b.end_t, b.note, b.err,
                        b.run_made, b.bars) order by b.sym, b.session)
                      from beta_returns b where b.session in (select s.session from s)
                       and b.sym in (select nm.ticker from nm)), '[]'::jsonb),
    'hsessions', coalesce((select jsonb_agg(h.session order by h.session) from h), '[]'::jsonb),
    'hist', coalesce((select jsonb_agg(jsonb_build_array(x.sym, x.st, x.nets, x.cyc) order by x.sym) from (
                        select nm.ticker as sym,
                               string_agg(case when b.sym is null then '-' when b.err is not null then 'e' when b.net is null then 'u' else 'r' end, '' order by h.session) as st,
                               jsonb_agg(round(b.net, 6) order by h.session) as nets,
                               jsonb_agg(b.cycles order by h.session) as cyc
                        from nm cross join h left join beta_returns b on b.sym = nm.ticker and b.session = h.session
                        group by nm.ticker) x), '[]'::jsonb),
    'live', jsonb_build_object(
      'meta', (select to_jsonb(m) - 'k' from beta_live_meta m where k = 'live'),
      'rows', coalesce((select jsonb_agg(jsonb_build_array(b.sym, b.session, b.net, b.ret, b.cycles, b.profit, b.fees, b.exposure, b.peak,
                          b.open_lots, b.open_cost, b.unreal, b.first_px, b.last_px, b.low_px, b.high_px, b.start_t, b.end_t, b.note, b.err,
                          b.run_made, b.bars, b.upto) order by b.sym)
                        from beta_live b where b.sym in (select nm.ticker from nm)), '[]'::jsonb)))
$$;

create or replace function ops.beta_live_day(p_t timestamptz default now())
returns date
language sql stable
set search_path = ops, public
as $$
  select c.d from ops.market_calendar c
  where (p_t at time zone 'America/New_York') >= (c.d - 1) + time '20:00'
    and (p_t at time zone 'America/New_York') <  c.d + time '20:00'
  order by c.d limit 1
$$;

create or replace function ops.beta_live_dispatch(p_now timestamptz default now(), p_act boolean default true)
returns text
language plpgsql security definer
set search_path = ops, public
as $$
declare v_d date := ops.beta_live_day(p_now); v_req bigint;
begin
  if v_d is null then return 'no bot day in progress'; end if;
  if not p_act then return 'would start beta-live.yml for the bot day of ' || v_d; end if;
  v_req := ops.dispatch_workflow('beta-live.yml', jsonb_build_object('day', v_d::text));
  return 'started beta-live.yml for the bot day of ' || v_d || ' (request ' || v_req || ')';
end $$;
revoke all on function ops.beta_live_day(timestamptz) from public, anon, authenticated;
revoke all on function ops.beta_live_dispatch(timestamptz, boolean) from public, anon, authenticated;
grant execute on function ops.beta_live_day(timestamptz) to service_role;
grant execute on function ops.beta_live_dispatch(timestamptz, boolean) to service_role;

insert into ops.freshness_rules (src, sort, label, page, mode, kind, wf, inputs, heavy, budget_min, schedule)
values ('beta_live', 18, 'Beta current day', true, null, 'gh', 'beta-live.yml', '{}'::jsonb, false, 25,
        'every hour at :26 while a bot day is in progress (8 pm ET the evening before to 8 pm ET; Sunday 8 pm to Friday 8 pm)')
on conflict (src) do nothing;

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
        from stock_selection_names l join market_universe_full m on m.ticker = l.ticker;   -- v757: every name on Stock Selection (the lists, Other, Shortlist)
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
      select max(u.last_d), count(*) into lat_d2, n from wholeday_usual_cache u where u.refreshed_at = (select max(u2.refreshed_at) from wholeday_usual_cache u2);
      v_ver := lat_d2::text || '/' || n; v_asof := 'to ' || ops.d_fmt(lat_d2); v_exp := lat_d::text; v_due := lat_t + interval '45 minutes';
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
          from stock_selection_names l join yahoo_ratings y on y.ticker = replace(l.ticker, '.', '-')
         where coalesce(l.asset_type, '') not in ('ETF','ETV','ETN','ETS');   -- v757: every stock on Stock Selection
      else
        slot := ops.last_slot(p_now - interval '200 minutes', time '16:10', array[1,2,3,4,5], 'UTC'); v_due := slot + interval '200 minutes';
        select count(*), count(*) filter (where t.fetched_at >= slot - interval '2 minutes'), max(t.fetched_at) into n_have, n, lat_t
          from stock_selection_names l join tipranks_cache t on t.ticker = l.ticker
         where coalesce(l.asset_type, '') not in ('ETF','ETV','ETN','ETS');   -- v757: every stock on Stock Selection
      end if;
      v_ver := floor(extract(epoch from lat_t))::bigint::text; v_asof := ops.et_fmt(lat_t); v_exp := slot::text;
      if n = 0 then v_state := 'late';
        v_note := 'the run due by ' || ops.et_fmt(v_due) || ' has not written them';
      elsif n < (case when r.src = 'yahoo' then 0.95 else 0.9 end) * n_have then v_state := 'partial';
        v_note := 'only ' || n || ' of ' || n_have || ' stocks read since ' || ops.et_fmt(slot); end if;

    elsif r.src = 'earnings' then
      slot := greatest(ops.last_slot(p_now - interval '30 minutes', time '09:17', array[1,2,3,4,5], ET),
                       ops.last_slot(p_now - interval '30 minutes', time '18:17', array[1,2,3,4,5], ET));
      select count(*), count(*) filter (where e.checked_at >= slot - interval '2 minutes'), max(e.checked_at) into n_have, n, lat_t from cached_earnings e
       where exists (select 1 from stock_selection_names l where replace(l.ticker, '.', '-') = replace(e.ticker, '.', '-'));   -- v757: names on the page only (a name removed or gone from the lists keeps a row nothing refreshes)
      v_ver := floor(extract(epoch from lat_t))::bigint::text; v_asof := ops.et_fmt(lat_t); v_exp := slot::text; v_due := slot + interval '30 minutes';
      if n = 0 then v_state := 'late';
        v_note := 'the SEC read due by ' || ops.et_fmt(v_due) || ' has not run';
      elsif n < 0.95 * n_have then v_state := 'partial';
        v_note := 'only ' || n || ' of ' || n_have || ' stocks read since ' || ops.et_fmt(slot); end if;

    elsif r.src = 'crosscheck' then
      slot := ops.last_slot(p_now - interval '30 minutes', time '16:47', array[1,3,5], 'UTC');
      select count(*), count(*) filter (where x.checked_at >= slot - interval '2 minutes'), max(x.checked_at) into n_have, n, lat_t from earnings_crosscheck x
       where exists (select 1 from stock_selection_names l where l.ticker = x.ticker);   -- v757: names on the page only (as for SEC)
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

    elsif r.src = 'gamma' then   -- v760: options gamma; each run is due 25 minutes after its slot (ops.gamma_slots), keyed by the ET day
      slot := (select max(x) from generate_series((p_now at time zone ET)::date - 7, (p_now at time zone ET)::date, interval '1 day') dd,
                 ops.gamma_slots(dd::date) x where x + interval '25 minutes' <= p_now);
      select m.made, m.published_at, (m.counts->>'with_figures')::int, (m.counts->>'names')::int into lat_t, lat_t2, n, n_have
        from gamma_meta m where m.k = 'latest';
      v_ver := floor(extract(epoch from lat_t2))::bigint::text; v_asof := ops.et_fmt(lat_t);
      v_exp := ((slot at time zone ET)::date)::text; v_due := slot + interval '25 minutes';
      if slot is not null and (lat_t is null or lat_t < slot - interval '1 minute') then v_state := 'late';
        v_note := 'the run due by ' || ops.et_fmt(v_due) || ' has not published' || coalesce(' (last ' || ops.et_fmt(lat_t) || ')', '');
      elsif n_have > 0 and n < 0.9 * n_have then v_state := 'partial';
        v_note := 'only ' || n || ' of ' || n_have || ' names have figures (the run of ' || ops.et_fmt(lat_t) || ')'; end if;

    elsif r.src = 'choppiness' then   -- v762: choppiness; each run is due 25 minutes after its slot (ops.chop_slots), keyed by the ET day
      slot := (select max(x) from generate_series((p_now at time zone ET)::date - 7, (p_now at time zone ET)::date, interval '1 day') dd,
                 ops.chop_slots(dd::date) x where x + interval '25 minutes' <= p_now);
      select m.made, m.published_at, (m.counts->>'with_figures')::int, (m.counts->>'names')::int into lat_t, lat_t2, n, n_have
        from chop_meta m where m.k = 'latest';
      v_ver := floor(extract(epoch from lat_t2))::bigint::text; v_asof := ops.et_fmt(lat_t);
      v_exp := ((slot at time zone ET)::date)::text; v_due := slot + interval '25 minutes';
      if slot is not null and (lat_t is null or lat_t < slot - interval '1 minute') then v_state := 'late';
        v_note := 'the run due by ' || ops.et_fmt(v_due) || ' has not published' || coalesce(' (last ' || ops.et_fmt(lat_t) || ')', '');
      elsif n_have > 0 and n < 0.9 * n_have then v_state := 'partial';
        v_note := 'only ' || n || ' of ' || n_have || ' names have figures (the run of ' || ops.et_fmt(lat_t) || ')'; end if;

    elsif r.src = 'beta' then   -- v767: Beta return, with the cycles nightly run (02:11 UTC Tue-Sat); the bot day ends at 20:00 ET
      slot := ops.last_slot(p_now - interval '40 minutes', time '02:11', array[2,3,4,5,6], 'UTC');
      exp_d := ops.last_session(slot, time '20:00');
      lat_d := (select max(b.session) from beta_returns b);
      n := (select count(*) from beta_returns b where b.session = exp_d and b.sym in (select x.ticker from stock_selection_names x));
      n_have := (select count(distinct x.ticker) from stock_selection_names x);
      lat_t := (select m.published_at from beta_meta m where m.k = 'latest');
      v_ver := floor(extract(epoch from lat_t))::bigint::text; v_asof := ops.d_fmt(lat_d); v_exp := exp_d::text; v_due := slot + interval '40 minutes';
      if lat_d is null or lat_d < exp_d then v_state := 'late';
        v_note := 'the bot day of ' || ops.d_fmt(exp_d) || ' is not stored yet (due by ' || ops.et_fmt(v_due) || ')';
      elsif n < 0.9 * n_have then v_state := 'partial';
        v_note := ops.d_fmt(exp_d) || ' stored for ' || n || ' of ' || n_have || ' names'; end if;

    elsif r.src = 'beta_live' then   -- v771: Beta current day; beta-live.yml at :26 of every hour while a bot day is in progress
      -- (ops.beta_live_dispatch); each run due 30 minutes after its slot and keyed by the slot (a missed hour opens its own incident);
      -- late only while that bot day is still in progress (after 8 pm ET the nightly run stores the finished day)
      slot := (select max(h0 + interval '26 minutes') from generate_series(date_trunc('hour', p_now) - interval '96 hours', date_trunc('hour', p_now), interval '1 hour') h0
                where h0 + interval '56 minutes' <= p_now and ops.beta_live_day(h0 + interval '26 minutes') is not null);
      select m.made, m.published_at into lat_t, lat_t2 from beta_live_meta m where m.k = 'live';
      v_ver := floor(extract(epoch from lat_t2))::bigint::text; v_asof := ops.et_fmt(lat_t);
      v_exp := to_char(slot at time zone ET, 'YYYY-MM-DD HH24:MI'); v_due := slot + interval '30 minutes';
      if slot is not null and ops.beta_live_day(slot) is not distinct from ops.beta_live_day(p_now) and (lat_t is null or lat_t < slot - interval '1 minute') then
        v_state := 'late';
        v_note := 'the hourly run due by ' || ops.et_fmt(v_due) || ' has not published' || coalesce(' (last ' || ops.et_fmt(lat_t) || ')', ''); end if;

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

select cron.schedule('beta-live-dispatch', '26 * * * *', $c$select ops.beta_live_dispatch();$c$);

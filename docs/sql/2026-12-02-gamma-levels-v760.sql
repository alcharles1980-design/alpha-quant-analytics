-- 2 Dec 2026 (AQA, v760): options gamma levels and implied moves of the two nearest expiries for every name Stock Selection shows,
-- for its "GEX & gamma" and "Options implied volatility" groups. Albert, 2 Dec 2026 20:56 ET: "a new column called gex and gamma ...
-- the relevant respective gex levels for the nearest two expiries" and "a separate section called options implied volatility with the
-- relevant levels for the nearest 2 expiries"; then: every name on the page, before the open + every 30 minutes + once after the close,
-- an AQA job with a copy of the lab's code.
--
-- The figures are the research lab's (quant-research-lab gamma/engine.py, gamma/levels.py, schema v2; D-275, D-276, D-278), copied
-- verbatim into gammalab/ and run by .github/workflows/gamma.yml; one row per name = the lab's gamma.levels.summary_row, kept as jsonb
-- (r) so its keys stay those of gamma/schema.json. The schema itself is stored with each run (gamma_meta.schema), so the page shows
-- the lab's own labels and explanations.
--
-- Written only through the Edge Function gamma-publish (checks the job's GitHub OIDC token, audience aqa-gamma), which calls
-- gamma_publish with the service-role key. SECURITY INVOKER on RLS tables with read-only policies: any other key gets "violates
-- row-level security" (the v725 / v736 pattern, CLAUDE.md 8). Additive: nothing is deleted. A name the run could not read keeps its
-- last figures when they are for the same session (marked with err), so one failed request does not blank a name for 30 minutes.
-- The lab's own draft tables (cached_gamma_levels, cached_gamma_meta, branch wip/gamma-levels) were never applied and are not used.

create table public.gamma_levels (
  sym text primary key,
  as_of timestamptz not null,             -- when r was computed (the run's start; the run reads every name within a few minutes)
  for_session date not null,              -- the session r is for: today during a session, the next one after the close
  r jsonb,                                -- the lab's summary_row (gamma/schema.json fields); null only when no figures exist yet
  err text,                               -- the latest run's error for this name (null when it read it), r then being the earlier figures
  err_at timestamptz,
  run_made timestamptz not null,          -- the run that last wrote this row
  constraint gamma_levels_some check (r is not null or err is not null),
  constraint gamma_levels_r_obj check (r is null or (jsonb_typeof(r) = 'object' and r->>'sym' = sym))
);
alter table public.gamma_levels enable row level security;
create policy gamma_levels_read on public.gamma_levels for select to anon, authenticated using (true);

create table public.gamma_meta (
  k text primary key default 'latest' check (k = 'latest'),
  made timestamptz not null,              -- the run's moment (ET wall clock in the payload)
  session date not null,
  quotes text,
  oi_date date,
  version text,
  counts jsonb,
  errors jsonb,
  schema jsonb,
  seconds numeric,
  published_at timestamptz not null default now()
);
alter table public.gamma_meta enable row level security;
create policy gamma_meta_read on public.gamma_meta for select to anon, authenticated using (true);

create table public.gamma_runs (
  id bigint generated always as identity primary key,
  made timestamptz not null,
  session date not null,
  quotes text,
  names int,
  with_figures int,
  errors int,
  seconds numeric,
  published_at timestamptz not null default now()
);
alter table public.gamma_runs enable row level security;
create policy gamma_runs_read on public.gamma_runs for select to anon, authenticated using (true);

create function public.gamma_publish(p_meta jsonb, p_rows jsonb, p_dry_run boolean default false)
returns jsonb
language plpgsql
set search_path = public
set statement_timeout to '60s'
as $$
-- AQA v760. One run of the gamma workflow: its meta and one row per name. SECURITY INVOKER: only the service role (the Edge Function
-- gamma-publish, after its OIDC check) can write; any other caller is refused by RLS.
declare
  v_made timestamptz;
  v_sess date;
  v_bad text;
  v_n int;
  v_last timestamptz;
begin
  if p_meta is null or jsonb_typeof(p_meta) <> 'object' then raise exception 'gamma_publish: meta missing'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'gamma_publish: rows missing'; end if;
  if jsonb_array_length(p_rows) > 1000 then raise exception 'gamma_publish: more than 1,000 rows in one call'; end if;
  v_made := (p_meta->>'made')::timestamptz;
  v_sess := (p_meta->>'session')::date;
  if v_made is null or v_sess is null then raise exception 'gamma_publish: meta.made and meta.session are required'; end if;
  if v_made > now() + interval '5 minutes' or v_made < now() - interval '3 hours' then raise exception 'gamma_publish: meta.made % is not a current run', v_made; end if;
  if v_sess < (v_made at time zone 'America/New_York')::date or v_sess > (v_made at time zone 'America/New_York')::date + 10 then
    raise exception 'gamma_publish: session % does not follow the run''s day', v_sess; end if;
  if p_meta->'schema' is null or jsonb_typeof(p_meta->'schema'->'fields') <> 'object' then raise exception 'gamma_publish: meta.schema.fields missing'; end if;
  select made into v_last from gamma_meta where k = 'latest';
  if v_last is not null and v_made < v_last then raise exception 'gamma_publish: a newer run (%) is already stored', v_last; end if;
  select string_agg(coalesce(x.sym, '?'), ', ') into v_bad
  from jsonb_to_recordset(p_rows) as x(sym text, as_of timestamptz, for_session date, err text, r jsonb)
  where x.sym is null or x.sym !~ '^[A-Z0-9][A-Z0-9.\-]{0,11}$' or x.as_of is null or x.for_session is null
     or (x.r is null) = (x.err is null)
     or (x.r is not null and (jsonb_typeof(x.r) <> 'object' or x.r->>'sym' is distinct from x.sym
         or coalesce((x.r->>'price')::numeric, 0) <= 0 or coalesce(x.r->>'gamma_state', 'positive') not in ('positive', 'negative')))
     or x.for_session <> v_sess or abs(extract(epoch from x.as_of - v_made)) > 1800;
  if v_bad is not null then raise exception 'gamma_publish: bad rows: %', left(v_bad, 400); end if;
  select string_agg(y.sym, ', ') into v_bad from (
    select x.sym from jsonb_to_recordset(p_rows) as x(sym text) group by x.sym having count(*) > 1) y;
  if v_bad is not null then raise exception 'gamma_publish: duplicate rows: %', left(v_bad, 300); end if;
  if p_dry_run then
    return jsonb_build_object('ok', true, 'dry_run', true, 'rows', jsonb_array_length(p_rows),
      'with_figures', (select count(*) from jsonb_to_recordset(p_rows) as x(r jsonb) where x.r is not null));
  end if;
  insert into gamma_levels as t (sym, as_of, for_session, r, err, err_at, run_made)
  select x.sym, x.as_of, x.for_session, x.r, x.err, case when x.err is not null then now() end, v_made
  from jsonb_to_recordset(p_rows) as x(sym text, as_of timestamptz, for_session date, err text, r jsonb)
  on conflict (sym) do update set
    r = case when excluded.r is not null then excluded.r when t.for_session = excluded.for_session then t.r end,
    as_of = case when excluded.r is not null or t.for_session <> excluded.for_session or t.r is null then excluded.as_of else t.as_of end,
    for_session = excluded.for_session,
    err = excluded.err,
    err_at = excluded.err_at,
    run_made = excluded.run_made;
  get diagnostics v_n = row_count;
  insert into gamma_meta as m (k, made, session, quotes, oi_date, version, counts, errors, schema, seconds, published_at)
  values ('latest', v_made, v_sess, p_meta->>'quotes', (p_meta->>'oi_date')::date, p_meta->>'version', p_meta->'counts', p_meta->'errors',
          p_meta->'schema', (p_meta->>'seconds')::numeric, now())
  on conflict (k) do update set made = excluded.made, session = excluded.session, quotes = excluded.quotes, oi_date = excluded.oi_date,
    version = excluded.version, counts = excluded.counts, errors = excluded.errors, schema = excluded.schema, seconds = excluded.seconds,
    published_at = excluded.published_at;
  insert into gamma_runs (made, session, quotes, names, with_figures, errors, seconds)
  values (v_made, v_sess, p_meta->>'quotes', jsonb_array_length(p_rows),
          (select count(*) from jsonb_to_recordset(p_rows) as x(r jsonb) where x.r is not null),
          (select count(*) from jsonb_to_recordset(p_rows) as x(err text) where x.err is not null), (p_meta->>'seconds')::numeric);
  return jsonb_build_object('ok', true, 'rows', v_n, 'made', v_made, 'session', v_sess);
end $$;

-- The page's read: one JSON value (meta + one array per name on the page), so the 1,000-row cap never applies; its own time limit
-- (PostgREST applies a function's statement_timeout to the call, CLAUDE.md 5.2), read with the page's retry.
create function public.gamma_read()
returns jsonb
language sql stable
set search_path = public
set statement_timeout to '15s'
as $$
  select jsonb_build_object(
    'meta', (select to_jsonb(m) - 'k' from gamma_meta m where k = 'latest'),
    'rows', coalesce((select jsonb_agg(jsonb_build_array(g.sym, g.as_of, g.for_session, g.err, g.err_at, g.r) order by g.sym)
                      from gamma_levels g where g.sym in (select n.ticker from stock_selection_names n)), '[]'::jsonb))
$$;


-- ======================================== PART B (with the dispatch; applied after the first published run) ========================================

-- The run's slots on one trading day (ET): 9:12 am (the last close's quotes, for the session about to open), every 30 minutes from
-- 9:42 am while before the close (live quotes), and 22 minutes after the close (the close's quotes, for the next session). Holidays and
-- early closes (1 pm: half-hour slots to 12:42, then 1:22 pm) come from ops.market_calendar; a day not in it has no slots.
create function ops.gamma_slots(p_day date)
returns setof timestamptz
language sql stable
set search_path = ops, public
as $$
  select (c.d + time '09:12') at time zone 'America/New_York' from ops.market_calendar c where c.d = p_day
  union all
  select (c.d + (time '09:42' + make_interval(mins => 30 * g))) at time zone 'America/New_York'
    from ops.market_calendar c, generate_series(0, 20) g where c.d = p_day and time '09:42' + make_interval(mins => 30 * g) < c.close_et
  union all
  select (c.d + c.close_et + interval '22 minutes') at time zone 'America/New_York' from ops.market_calendar c where c.d = p_day
$$;

-- Called by pg_cron at minutes 12, 14, 22, 24, 42 and 44 of 13-21 UTC on weekdays (both seasons): starts gamma.yml once per slot, up to 8
-- minutes late (the second minute catches a cron run that was held up). p_act => false reports what it would do.
create function ops.gamma_dispatch(p_now timestamptz default now(), p_act boolean default true)
returns text
language plpgsql
security definer
set search_path = ops, public
as $$
declare
  s timestamptz;
begin
  select max(x) into s from ops.gamma_slots((p_now at time zone 'America/New_York')::date) x where x <= p_now and p_now < x + interval '8 minutes';
  if s is null then return 'no slot'; end if;
  if exists (select 1 from public.workflow_dispatch_log w where w.workflow = 'gamma.yml' and w.at >= s - interval '1 minute') then
    return 'already started for ' || ops.et_fmt(s); end if;
  if not p_act then return 'would start for ' || ops.et_fmt(s); end if;
  perform ops.dispatch_workflow('gamma.yml', '{}'::jsonb);
  return 'started for ' || ops.et_fmt(s);
end $$;
revoke all on function ops.gamma_slots(date) from public, anon, authenticated;
revoke all on function ops.gamma_dispatch(timestamptz, boolean) from public, anon, authenticated;
grant execute on function ops.gamma_slots(date) to service_role;
grant execute on function ops.gamma_dispatch(timestamptz, boolean) to service_role;

insert into ops.freshness_rules (src, sort, label, page, mode, kind, wf, inputs, heavy, budget_min, schedule)
values ('gamma', 15, 'Options gamma', true, null, 'gh', 'gamma.yml', '{}'::jsonb, false, 25,
        'trading days at 9:12 am ET, every 30 minutes from 9:42 am to 3:42 pm, and 22 minutes after the close');

-- data_freshness: the v757 definition (md5 of the body c62c86d9... checked against the live one before this change) plus the gamma branch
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


select cron.schedule('gamma-dispatch', '12,14,22,24,42,44 13-21 * * 1-5', $c$select ops.gamma_dispatch();$c$);

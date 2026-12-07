-- 7 Dec 2026 (AQA, v762): the research lab's choppiness for every name Stock Selection shows, for its new "Choppiness" group (it replaces
-- the Back and forth group). Albert, 7 Dec 2026 00:31 ET: "we have a new skill called choppiness, and I want to fit that into our stocks
-- opportunity page in our standard format. Update our existings to match the new skill"; then: replace all of Back and forth, Stock
-- Selection only.
--
-- The figures are the lab's (quant-research-lab engine/choppiness.py v1 at 657ba0c9, D-360; docs/CHOPPINESS.md there), copied verbatim
-- into choplab/ and run by .github/workflows/chop.yml: one row per name = the engine's snapshot(sym) dict, kept as jsonb (r), plus
-- aqa_prev (the session before the last finished one, in the same form as snapshot's `yesterday`).
--
-- Written only through the Edge Function chop-publish (checks the job's GitHub OIDC token, audience aqa-chop), which calls chop_publish
-- with the service-role key. SECURITY INVOKER on RLS tables with read-only policies: any other key gets "violates row-level security"
-- (the v725 / v736 / v760 pattern, CLAUDE.md 8). Additive: nothing is deleted. A name the run could not read keeps its last figures when
-- they are for the same ET day (marked with err; the page greys them).

create table public.chop_levels (
  sym text primary key,
  session date not null,                  -- the ET day of the run that computed r
  as_of timestamptz not null,             -- that run's moment (snapshot's `at`: completed half-hour bars up to it)
  r jsonb,                                -- the lab's snapshot dict (+ aqa_prev); null only when no figures exist yet
  err text,                               -- the latest run's error for this name (null when it read it), r then being the earlier figures
  err_at timestamptz,
  run_made timestamptz not null,          -- the run that last wrote this row
  constraint chop_levels_some check (r is not null or err is not null),
  constraint chop_levels_r_obj check (r is null or (jsonb_typeof(r) = 'object' and r->>'symbol' = sym))
);
alter table public.chop_levels enable row level security;
create policy chop_levels_read on public.chop_levels for select to anon, authenticated using (true);

create table public.chop_meta (
  k text primary key default 'latest' check (k = 'latest'),
  made timestamptz not null,              -- the run's moment
  session date not null,                  -- its ET day
  version text,
  trading_day boolean,
  early boolean,
  counts jsonb,
  errors jsonb,
  bars jsonb,
  seconds numeric,
  published_at timestamptz not null default now()
);
alter table public.chop_meta enable row level security;
create policy chop_meta_read on public.chop_meta for select to anon, authenticated using (true);

create table public.chop_runs (
  id bigint generated always as identity primary key,
  made timestamptz not null,
  session date not null,
  names int,
  with_figures int,
  errors int,
  seconds numeric,
  published_at timestamptz not null default now()
);
alter table public.chop_runs enable row level security;
create policy chop_runs_read on public.chop_runs for select to anon, authenticated using (true);

create function public.chop_publish(p_meta jsonb, p_rows jsonb, p_dry_run boolean default false)
returns jsonb
language plpgsql
set search_path = public
set statement_timeout to '60s'
as $$
-- AQA v762. One run of the choppiness workflow: its meta and one row per name. SECURITY INVOKER: only the service role (the Edge Function
-- chop-publish, after its OIDC check) can write; any other caller is refused by RLS.
declare
  v_made timestamptz;
  v_sess date;
  v_bad text;
  v_n int;
  v_last timestamptz;
begin
  if p_meta is null or jsonb_typeof(p_meta) <> 'object' then raise exception 'chop_publish: meta missing'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'chop_publish: rows missing'; end if;
  if jsonb_array_length(p_rows) > 1000 then raise exception 'chop_publish: more than 1,000 rows in one call'; end if;
  v_made := (p_meta->>'made')::timestamptz;
  v_sess := (p_meta->>'session')::date;
  if v_made is null or v_sess is null then raise exception 'chop_publish: meta.made and meta.session are required'; end if;
  if v_made > now() + interval '5 minutes' or v_made < now() - interval '3 hours' then raise exception 'chop_publish: meta.made % is not a current run', v_made; end if;
  if v_sess <> (v_made at time zone 'America/New_York')::date then raise exception 'chop_publish: session % is not the run''s ET day', v_sess; end if;
  select made into v_last from chop_meta where k = 'latest';
  if v_last is not null and v_made < v_last then raise exception 'chop_publish: a newer run (%) is already stored', v_last; end if;
  select string_agg(coalesce(x.sym, '?'), ', ') into v_bad
  from jsonb_to_recordset(p_rows) as x(sym text, err text, r jsonb)
  where x.sym is null or x.sym !~ '^[A-Z0-9][A-Z0-9.\-]{0,11}$'
     or (x.r is null) = (x.err is null)
     or (x.r is not null and (jsonb_typeof(x.r) <> 'object' or x.r->>'symbol' is distinct from x.sym
         or x.r->'today'->>'date' is distinct from v_sess::text or coalesce(jsonb_typeof(x.r->'last'), '') <> 'object'
         or coalesce(jsonb_typeof(x.r->'yesterday'), '') <> 'object' or coalesce(jsonb_typeof(x.r->'usual'), '') <> 'object'));
         -- coalesce: a missing key gives jsonb_typeof null, and a null test would let the row through (CLAUDE.md 5.4, v740)
  if v_bad is not null then raise exception 'chop_publish: bad rows: %', left(v_bad, 400); end if;
  select string_agg(y.sym, ', ') into v_bad from (
    select x.sym from jsonb_to_recordset(p_rows) as x(sym text) group by x.sym having count(*) > 1) y;
  if v_bad is not null then raise exception 'chop_publish: duplicate rows: %', left(v_bad, 300); end if;
  if p_dry_run then
    return jsonb_build_object('ok', true, 'dry_run', true, 'rows', jsonb_array_length(p_rows),
      'with_figures', (select count(*) from jsonb_to_recordset(p_rows) as x(r jsonb) where x.r is not null));
  end if;
  insert into chop_levels as t (sym, session, as_of, r, err, err_at, run_made)
  select x.sym, v_sess, v_made, x.r, x.err, case when x.err is not null then now() end, v_made
  from jsonb_to_recordset(p_rows) as x(sym text, err text, r jsonb)
  on conflict (sym) do update set
    r = case when excluded.r is not null then excluded.r when t.session = excluded.session then t.r end,
    as_of = case when excluded.r is not null or t.session <> excluded.session or t.r is null then excluded.as_of else t.as_of end,
    session = excluded.session,
    err = excluded.err,
    err_at = excluded.err_at,
    run_made = excluded.run_made;
  get diagnostics v_n = row_count;
  insert into chop_meta as m (k, made, session, version, trading_day, early, counts, errors, bars, seconds, published_at)
  values ('latest', v_made, v_sess, p_meta->>'version', (p_meta->>'trading_day')::boolean, (p_meta->>'early')::boolean, p_meta->'counts',
          p_meta->'errors', p_meta->'bars', (p_meta->>'seconds')::numeric, now())
  on conflict (k) do update set made = excluded.made, session = excluded.session, version = excluded.version, trading_day = excluded.trading_day,
    early = excluded.early, counts = excluded.counts, errors = excluded.errors, bars = excluded.bars, seconds = excluded.seconds,
    published_at = excluded.published_at;
  insert into chop_runs (made, session, names, with_figures, errors, seconds)
  values (v_made, v_sess, jsonb_array_length(p_rows),
          (select count(*) from jsonb_to_recordset(p_rows) as x(r jsonb) where x.r is not null),
          (select count(*) from jsonb_to_recordset(p_rows) as x(err text) where x.err is not null), (p_meta->>'seconds')::numeric);
  return jsonb_build_object('ok', true, 'rows', v_n, 'made', v_made, 'session', v_sess);
end $$;

-- The page's read: one JSON value (meta + one array per name on the page), so the 1,000-row cap never applies; its own time limit
-- (PostgREST applies a function's statement_timeout to the call, CLAUDE.md 5.2), read with the page's retry.
create function public.chop_read()
returns jsonb
language sql stable
set search_path = public
set statement_timeout to '15s'
as $$
  select jsonb_build_object(
    'meta', (select to_jsonb(m) - 'k' from chop_meta m where k = 'latest'),
    'rows', coalesce((select jsonb_agg(jsonb_build_array(c.sym, c.session, c.as_of, c.err, c.err_at, c.r) order by c.sym)
                      from chop_levels c where c.sym in (select n.ticker from stock_selection_names n)), '[]'::jsonb))
$$;


-- ======================================== PART B (with the dispatch; applied after the first published run) ========================================

-- The run's slots on one trading day (ET): every 30 minutes from 10:33 am (the first moment with two completed half-hours, the engine's
-- minimum for "today so far") to 33 minutes after the close, i.e. 10:33, 11:03, ... 3:33, 4:03 (the complete day) and 4:33 pm (bars
-- settled). Early-close days (1 pm) are left out by the engine, so only one run, 33 minutes after the close. From ops.market_calendar.
create function ops.chop_slots(p_day date)
returns setof timestamptz
language sql stable
set search_path = ops, public
as $$
  select (c.d + (time '10:33' + make_interval(mins => 30 * g))) at time zone 'America/New_York'
    from ops.market_calendar c, generate_series(0, 20) g
   where c.d = p_day and c.close_et >= time '16:00' and time '10:33' + make_interval(mins => 30 * g) <= c.close_et + interval '33 minutes'
  union all
  select (c.d + c.close_et + interval '33 minutes') at time zone 'America/New_York' from ops.market_calendar c
   where c.d = p_day and c.close_et < time '16:00'
$$;

-- Called by pg_cron at minutes 3, 5, 33 and 35 of 14-21 UTC on weekdays (both seasons): starts chop.yml once per slot, up to 8 minutes
-- late (the second minute catches a cron run that was held up). p_act => false reports what it would do.
create function ops.chop_dispatch(p_now timestamptz default now(), p_act boolean default true)
returns text
language plpgsql
security definer
set search_path = ops, public
as $$
declare
  s timestamptz;
begin
  select max(x) into s from ops.chop_slots((p_now at time zone 'America/New_York')::date) x where x <= p_now and p_now < x + interval '8 minutes';
  if s is null then return 'no slot'; end if;
  if exists (select 1 from public.workflow_dispatch_log w where w.workflow = 'chop.yml' and w.at >= s - interval '1 minute') then
    return 'already started for ' || ops.et_fmt(s); end if;
  if not p_act then return 'would start for ' || ops.et_fmt(s); end if;
  perform ops.dispatch_workflow('chop.yml', '{}'::jsonb);
  return 'started for ' || ops.et_fmt(s);
end $$;
revoke all on function ops.chop_slots(date) from public, anon, authenticated;
revoke all on function ops.chop_dispatch(timestamptz, boolean) from public, anon, authenticated;
grant execute on function ops.chop_slots(date) to service_role;
grant execute on function ops.chop_dispatch(timestamptz, boolean) to service_role;

insert into ops.freshness_rules (src, sort, label, page, mode, kind, wf, inputs, heavy, budget_min, schedule)
values ('choppiness', 16, 'Choppiness', true, null, 'gh', 'chop.yml', '{}'::jsonb, false, 25,
        'trading days every 30 minutes from 10:33 am ET to 33 minutes after the close (half days: once, after the close)');

-- data_freshness: the v760 definition (md5 6ab0a7372cf1b3417ead5948ce7cf5f6, checked against the live one before this change) plus the
-- choppiness branch, written into the live text by scripts (see docs/sql/2026-12-07-choppiness-v762-freshness.sql).

select cron.schedule('chop-dispatch', '3,5,33,35 14-21 * * 1-5', $c$select ops.chop_dispatch();$c$);

-- Revert of 2026-12-10-optimal-pt-v775.sql: the writers and the read as they were before v775 (beta_publish from
-- 2026-12-09-beta-return-v767.sql, beta_live_publish and beta_read from 2026-12-10-beta-windows-live-v771.sql). The seven sweep columns
-- can stay (nothing else reads them); drop them only after the page no longer reads opt_* (app before v775).

create or replace function public.beta_publish(p_meta jsonb, p_rows jsonb, p_dry_run boolean default false)
returns jsonb
language plpgsql
set search_path = public
set statement_timeout to '60s'
as $$
-- AQA v767. One Beta run: its meta and one row per (name, bot day). SECURITY INVOKER: only the service role (the Edge Function
-- beta-publish, after its OIDC check) can write; any other caller is refused by RLS.
declare
  v_made timestamptz;
  v_sess date[];
  v_bad text;
  v_n int;
  v_today date := (now() at time zone 'America/New_York')::date;
begin
  if p_meta is null or jsonb_typeof(p_meta) <> 'object' then raise exception 'beta_publish: meta missing'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'beta_publish: rows missing'; end if;
  if jsonb_array_length(p_rows) > 3000 then raise exception 'beta_publish: more than 3,000 rows in one call'; end if;
  v_made := (p_meta->>'made')::timestamptz;
  if v_made is null or v_made > now() + interval '5 minutes' or v_made < now() - interval '6 hours' then
    raise exception 'beta_publish: meta.made % is not a current run', v_made; end if;
  if coalesce(jsonb_typeof(p_meta->'sessions'), '') <> 'array' or jsonb_array_length(p_meta->'sessions') = 0 then
    raise exception 'beta_publish: meta.sessions missing'; end if;
  select array_agg(x::date order by x::date) into v_sess from jsonb_array_elements_text(p_meta->'sessions') x;
  if exists (select 1 from unnest(v_sess) d where d > v_today or extract(isodow from d) > 5) then
    raise exception 'beta_publish: sessions % include a future day or a weekend', v_sess; end if;
  select string_agg(coalesce(x.sym, '?') || ' ' || coalesce(x.session::text, '?'), ', ') into v_bad
  from jsonb_to_recordset(p_rows) as x(sym text, session date, err text, net numeric, ret numeric, cycles int, profit numeric, fees numeric,
       exposure numeric, peak numeric, open_lots int, open_cost numeric, first_px numeric, last_px numeric, low_px numeric, high_px numeric, bars int)
  where x.sym is null or x.sym !~ '^[A-Z0-9][A-Z0-9.\-]{0,11}$' or x.session is null or not (x.session = any (v_sess))
     or (x.err is null) = (x.cycles is null)
     or (x.err is null and (x.cycles < 0 or coalesce(x.profit, -1) < 0 or coalesce(x.fees, -1) < 0 or coalesce(x.exposure, -1) < 0
         or coalesce(x.peak, -1) < 0 or coalesce(x.open_lots, -1) < 0 or coalesce(x.open_cost, -1) < 0 or coalesce(x.first_px, 0) <= 0
         or coalesce(x.last_px, 0) <= 0 or coalesce(x.low_px, 0) <= 0 or x.low_px > x.high_px or coalesce(x.bars, 0) < 10
         or (x.ret is null) <> (x.exposure < 250) or (x.net is null) <> (x.ret is null)
         or (x.ret is not null and (abs(x.ret * x.exposure - x.profit) > 0.01 or abs(x.net * x.exposure - (x.profit - x.fees)) > 0.01))));
         -- coalesce: a missing value gives null, and a null test would let the row through (CLAUDE.md 5.4, v740, v762)
  if v_bad is not null then raise exception 'beta_publish: bad rows: %', left(v_bad, 400); end if;
  select string_agg(y.k, ', ') into v_bad from (
    select x.sym || ' ' || x.session as k from jsonb_to_recordset(p_rows) as x(sym text, session date) group by x.sym, x.session having count(*) > 1) y;
  if v_bad is not null then raise exception 'beta_publish: duplicate rows: %', left(v_bad, 300); end if;
  if p_dry_run then
    return jsonb_build_object('ok', true, 'dry_run', true, 'rows', jsonb_array_length(p_rows),
      'with_figures', (select count(*) from jsonb_to_recordset(p_rows) as x(err text) where x.err is null));
  end if;
  insert into beta_returns as t (sym, session, net, ret, cycles, profit, fees, exposure, peak, open_lots, open_cost, unreal,
                                 first_px, last_px, low_px, high_px, bars, levels, start_t, end_t, note, err, run_made)
  select x.sym, x.session, x.net, x.ret, x.cycles, x.profit, x.fees, x.exposure, x.peak, x.open_lots, x.open_cost, x.unreal,
         x.first_px, x.last_px, x.low_px, x.high_px, x.bars, x.levels, x.start_t, x.end_t, x.note, x.err, v_made
  from jsonb_to_recordset(p_rows) as x(sym text, session date, net numeric, ret numeric, cycles int, profit numeric, fees numeric, exposure numeric,
       peak numeric, open_lots int, open_cost numeric, unreal numeric, first_px numeric, last_px numeric, low_px numeric, high_px numeric,
       bars int, levels int, start_t timestamp, end_t timestamp, note text, err text)
  on conflict (sym, session) do update set
    net = excluded.net, ret = excluded.ret, cycles = excluded.cycles, profit = excluded.profit, fees = excluded.fees, exposure = excluded.exposure,
    peak = excluded.peak, open_lots = excluded.open_lots, open_cost = excluded.open_cost, unreal = excluded.unreal, first_px = excluded.first_px,
    last_px = excluded.last_px, low_px = excluded.low_px, high_px = excluded.high_px, bars = excluded.bars, levels = excluded.levels,
    start_t = excluded.start_t, end_t = excluded.end_t, note = excluded.note, err = excluded.err, run_made = excluded.run_made
  where excluded.err is null or t.cycles is null;          -- a run that could not read a name keeps figures stored before for that day
  get diagnostics v_n = row_count;
  insert into beta_meta as m (k, made, sessions, version, settings, counts, seconds, published_at)
  values ('latest', v_made, v_sess, p_meta->>'version', p_meta->'settings', p_meta->'counts', (p_meta->>'seconds')::numeric, now())
  on conflict (k) do update set made = excluded.made, sessions = excluded.sessions, version = excluded.version, settings = excluded.settings,
    counts = excluded.counts, seconds = excluded.seconds, published_at = excluded.published_at;
  return jsonb_build_object('ok', true, 'rows', v_n, 'made', v_made, 'sessions', to_jsonb(v_sess));
end $$;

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


drop function if exists public.beta_sweep_bad(text, numeric, int, numeric, numeric, int, numeric, text, numeric[], int[]);

-- AQA v775 (10 Dec 2026, Albert): "the optimal profit taker discovery": for each Beta bot day (same settings: 0.5% increment, $500 a
-- level, $0.70 fee a cycle), the profit taker from 0.5% to 3% in 0.1% steps that would have earned the most after fees, in hindsight.
-- cycles/beta_rank.py pt_sweep() runs botsim 26 times a name-day (the 1.5% run must equal the Beta row); beta_live.py the same so far.
--
-- Stored per row (beta_returns, beta_live):
--   sw_net  numeric[26]  return after fees at each profit taker (0.5%, 0.6%, ... 3.0%); null where under $250 was in use
--   sw_cyc  int[26]      completed cycles at each profit taker
--   opt_pt / opt_net / opt_cyc / opt_exp   the best: its profit taker, return after fees, cycles, average capital in use
--                        (the highest return; the lowest profit taker on a tie)
--   opt_why 'u' = no profit taker had $250 in use; 'z' = none earned anything (no cycle at any); null when opt_pt is set
-- A row sent without a sweep (all seven null) is accepted and stores none, so a run of the code before v775 still publishes.
--
-- Applied as three migrations: optimal_pt_v775_columns (1-2), optimal_pt_v775_functions (3-5), optimal_pt_v775_grants (6).
-- Revert: docs/sql/2026-12-10-optimal-pt-v775.revert.sql (the v767 / v771 bodies; the columns can stay).

-- 1. columns
alter table public.beta_returns add column if not exists opt_pt numeric, add column if not exists opt_net numeric,
  add column if not exists opt_cyc int, add column if not exists opt_exp numeric, add column if not exists opt_why text,
  add column if not exists sw_net numeric[], add column if not exists sw_cyc int[];
alter table public.beta_live add column if not exists opt_pt numeric, add column if not exists opt_net numeric,
  add column if not exists opt_cyc int, add column if not exists opt_exp numeric, add column if not exists opt_why text,
  add column if not exists sw_net numeric[], add column if not exists sw_cyc int[];

-- 2. the sweep check both writers use: null when the row's sweep is right (or absent), else the reason
create or replace function public.beta_sweep_bad(p_err text, p_net numeric, p_cycles int, p_opt_pt numeric, p_opt_net numeric, p_opt_cyc int,
  p_opt_exp numeric, p_opt_why text, p_sw_net numeric[], p_sw_cyc int[])
 returns text
 language plpgsql
 immutable
 set search_path to 'public'
as $function$
-- AQA v775. Index 11 (1-based) of the sweep is the 1.5% profit taker, which must equal the Beta row itself.
declare
  v_i int; v_max numeric;
begin
  if p_sw_net is null and p_sw_cyc is null and p_opt_pt is null and p_opt_net is null and p_opt_cyc is null and p_opt_exp is null
     and p_opt_why is null then return null; end if;                                      -- no sweep sent
  if p_err is not null then return 'a sweep on a row with an error'; end if;
  if p_sw_net is null or p_sw_cyc is null or array_ndims(p_sw_net) <> 1 or array_ndims(p_sw_cyc) <> 1
     or array_lower(p_sw_net, 1) <> 1 or array_lower(p_sw_cyc, 1) <> 1 or cardinality(p_sw_net) <> 26 or cardinality(p_sw_cyc) <> 26 then
    return 'sw_net and sw_cyc must hold 26 values'; end if;
  if exists (select 1 from unnest(p_sw_cyc) c where c is null or c < 0) then return 'a missing or negative cycle count'; end if;
  if p_sw_cyc[11] is distinct from p_cycles then return 'the 1.5% cycles differ from the Beta row'; end if;
  if (p_sw_net[11] is null) <> (p_net is null) or coalesce(abs(p_sw_net[11] - p_net), 0) > 0.000001 then
    return 'the 1.5% return differs from the Beta row'; end if;
  select u.i, u.v into v_i, v_max from unnest(p_sw_net) with ordinality as u(v, i) where u.v is not null order by u.v desc, u.i limit 1;
  if v_i is null then
    if p_opt_why is distinct from 'u' or p_opt_pt is not null or p_opt_net is not null or p_opt_cyc is not null or p_opt_exp is not null then
      return 'no profit taker had $250 in use, so opt_why must be u and the rest empty'; end if;
  elsif v_max <= 0 then
    if p_opt_why is distinct from 'z' or p_opt_pt is not null or p_opt_net is not null or p_opt_cyc is not null or p_opt_exp is not null then
      return 'no profit taker earned anything, so opt_why must be z and the rest empty'; end if;
  elsif p_opt_why is not null or p_opt_pt is distinct from round(0.5 + 0.1 * (v_i - 1), 1) or coalesce(abs(p_opt_net - v_max), 1) > 0.000000001
     or p_opt_cyc is distinct from p_sw_cyc[v_i] or coalesce(p_opt_exp, 0) < 250 then
    return format('the best must be %s%% at %s (the first highest of the sweep)', round(0.5 + 0.1 * (v_i - 1), 1), v_max);
  end if;
  return null;
end $function$;

-- 3. beta_publish: the v767 body plus the seven sweep fields
create or replace function public.beta_publish(p_meta jsonb, p_rows jsonb, p_dry_run boolean default false)
 returns jsonb
 language plpgsql
 set search_path to 'public'
 set statement_timeout to '60s'
as $function$
-- AQA v767, v775 (the optimal profit taker sweep). One Beta run: its meta and one row per (name, bot day). SECURITY INVOKER: only the
-- service role (the Edge Function beta-publish, after its OIDC check) can write; any other caller is refused by RLS.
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
  select string_agg(x.sym || ' ' || x.session || ': ' || z.r, ', ') into v_bad
  from jsonb_to_recordset(p_rows) as x(sym text, session date, err text, net numeric, cycles int, opt_pt numeric, opt_net numeric, opt_cyc int,
       opt_exp numeric, opt_why text, sw_net numeric[], sw_cyc int[])
  cross join lateral (select beta_sweep_bad(x.err, x.net, x.cycles, x.opt_pt, x.opt_net, x.opt_cyc, x.opt_exp, x.opt_why, x.sw_net, x.sw_cyc) as r) z
  where z.r is not null;
  if v_bad is not null then raise exception 'beta_publish: bad profit taker sweep: %', left(v_bad, 400); end if;
  select string_agg(y.k, ', ') into v_bad from (
    select x.sym || ' ' || x.session as k from jsonb_to_recordset(p_rows) as x(sym text, session date) group by x.sym, x.session having count(*) > 1) y;
  if v_bad is not null then raise exception 'beta_publish: duplicate rows: %', left(v_bad, 300); end if;
  if p_dry_run then
    return jsonb_build_object('ok', true, 'dry_run', true, 'rows', jsonb_array_length(p_rows),
      'with_figures', (select count(*) from jsonb_to_recordset(p_rows) as x(err text) where x.err is null),
      'with_sweep', (select count(*) from jsonb_to_recordset(p_rows) as x(sw_cyc int[]) where x.sw_cyc is not null));
  end if;
  insert into beta_returns as t (sym, session, net, ret, cycles, profit, fees, exposure, peak, open_lots, open_cost, unreal,
                                 first_px, last_px, low_px, high_px, bars, levels, start_t, end_t, note, err, run_made,
                                 opt_pt, opt_net, opt_cyc, opt_exp, opt_why, sw_net, sw_cyc)
  select x.sym, x.session, x.net, x.ret, x.cycles, x.profit, x.fees, x.exposure, x.peak, x.open_lots, x.open_cost, x.unreal,
         x.first_px, x.last_px, x.low_px, x.high_px, x.bars, x.levels, x.start_t, x.end_t, x.note, x.err, v_made,
         x.opt_pt, x.opt_net, x.opt_cyc, x.opt_exp, x.opt_why, x.sw_net, x.sw_cyc
  from jsonb_to_recordset(p_rows) as x(sym text, session date, net numeric, ret numeric, cycles int, profit numeric, fees numeric, exposure numeric,
       peak numeric, open_lots int, open_cost numeric, unreal numeric, first_px numeric, last_px numeric, low_px numeric, high_px numeric,
       bars int, levels int, start_t timestamp, end_t timestamp, note text, err text,
       opt_pt numeric, opt_net numeric, opt_cyc int, opt_exp numeric, opt_why text, sw_net numeric[], sw_cyc int[])
  on conflict (sym, session) do update set
    net = excluded.net, ret = excluded.ret, cycles = excluded.cycles, profit = excluded.profit, fees = excluded.fees, exposure = excluded.exposure,
    peak = excluded.peak, open_lots = excluded.open_lots, open_cost = excluded.open_cost, unreal = excluded.unreal, first_px = excluded.first_px,
    last_px = excluded.last_px, low_px = excluded.low_px, high_px = excluded.high_px, bars = excluded.bars, levels = excluded.levels,
    start_t = excluded.start_t, end_t = excluded.end_t, note = excluded.note, err = excluded.err, run_made = excluded.run_made,
    opt_pt = excluded.opt_pt, opt_net = excluded.opt_net, opt_cyc = excluded.opt_cyc, opt_exp = excluded.opt_exp, opt_why = excluded.opt_why,
    sw_net = excluded.sw_net, sw_cyc = excluded.sw_cyc
  where excluded.err is null or t.cycles is null;
  get diagnostics v_n = row_count;
  insert into beta_meta as m (k, made, sessions, version, settings, counts, seconds, published_at)
  values ('latest', v_made, v_sess, p_meta->>'version', p_meta->'settings', p_meta->'counts', (p_meta->>'seconds')::numeric, now())
  on conflict (k) do update set made = excluded.made, sessions = excluded.sessions, version = excluded.version, settings = excluded.settings,
    counts = excluded.counts, seconds = excluded.seconds, published_at = excluded.published_at;
  return jsonb_build_object('ok', true, 'rows', v_n, 'made', v_made, 'sessions', to_jsonb(v_sess));
end $function$;

-- 4. beta_live_publish: the v771 body plus the seven sweep fields
create or replace function public.beta_live_publish(p_meta jsonb, p_rows jsonb, p_dry_run boolean default false)
 returns jsonb
 language plpgsql
 set search_path to 'public'
 set statement_timeout to '60s'
as $function$
-- AQA v771, v775 (the optimal profit taker sweep). One current-day run (cycles/beta_live.py): its meta (beta_live_meta) and one row per
-- name. SECURITY INVOKER: only the service role (the Edge Function beta-publish with live=true, after its OIDC check) can write; any other
-- caller is refused by RLS. (The service role has no access to schema ops, so the bot day is checked as a weekday, as beta_publish does;
-- the dispatcher ops.beta_live_dispatch starts a run only for a trading day from ops.market_calendar.)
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
  select string_agg(x.sym || ': ' || z.r, ', ') into v_bad
  from jsonb_to_recordset(p_rows) as x(sym text, err text, net numeric, cycles int, opt_pt numeric, opt_net numeric, opt_cyc int,
       opt_exp numeric, opt_why text, sw_net numeric[], sw_cyc int[])
  cross join lateral (select beta_sweep_bad(x.err, x.net, x.cycles, x.opt_pt, x.opt_net, x.opt_cyc, x.opt_exp, x.opt_why, x.sw_net, x.sw_cyc) as r) z
  where z.r is not null;
  if v_bad is not null then raise exception 'beta_live_publish: bad profit taker sweep: %', left(v_bad, 400); end if;
  select string_agg(y.sym, ', ') into v_bad from (
    select x.sym from jsonb_to_recordset(p_rows) as x(sym text) group by x.sym having count(*) > 1) y;
  if v_bad is not null then raise exception 'beta_live_publish: duplicate rows: %', left(v_bad, 300); end if;
  if p_dry_run then
    return jsonb_build_object('ok', true, 'dry_run', true, 'rows', jsonb_array_length(p_rows), 'session', v_d, 'upto', v_upto,
      'with_figures', (select count(*) from jsonb_to_recordset(p_rows) as x(err text) where x.err is null),
      'with_sweep', (select count(*) from jsonb_to_recordset(p_rows) as x(sw_cyc int[]) where x.sw_cyc is not null));
  end if;
  insert into beta_live as t (sym, session, upto, net, ret, cycles, profit, fees, exposure, peak, open_lots, open_cost, unreal,
                              first_px, last_px, low_px, high_px, bars, levels, start_t, end_t, note, err, run_made,
                              opt_pt, opt_net, opt_cyc, opt_exp, opt_why, sw_net, sw_cyc)
  select x.sym, x.session, v_upto, x.net, x.ret, x.cycles, x.profit, x.fees, x.exposure, x.peak, x.open_lots, x.open_cost, x.unreal,
         x.first_px, x.last_px, x.low_px, x.high_px, x.bars, x.levels, x.start_t, x.end_t, x.note, x.err, v_made,
         x.opt_pt, x.opt_net, x.opt_cyc, x.opt_exp, x.opt_why, x.sw_net, x.sw_cyc
  from jsonb_to_recordset(p_rows) as x(sym text, session date, net numeric, ret numeric, cycles int, profit numeric, fees numeric, exposure numeric,
       peak numeric, open_lots int, open_cost numeric, unreal numeric, first_px numeric, last_px numeric, low_px numeric, high_px numeric,
       bars int, levels int, start_t timestamp, end_t timestamp, note text, err text,
       opt_pt numeric, opt_net numeric, opt_cyc int, opt_exp numeric, opt_why text, sw_net numeric[], sw_cyc int[])
  on conflict (sym) do update set
    session = excluded.session, upto = excluded.upto, net = excluded.net, ret = excluded.ret, cycles = excluded.cycles, profit = excluded.profit,
    fees = excluded.fees, exposure = excluded.exposure, peak = excluded.peak, open_lots = excluded.open_lots, open_cost = excluded.open_cost,
    unreal = excluded.unreal, first_px = excluded.first_px, last_px = excluded.last_px, low_px = excluded.low_px, high_px = excluded.high_px,
    bars = excluded.bars, levels = excluded.levels, start_t = excluded.start_t, end_t = excluded.end_t, note = excluded.note, err = excluded.err,
    run_made = excluded.run_made, opt_pt = excluded.opt_pt, opt_net = excluded.opt_net, opt_cyc = excluded.opt_cyc, opt_exp = excluded.opt_exp,
    opt_why = excluded.opt_why, sw_net = excluded.sw_net, sw_cyc = excluded.sw_cyc
  where excluded.err is null or t.cycles is null or t.session <> excluded.session;   -- a name the run could not read keeps the figures it had for the same bot day
  get diagnostics v_n = row_count;
  insert into beta_live_meta as m (k, made, sessions, version, settings, counts, seconds, published_at)
  values ('live', v_made, array[v_d], p_meta->>'version', p_meta->'settings', p_meta->'counts', (p_meta->>'seconds')::numeric, now())
  on conflict (k) do update set made = excluded.made, sessions = excluded.sessions, version = excluded.version, settings = excluded.settings,
    counts = excluded.counts, seconds = excluded.seconds, published_at = excluded.published_at;
  return jsonb_build_object('ok', true, 'rows', v_n, 'made', v_made, 'session', v_d, 'upto', v_upto);
end $function$;

-- 5. beta_read: rows gain [22] upto (null on stored rows) then [23] opt_pt [24] opt_net [25] opt_cyc [26] opt_why [27] opt_exp;
--    hist gains [4] ost ('-' no row, 'e' error, 'n' no sweep, 'u' no profit taker with $250 in use, 'z' none earned, 'r' a best one),
--    [5] the best profit takers, [6] their returns, [7] their cycles, one per hsessions day. The sweep arrays are not sent.
create or replace function public.beta_read()
 returns jsonb
 language sql
 stable
 set search_path to 'public'
 set statement_timeout to '15s'
as $function$
  with s as (select distinct b.session from beta_returns b order by b.session desc limit 2),
       h as (select distinct b.session from beta_returns b order by b.session desc limit 20),
       nm as (select distinct t.ticker from stock_selection_names t)
  select jsonb_build_object(
    'meta', (select to_jsonb(m) - 'k' from beta_meta m where k = 'latest'),
    'sessions', coalesce((select jsonb_agg(s.session order by s.session) from s), '[]'::jsonb),
    'rows', coalesce((select jsonb_agg(jsonb_build_array(b.sym, b.session, b.net, b.ret, b.cycles, b.profit, b.fees, b.exposure, b.peak,
                        b.open_lots, b.open_cost, b.unreal, b.first_px, b.last_px, b.low_px, b.high_px, b.start_t, b.end_t, b.note, b.err,
                        b.run_made, b.bars, null, b.opt_pt, round(b.opt_net, 6), b.opt_cyc, b.opt_why, round(b.opt_exp, 2)) order by b.sym, b.session)
                      from beta_returns b where b.session in (select s.session from s)
                       and b.sym in (select nm.ticker from nm)), '[]'::jsonb),
    'hsessions', coalesce((select jsonb_agg(h.session order by h.session) from h), '[]'::jsonb),
    'hist', coalesce((select jsonb_agg(jsonb_build_array(x.sym, x.st, x.nets, x.cyc, x.ost, x.opts, x.onets, x.ocyc) order by x.sym) from (
                        select nm.ticker as sym,
                               string_agg(case when b.sym is null then '-' when b.err is not null then 'e' when b.net is null then 'u' else 'r' end, '' order by h.session) as st,
                               jsonb_agg(round(b.net, 6) order by h.session) as nets,
                               jsonb_agg(b.cycles order by h.session) as cyc,
                               string_agg(case when b.sym is null then '-' when b.err is not null then 'e' when b.opt_pt is not null then 'r'
                                               when b.opt_why is not null then b.opt_why else 'n' end, '' order by h.session) as ost,
                               jsonb_agg(b.opt_pt order by h.session) as opts,
                               jsonb_agg(round(b.opt_net, 6) order by h.session) as onets,
                               jsonb_agg(b.opt_cyc order by h.session) as ocyc
                        from nm cross join h left join beta_returns b on b.sym = nm.ticker and b.session = h.session
                        group by nm.ticker) x), '[]'::jsonb),
    'live', jsonb_build_object(
      'meta', (select to_jsonb(m) - 'k' from beta_live_meta m where k = 'live'),
      'rows', coalesce((select jsonb_agg(jsonb_build_array(b.sym, b.session, b.net, b.ret, b.cycles, b.profit, b.fees, b.exposure, b.peak,
                          b.open_lots, b.open_cost, b.unreal, b.first_px, b.last_px, b.low_px, b.high_px, b.start_t, b.end_t, b.note, b.err,
                          b.run_made, b.bars, b.upto, b.opt_pt, round(b.opt_net, 6), b.opt_cyc, b.opt_why, round(b.opt_exp, 2)) order by b.sym)
                        from beta_live b where b.sym in (select nm.ticker from nm)), '[]'::jsonb)))
$function$;

-- 6. grants (a separate migration: the ops default privileges do not cover public functions; revoke what Postgres grants PUBLIC)
revoke all on function public.beta_sweep_bad(text, numeric, int, numeric, numeric, int, numeric, text, numeric[], int[]) from public, anon, authenticated;
grant execute on function public.beta_sweep_bad(text, numeric, int, numeric, numeric, int, numeric, text, numeric[], int[]) to service_role;
-- beta_publish / beta_live_publish keep their grants (create or replace keeps them): execute for service_role only.

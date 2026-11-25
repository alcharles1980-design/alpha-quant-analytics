-- Revert of 2026-11-25-actives-upsert-skip-unchanged.sql: the three functions exactly as they were before it.

CREATE OR REPLACE FUNCTION public.upsert_premarket_actives(rows jsonb, target_date date, partial boolean DEFAULT false)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  td date := $2;
  n_in integer := 0; n_changed integer := 0; n_fwd integer := 0;
  has_old boolean; fresh boolean;
begin
  -- Payload rows dated BEFORE target feed the baseline but are never written (backfill path).
  select count(*) filter (where (x->>'d')::date = td),
         coalesce(bool_or((x->>'d')::date < td), false)
    into n_in, has_old
  from jsonb_array_elements(rows) x where (x->>'t') is not null;

  -- BASELINE CACHE: history (< target) cannot change during a live session, so compute once.
  -- Rebuilt when missing, older than 6h, or when the payload carries older dates.
  select m.built_at > now() - interval '6 hours' into fresh
  from actives_baseline_meta m where m.session_type = 'premarket' and m.target_date = td;

  if has_old or not coalesce(fresh, false) then
    delete from actives_baseline b where b.session_type = 'premarket'
      and (b.target_date = td or b.target_date < td - 1);
    delete from actives_baseline_meta m where m.session_type = 'premarket' and m.target_date < td - 1;

    insert into actives_baseline (session_type, target_date, ticker, avg_trades, avg_volume,
                                  avg_sessions, med_trades, med_volume)
    with hist as (
      select a.ticker, a.trades::numeric as n, a.volume::numeric as v
      from premarket_actives a where a.session_date < td
      union all
      select x->>'t', (x->>'n')::numeric, (x->>'v')::numeric
      from jsonb_array_elements(rows) x
      where has_old and (x->>'t') is not null and (x->>'d')::date < td
    )
    select 'premarket', td, ticker, avg(n), avg(v), count(*)::int,
           percentile_cont(0.5) within group (order by n),
           percentile_cont(0.5) within group (order by v)
    from hist group by ticker;

    insert into actives_baseline_meta (session_type, target_date, built_at, n_tickers)
    values ('premarket', td, now(), (select count(*) from actives_baseline b
                                       where b.session_type = 'premarket' and b.target_date = td))
    on conflict on constraint actives_baseline_meta_pkey do update
      set built_at = excluded.built_at, n_tickers = excluded.n_tickers;
  end if;

  -- No temp tables (catalog churn every run); parse the payload directly.
  insert into premarket_actives (
    session_date, ticker, trades, volume, open, high, low, close, vwap, minutes_traded,
    pct_move, prev_rth_close, gap_pct,
    avg_trades, avg_volume, avg_sessions, rel_trades, rel_volume,
    med_trades, med_volume, rel_trades_med, rel_volume_med,
    market_cap, ticker_type, is_partial, updated_at
  )
  select a.d, a.t, a.n, a.v, a.o, a.h, a.l, a.c, a.vw, a.mins,
    case when a.o > 0 then (a.c - a.o)/a.o*100 else null end,
    nullif(a.pc,'')::numeric,
    -- Pre-market precedes the regular session; the gap reference is the PRIOR session's 4PM close.
    case when nullif(a.pc,'')::numeric > 0
         then (a.c - nullif(a.pc,'')::numeric)/nullif(a.pc,'')::numeric*100 else null end,
    g.avg_trades, g.avg_volume, coalesce(g.avg_sessions,0),
    case when g.avg_trades > 0 then a.n / g.avg_trades * 100 else null end,
    case when g.avg_volume > 0 then a.v / g.avg_volume * 100 else null end,
    g.med_trades, g.med_volume,
    case when g.med_trades > 0 then a.n / g.med_trades * 100 else null end,
    case when g.med_volume > 0 then a.v / g.med_volume * 100 else null end,
    m.market_cap, m.type, partial, now()
  from jsonb_to_recordset(rows) as a(t text, d date, o numeric, h numeric, l numeric, c numeric,
                                     vw numeric, v bigint, n int, mins int, pc text)
  left join actives_baseline g
    on g.session_type = 'premarket' and g.target_date = td and g.ticker = a.t
  left join market_universe_full m on m.ticker = a.t
  where a.t is not null and a.d = td
  on conflict (session_date, ticker) do update set
    trades=excluded.trades, volume=excluded.volume,
    open=excluded.open, high=excluded.high, low=excluded.low, close=excluded.close,
    vwap=excluded.vwap, minutes_traded=excluded.minutes_traded, pct_move=excluded.pct_move,
    prev_rth_close=coalesce(excluded.prev_rth_close, premarket_actives.prev_rth_close),
    gap_pct=coalesce(excluded.gap_pct, premarket_actives.gap_pct),
    avg_trades=excluded.avg_trades, avg_volume=excluded.avg_volume,
    avg_sessions=excluded.avg_sessions,
    rel_trades=excluded.rel_trades, rel_volume=excluded.rel_volume,
    med_trades=coalesce(excluded.med_trades, premarket_actives.med_trades),
    med_volume=coalesce(excluded.med_volume, premarket_actives.med_volume),
    rel_trades_med=coalesce(excluded.rel_trades_med, premarket_actives.rel_trades_med),
    rel_volume_med=coalesce(excluded.rel_volume_med, premarket_actives.rel_volume_med),
    market_cap=coalesce(excluded.market_cap, premarket_actives.market_cap),
    ticker_type=coalesce(excluded.ticker_type, premarket_actives.ticker_type),
    is_partial=excluded.is_partial, updated_at=now()
  -- SKIP UNCHANGED ROWS: no new tuple, no index churn, no WAL for rows that did not move.
  where (premarket_actives.trades, premarket_actives.volume, premarket_actives.open,
         premarket_actives.high, premarket_actives.low, premarket_actives.close,
         premarket_actives.vwap, premarket_actives.minutes_traded, premarket_actives.pct_move,
         premarket_actives.prev_rth_close, premarket_actives.gap_pct,
         premarket_actives.avg_trades, premarket_actives.avg_volume, premarket_actives.avg_sessions,
         premarket_actives.rel_trades, premarket_actives.rel_volume,
         premarket_actives.med_trades, premarket_actives.med_volume,
         premarket_actives.rel_trades_med, premarket_actives.rel_volume_med,
         premarket_actives.market_cap, premarket_actives.ticker_type, premarket_actives.is_partial)
    is distinct from
        (excluded.trades, excluded.volume, excluded.open,
         excluded.high, excluded.low, excluded.close,
         excluded.vwap, excluded.minutes_traded, excluded.pct_move,
         coalesce(excluded.prev_rth_close, premarket_actives.prev_rth_close),
         coalesce(excluded.gap_pct, premarket_actives.gap_pct),
         excluded.avg_trades, excluded.avg_volume, excluded.avg_sessions,
         excluded.rel_trades, excluded.rel_volume,
         coalesce(excluded.med_trades, premarket_actives.med_trades),
         coalesce(excluded.med_volume, premarket_actives.med_volume),
         coalesce(excluded.rel_trades_med, premarket_actives.rel_trades_med),
         coalesce(excluded.rel_volume_med, premarket_actives.rel_volume_med),
         coalesce(excluded.market_cap, premarket_actives.market_cap),
         coalesce(excluded.ticker_type, premarket_actives.ticker_type),
         excluded.is_partial);
  get diagnostics n_changed = row_count;

  -- Writing into a past session changes the history of every later target: drop those caches.
  delete from actives_baseline_meta m where m.session_type = 'premarket' and m.target_date > td;
  -- A baseline built with payload-only older rows must not be reused by the next live run.
  if has_old then
    delete from actives_baseline_meta m where m.session_type = 'premarket' and m.target_date = td;
  end if;

  -- FORWARD RECOMPUTE: unchanged from v1 (backfill path only).
  if exists (select 1 from premarket_actives where session_date > td) then
    with recomputed as (
      select a.session_date, a.ticker,
             avg(p.trades)::numeric as new_avg_trades,
             avg(p.volume)::numeric as new_avg_volume,
             count(p.*)::int        as new_avg_sessions,
             percentile_cont(0.5) within group (order by p.trades::numeric) as new_med_trades,
             percentile_cont(0.5) within group (order by p.volume::numeric) as new_med_volume
      from premarket_actives a
      left join premarket_actives p
        on p.ticker = a.ticker and p.session_date < a.session_date
      where a.session_date > td
      group by a.session_date, a.ticker
    )
    update premarket_actives t
    set avg_trades   = r.new_avg_trades,
        avg_volume   = r.new_avg_volume,
        avg_sessions = r.new_avg_sessions,
        rel_trades   = case when r.new_avg_trades > 0 then t.trades / r.new_avg_trades * 100 else null end,
        rel_volume   = case when r.new_avg_volume > 0 then t.volume / r.new_avg_volume * 100 else null end,
        med_trades   = r.new_med_trades,
        med_volume   = r.new_med_volume,
        rel_trades_med = case when r.new_med_trades > 0 then t.trades / r.new_med_trades * 100 else null end,
        rel_volume_med = case when r.new_med_volume > 0 then t.volume / r.new_med_volume * 100 else null end,
        updated_at   = now()
    from recomputed r
    where t.session_date = r.session_date and t.ticker = r.ticker;
    get diagnostics n_fwd = row_count;
  end if;

  -- Contract unchanged: return rows processed for target (v1 returned rows upserted = all of them).
  return n_in;
end;
$function$;

CREATE OR REPLACE FUNCTION public.upsert_aftermarket_actives(rows jsonb, target_date date, partial boolean DEFAULT false)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  td date := $2;
  n_in integer := 0; n_changed integer := 0; n_fwd integer := 0;
  has_old boolean; fresh boolean;
begin
  -- Payload rows dated BEFORE target feed the baseline but are never written (backfill path).
  select count(*) filter (where (x->>'d')::date = td),
         coalesce(bool_or((x->>'d')::date < td), false)
    into n_in, has_old
  from jsonb_array_elements(rows) x where (x->>'t') is not null;

  -- BASELINE CACHE: history (< target) cannot change during a live session, so compute once.
  -- Rebuilt when missing, older than 6h, or when the payload carries older dates.
  select m.built_at > now() - interval '6 hours' into fresh
  from actives_baseline_meta m where m.session_type = 'aftermarket' and m.target_date = td;

  if has_old or not coalesce(fresh, false) then
    delete from actives_baseline b where b.session_type = 'aftermarket'
      and (b.target_date = td or b.target_date < td - 1);
    delete from actives_baseline_meta m where m.session_type = 'aftermarket' and m.target_date < td - 1;

    insert into actives_baseline (session_type, target_date, ticker, avg_trades, avg_volume,
                                  avg_sessions, med_trades, med_volume)
    with hist as (
      select a.ticker, a.trades::numeric as n, a.volume::numeric as v
      from aftermarket_actives a where a.session_date < td
      union all
      select x->>'t', (x->>'n')::numeric, (x->>'v')::numeric
      from jsonb_array_elements(rows) x
      where has_old and (x->>'t') is not null and (x->>'d')::date < td
    )
    select 'aftermarket', td, ticker, avg(n), avg(v), count(*)::int,
           percentile_cont(0.5) within group (order by n),
           percentile_cont(0.5) within group (order by v)
    from hist group by ticker;

    insert into actives_baseline_meta (session_type, target_date, built_at, n_tickers)
    values ('aftermarket', td, now(), (select count(*) from actives_baseline b
                                       where b.session_type = 'aftermarket' and b.target_date = td))
    on conflict on constraint actives_baseline_meta_pkey do update
      set built_at = excluded.built_at, n_tickers = excluded.n_tickers;
  end if;

  -- No temp tables (catalog churn every run); parse the payload directly.
  insert into aftermarket_actives (
    session_date, ticker, trades, volume, open, high, low, close, vwap, minutes_traded,
    pct_move, prev_rth_close, gap_pct,
    avg_trades, avg_volume, avg_sessions, rel_trades, rel_volume,
    med_trades, med_volume, rel_trades_med, rel_volume_med,
    market_cap, ticker_type, is_partial, updated_at
  )
  select a.d, a.t, a.n, a.v, a.o, a.h, a.l, a.c, a.vw, a.mins,
    case when a.o > 0 then (a.c - a.o)/a.o*100 else null end,
    nullif(a.pc,'')::numeric,
    -- After-market follows the regular session, so the gap reference is THAT DAY's 4PM close.
    case when nullif(a.pc,'')::numeric > 0
         then (a.c - nullif(a.pc,'')::numeric)/nullif(a.pc,'')::numeric*100 else null end,
    g.avg_trades, g.avg_volume, coalesce(g.avg_sessions,0),
    case when g.avg_trades > 0 then a.n / g.avg_trades * 100 else null end,
    case when g.avg_volume > 0 then a.v / g.avg_volume * 100 else null end,
    g.med_trades, g.med_volume,
    case when g.med_trades > 0 then a.n / g.med_trades * 100 else null end,
    case when g.med_volume > 0 then a.v / g.med_volume * 100 else null end,
    m.market_cap, m.type, partial, now()
  from jsonb_to_recordset(rows) as a(t text, d date, o numeric, h numeric, l numeric, c numeric,
                                     vw numeric, v bigint, n int, mins int, pc text)
  left join actives_baseline g
    on g.session_type = 'aftermarket' and g.target_date = td and g.ticker = a.t
  left join market_universe_full m on m.ticker = a.t
  where a.t is not null and a.d = td
  on conflict (session_date, ticker) do update set
    trades=excluded.trades, volume=excluded.volume,
    open=excluded.open, high=excluded.high, low=excluded.low, close=excluded.close,
    vwap=excluded.vwap, minutes_traded=excluded.minutes_traded, pct_move=excluded.pct_move,
    prev_rth_close=coalesce(excluded.prev_rth_close, aftermarket_actives.prev_rth_close),
    gap_pct=coalesce(excluded.gap_pct, aftermarket_actives.gap_pct),
    avg_trades=excluded.avg_trades, avg_volume=excluded.avg_volume,
    avg_sessions=excluded.avg_sessions,
    rel_trades=excluded.rel_trades, rel_volume=excluded.rel_volume,
    med_trades=coalesce(excluded.med_trades, aftermarket_actives.med_trades),
    med_volume=coalesce(excluded.med_volume, aftermarket_actives.med_volume),
    rel_trades_med=coalesce(excluded.rel_trades_med, aftermarket_actives.rel_trades_med),
    rel_volume_med=coalesce(excluded.rel_volume_med, aftermarket_actives.rel_volume_med),
    market_cap=coalesce(excluded.market_cap, aftermarket_actives.market_cap),
    ticker_type=coalesce(excluded.ticker_type, aftermarket_actives.ticker_type),
    is_partial=excluded.is_partial, updated_at=now()
  -- SKIP UNCHANGED ROWS: no new tuple, no index churn, no WAL for rows that did not move.
  where (aftermarket_actives.trades, aftermarket_actives.volume, aftermarket_actives.open,
         aftermarket_actives.high, aftermarket_actives.low, aftermarket_actives.close,
         aftermarket_actives.vwap, aftermarket_actives.minutes_traded, aftermarket_actives.pct_move,
         aftermarket_actives.prev_rth_close, aftermarket_actives.gap_pct,
         aftermarket_actives.avg_trades, aftermarket_actives.avg_volume, aftermarket_actives.avg_sessions,
         aftermarket_actives.rel_trades, aftermarket_actives.rel_volume,
         aftermarket_actives.med_trades, aftermarket_actives.med_volume,
         aftermarket_actives.rel_trades_med, aftermarket_actives.rel_volume_med,
         aftermarket_actives.market_cap, aftermarket_actives.ticker_type, aftermarket_actives.is_partial)
    is distinct from
        (excluded.trades, excluded.volume, excluded.open,
         excluded.high, excluded.low, excluded.close,
         excluded.vwap, excluded.minutes_traded, excluded.pct_move,
         coalesce(excluded.prev_rth_close, aftermarket_actives.prev_rth_close),
         coalesce(excluded.gap_pct, aftermarket_actives.gap_pct),
         excluded.avg_trades, excluded.avg_volume, excluded.avg_sessions,
         excluded.rel_trades, excluded.rel_volume,
         coalesce(excluded.med_trades, aftermarket_actives.med_trades),
         coalesce(excluded.med_volume, aftermarket_actives.med_volume),
         coalesce(excluded.rel_trades_med, aftermarket_actives.rel_trades_med),
         coalesce(excluded.rel_volume_med, aftermarket_actives.rel_volume_med),
         coalesce(excluded.market_cap, aftermarket_actives.market_cap),
         coalesce(excluded.ticker_type, aftermarket_actives.ticker_type),
         excluded.is_partial);
  get diagnostics n_changed = row_count;

  -- Writing into a past session changes the history of every later target: drop those caches.
  delete from actives_baseline_meta m where m.session_type = 'aftermarket' and m.target_date > td;
  -- A baseline built with payload-only older rows must not be reused by the next live run.
  if has_old then
    delete from actives_baseline_meta m where m.session_type = 'aftermarket' and m.target_date = td;
  end if;

  -- FORWARD RECOMPUTE: unchanged from v1 (backfill path only).
  if exists (select 1 from aftermarket_actives where session_date > td) then
    with recomputed as (
      select a.session_date, a.ticker,
             avg(p.trades)::numeric as new_avg_trades,
             avg(p.volume)::numeric as new_avg_volume,
             count(p.*)::int        as new_avg_sessions,
             percentile_cont(0.5) within group (order by p.trades::numeric) as new_med_trades,
             percentile_cont(0.5) within group (order by p.volume::numeric) as new_med_volume
      from aftermarket_actives a
      left join aftermarket_actives p
        on p.ticker = a.ticker and p.session_date < a.session_date
      where a.session_date > td
      group by a.session_date, a.ticker
    )
    update aftermarket_actives t
    set avg_trades   = r.new_avg_trades,
        avg_volume   = r.new_avg_volume,
        avg_sessions = r.new_avg_sessions,
        rel_trades   = case when r.new_avg_trades > 0 then t.trades / r.new_avg_trades * 100 else null end,
        rel_volume   = case when r.new_avg_volume > 0 then t.volume / r.new_avg_volume * 100 else null end,
        med_trades   = r.new_med_trades,
        med_volume   = r.new_med_volume,
        rel_trades_med = case when r.new_med_trades > 0 then t.trades / r.new_med_trades * 100 else null end,
        rel_volume_med = case when r.new_med_volume > 0 then t.volume / r.new_med_volume * 100 else null end,
        updated_at   = now()
    from recomputed r
    where t.session_date = r.session_date and t.ticker = r.ticker;
    get diagnostics n_fwd = row_count;
  end if;

  -- Contract unchanged: return rows processed for target (v1 returned rows upserted = all of them).
  return n_in;
end;
$function$;

CREATE OR REPLACE FUNCTION public.upsert_overnight_actives(rows jsonb, target_date date, partial boolean DEFAULT false)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  td date := $2;
  n_in integer := 0; n_changed integer := 0;
  has_old boolean; fresh boolean;
begin
  select count(*) filter (where (x->>'d')::date = td),
         coalesce(bool_or((x->>'d')::date < td), false)
    into n_in, has_old
  from jsonb_array_elements(rows) x where (x->>'t') is not null;

  select m.built_at > now() - interval '6 hours' into fresh
  from actives_baseline_meta m where m.session_type = 'overnight' and m.target_date = td;

  if has_old or not coalesce(fresh, false) then
    delete from actives_baseline b where b.session_type = 'overnight'
      and (b.target_date = td or b.target_date < td - 1);
    delete from actives_baseline_meta m where m.session_type = 'overnight' and m.target_date < td - 1;

    insert into actives_baseline (session_type, target_date, ticker, avg_trades, avg_volume,
                                  avg_sessions, med_trades, med_volume)
    with hist as (
      select a.ticker, a.trades::numeric as n, a.volume::numeric as v
      from overnight_actives a where a.session_date < td
      union all
      -- Payload history only FILLS GAPS. The overnight edge function re-sends ~17 prior sessions every
      -- run that are already stored, and v1 unioned both, so each was counted twice (NVDA avg_sessions 38
      -- against 21 stored sessions on Sep 25 2026). Stored rows win; payload rows count only where absent.
      select x->>'t', (x->>'n')::numeric, (x->>'v')::numeric
      from jsonb_array_elements(rows) x
      where has_old and (x->>'t') is not null and (x->>'d')::date < td
        and not exists (select 1 from overnight_actives h
                        where h.ticker = x->>'t' and h.session_date = (x->>'d')::date)
    )
    select 'overnight', td, ticker, avg(n), avg(v), count(*)::int,
           percentile_cont(0.5) within group (order by n),
           percentile_cont(0.5) within group (order by v)
    from hist group by ticker;

    insert into actives_baseline_meta (session_type, target_date, built_at, n_tickers)
    values ('overnight', td, now(), (select count(*) from actives_baseline b
                                     where b.session_type = 'overnight' and b.target_date = td))
    on conflict on constraint actives_baseline_meta_pkey do update
      set built_at = excluded.built_at, n_tickers = excluded.n_tickers;
  end if;

  insert into overnight_actives (
    session_date, ticker, trades, volume, open, high, low, close, vwap, pct_move,
    avg_trades, avg_volume, avg_sessions, rel_trades, rel_volume, is_partial,
    med_trades, med_volume, rel_trades_med, rel_volume_med,
    prev_rth_close, gap_pct, market_cap, ticker_type, updated_at
  )
  select a.d, a.t, a.n, a.v, a.o, a.h, a.l, a.c, a.vw,
    case when a.o > 0 then (a.c - a.o)/a.o*100 else null end,
    g.avg_trades, g.avg_volume, coalesce(g.avg_sessions,0),
    case when g.avg_trades > 0 then a.n / g.avg_trades * 100 else null end,
    case when g.avg_volume > 0 then a.v / g.avg_volume * 100 else null end,
    partial,
    g.med_trades, g.med_volume,
    case when g.med_trades > 0 then a.n / g.med_trades * 100 else null end,
    case when g.med_volume > 0 then a.v / g.med_volume * 100 else null end,
    nullif(a.pc,'')::numeric,
    case when nullif(a.pc,'')::numeric > 0
         then (a.c - nullif(a.pc,'')::numeric)/nullif(a.pc,'')::numeric*100 else null end,
    m.market_cap, m.type, now()
  from jsonb_to_recordset(rows) as a(t text, d date, o numeric, h numeric, l numeric, c numeric,
                                     vw numeric, v bigint, n int, pc text)
  left join actives_baseline g
    on g.session_type = 'overnight' and g.target_date = td and g.ticker = a.t
  left join market_universe_full m on m.ticker = a.t
  where a.t is not null and a.d = td
  on conflict (session_date, ticker) do update set
    trades=excluded.trades, volume=excluded.volume,
    open=excluded.open, high=excluded.high, low=excluded.low, close=excluded.close,
    vwap=excluded.vwap, pct_move=excluded.pct_move,
    avg_trades=excluded.avg_trades, avg_volume=excluded.avg_volume,
    avg_sessions=excluded.avg_sessions,
    rel_trades=excluded.rel_trades, rel_volume=excluded.rel_volume,
    med_trades=excluded.med_trades, med_volume=excluded.med_volume,
    rel_trades_med=excluded.rel_trades_med, rel_volume_med=excluded.rel_volume_med,
    is_partial=excluded.is_partial,
    prev_rth_close=coalesce(excluded.prev_rth_close, overnight_actives.prev_rth_close),
    gap_pct=coalesce(excluded.gap_pct, overnight_actives.gap_pct),
    market_cap=coalesce(excluded.market_cap, overnight_actives.market_cap),
    ticker_type=coalesce(excluded.ticker_type, overnight_actives.ticker_type),
    updated_at=now()
  where (overnight_actives.trades, overnight_actives.volume, overnight_actives.open,
         overnight_actives.high, overnight_actives.low, overnight_actives.close,
         overnight_actives.vwap, overnight_actives.pct_move,
         overnight_actives.avg_trades, overnight_actives.avg_volume, overnight_actives.avg_sessions,
         overnight_actives.rel_trades, overnight_actives.rel_volume,
         overnight_actives.med_trades, overnight_actives.med_volume,
         overnight_actives.rel_trades_med, overnight_actives.rel_volume_med,
         overnight_actives.is_partial, overnight_actives.prev_rth_close, overnight_actives.gap_pct,
         overnight_actives.market_cap, overnight_actives.ticker_type)
    is distinct from
        (excluded.trades, excluded.volume, excluded.open,
         excluded.high, excluded.low, excluded.close,
         excluded.vwap, excluded.pct_move,
         excluded.avg_trades, excluded.avg_volume, excluded.avg_sessions,
         excluded.rel_trades, excluded.rel_volume,
         excluded.med_trades, excluded.med_volume,
         excluded.rel_trades_med, excluded.rel_volume_med,
         excluded.is_partial,
         coalesce(excluded.prev_rth_close, overnight_actives.prev_rth_close),
         coalesce(excluded.gap_pct, overnight_actives.gap_pct),
         coalesce(excluded.market_cap, overnight_actives.market_cap),
         coalesce(excluded.ticker_type, overnight_actives.ticker_type));
  get diagnostics n_changed = row_count;

  delete from actives_baseline_meta m where m.session_type = 'overnight' and m.target_date > td;
  if has_old then
    delete from actives_baseline_meta m where m.session_type = 'overnight' and m.target_date = td;
  end if;

  return n_in;
end;
$function$;


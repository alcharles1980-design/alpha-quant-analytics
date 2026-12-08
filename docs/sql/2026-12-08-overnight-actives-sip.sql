-- overnight-actives v8 (8 Dec 2026, Nasdaq 23/5): the overnight rows count every venue from the session of Mon 7 Dec.
-- The baseline (avg / median of earlier sessions) uses only sessions from 2026-12-07; earlier rows were Blue Ocean only.
-- Revert: 2026-12-08-overnight-actives-sip.revert.sql (the body before, md5 5f9ab4e5532544815dd0307dc0866dba).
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
        -- 23/5 (8 Dec 2026): from the session of Mon 7 Dec the rows count every venue (consolidated tape 9 pm-4 am, with the
        -- 8-9 pm ATS prints it reports at 9 pm); earlier rows are Blue Ocean only (~13% of the night), so they are no baseline.
        and a.session_date >= date '2026-12-07'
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

  -- SKIP UNCHANGED ROWS BEFORE THE INSERT (Nov 25 2026). The ON CONFLICT ... WHERE below skips the update
  -- but still locks every conflicting row, and the lock dirties the page and writes WAL: ~2 MB a call when
  -- almost nothing changed. Rows whose stored values already equal the new ones are dropped here with the
  -- same comparison. Each value is cast to its column's type, which is what the insert would store.
  insert into overnight_actives (
    session_date, ticker, trades, volume, open, high, low, close, vwap, pct_move,
    avg_trades, avg_volume, avg_sessions, rel_trades, rel_volume, is_partial,
    med_trades, med_volume, rel_trades_med, rel_volume_med,
    prev_rth_close, gap_pct, market_cap, ticker_type, updated_at
  )
  with src as (
    select
      a.d::date as session_date,
      a.t::text as ticker,
      a.n::integer as trades,
      a.v::bigint as volume,
      a.o::numeric as open,
      a.h::numeric as high,
      a.l::numeric as low,
      a.c::numeric as close,
      a.vw::numeric as vwap,
      (case when a.o > 0 then (a.c - a.o)/a.o*100 else null end)::numeric as pct_move,
      g.avg_trades::numeric as avg_trades,
      g.avg_volume::numeric as avg_volume,
      coalesce(g.avg_sessions,0)::integer as avg_sessions,
      (case when g.avg_trades > 0 then a.n / g.avg_trades * 100 else null end)::numeric as rel_trades,
      (case when g.avg_volume > 0 then a.v / g.avg_volume * 100 else null end)::numeric as rel_volume,
      partial::boolean as is_partial,
      g.med_trades::numeric as med_trades,
      g.med_volume::numeric as med_volume,
      (case when g.med_trades > 0 then a.n / g.med_trades * 100 else null end)::numeric as rel_trades_med,
      (case when g.med_volume > 0 then a.v / g.med_volume * 100 else null end)::numeric as rel_volume_med,
      nullif(a.pc,'')::numeric as prev_rth_close,
      (case when nullif(a.pc,'')::numeric > 0
            then (a.c - nullif(a.pc,'')::numeric)/nullif(a.pc,'')::numeric*100 else null end)::numeric as gap_pct,
      m.market_cap::numeric as market_cap,
      m.type::text as ticker_type
    from jsonb_to_recordset(rows) as a(t text, d date, o numeric, h numeric, l numeric, c numeric,
                                       vw numeric, v bigint, n int, pc text)
    left join actives_baseline g
      on g.session_type = 'overnight' and g.target_date = td and g.ticker = a.t
    left join market_universe_full m on m.ticker = a.t
    where a.t is not null and a.d = td
  )
  select
    s.session_date, s.ticker, s.trades, s.volume, s.open, s.high, s.low, s.close, s.vwap, s.pct_move,
    s.avg_trades, s.avg_volume, s.avg_sessions, s.rel_trades, s.rel_volume, s.is_partial, s.med_trades,
    s.med_volume, s.rel_trades_med, s.rel_volume_med, s.prev_rth_close, s.gap_pct, s.market_cap,
    s.ticker_type, now()
  from src s
  where not exists (
    select 1 from overnight_actives o
    where o.session_date = s.session_date and o.ticker = s.ticker
      and (
          o.trades, o.volume, o.open, o.high, o.low, o.close, o.vwap, o.pct_move, o.avg_trades, o.avg_volume,
          o.avg_sessions, o.rel_trades, o.rel_volume, o.med_trades, o.med_volume, o.rel_trades_med,
          o.rel_volume_med, o.is_partial, o.prev_rth_close, o.gap_pct, o.market_cap, o.ticker_type)
          is not distinct from
          (
          s.trades, s.volume, s.open, s.high, s.low, s.close, s.vwap, s.pct_move, s.avg_trades, s.avg_volume,
          s.avg_sessions, s.rel_trades, s.rel_volume, s.med_trades, s.med_volume, s.rel_trades_med,
          s.rel_volume_med, s.is_partial, coalesce(s.prev_rth_close, o.prev_rth_close), coalesce(s.gap_pct,
          o.gap_pct), coalesce(s.market_cap, o.market_cap), coalesce(s.ticker_type, o.ticker_type)))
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

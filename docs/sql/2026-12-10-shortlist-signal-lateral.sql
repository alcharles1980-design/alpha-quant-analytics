-- AI Predictor (Most Actives, ★ tab) and its 9:15 / 9:25 ET snapshots (predictor_snapshot_take calls this).
-- 10 Dec 2026 (Albert, 18:21 ET: "Option 1"): same picks, built so it no longer re-ranks 60 days of regular-session
-- history once per candidate. The old 20-session RTH average CTE (row_number over every row of signal_rth_bars) sat on
-- the inner side of a nested loop and ran once per candidate: EXPLAIN on 10 Dec, 162 candidates, 4,092,251 buffers,
-- 9.5 s. Now a lateral lookup of the candidate's own last 20 sessions by the (ticker, trade_date) key.
-- Checked before applying: identical output (every column, same order) to a materialized-CTE copy of the old body on
-- all 22 chain dates since 10 Nov (1,134 rows), and to the live old function for 10 Dec and Mon 7 Dec.
-- Revert: 2026-12-10-shortlist-signal-lateral.revert.sql (the previous definition).
CREATE OR REPLACE FUNCTION public.shortlist_signal(target_date date DEFAULT NULL::date)
 RETURNS TABLE(ticker text, session_date date, am_trd numeric, am_vol numeric, am_gap numeric, ovn_trd numeric, ovn_vol numeric, pm_trd numeric, pm_vol numeric, score numeric, sum_trades numeric, breadth_score numeric, legs_present integer, rth_avg_trades numeric, rth_avg_volume numeric, confidence text, phase text, ovn_partial boolean, pm_partial boolean, price numeric, market_cap numeric, ticker_type text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
 SET statement_timeout TO '20s'
AS $function$
  with ph as (
    select case when extract(hour from (now() at time zone 'America/New_York')) between 4 and 15
                then 'PREMARKET' else 'OVERNIGHT' end p
  ),
  d as (select coalesce(target_date, (select max(session_date) from overnight_actives)) as dt),
  -- The after-market leg is the most recent COMPLETED after-market session strictly BEFORE the
  -- chain date (never `d.dt - 1`: trading days are not calendar days), bounded to 7 days.
  am as (
    select max(session_date) as adt
    from aftermarket_actives
    where session_date < (select dt from d)
      and session_date >= (select dt from d) - 7
  ),
  base as (
    select a.ticker, d.dt as session_date,
           a.rel_trades am_trd, a.rel_volume am_vol, a.gap_pct am_gap,
           o.rel_trades ovn_trd, o.rel_volume ovn_vol,
           p.rel_trades pm_trd, p.rel_volume pm_vol,
           coalesce(o.is_partial,false) ovn_partial, coalesce(p.is_partial,false) pm_partial,
           coalesce(p.close, o.close, a.close) price,
           coalesce(o.market_cap, a.market_cap) market_cap,
           coalesce(o.ticker_type, a.ticker_type) ticker_type,
           r.avg_trd rth_avg_trades, r.avg_vol rth_avg_volume
    from d
    join aftermarket_actives a on a.session_date = (select adt from am)
    left join overnight_actives o on o.ticker = a.ticker and o.session_date = d.dt
    left join premarket_actives p on p.ticker = a.ticker and p.session_date = d.dt
    -- 20-session regular-hours averages for THIS ticker only (10 Dec 2026). The old CTE ranked every row
    -- of signal_rth_bars and the planner re-ran it once per candidate (~160x, 4M buffers, ~9 s a call).
    -- Same numbers: the last 20 sessions before the chain date, by the (ticker, trade_date) key.
    left join lateral (
      select avg(x.trades) as avg_trd, avg(x.volume) as avg_vol
      from (select s.trades, s.volume from signal_rth_bars s
            where s.ticker = a.ticker and s.trade_date < d.dt
            order by s.trade_date desc limit 20) x
    ) r on true
    where a.rel_trades is not null and a.avg_trades >= 100 and a.trades >= 500
      and coalesce(o.market_cap, a.market_cap) >= 0.5e9
      and coalesce(o.ticker_type, a.ticker_type) in ('CS','ADRC')
  ),
  scored as (
    select b.*, ph.p as phase,
      (coalesce(b.am_trd,0)+coalesce(b.ovn_trd,0)+coalesce(b.pm_trd,0))::numeric as raw_sum,
      ((b.am_trd is not null)::int + (b.ovn_trd is not null)::int + (b.pm_trd is not null)::int) as n_legs,
      case when ((b.am_trd is not null)::int + (b.ovn_trd is not null)::int + (b.pm_trd is not null)::int) >= 2
           then greatest(least(b.am_trd, b.ovn_trd, b.pm_trd), 1)
           else 1 end::numeric as min_present
    from base b cross join ph
  )
  select ticker, session_date,
         round(am_trd), round(am_vol), round(am_gap,2),
         round(ovn_trd), round(ovn_vol), round(pm_trd), round(pm_vol),
         round(least(100::numeric, greatest(0::numeric,
           ((ln(greatest(raw_sum*sqrt(min_present),1)) - ln(200))/(ln(500000)-ln(200))*100)::numeric)),1),
         round(raw_sum), round(raw_sum*sqrt(min_present)), n_legs,
         round(rth_avg_trades), round(rth_avg_volume),
         case
           when am_trd >= 500 and coalesce(ovn_trd,0) >= 200 and not ovn_partial then 'CONFIRMED'
           when am_trd >= 500 and ovn_partial then 'BUILDING'
           when am_trd >= 500 then 'WATCH'
           when coalesce(ovn_trd,0) >= 200 then 'OVN-ONLY'
           else 'LOW' end,
         phase, ovn_partial, pm_partial, price, market_cap, ticker_type
  from scored
  where raw_sum > 200
  order by raw_sum*sqrt(min_present) desc
  limit 60;
$function$;

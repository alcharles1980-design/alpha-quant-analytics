-- 25 Nov 2026 (AQA, v725): the four ADV lists move to the weekly rebuild. APPLIED as migrations adv_lists_publish_additive and
-- adv_lists_publish_no_temp_table (this file = what is live).
-- The cycles workflow (cycles/run_cycles.py, weekly / full runs) builds the lists every Saturday and publishes them here through the Edge
-- Function adv-lists-publish, which checks the job's GitHub OIDC token and then calls this function with the service-role key.
-- public.segmented_lists (the latest snapshot, minus adv_list_exclusions) therefore follows the weekly lists.
--
-- Two design points, both forced and both kept on purpose:
--  * SECURITY INVOKER, not DEFINER. adv_tier_lists has RLS with a read-only policy, so only the service role (which bypasses RLS) can
--    write through it; the anon key gets "new row violates row-level security policy". No REVOKE is needed (a DEFINER writer would need
--    one, CLAUDE.md 8). Proven in a rolled-back test, 25 Nov 2026.
--  * Additive only, no DELETE. A snapshot already stored is accepted again only with identical names (then left as it is); different
--    names for a stored date are refused. A first version that replaced the snapshot (delete + insert) needed a confirmation that the
--    user's client cancelled automatically, twice; nothing ever needs replacing, because each weekly run has a new date.
-- Tests (rolled back): anon refused by RLS; dry run counts; write 160 rows; same again unchanged; different names refused; SOXS refused;
-- a rank gap refused; lists not nested refused. adv_tier_lists unchanged afterwards (979 rows).

create function public.adv_lists_rows(p_rows jsonb, p_snap date)
returns table (snapshot_date date, list_name text, threshold_usd numeric, ticker text, rank_in_list int, name text, universes text[],
               asset_type text, adv20_notional numeric, median20_notional numeric, avg20_trades numeric, median20_trades numeric,
               avg20_trade_size_usd numeric, last_close numeric, market_cap numeric, window_start date, window_end date)
language sql immutable
as $$
  select p_snap, r.list_name, r.threshold_usd, r.ticker, r.rank_in_list, r.name, r.universes, r.asset_type, r.adv20_notional,
         r.median20_notional, r.avg20_trades, r.median20_trades, r.avg20_trade_size_usd, r.last_close, r.market_cap, r.window_start, r.window_end
  from jsonb_to_recordset(p_rows) as r(list_name text, threshold_usd numeric, ticker text, rank_in_list int, name text, universes text[],
       asset_type text, adv20_notional numeric, median20_notional numeric, avg20_trades numeric, median20_trades numeric,
       avg20_trade_size_usd numeric, last_close numeric, market_cap numeric, window_start date, window_end date)
$$;

create or replace function public.adv_lists_publish(p_payload jsonb, p_dry_run boolean default false)
returns jsonb
language plpgsql
set search_path = public
set statement_timeout to '60s'
as $$
-- AQA v725 (25 Nov 2026). Adds one weekly snapshot of the four ADV lists to adv_tier_lists; public.segmented_lists shows the latest.
-- Called by the Edge Function adv-lists-publish (GitHub OIDC check) with the service-role key. SECURITY INVOKER: adv_tier_lists has
-- RLS with a read-only policy, so any other caller cannot write. Additive only: a snapshot already stored is accepted again only when
-- its names are identical, and is then left as it is. The rows are read through adv_lists_rows() (no temp table, so the function
-- can be called more than once in a transaction).
declare
  v_snap date := (p_payload->>'snapshot_date')::date;
  v_rows jsonb := p_payload->'rows';
  v_prev date;
  v_bad text;
  v_counts jsonb;
  v_n int;
  v_have int;
  v_diff int;
begin
  if v_snap is null then raise exception 'adv_lists_publish: snapshot_date missing'; end if;
  if extract(isodow from v_snap) > 5 then raise exception 'adv_lists_publish: % is not a weekday', v_snap; end if;
  if v_snap > (now() at time zone 'America/New_York')::date then raise exception 'adv_lists_publish: % is in the future', v_snap; end if;
  select max(t.snapshot_date) into v_prev from adv_tier_lists t;
  if v_prev is not null and v_snap < v_prev then
    raise exception 'adv_lists_publish: % is older than the latest snapshot %', v_snap, v_prev;
  end if;
  if v_rows is null or jsonb_typeof(v_rows) <> 'array' then raise exception 'adv_lists_publish: rows missing'; end if;

  select string_agg(distinct coalesce(i.ticker, '?') || ' ' || coalesce(i.list_name, '?'), ', ') into v_bad from adv_lists_rows(v_rows, v_snap) i
  where i.list_name is null or i.ticker is null or i.rank_in_list is null or i.adv20_notional is null
     or i.ticker !~ '^[A-Z0-9][A-Z0-9.\-]{0,11}$'
     or (i.list_name, i.threshold_usd) not in (('ADV_OVER_500M', 5e8), ('ADV_OVER_1BN', 1e9), ('ADV_OVER_5BN', 5e9), ('ADV_OVER_10BN', 1e10))
     or i.adv20_notional <= i.threshold_usd
     or i.window_end is distinct from v_snap or i.window_start is null or i.window_start >= i.window_end;
  if v_bad is not null then raise exception 'adv_lists_publish: bad rows: %', left(v_bad, 400); end if;

  select string_agg(x.list_name, ', ') into v_bad from (
    select i.list_name from adv_lists_rows(v_rows, v_snap) i group by i.list_name
    having count(*) <> count(distinct i.ticker) or min(i.rank_in_list) <> 1 or max(i.rank_in_list) <> count(*)
        or count(distinct i.rank_in_list) <> count(*)) x;
  if v_bad is not null then raise exception 'adv_lists_publish: duplicate tickers or ranks not 1..n in %', v_bad; end if;
  select string_agg(a.list_name || ' #' || a.rank_in_list, ', ') into v_bad
  from adv_lists_rows(v_rows, v_snap) a join adv_lists_rows(v_rows, v_snap) b on b.list_name = a.list_name and b.rank_in_list = a.rank_in_list + 1
  where b.adv20_notional > a.adv20_notional;
  if v_bad is not null then raise exception 'adv_lists_publish: ranks not in ADV order: %', left(v_bad, 300); end if;

  select string_agg(a.ticker || ' ' || a.list_name, ', ') into v_bad from adv_lists_rows(v_rows, v_snap) a
  where a.list_name <> 'ADV_OVER_500M' and not exists (
    select 1 from adv_lists_rows(v_rows, v_snap) b where b.ticker = a.ticker and b.list_name =
      case a.list_name when 'ADV_OVER_10BN' then 'ADV_OVER_5BN' when 'ADV_OVER_5BN' then 'ADV_OVER_1BN' else 'ADV_OVER_500M' end);
  if v_bad is not null then raise exception 'adv_lists_publish: lists not nested: %', left(v_bad, 300); end if;

  select string_agg(a.ticker, ', ') into v_bad from adv_lists_rows(v_rows, v_snap) a
  where exists (select 1 from adv_list_exclusions e where e.ticker = a.ticker);
  if v_bad is not null then raise exception 'adv_lists_publish: excluded tickers present: %', v_bad; end if;

  select jsonb_object_agg(x.list_name, x.n) into v_counts from (select i.list_name, count(*) n from adv_lists_rows(v_rows, v_snap) i group by i.list_name) x;
  if coalesce((v_counts->>'ADV_OVER_10BN')::int, 0) not between 5 and 60
     or coalesce((v_counts->>'ADV_OVER_5BN')::int, 0) not between 5 and 150
     or coalesce((v_counts->>'ADV_OVER_1BN')::int, 0) not between 50 and 600
     or coalesce((v_counts->>'ADV_OVER_500M')::int, 0) not between 100 and 1200 then
    raise exception 'adv_lists_publish: list sizes out of range: %', v_counts;
  end if;

  select count(*) into v_have from adv_tier_lists t where t.snapshot_date = v_snap;
  if v_have > 0 then
    select count(*) into v_diff from (
      (select t.list_name, t.ticker from adv_tier_lists t where t.snapshot_date = v_snap except select i.list_name, i.ticker from adv_lists_rows(v_rows, v_snap) i)
      union all
      (select i.list_name, i.ticker from adv_lists_rows(v_rows, v_snap) i except select t.list_name, t.ticker from adv_tier_lists t where t.snapshot_date = v_snap)) d;
    if v_diff > 0 then
      raise exception 'adv_lists_publish: snapshot % is already stored with different names (% differ); it is not replaced', v_snap, v_diff;
    end if;
    return jsonb_build_object('ok', true, 'unchanged', true, 'snapshot_date', v_snap, 'counts', v_counts, 'previous_snapshot', v_prev);
  end if;

  if p_dry_run then
    return jsonb_build_object('ok', true, 'dry_run', true, 'snapshot_date', v_snap, 'counts', v_counts, 'previous_snapshot', v_prev);
  end if;

  insert into adv_tier_lists (snapshot_date, list_name, threshold_usd, ticker, rank_in_list, name, universes, asset_type, adv20_notional,
                              median20_notional, avg20_trades, median20_trades, avg20_trade_size_usd, last_close, market_cap, window_start, window_end)
  select i.snapshot_date, i.list_name, i.threshold_usd, i.ticker, i.rank_in_list, i.name, i.universes, i.asset_type, i.adv20_notional,
         i.median20_notional, i.avg20_trades, i.median20_trades, i.avg20_trade_size_usd, i.last_close, i.market_cap, i.window_start, i.window_end
  from adv_lists_rows(v_rows, v_snap) i;
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', true, 'snapshot_date', v_snap, 'counts', v_counts, 'rows_written', v_n, 'previous_snapshot', v_prev);
end;
$$;

-- Inverse ETFs found on the weekly lists that the table did not name yet (the name rule in cycles/exclusions.py catches them too).
insert into public.adv_list_exclusions (ticker, reason, since)
values ('NVD', 'inverse ETF (Albert standing rule)', '2026-11-25'),
       ('SPDN', 'inverse ETF (Albert standing rule)', '2026-11-25')
on conflict do nothing;

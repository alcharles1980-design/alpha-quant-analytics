-- AQA v751 (30 Nov 2026): a 12-month whole-day baseline for Stock Selection's two regime columns
--   Last session × usual   = the last finished session's whole-day true range ÷ usual
--   Current regime × usual = the average whole-day true range since the regime label last changed (up to 20 sessions) ÷ usual
-- usual = the median whole-day true range (each day against its own previous official close) of the last 252 finished sessions.
-- The user's choices (30 Nov 2026, 23:2x ET): baseline = last 12 months, measure = whole-day true range, columns = last session +
-- current label, and a fold-up "Volatility regime" group.
--
-- 1. pc: the previous official close in the row's own price basis (as traded that session: the prior session's close times this
--    session's raw close / adjusted close, adjustment split,spin-off, which is the page's basis). With it a whole-day true range is
--    worked out from the row alone, right across a split or spin-off:  (greatest(wd_h, pc) - least(wd_l, pc)) / pc.
alter table public.wholeday_ranges add column if not exists pc numeric;
alter table public.wholeday_ranges drop constraint if exists wholeday_ranges_pc_pos;
alter table public.wholeday_ranges add constraint wholeday_ranges_pc_pos check (pc is null or pc > 0);

-- 2. The writer accepts pc (checked: > 0 and within 20x of the session's close either way); a row sent without it keeps the stored one.
create or replace function public.wholeday_publish(p_rows jsonb, p_dry_run boolean default false)
 returns jsonb
 language plpgsql
 set search_path to 'public'
 set statement_timeout to '60s'
as $function$
-- AQA v736; v740 adds path5 / sw05 / sw10 / sw15 / sw20 / bars5 (all or none per row; a row sent without them keeps the stored ones);
-- v751 adds pc, the previous official close in this row's price basis (a row sent without it keeps the stored one).
-- Upserts whole-day ranges (one row per ticker and session). SECURITY INVOKER: only the service role (the Edge Function
-- wholeday-publish, after its OIDC check) can write; any other caller is refused by RLS.
declare
  v_bad text;
  v_n int;
  v_dates jsonb;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'wholeday_publish: rows missing'; end if;
  if jsonb_array_length(p_rows) > 5000 then raise exception 'wholeday_publish: more than 5,000 rows in one call'; end if;
  select string_agg(coalesce(r.ticker, '?') || ' ' || coalesce(r.session_date::text, '?'), ', ') into v_bad
  from jsonb_to_recordset(p_rows) as r(ticker text, session_date date, reg_h numeric, reg_l numeric, c numeric, wd_h numeric, wd_l numeric,
       raw_h numeric, raw_l numeric, wd_h_src text, wd_l_src text, wd_h_at timestamptz, wd_l_at timestamptz,
       path5 numeric, sw05 int, sw10 int, sw15 int, sw20 int, bars5 int, pc numeric)
  where r.ticker is null or r.ticker !~ '^[A-Z0-9][A-Z0-9.\-]{0,11}$' or r.session_date is null
     or extract(isodow from r.session_date) > 5 or r.session_date > (now() at time zone 'America/New_York')::date
     or r.reg_h is null or r.reg_l is null or r.c is null or r.wd_h is null or r.wd_l is null or r.raw_h is null or r.raw_l is null
     or not (r.raw_h >= r.wd_h and r.wd_h >= r.reg_h and r.reg_h >= r.reg_l and r.reg_l >= r.wd_l and r.wd_l >= r.raw_l and r.raw_l > 0 and r.c > 0)
     or r.wd_h_src not in ('pre', 'reg', 'post') or r.wd_l_src not in ('pre', 'reg', 'post')
     or (r.wd_h_src = 'reg') <> (r.wd_h = r.reg_h) or (r.wd_l_src = 'reg') <> (r.wd_l = r.reg_l)
     or not coalesce((r.path5 is null and r.sw05 is null and r.sw10 is null and r.sw15 is null and r.sw20 is null and r.bars5 is null)
             or (r.path5 >= 0 and r.sw05 >= 0 and r.sw10 >= 0 and r.sw15 >= 0 and r.sw20 >= 0 and r.bars5 > 0 and r.bars5 <= 200), false)
     or not coalesce(r.pc is null or (r.pc > 0 and r.c / r.pc between 0.05 and 20), false);
  if v_bad is not null then raise exception 'wholeday_publish: bad rows: %', left(v_bad, 400); end if;
  select string_agg(x.k, ', ') into v_bad from (
    select r.ticker || ' ' || r.session_date k from jsonb_to_recordset(p_rows) as r(ticker text, session_date date)
    group by r.ticker, r.session_date having count(*) > 1) x;
  if v_bad is not null then raise exception 'wholeday_publish: duplicate rows: %', left(v_bad, 300); end if;
  select jsonb_object_agg(d, n) into v_dates from (
    select r.session_date d, count(*) n from jsonb_to_recordset(p_rows) as r(session_date date) group by 1 order by 1) y;
  if p_dry_run then return jsonb_build_object('ok', true, 'dry_run', true, 'rows', jsonb_array_length(p_rows), 'dates', v_dates); end if;
  insert into wholeday_ranges as t (ticker, session_date, reg_h, reg_l, c, wd_h, wd_l, raw_h, raw_l, wd_h_src, wd_l_src, wd_h_at, wd_l_at, rule, computed_at,
                                    path5, sw05, sw10, sw15, sw20, bars5, pc)
  select r.ticker, r.session_date, r.reg_h, r.reg_l, r.c, r.wd_h, r.wd_l, r.raw_h, r.raw_l, r.wd_h_src, r.wd_l_src, r.wd_h_at, r.wd_l_at,
         '3 trades or $100k', now(), r.path5, r.sw05, r.sw10, r.sw15, r.sw20, r.bars5, r.pc
  from jsonb_to_recordset(p_rows) as r(ticker text, session_date date, reg_h numeric, reg_l numeric, c numeric, wd_h numeric, wd_l numeric,
       raw_h numeric, raw_l numeric, wd_h_src text, wd_l_src text, wd_h_at timestamptz, wd_l_at timestamptz,
       path5 numeric, sw05 int, sw10 int, sw15 int, sw20 int, bars5 int, pc numeric)
  on conflict (ticker, session_date) do update set reg_h = excluded.reg_h, reg_l = excluded.reg_l, c = excluded.c, wd_h = excluded.wd_h,
     wd_l = excluded.wd_l, raw_h = excluded.raw_h, raw_l = excluded.raw_l, wd_h_src = excluded.wd_h_src, wd_l_src = excluded.wd_l_src,
     wd_h_at = excluded.wd_h_at, wd_l_at = excluded.wd_l_at, rule = excluded.rule, computed_at = excluded.computed_at,
     path5 = coalesce(excluded.path5, t.path5), sw05 = coalesce(excluded.sw05, t.sw05), sw10 = coalesce(excluded.sw10, t.sw10),
     sw15 = coalesce(excluded.sw15, t.sw15), sw20 = coalesce(excluded.sw20, t.sw20), bars5 = coalesce(excluded.bars5, t.bars5),
     pc = coalesce(excluded.pc, t.pc);
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', true, 'rows', v_n, 'dates', v_dates);
end $function$;

-- 3. The reader: per ticker, the median whole-day true range (% of each day's previous official close) over its last p_n stored
--    sessions that carry pc, and how many sessions that was. One row per ticker (~340), well under the 1,000-row cap.
create or replace function public.wholeday_usual(p_n integer default 252)
 returns table(ticker text, usual numeric, n integer, first_d date, last_d date)
 language sql
 stable
 set search_path to 'public'
as $function$
  -- AQA v751. SECURITY INVOKER: reads wholeday_ranges under its RLS read policy.
  with r as (
    select w.ticker, w.session_date, (greatest(w.wd_h, w.pc) - least(w.wd_l, w.pc)) / w.pc * 100 as tr,
           row_number() over (partition by w.ticker order by w.session_date desc) as rn
    from wholeday_ranges w where w.pc > 0)
  select r.ticker, (percentile_cont(0.5) within group (order by r.tr))::numeric, count(*)::int, min(r.session_date), max(r.session_date)
  from r where r.rn <= greatest(1, least(coalesce(p_n, 252), 400))
  group by r.ticker order by r.ticker
$function$;
grant execute on function public.wholeday_usual(integer) to anon, authenticated;

-- 4. Retention: 270 sessions (was 60). The night job keeps the last 260 complete; the page's baseline reads the last 252.
select cron.alter_job(93, command := $cmd$
-- Keep the 270 most recent whole-day sessions (v751, Nov 30 2026; v736 kept 60). Stock Selection's 12-month baseline reads the last 252
-- and the night job keeps 260 complete; counts DISTINCT dates, and raises if more than 270 remain afterwards.
do $$ declare n int; begin
  delete from public.wholeday_ranges where session_date < (select session_date from (select distinct session_date from public.wholeday_ranges) d order by session_date desc offset 269 limit 1);
  select count(distinct session_date) into n from public.wholeday_ranges;
  if n > 270 then raise exception 'wholeday_ranges holds % sessions after cleanup', n; end if;
end $$;
$cmd$);

-- Revert: drop function public.wholeday_usual(integer); restore wholeday_publish from docs/sql/2026-11-28-wholeday-path-swings.sql;
-- alter table public.wholeday_ranges drop column pc; set job 93 back to 60 sessions (offset 59, n > 60).

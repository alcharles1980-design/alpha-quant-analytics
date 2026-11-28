-- 28 Nov 2026 (AQA, v740): back and forth and swings per ADV-list name per finished session, added to wholeday_ranges for Stock
-- Selection's Back-and-forth group. APPLIED as migration wholeday_ranges_path_swings (this file = what is live).
--
-- The user's choice (28 Nov 2026): "option 2" of the overlap-ratio research (research/overlap-ratio/README.md), on the whole day
-- (4 am to 8 pm ET), plus swing columns at 0.5%, 1%, 1.5% and 2%.
--   path5  = distance travelled 4 am - 8 pm in 5-minute steps: |first bar's close - its open| + sum of |close - previous close| over
--            the session's 5-minute SIP bars (adjustment=raw, as traded). The page divides it by the day's confirmed range
--            (wd_h - wd_l) = how many times price walked across its own range.
--   swNN   = number of moves of at least NN/10 % between turning points on the same 5-minute closes (a zigzag: a turning point needs
--            price to come back at least that much from it; the move still running at 8 pm counts too). sw05 = 0.5%, sw10 = 1%,
--            sw15 = 1.5%, sw20 = 2%.
--   bars5  = 5-minute bars in the session (a check: about 192 on a full day, 156 on an early close).
-- Written by the wholeday workflow through wholeday-publish -> wholeday_publish, like the ranges. Null on rows written before v740
-- until the job fills them (it treats a row without path5 as missing).

alter table public.wholeday_ranges
  add column path5 numeric,
  add column sw05 int,
  add column sw10 int,
  add column sw15 int,
  add column sw20 int,
  add column bars5 int,
  add constraint wholeday_ranges_path_swings check (
    (path5 is null and sw05 is null and sw10 is null and sw15 is null and sw20 is null and bars5 is null)
    or (path5 >= 0 and sw05 >= 0 and sw10 >= 0 and sw15 >= 0 and sw20 >= 0 and bars5 > 0));

-- Second migration (wholeday_ranges_path_swings_nullsafe), same day: the check above lets a row with path5 and no swings through
-- (a NULL comparison makes it unknown, and a CHECK passes on unknown); this one makes the six columns all-or-none. The writer's test
-- below uses coalesce(..., false) for the same reason. Found by the rolled-back writer test.
alter table public.wholeday_ranges add constraint wholeday_ranges_path_swings_all check (
  (path5 is null) = (sw05 is null) and (path5 is null) = (sw10 is null) and (path5 is null) = (sw15 is null)
  and (path5 is null) = (sw20 is null) and (path5 is null) = (bars5 is null));

create or replace function public.wholeday_publish(p_rows jsonb, p_dry_run boolean default false)
returns jsonb
language plpgsql
set search_path = public
set statement_timeout to '60s'
as $$
-- AQA v736; v740 adds path5 / sw05 / sw10 / sw15 / sw20 / bars5 (all or none per row; a row sent without them keeps the stored ones).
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
       path5 numeric, sw05 int, sw10 int, sw15 int, sw20 int, bars5 int)
  where r.ticker is null or r.ticker !~ '^[A-Z0-9][A-Z0-9.\-]{0,11}$' or r.session_date is null
     or extract(isodow from r.session_date) > 5 or r.session_date > (now() at time zone 'America/New_York')::date
     or r.reg_h is null or r.reg_l is null or r.c is null or r.wd_h is null or r.wd_l is null or r.raw_h is null or r.raw_l is null
     or not (r.raw_h >= r.wd_h and r.wd_h >= r.reg_h and r.reg_h >= r.reg_l and r.reg_l >= r.wd_l and r.wd_l >= r.raw_l and r.raw_l > 0 and r.c > 0)
     or r.wd_h_src not in ('pre', 'reg', 'post') or r.wd_l_src not in ('pre', 'reg', 'post')
     or (r.wd_h_src = 'reg') <> (r.wd_h = r.reg_h) or (r.wd_l_src = 'reg') <> (r.wd_l = r.reg_l)
     or not coalesce((r.path5 is null and r.sw05 is null and r.sw10 is null and r.sw15 is null and r.sw20 is null and r.bars5 is null)
             or (r.path5 >= 0 and r.sw05 >= 0 and r.sw10 >= 0 and r.sw15 >= 0 and r.sw20 >= 0 and r.bars5 > 0 and r.bars5 <= 200), false);
  if v_bad is not null then raise exception 'wholeday_publish: bad rows: %', left(v_bad, 400); end if;
  select string_agg(x.k, ', ') into v_bad from (
    select r.ticker || ' ' || r.session_date k from jsonb_to_recordset(p_rows) as r(ticker text, session_date date)
    group by r.ticker, r.session_date having count(*) > 1) x;
  if v_bad is not null then raise exception 'wholeday_publish: duplicate rows: %', left(v_bad, 300); end if;
  select jsonb_object_agg(d, n) into v_dates from (
    select r.session_date d, count(*) n from jsonb_to_recordset(p_rows) as r(session_date date) group by 1 order by 1) y;
  if p_dry_run then return jsonb_build_object('ok', true, 'dry_run', true, 'rows', jsonb_array_length(p_rows), 'dates', v_dates); end if;
  insert into wholeday_ranges as t (ticker, session_date, reg_h, reg_l, c, wd_h, wd_l, raw_h, raw_l, wd_h_src, wd_l_src, wd_h_at, wd_l_at, rule, computed_at,
                                    path5, sw05, sw10, sw15, sw20, bars5)
  select r.ticker, r.session_date, r.reg_h, r.reg_l, r.c, r.wd_h, r.wd_l, r.raw_h, r.raw_l, r.wd_h_src, r.wd_l_src, r.wd_h_at, r.wd_l_at,
         '3 trades or $100k', now(), r.path5, r.sw05, r.sw10, r.sw15, r.sw20, r.bars5
  from jsonb_to_recordset(p_rows) as r(ticker text, session_date date, reg_h numeric, reg_l numeric, c numeric, wd_h numeric, wd_l numeric,
       raw_h numeric, raw_l numeric, wd_h_src text, wd_l_src text, wd_h_at timestamptz, wd_l_at timestamptz,
       path5 numeric, sw05 int, sw10 int, sw15 int, sw20 int, bars5 int)
  on conflict (ticker, session_date) do update set reg_h = excluded.reg_h, reg_l = excluded.reg_l, c = excluded.c, wd_h = excluded.wd_h,
     wd_l = excluded.wd_l, raw_h = excluded.raw_h, raw_l = excluded.raw_l, wd_h_src = excluded.wd_h_src, wd_l_src = excluded.wd_l_src,
     wd_h_at = excluded.wd_h_at, wd_l_at = excluded.wd_l_at, rule = excluded.rule, computed_at = excluded.computed_at,
     path5 = coalesce(excluded.path5, t.path5), sw05 = coalesce(excluded.sw05, t.sw05), sw10 = coalesce(excluded.sw10, t.sw10),
     sw15 = coalesce(excluded.sw15, t.sw15), sw20 = coalesce(excluded.sw20, t.sw20), bars5 = coalesce(excluded.bars5, t.bars5);
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', true, 'rows', v_n, 'dates', v_dates);
end $$;

-- v740's read: wholeday_recent plus the path and swing arrays (wholeday_recent stays for v739 and earlier pages).
create function public.wholeday_recent2(p_n int default 22)
returns table (ticker text, d date[], c numeric[], wd_h numeric[], wd_l numeric[], raw_h numeric[], raw_l numeric[],
               wd_h_src text[], wd_l_src text[], wd_h_at timestamptz[], wd_l_at timestamptz[],
               path5 numeric[], sw05 int[], sw10 int[], sw15 int[], sw20 int[])
language sql stable
set search_path = public
as $$
  with dd as (select distinct session_date from wholeday_ranges order by session_date desc limit least(greatest(coalesce(p_n, 22), 1), 60))
  select w.ticker, array_agg(w.session_date order by w.session_date), array_agg(w.c order by w.session_date),
         array_agg(w.wd_h order by w.session_date), array_agg(w.wd_l order by w.session_date),
         array_agg(w.raw_h order by w.session_date), array_agg(w.raw_l order by w.session_date),
         array_agg(w.wd_h_src order by w.session_date), array_agg(w.wd_l_src order by w.session_date),
         array_agg(w.wd_h_at order by w.session_date), array_agg(w.wd_l_at order by w.session_date),
         array_agg(w.path5 order by w.session_date), array_agg(w.sw05 order by w.session_date), array_agg(w.sw10 order by w.session_date),
         array_agg(w.sw15 order by w.session_date), array_agg(w.sw20 order by w.session_date)
  from wholeday_ranges w join dd on dd.session_date = w.session_date
  group by w.ticker order by w.ticker
$$;

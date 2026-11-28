-- 27 Nov 2026 (AQA, v736): whole-day (4 am - 8 pm ET) high and low per ADV-list name per finished session, for Stock Selection's
-- Whole-day ATR group. APPLIED as migration wholeday_ranges (this file = what is live).
--
-- The user's definitions (27 Nov 2026): the whole day = pre-market + regular + after-hours, 4 am to 8 pm ET (overnight not included);
-- a pre-market or after-hours price counts only if at least 3 trades OR at least $100,000 traded at or beyond it ("3 trades or $100k").
-- Trades are read from the SIP tape with odd lots and any print outside its own minute bar left out (what the bars themselves do).
-- Research and the rule's test: research/whole-day-atr/README.md.
--
-- Prices are stored AS TRADED that day (Alpaca adjustment=raw) with the day's raw official close c, so the page can scale them to its
-- split-adjusted history with f = adjusted close / c, which stays right after a later split.
--
-- Written by the GitHub workflow wholeday.yml through the Edge Function wholeday-publish (checks the job's GitHub OIDC token), which
-- calls wholeday_publish with the service-role key. SECURITY INVOKER on an RLS table with a read-only policy: any other key gets
-- "violates row-level security" (the v725 pattern, CLAUDE.md 8). Upsert, no delete; retention is the pg_cron job purge_wholeday_ranges.

create table public.wholeday_ranges (
  ticker text not null,
  session_date date not null,
  reg_h numeric not null,                 -- regular-session high / low and official close (raw daily bar)
  reg_l numeric not null,
  c numeric not null,
  wd_h numeric not null,                  -- confirmed whole-day high / low (raw): the regular one, or a pre-market / after-hours price
  wd_l numeric not null,                  --   with at least 3 trades or $100k at or beyond it
  raw_h numeric not null,                 -- unfiltered whole-day high / low (1-minute bars, 4 am - 8 pm)
  raw_l numeric not null,
  wd_h_src text not null check (wd_h_src in ('pre', 'reg', 'post')),
  wd_l_src text not null check (wd_l_src in ('pre', 'reg', 'post')),
  wd_h_at timestamptz,                    -- first trade at or beyond the confirmed price (null when it is the regular session's)
  wd_l_at timestamptz,
  rule text not null default '3 trades or $100k',
  computed_at timestamptz not null default now(),
  primary key (ticker, session_date),
  constraint wholeday_ranges_order check (raw_h >= wd_h and wd_h >= reg_h and reg_h >= reg_l and reg_l >= wd_l and wd_l >= raw_l and raw_l > 0 and c > 0)
);
create index wholeday_ranges_session on public.wholeday_ranges (session_date);
alter table public.wholeday_ranges enable row level security;
create policy wholeday_ranges_read on public.wholeday_ranges for select to anon, authenticated using (true);

create function public.wholeday_publish(p_rows jsonb, p_dry_run boolean default false)
returns jsonb
language plpgsql
set search_path = public
set statement_timeout to '60s'
as $$
-- AQA v736. Upserts whole-day ranges (one row per ticker and session). SECURITY INVOKER: only the service role (the Edge Function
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
       raw_h numeric, raw_l numeric, wd_h_src text, wd_l_src text, wd_h_at timestamptz, wd_l_at timestamptz)
  where r.ticker is null or r.ticker !~ '^[A-Z0-9][A-Z0-9.\-]{0,11}$' or r.session_date is null
     or extract(isodow from r.session_date) > 5 or r.session_date > (now() at time zone 'America/New_York')::date
     or r.reg_h is null or r.reg_l is null or r.c is null or r.wd_h is null or r.wd_l is null or r.raw_h is null or r.raw_l is null
     or not (r.raw_h >= r.wd_h and r.wd_h >= r.reg_h and r.reg_h >= r.reg_l and r.reg_l >= r.wd_l and r.wd_l >= r.raw_l and r.raw_l > 0 and r.c > 0)
     or r.wd_h_src not in ('pre', 'reg', 'post') or r.wd_l_src not in ('pre', 'reg', 'post')
     or (r.wd_h_src = 'reg') <> (r.wd_h = r.reg_h) or (r.wd_l_src = 'reg') <> (r.wd_l = r.reg_l);
  if v_bad is not null then raise exception 'wholeday_publish: bad rows: %', left(v_bad, 400); end if;
  select string_agg(x.k, ', ') into v_bad from (
    select r.ticker || ' ' || r.session_date k from jsonb_to_recordset(p_rows) as r(ticker text, session_date date)
    group by r.ticker, r.session_date having count(*) > 1) x;
  if v_bad is not null then raise exception 'wholeday_publish: duplicate rows: %', left(v_bad, 300); end if;
  select jsonb_object_agg(d, n) into v_dates from (
    select r.session_date d, count(*) n from jsonb_to_recordset(p_rows) as r(session_date date) group by 1 order by 1) y;
  if p_dry_run then return jsonb_build_object('ok', true, 'dry_run', true, 'rows', jsonb_array_length(p_rows), 'dates', v_dates); end if;
  insert into wholeday_ranges as t (ticker, session_date, reg_h, reg_l, c, wd_h, wd_l, raw_h, raw_l, wd_h_src, wd_l_src, wd_h_at, wd_l_at, rule, computed_at)
  select r.ticker, r.session_date, r.reg_h, r.reg_l, r.c, r.wd_h, r.wd_l, r.raw_h, r.raw_l, r.wd_h_src, r.wd_l_src, r.wd_h_at, r.wd_l_at,
         '3 trades or $100k', now()
  from jsonb_to_recordset(p_rows) as r(ticker text, session_date date, reg_h numeric, reg_l numeric, c numeric, wd_h numeric, wd_l numeric,
       raw_h numeric, raw_l numeric, wd_h_src text, wd_l_src text, wd_h_at timestamptz, wd_l_at timestamptz)
  on conflict (ticker, session_date) do update set reg_h = excluded.reg_h, reg_l = excluded.reg_l, c = excluded.c, wd_h = excluded.wd_h,
     wd_l = excluded.wd_l, raw_h = excluded.raw_h, raw_l = excluded.raw_l, wd_h_src = excluded.wd_h_src, wd_l_src = excluded.wd_l_src,
     wd_h_at = excluded.wd_h_at, wd_l_at = excluded.wd_l_at, rule = excluded.rule, computed_at = excluded.computed_at;
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', true, 'rows', v_n, 'dates', v_dates);
end $$;

-- The page's read: the last p_n sessions, one row per ticker with arrays in date order (about 350 rows, under the 1,000-row cap).
create function public.wholeday_recent(p_n int default 22)
returns table (ticker text, d date[], c numeric[], wd_h numeric[], wd_l numeric[], raw_h numeric[], raw_l numeric[],
               wd_h_src text[], wd_l_src text[], wd_h_at timestamptz[], wd_l_at timestamptz[])
language sql stable
set search_path = public
as $$
  with dd as (select distinct session_date from wholeday_ranges order by session_date desc limit least(greatest(coalesce(p_n, 22), 1), 60))
  select w.ticker, array_agg(w.session_date order by w.session_date), array_agg(w.c order by w.session_date),
         array_agg(w.wd_h order by w.session_date), array_agg(w.wd_l order by w.session_date),
         array_agg(w.raw_h order by w.session_date), array_agg(w.raw_l order by w.session_date),
         array_agg(w.wd_h_src order by w.session_date), array_agg(w.wd_l_src order by w.session_date),
         array_agg(w.wd_h_at order by w.session_date), array_agg(w.wd_l_at order by w.session_date)
  from wholeday_ranges w join dd on dd.session_date = w.session_date
  group by w.ticker order by w.ticker
$$;

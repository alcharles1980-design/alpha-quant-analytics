-- v718 (Nov 24 2026 ET / Nov 25 UTC). Applied through the Supabase connector as two migrations.

-- 1. adv_list_exclusions_read_policy
-- segmented_lists is security_invoker, so its "not in adv_list_exclusions" filter runs as the reader. adv_list_exclusions has RLS on
-- and had no read policy, so for anon/authenticated it looked empty and the five inverse ETFs (SOXS, SQQQ, RWM, PSQ, QID) came through
-- (512 rows instead of 505, measured 25 Nov 2026 02:55 UTC; 505 after). Same read policy as adv_tier_lists.
create policy adv_list_exclusions_read on public.adv_list_exclusions for select to anon, authenticated using (true);

-- 2. stock_selector_views
-- Saved column views for the Stock Selection & Opportunities page. One row per named view: the chosen columns in order (with any
-- renamed headers) and the sort. Written from the browser with the public key; layout only, never data or credentials.
create table public.stock_selector_views (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 60),
  cols jsonb not null default '[]'::jsonb check (jsonb_typeof(cols) = 'array' and jsonb_array_length(cols) <= 120),
  sort jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.stock_selector_views enable row level security;
create policy stock_selector_views_rw on public.stock_selector_views for all to anon, authenticated using (true) with check (true);
grant select, insert, update, delete on public.stock_selector_views to anon, authenticated;

-- 3. Nov 25 2026 03:16 UTC: chop-price-hourly (job 18) limited to weekdays 04:00-19:00 ET (Polygon prices do not move overnight or
--    at weekends; each run rewrote ~2,400 rows, 3.5 MB of WAL). Planned under EXPLAIN first, then:
-- select cron.alter_job(18, command := regexp_replace(command, ';\s*$', '') || E'\n  where extract(isodow from (now() at time zone ''America/New_York'')) between 1 and 5\n    and extract(hour from (now() at time zone ''America/New_York'')) between 4 and 19;  -- ...')
-- from cron.job where jobid = 18;
-- Revert: the same call with the where clause removed (schedule unchanged: '0 * * * *').

-- v748 (Nov 30 2026): earnings dates on Stock Selection. Applied through the Supabase connector as migrations
-- earnings_dates_v748, cached_earnings_rls_v748, cached_earnings_filed_dates_v748, cached_earnings_prev_acc_v748,
-- then the pg_cron job at the end.

-- 1. Yahoo's dates, written by yahoo_ratings.js (the daily 15:40 UTC job) in the same row as the analyst data.
alter table public.yahoo_ratings
  add column if not exists earn_next_start timestamptz,   -- calendarEvents.earnings.earningsDate[0]: next report day (Yahoo's time code: 08:30 ET = before the open, 16:00 ET = after the close)
  add column if not exists earn_next_end   timestamptz,   -- earningsDate[1] when Yahoo gives a window (none seen on Nov 30 2026)
  add column if not exists earn_next_est   boolean,       -- isEarningsDateEstimate
  add column if not exists earn_call_at    timestamptz,   -- earningsCallDate[0]: the LAST call until the next one is scheduled, then the next
  add column if not exists q_earn_ts       timestamptz,   -- v7 quote earningsTimestamp: the LAST report until the next day is set, then the NEXT one
  add column if not exists q_earn_start    timestamptz,
  add column if not exists q_earn_end      timestamptz,
  add column if not exists q_earn_est      boolean;

-- 2. SEC EDGAR's last results 8-K per list stock, written by pipeline.js mode earnings-edgar (earnings_edgar.js).
create table if not exists public.cached_earnings (
  ticker text primary key,
  cik bigint,
  filer text,                 -- us | foreign (6-K / 20-F filer) | none | unknown (no CIK)
  last_at timestamptz,        -- acceptanceDateTime of the newest 8-K with Item 2.02 (UTC)
  last_form text,
  last_acc text,              -- accession number
  last_items text,
  checked_at timestamptz not null default now());
alter table public.cached_earnings add column if not exists prev_at timestamptz;
alter table public.cached_earnings add column if not exists last_filed date, add column if not exists prev_filed date;   -- EDGAR filingDate
alter table public.cached_earnings add column if not exists prev_acc text;
-- the newest 10-Q / 10-K (10-KT): a company that reports a quarter without an Item 2.02 8-K is dated by it (BMNR since Nov 2025)
alter table public.cached_earnings add column if not exists rep_at timestamptz, add column if not exists rep_filed date,
  add column if not exists rep_form text, add column if not exists rep_acc text, add column if not exists rep_period date;
alter table public.cached_earnings enable row level security;
create policy cached_earnings_read on public.cached_earnings for select to anon, authenticated using (true);
create policy cached_earnings_insert on public.cached_earnings for insert to anon, authenticated with check (true);
create policy cached_earnings_update on public.cached_earnings for update to anon, authenticated using (true) with check (true);
-- (no delete policy: the pipeline's anon key can upsert, not delete)

-- 3. Schedule: 9:17 am and 6:17 pm ET on weekdays, both UTC hours, ET-guarded (CLAUDE.md 8y). 9:17 catches the 8-Ks of
-- the before-the-open reports and those accepted after 5:30 pm the evening before (EDGAR publishes them at 6 am);
-- 6:17 pm catches the after-the-close ones accepted up to 5:30 pm (CB 5:24 pm, RKT 5:19 pm on their last reports).
select cron.schedule('pipeline-earnings-edgar', '17 13,14,22,23 * * 1-5',
  $$select ops.dispatch_workflow('pipeline.yml', '{"mode":"earnings-edgar","tickers":"ALL"}'::jsonb)
  where extract(hour from (now() at time zone 'America/New_York')) in (9, 18);  -- DST guard (v748): scheduled in both UTC hours, runs only at 9:17 and 18:17 ET$$);
-- revert: select cron.unschedule('pipeline-earnings-edgar');

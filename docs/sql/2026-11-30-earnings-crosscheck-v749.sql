-- v749 (30 Nov 2026): the earnings-date cross-check. Applied through the Supabase connector as migrations
-- app_config_validate_finnhub and earnings_crosscheck_v749, then the pg_cron job at the end.

-- 1. The Finnhub key (free plan) is stored in app_config as finnhub_api_key (owner-only; get_app_client_keys does not return it;
--    ops.app_config_history keeps every change). ops.app_config_validate gained its format rule:
--      when 'finnhub_api_key' then ok := v ~ '^[a-z0-9]{20}([a-z0-9]{20})?$';
--        want := 'a Finnhub key (20 or 40 lowercase letters and digits)';
--    (the whole function is in docs/sql/2026-11-29-app-config-validate.sql plus this branch).

-- 2. What each source says about the list stocks' earnings dates, written by the Edge Function earnings-crosscheck with the
--    service-role key; read by Stock Selection with the public key.
create table if not exists public.earnings_crosscheck (
  ticker text primary key,
  checked_at timestamptz not null,
  fh_start date,            -- the earliest day Finnhub's free plan returned (its past reports start about the 1st of the previous month)
  fh_n int,                 -- Finnhub entries for this stock in the window read (today - 62 days to today + 130)
  fh_last date, fh_last_hour text, fh_last_eps numeric,    -- Finnhub's latest past report with results (hour: bmo / amc / dmh / null)
  fh_next date, fh_next_hour text,                         -- Finnhub's next date (dates within 30 days after the last report dropped)
  fh_drop date,             -- the first dropped Finnhub date: a day set before an early report (CrowdStrike's 1 Dec 2026)
  ann_date date, ann_sess text, ann_at timestamptz, ann_src text, ann_head text, ann_url text,   -- the company's announcement of its next report day (Alpaca news)
  page_last date, page_last_how text, last_v text, last_n int, last_checks jsonb,   -- the page's Last earnings at check time and the verdict
  page_next date, page_next_ann boolean, next_v text, next_n int, next_checks jsonb, -- the page's Next earnings and the verdict
  alert text                -- why the stock needs a look, or null
);
alter table public.earnings_crosscheck enable row level security;
create policy earnings_crosscheck_read on public.earnings_crosscheck for select to anon, authenticated using (true);
-- no insert / update / delete policy: only the service role (the Edge Function) writes

-- 3. Schedule: Mondays, Wednesdays and Fridays at 16:47 UTC (11:47 am EST / 12:47 pm EDT): after the 9:17 ET EDGAR run and the
--    15:40 UTC Yahoo run in both seasons; minute 47 is clear of db-watchdog (*/3), alert-dispatcher (*/5) and nvda-switch (46, 48).
--    The function checks x-dispatch-secret against app_config.dispatch_secret, read here in SQL.
select cron.schedule('earnings-crosscheck', '47 16 * * 1,3,5',
  $$select net.http_post(url := 'https://haeqzegdlwryvaecanrn.supabase.co/functions/v1/earnings-crosscheck', body := '{}'::jsonb,
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-dispatch-secret', (select value from public.app_config where key = 'dispatch_secret')),
      timeout_milliseconds := 140000)$$);
-- revert: select cron.unschedule('earnings-crosscheck'); drop table public.earnings_crosscheck; delete the function earnings-crosscheck.

-- A run by hand (the reply lands in net._http_response; read it in a separate statement, never with pg_sleep, CLAUDE.md 5.2b):
--   select net.http_post(url := '.../functions/v1/earnings-crosscheck', body := '{"dry_run":true}'::jsonb,
--     headers := jsonb_build_object('Content-Type','application/json','x-dispatch-secret',(select value from public.app_config where key='dispatch_secret')),
--     timeout_milliseconds := 140000);

-- Revert of 2026-12-02-stock-selection-own-lists-v757.sql. First put the jobs back on segmented_lists (git revert of the v757 commit
-- for wholeday/wholeday.py, yahoo_ratings.js, pipeline.js, earnings_edgar.js and the earnings-crosscheck Edge Function), or they fail
-- reading the view. Copy the names out first if they matter: select * from public.stock_selector_names.
select cron.unschedule('tracked-fill');
-- data_freshness: run the v756 definition again (docs/sql/2026-12-02-data-freshness-v756.sql, "create or replace function
-- public.data_freshness" through its "end $$;", then its revoke / grant lines).
drop function if exists ops.tracked_fill(timestamptz, boolean);
drop function if exists ops.tracked_fill_untried(text, text[], timestamptz);
drop table if exists ops.tracked_fill_log;
drop view if exists public.stock_selection_names;
drop trigger if exists stock_selector_names_check on public.stock_selector_names;
drop function if exists ops.stock_selector_names_check();
drop table if exists public.stock_selector_names;

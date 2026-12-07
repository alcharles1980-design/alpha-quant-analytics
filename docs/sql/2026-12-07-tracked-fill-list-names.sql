-- 7 Dec 2026 (AQA, v763 check-over): ops.tracked_fill also fills the whole-day ranges and the usual day of LIST names.
-- Found while checking v762: the Saturday list rebuild (cycles.yml, 13:11 UTC) added MDB, IAU, CAH and SN, and none had whole-day rows,
-- because tracked_fill (v757) looked only at names off the lists and the nightly whole-day run is Tue-Sat 01:23 UTC: their Whole-day ATR,
-- Close -> next-day high and x-usual columns would have stayed blank until Monday night. (Filled by hand at 07:31 UTC: wholeday.yml run
-- 47772443742, 1,040 rows, then ops.wholeday_usual_refresh().)
-- Change: steps 1 (whole-day ranges) and 2 (usual day) look at every page name (v_page); steps 3-6 (Yahoo, SEC, TipRanks, cross-check)
-- keep the names off the lists, whose own daily runs already read every page name. Revert: the v757 definition,
-- docs/sql/2026-12-02-stock-selection-own-lists-v757.sql (the function is unchanged there).
create or replace function ops.tracked_fill(p_now timestamptz default now(), p_act boolean default true)
returns table(src text, tickers text[], action text, note text)
language plpgsql security definer set search_path = public, ops as $$
#variable_conflict use_column
declare
  FUNDS constant text[] := array['ETF', 'ETV', 'ETN', 'ETS', 'FUND'];
  u_hm int := (extract(hour from p_now at time zone 'UTC') * 60 + extract(minute from p_now at time zone 'UTC'))::int;
  u_dow int := extract(isodow from p_now at time zone 'UTC')::int;
  e_hm int := (extract(hour from p_now at time zone 'America/New_York') * 60 + extract(minute from p_now at time zone 'America/New_York'))::int;
  e_dow int := extract(isodow from p_now at time zone 'America/New_York')::int;
  v_all text[]; v_stk text[]; v_page text[]; v_miss text[]; v_lat date; v_rid bigint;
  run_of constant text := 'a %s run is going';
begin
  select coalesce(array_agg(t.ticker order by t.ticker), '{}'),
         coalesce(array_agg(t.ticker order by t.ticker) filter (where coalesce(t.asset_type, '') <> all (FUNDS)), '{}')
    into v_all, v_stk from public.stock_selection_names t where not t.on_lists;
  -- v763: the whole-day ranges and the usual day (steps 1-2) for every name on the page, so a name the Saturday list rebuild adds is
  -- filled within the hour instead of at the next nightly run (Tue-Sat 01:23 UTC: Monday night). Yahoo, SEC, TipRanks and the
  -- cross-check (steps 3-6) stay for the names off the lists: their own runs read every page name daily or on weekdays.
  select coalesce(array_agg(distinct t.ticker), '{}') into v_page from public.stock_selection_names t;
  if p_act then delete from ops.tracked_fill_log l where l.at < p_now - interval '60 days'; end if;
  if cardinality(v_page) = 0 then return; end if;
  if u_hm >= 120 and u_hm < 165 then
    src := 'all'; tickers := v_page; action := 'wait'; note := 'nothing starts 02:00-02:45 UTC (the database freeze window)'; return next; return;
  end if;

  -- 1. whole-day ranges: a name with no row for the latest stored session
  v_lat := (select max(w.session_date) from wholeday_ranges w);
  v_miss := ops.tracked_fill_untried('wholeday', array(select x from unnest(v_page) x
              where not exists (select 1 from wholeday_ranges w where w.ticker = x and w.session_date = v_lat)), p_now);
  if cardinality(v_miss) > 0 then
    src := 'wholeday'; tickers := v_miss;
    if exists (select 1 from workflow_dispatch_log d where d.workflow = 'wholeday.yml' and d.at > p_now - interval '10 minutes') then
      action := 'wait'; note := 'a whole-day run started in the last 10 minutes';
    else
      action := 'start'; note := 'wholeday.yml (fills every name it is missing)';
      if p_act then
        v_rid := ops.dispatch_workflow('wholeday.yml', '{}'::jsonb);
        insert into ops.tracked_fill_log (at, src, tickers, how, req_id) values (p_now, 'wholeday', v_miss, 'wholeday.yml', v_rid);
      end if;
    end if;
    return next;
  end if;

  -- 2. the usual day: a name whose whole-day rows the latest refresh of the cache does not cover, or covers in part
  select coalesce(array_agg(w.ticker order by w.ticker), '{}') into v_miss
    from (select w.ticker, least(count(*), 252)::int as n, max(w.session_date) as last_d from wholeday_ranges w
           where w.ticker = any (v_page) and w.pc > 0 group by w.ticker) w
    left join (select c.ticker, c.n, c.last_d from wholeday_usual_cache c
                where c.refreshed_at = (select max(c2.refreshed_at) from wholeday_usual_cache c2)) c on c.ticker = w.ticker
   where c.ticker is null or c.n <> w.n or c.last_d <> w.last_d;
  if cardinality(v_miss) > 0 then
    src := 'usual'; tickers := v_miss;
    if exists (select 1 from pipeline_status ps where ps.mode = 'wholeday' and ps.status = 'running' and ps.updated_at > p_now - interval '15 minutes') then
      action := 'wait'; note := 'the whole-day run is still writing';
    elsif exists (select 1 from ops.tracked_fill_log l where l.src = 'usual' and l.at > p_now - interval '30 minutes') then
      action := 'wait'; note := 'refreshed in the last 30 minutes';
    else
      action := 'start'; note := 'ops.wholeday_usual_refresh()';
      if p_act then
        perform ops.wholeday_usual_refresh();
        insert into ops.tracked_fill_log (at, src, tickers, how) values (p_now, 'usual', v_miss, 'ops.wholeday_usual_refresh()');
      end if;
    end if;
    return next;
  end if;

  -- 3. Yahoo (analysts and the next earnings date): a stock with no row
  v_miss := ops.tracked_fill_untried('yahoo', array(select x from unnest(v_stk) x
              where not exists (select 1 from yahoo_ratings y where y.ticker in (x, replace(x, '.', '-')))), p_now);
  if cardinality(v_miss) > 0 then
    src := 'yahoo'; tickers := v_miss;
    if exists (select 1 from pipeline_status ps where ps.mode = 'yahoo-ratings' and ps.status = 'running' and ps.updated_at > p_now - interval '15 minutes') then
      action := 'wait'; note := format(run_of, 'Yahoo');
    elsif u_hm >= 15 * 60 + 10 and u_hm < 15 * 60 + 40 then
      action := 'wait'; note := 'the daily Yahoo run (15:40 UTC) is due within 30 minutes';
    else
      action := 'start'; note := 'pipeline.yml yahoo-ratings';
      if p_act then
        v_rid := ops.dispatch_workflow('pipeline.yml', jsonb_build_object('mode', 'yahoo-ratings', 'tickers', array_to_string(v_miss, ',')));
        insert into ops.tracked_fill_log (at, src, tickers, how, req_id) values (p_now, 'yahoo', v_miss, 'pipeline.yml yahoo-ratings', v_rid);
      end if;
    end if;
    return next;
  end if;

  -- 4. SEC (the last earnings report): a stock with no row
  v_miss := ops.tracked_fill_untried('earnings', array(select x from unnest(v_stk) x
              where not exists (select 1 from cached_earnings e where e.ticker in (x, replace(x, '.', '-')))), p_now);
  if cardinality(v_miss) > 0 then
    src := 'earnings'; tickers := v_miss;
    if exists (select 1 from pipeline_status ps where ps.mode = 'earnings-edgar' and ps.status = 'running' and ps.updated_at > p_now - interval '15 minutes') then
      action := 'wait'; note := format(run_of, 'SEC');
    elsif e_dow <= 5 and ((e_hm >= 8 * 60 + 47 and e_hm < 9 * 60 + 17) or (e_hm >= 17 * 60 + 47 and e_hm < 18 * 60 + 17)) then
      action := 'wait'; note := 'the SEC read (9:17 am and 6:17 pm ET) is due within 30 minutes';
    else
      action := 'start'; note := 'pipeline.yml earnings-edgar';
      if p_act then
        v_rid := ops.dispatch_workflow('pipeline.yml', jsonb_build_object('mode', 'earnings-edgar', 'tickers', array_to_string(v_miss, ',')));
        insert into ops.tracked_fill_log (at, src, tickers, how, req_id) values (p_now, 'earnings', v_miss, 'pipeline.yml earnings-edgar', v_rid);
      end if;
    end if;
    return next;
  end if;

  -- 5. TipRanks: a stock with no row (TipRanks has none for some; such a name is asked again at most once in 20 hours)
  v_miss := ops.tracked_fill_untried('tipranks', array(select x from unnest(v_stk) x
              where not exists (select 1 from tipranks_cache t where t.ticker in (x, replace(x, '.', '-')))), p_now);
  if cardinality(v_miss) > 0 then
    src := 'tipranks'; tickers := v_miss;
    if exists (select 1 from pipeline_status ps where ps.mode = 'tipranks-sync' and ps.status = 'running' and ps.updated_at > p_now - interval '15 minutes') then
      action := 'wait'; note := format(run_of, 'TipRanks');
    elsif u_dow <= 5 and u_hm >= 15 * 60 + 40 and u_hm < 16 * 60 + 10 then
      action := 'wait'; note := 'the TipRanks sync (16:10 UTC on weekdays) is due within 30 minutes';
    else
      action := 'start'; note := 'tipranks-pipeline.yml for these names';
      if p_act then
        v_rid := ops.dispatch_workflow('tipranks-pipeline.yml', jsonb_build_object('tickers', array_to_string(v_miss, ',')));
        insert into ops.tracked_fill_log (at, src, tickers, how, req_id) values (p_now, 'tipranks', v_miss, 'tipranks-pipeline.yml', v_rid);
      end if;
    end if;
    return next;
  end if;

  -- 6. the earnings cross-check: a stock with no row that SEC or Yahoo has a row for (something to check against)
  v_miss := ops.tracked_fill_untried('crosscheck', array(select x from unnest(v_stk) x
              where not exists (select 1 from earnings_crosscheck c where c.ticker = x)
                and (exists (select 1 from cached_earnings e where e.ticker in (x, replace(x, '.', '-')))
                     or exists (select 1 from yahoo_ratings y where y.ticker in (x, replace(x, '.', '-'))))), p_now);
  if cardinality(v_miss) > 0 then
    src := 'crosscheck'; tickers := v_miss;
    if exists (select 1 from pipeline_status ps where ps.mode = 'earnings-crosscheck' and ps.status = 'running' and ps.updated_at > p_now - interval '15 minutes') then
      action := 'wait'; note := format(run_of, 'cross-check');
    elsif u_dow in (1, 3, 5) and u_hm >= 16 * 60 + 17 and u_hm < 16 * 60 + 47 then
      action := 'wait'; note := 'the cross-check (16:47 UTC Mon, Wed, Fri) is due within 30 minutes';
    else
      action := 'start'; note := 'Edge Function earnings-crosscheck for these names';
      if p_act then
        v_rid := net.http_post(url := 'https://haeqzegdlwryvaecanrn.supabase.co/functions/v1/earnings-crosscheck',
          body := jsonb_build_object('tickers', to_jsonb(v_miss)),
          headers := jsonb_build_object('Content-Type', 'application/json', 'x-dispatch-secret', (select value from public.app_config where key = 'dispatch_secret')),
          timeout_milliseconds := 140000);
        insert into ops.tracked_fill_log (at, src, tickers, how, req_id) values (p_now, 'crosscheck', v_miss, 'earnings-crosscheck', v_rid);
      end if;
    end if;
    return next;
  end if;
end $$;
-- v757 (Dec 2 2026): Stock Selection's own lists, user request 2 Dec 2026 03:12 ET:
--   * Other ("other shortlisted stocks"): names that are not on the four ADV lists, added and removed on the page, and worked out
--     like list names: the jobs that store whole-day ranges and the usual day, analysts, earnings dates and share counts read every
--     name on the page (public.stock_selection_names) instead of the lists alone;
--   * Shortlist: any names (from the lists, Other or neither), a short view of preferred stocks.
-- One table written from the page with the public key (insert / delete only), a check on every insert, a view of every name the
-- page shows for the jobs, and a catch-up (ops.tracked_fill, pg_cron job tracked-fill every 15 minutes) that starts the jobs for a
-- name just added, so its stored figures appear within about an hour instead of the next night.
-- Applied in steps: PART A1 (new objects) and A2 (data_freshness) before the app (nothing changes for the lists while Other and the
-- Shortlist are empty), PART B with the app (the usual day's version carries a count; the catch-up is scheduled). Revert: 2026-12-02-stock-selection-own-lists-v757.revert.sql

-- ======================================== PART A1 ========================================

create table if not exists public.stock_selector_names (
  list     text not null,
  ticker   text not null,
  name     text,
  added_at timestamptz not null default now(),
  constraint stock_selector_names_pkey primary key (list, ticker),
  constraint stock_selector_names_list_chk check (list in ('other', 'shortlist')),
  constraint stock_selector_names_ticker_chk check (ticker ~ '^[A-Z]{1,6}([.][A-Z]{1,2})?$'),
  constraint stock_selector_names_name_chk check (name is null or length(name) <= 200)
);
comment on table public.stock_selector_names is 'v757: Stock Selection''s own lists: other = names not on the four ADV lists (worked out like list names), shortlist = any names. Written from the page with the public key (insert / delete); ops.stock_selector_names_check runs on every insert.';
alter table public.stock_selector_names enable row level security;
create policy stock_selector_names_read on public.stock_selector_names for select to anon, authenticated using (true);
create policy stock_selector_names_add on public.stock_selector_names for insert to anon, authenticated with check (true);
create policy stock_selector_names_remove on public.stock_selector_names for delete to anon, authenticated using (true);
revoke all on public.stock_selector_names from anon, authenticated;
grant select, insert, delete on public.stock_selector_names to anon, authenticated;

-- every insert: Alpaca's form of the ticker (BRK-B and BRK/B become BRK.B), no inverse fund (the standing rule: inverse funds are left
-- out of every list), Other only for names not on the four lists, at most 100 names a list. The page checks the ticker with Alpaca
-- (a US-listed security it has data for) before it inserts; these are the rules the database can check itself.
create or replace function ops.stock_selector_names_check() returns trigger
language plpgsql security definer set search_path = public, ops as $$
declare
  INV constant text := '(^|[^a-z])(bear|inverse|ultrashort|proshares short|ultrapro short|[0-9]+x short|short (qqq|s&p|russell|dow))([^a-z]|$)';
  v_band text; v_name text; v_type text; v_n int;
begin
  new.ticker := translate(upper(btrim(coalesce(new.ticker, ''))), '-/', '..');
  if new.ticker !~ '^[A-Z]{1,6}([.][A-Z]{1,2})?$' then
    raise exception using errcode = 'check_violation',
      message = format('Not added: "%s" is not a ticker (letters, with a share class after a dot, like BRK.B).', left(new.ticker, 24));
  end if;
  new.name := nullif(left(btrim(coalesce(new.name, '')), 200), '');
  new.added_at := coalesce(new.added_at, now());
  select m.name, m.type into v_name, v_type from market_universe_full m where m.ticker = new.ticker;
  -- the page's rule (SS_INV): the name test applies to funds only (it would catch Build-A-Bear otherwise), or to a name of unknown type
  if exists (select 1 from adv_list_exclusions e where e.ticker = new.ticker)
     or ((v_type is null or v_type in ('ETF', 'ETV', 'ETN', 'ETS', 'FUND')) and coalesce(v_name, new.name, '') ~* INV) then
    raise exception using errcode = 'check_violation',
      message = format('Not added: %s is an inverse fund, and inverse funds are left out of every list.', new.ticker);
  end if;
  if new.list = 'other' then
    select case min(s.list_order) when 1 then '$10bn+' when 2 then '$5bn–10bn' when 3 then '$1bn–5bn' when 4 then '$500m–1bn' end
      into v_band from segmented_lists s where s.ticker = new.ticker;
    if v_band is not null then
      raise exception using errcode = 'check_violation',
        message = format('Not added: %s is on the lists already (the %s band), so it shows there.', new.ticker, v_band);
    end if;
  end if;
  select count(*) into v_n from stock_selector_names x where x.list = new.list;
  if v_n >= 100 then
    raise exception using errcode = 'check_violation',
      message = format('Not added: %s holds 100 names, the most it can (remove one first).', case new.list when 'other' then 'Other' else 'the Shortlist' end);
  end if;
  return new;
end $$;
revoke all on function ops.stock_selector_names_check() from public, anon, authenticated;
create trigger stock_selector_names_check before insert on public.stock_selector_names
  for each row execute function ops.stock_selector_names_check();

-- every name Stock Selection shows: the four lists, then the Other and Shortlist names that are not on them (type and name from
-- market_universe_full, else the name Alpaca gave when it was added). The jobs read this instead of segmented_lists.
create or replace view public.stock_selection_names with (security_invoker = true) as
  with l as (select distinct on (s.ticker) s.ticker, s.asset_type, s.name from public.segmented_lists s order by s.ticker, s.list_order)
  select l.ticker, l.asset_type, l.name, true as on_lists from l
  union all
  select x.ticker, m.type, coalesce(m.name, x.name), false
    from (select n.ticker, (array_agg(n.name order by n.added_at) filter (where n.name is not null))[1] as name
            from public.stock_selector_names n group by n.ticker) x
    left join public.market_universe_full m on m.ticker = x.ticker
   where not exists (select 1 from l where l.ticker = x.ticker);
comment on view public.stock_selection_names is 'v757: every name Stock Selection shows (the four ADV lists, then its Other and Shortlist names not on them), one row each. Read by the whole-day, Yahoo, TipRanks, SEC, cross-check and sector-refresh jobs.';
revoke all on public.stock_selection_names from anon, authenticated;   -- Supabase's default grants give a new view every privilege
grant select on public.stock_selection_names to anon, authenticated, service_role;

-- the catch-up: what it started, so a source starts at most once per name in 20 hours
create table if not exists ops.tracked_fill_log (
  id      bigserial primary key,
  at      timestamptz not null default now(),
  src     text not null,
  tickers text[] not null,
  how     text not null,
  req_id  bigint
);
comment on table ops.tracked_fill_log is 'v757: each start ops.tracked_fill made for names just added to Stock Selection''s Other or Shortlist (kept 60 days).';
create index if not exists tracked_fill_log_src_at on ops.tracked_fill_log (src, at desc);
revoke all on ops.tracked_fill_log from public, anon, authenticated;

-- the names of p_names that p_src has not started in the last 20 hours
create or replace function ops.tracked_fill_untried(p_src text, p_names text[], p_now timestamptz)
returns text[] language sql stable set search_path = ops as $$
  select coalesce(array_agg(x order by x), '{}'::text[]) from unnest(p_names) x
  where not exists (select 1 from ops.tracked_fill_log l where l.src = p_src and x = any (l.tickers) and l.at > p_now - interval '20 hours') $$;
revoke all on function ops.tracked_fill_untried(text, text[], timestamptz) from public, anon, authenticated;

-- A name added to Other or the Shortlist (not on the four lists) is in every nightly and daily job from its next run. This starts
-- them at once for such a name, so its stored figures appear within about an hour: the whole-day ranges (wholeday.yml fills every
-- (name, session) it is missing), then the usual day (ops.wholeday_usual_refresh), Yahoo, SEC and TipRanks for just those names, and
-- the earnings cross-check once SEC or Yahoo has a row. Each source starts at most once per name in 20 hours (the scheduled runs take
-- over after that); nothing starts 02:00-02:45 UTC (the database freeze window), and a source waits while its own run is going or
-- due within 30 minutes (that run includes the name). p_act => false reports what it would do and changes nothing.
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
  v_all text[]; v_stk text[]; v_miss text[]; v_lat date; v_rid bigint;
  run_of constant text := 'a %s run is going';
begin
  select coalesce(array_agg(t.ticker order by t.ticker), '{}'),
         coalesce(array_agg(t.ticker order by t.ticker) filter (where coalesce(t.asset_type, '') <> all (FUNDS)), '{}')
    into v_all, v_stk from public.stock_selection_names t where not t.on_lists;
  if p_act then delete from ops.tracked_fill_log l where l.at < p_now - interval '60 days'; end if;
  if cardinality(v_all) = 0 then return; end if;
  if u_hm >= 120 and u_hm < 165 then
    src := 'all'; tickers := v_all; action := 'wait'; note := 'nothing starts 02:00-02:45 UTC (the database freeze window)'; return next; return;
  end if;

  -- 1. whole-day ranges: a name with no row for the latest stored session
  v_lat := (select max(w.session_date) from wholeday_ranges w);
  v_miss := ops.tracked_fill_untried('wholeday', array(select x from unnest(v_all) x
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
           where w.ticker = any (v_all) and w.pc > 0 group by w.ticker) w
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
revoke all on function ops.tracked_fill(timestamptz, boolean) from public, anon, authenticated;
grant execute on function ops.tracked_fill(timestamptz, boolean) to service_role;

-- ---- PART A2 (its own migration: it replaces an existing function) ----
-- data_freshness: share counts, Yahoo and TipRanks are judged over every name on the page (identical to v756 while Other and the
-- Shortlist hold no names off the lists); a catch-up run for a name just added then moves their version, so an open page reads them.
create or replace function public.data_freshness(p_now timestamptz default now())
returns table(src text, label text, page boolean, sort int, state text, level text, as_of text, ver text, busy boolean,
              expect text, due_at timestamptz, note text, rerun text, schedule text, checked_at timestamptz)
language plpgsql stable security definer
set search_path = public, ops
set statement_timeout = '10s'
as $$
#variable_conflict use_column
declare
  ET constant text := 'America/New_York';
  OKS constant text[] := array['complete', 'completed', 'done', 'ok'];
  r record; f record;
  n_list int; n_have int; n int; n_prev int;
  slot timestamptz; slot2 timestamptz; exp_d date; lat_d date; lat_d2 date; lat_t timestamptz; lat_t2 timestamptz;
  v_state text; v_note text; v_asof text; v_ver text; v_busy boolean; v_due timestamptz; v_exp text; v_level text; v_rerun text;
begin
  select count(distinct s.ticker) into n_list from segmented_lists s;
  for r in select * from ops.freshness_rules fr order by fr.sort loop
    v_state := 'ok'; v_note := null; v_asof := null; v_ver := null; v_due := null; v_exp := null; v_rerun := null;
    v_busy := r.mode is not null and exists (select 1 from pipeline_status ps where ps.mode = r.mode and ps.status = 'running'
                                             and ps.updated_at > p_now - interval '15 minutes');

    if r.src = 'lists' then
      slot := ops.last_slot(p_now - interval '75 minutes', time '13:11', array[6], 'UTC');
      exp_d := (select max(c.d) from ops.market_calendar c where c.d < (slot at time zone ET)::date);
      lat_d := (select max(a.snapshot_date) from adv_tier_lists a);
      v_ver := lat_d::text; v_asof := ops.d_fmt(lat_d); v_exp := exp_d::text; v_due := slot + interval '75 minutes';
      if lat_d is null or lat_d < exp_d then v_state := 'late';
        v_note := 'the Saturday rebuild should have published the lists of ' || ops.d_fmt(exp_d) || ' by ' || ops.et_fmt(v_due); end if;

    elsif r.src = 'shares' then
      slot := ops.last_slot(p_now - interval '45 minutes', time '02:45', array[2,3,4,5,6], 'UTC');
      select count(*), count(*) filter (where m.updated_at >= slot - interval '2 minutes'), max(m.updated_at)
        into n_have, n, lat_t
        from stock_selection_names l join market_universe_full m on m.ticker = l.ticker;   -- v757: every name on Stock Selection (the lists, Other, Shortlist)
      v_ver := floor(extract(epoch from lat_t))::bigint::text; v_asof := ops.et_fmt(lat_t); v_exp := slot::text; v_due := slot + interval '45 minutes';
      if n = 0 then v_state := 'late';
        v_note := 'the nightly refresh due by ' || ops.et_fmt(v_due) || ' has not written them';
      elsif n < 0.95 * n_have then v_state := 'partial';
        v_note := 'only ' || n || ' of ' || n_have || ' names refreshed since ' || ops.et_fmt(slot); end if;

    elsif r.src = 'wholeday' then
      slot := ops.last_slot(p_now - interval '30 minutes', time '01:23', array[2,3,4,5,6], 'UTC');
      exp_d := ops.last_session(slot, time '20:00');
      lat_d := (select max(w.session_date) from wholeday_ranges w);
      n := (select count(*) from wholeday_ranges w where w.session_date = exp_d);
      n_prev := (select count(*) from wholeday_ranges w where w.session_date = lat_d);
      v_ver := lat_d::text || '/' || n_prev; v_asof := ops.d_fmt(lat_d); v_exp := exp_d::text; v_due := slot + interval '30 minutes';
      if lat_d is null or lat_d < exp_d then v_state := 'late';
        v_note := ops.d_fmt(exp_d) || ' not stored yet (due by ' || ops.et_fmt(v_due) || ')';
      elsif n < 0.95 * n_list then v_state := 'partial';
        v_note := ops.d_fmt(exp_d) || ' stored for ' || n || ' of ' || n_list || ' names'; end if;

    elsif r.src = 'usual' then
      lat_d := (select max(w.session_date) from wholeday_ranges w);
      lat_t := (select max(w.computed_at) from wholeday_ranges w where w.session_date = lat_d);
      lat_d2 := (select max(u.last_d) from wholeday_usual_cache u where u.refreshed_at = (select max(u2.refreshed_at) from wholeday_usual_cache u2));
      v_ver := lat_d2::text; v_asof := 'to ' || ops.d_fmt(lat_d2); v_exp := lat_d::text; v_due := lat_t + interval '45 minutes';
      if (lat_d2 is null or lat_d2 < lat_d) and p_now > lat_t + interval '45 minutes' then v_state := 'late';
        v_note := 'not refreshed with ' || ops.d_fmt(lat_d) || ' (due by ' || ops.et_fmt(v_due) || ')'; end if;

    elsif r.src = 'regime' then
      exp_d := (select max(c.d) from ops.market_calendar c where c.d <= (p_now at time zone ET)::date
                  and ((c.d + time '18:00') at time zone ET) <= p_now);
      select m.asof, m.published_at into lat_d, lat_t from cached_regime_meta m where m.id = 1;
      v_ver := floor(extract(epoch from lat_t))::bigint::text; v_asof := ops.d_fmt(lat_d); v_exp := exp_d::text;
      v_due := (exp_d + time '18:00') at time zone ET;
      if lat_d is null or lat_d < exp_d then v_state := 'late';
        v_note := 'the research lab has not published ' || ops.d_fmt(exp_d) || ' (due by ' || ops.et_fmt(v_due) || ')'; end if;

    elsif r.src in ('yahoo', 'tipranks') then
      if r.src = 'yahoo' then
        slot := ops.last_slot(p_now - interval '45 minutes', time '15:40', array[1,2,3,4,5,6,7], 'UTC'); v_due := slot + interval '45 minutes';
        select count(*), count(*) filter (where y.fetched_at >= slot - interval '2 minutes'), max(y.fetched_at) into n_have, n, lat_t
          from stock_selection_names l join yahoo_ratings y on y.ticker = replace(l.ticker, '.', '-')
         where coalesce(l.asset_type, '') not in ('ETF','ETV','ETN','ETS');   -- v757: every stock on Stock Selection
      else
        slot := ops.last_slot(p_now - interval '200 minutes', time '16:10', array[1,2,3,4,5], 'UTC'); v_due := slot + interval '200 minutes';
        select count(*), count(*) filter (where t.fetched_at >= slot - interval '2 minutes'), max(t.fetched_at) into n_have, n, lat_t
          from stock_selection_names l join tipranks_cache t on t.ticker = l.ticker
         where coalesce(l.asset_type, '') not in ('ETF','ETV','ETN','ETS');   -- v757: every stock on Stock Selection
      end if;
      v_ver := floor(extract(epoch from lat_t))::bigint::text; v_asof := ops.et_fmt(lat_t); v_exp := slot::text;
      if n = 0 then v_state := 'late';
        v_note := 'the run due by ' || ops.et_fmt(v_due) || ' has not written them';
      elsif n < (case when r.src = 'yahoo' then 0.95 else 0.9 end) * n_have then v_state := 'partial';
        v_note := 'only ' || n || ' of ' || n_have || ' stocks read since ' || ops.et_fmt(slot); end if;

    elsif r.src = 'earnings' then
      slot := greatest(ops.last_slot(p_now - interval '30 minutes', time '09:17', array[1,2,3,4,5], ET),
                       ops.last_slot(p_now - interval '30 minutes', time '18:17', array[1,2,3,4,5], ET));
      select count(*), count(*) filter (where e.checked_at >= slot - interval '2 minutes'), max(e.checked_at) into n_have, n, lat_t from cached_earnings e;
      v_ver := floor(extract(epoch from lat_t))::bigint::text; v_asof := ops.et_fmt(lat_t); v_exp := slot::text; v_due := slot + interval '30 minutes';
      if n = 0 then v_state := 'late';
        v_note := 'the SEC read due by ' || ops.et_fmt(v_due) || ' has not run';
      elsif n < 0.95 * n_have then v_state := 'partial';
        v_note := 'only ' || n || ' of ' || n_have || ' stocks read since ' || ops.et_fmt(slot); end if;

    elsif r.src = 'crosscheck' then
      slot := ops.last_slot(p_now - interval '30 minutes', time '16:47', array[1,3,5], 'UTC');
      select count(*), count(*) filter (where x.checked_at >= slot - interval '2 minutes'), max(x.checked_at) into n_have, n, lat_t from earnings_crosscheck x;
      v_ver := floor(extract(epoch from lat_t))::bigint::text; v_asof := ops.et_fmt(lat_t); v_exp := slot::text; v_due := slot + interval '30 minutes';
      if n = 0 then v_state := 'late';
        v_note := 'the cross-check due by ' || ops.et_fmt(v_due) || ' has not run';
      elsif n < 0.95 * n_have then v_state := 'partial';
        v_note := 'only ' || n || ' of ' || n_have || ' stocks checked since ' || ops.et_fmt(slot); end if;

    elsif r.src in ('screener', 'chop') then
      if r.src = 'screener' then
        slot := ops.last_slot(p_now - interval '75 minutes', time '00:30', array[2,3,4,5,6], 'UTC');
        lat_d := (select max(o.scan_date) from cached_oscillation_screener o)::date;   -- scan_date is text (YYYY-MM-DD) in both scan tables
        n := (select count(*) from cached_oscillation_screener o where o.scan_date = lat_d::text);
        n_prev := 2500;
      else
        slot := ops.last_slot(p_now - interval '75 minutes', time '01:30', array[2,3,4,5,6], 'UTC');
        lat_d := (select max(c.scan_date) from cached_chop_screener c)::date;
        n := (select count(*) from cached_chop_screener c where c.scan_date = lat_d::text);
        n_prev := coalesce(nullif((select count(*) from cached_chop_screener c
                             where c.scan_date = (select max(c2.scan_date) from cached_chop_screener c2 where c2.scan_date < lat_d::text)), 0), 2400);
      end if;
      v_due := slot + interval '75 minutes'; v_exp := slot::text; v_ver := lat_d::text || '/' || n; v_asof := ops.d_fmt(lat_d) || ', ' || n || ' rows';
      if not exists (select 1 from pipeline_status ps where ps.mode = r.mode and ps.status = any(OKS) and ps.started_at >= slot - interval '2 minutes') then
        v_state := 'late'; v_note := 'no finished run since ' || ops.et_fmt(slot) || ' (due by ' || ops.et_fmt(v_due) || ')';
      elsif n < (case when r.src = 'screener' then 0.95 else 0.9 end) * n_prev then v_state := 'partial';
        v_note := 'the scan of ' || ops.d_fmt(lat_d) || ' holds ' || n || ' rows (normally about ' || n_prev || ')'; end if;

    elsif r.src = 'cycles' then
      slot := ops.last_slot(p_now - interval '40 minutes', time '02:11', array[2,3,4,5,6], 'UTC');
      exp_d := ops.last_session(slot, time '20:00');
      lat_d := (select max(c.period_end) from cached_cycles_reports c where c.kind = 'day');
      v_ver := lat_d::text; v_asof := ops.d_fmt(lat_d); v_exp := exp_d::text; v_due := slot + interval '40 minutes';
      if lat_d is null or lat_d < exp_d then v_state := 'late';
        v_note := 'the report of ' || ops.d_fmt(exp_d) || ' is missing (due by ' || ops.et_fmt(v_due) || ')'; end if;

    elsif r.src = 'nrs' then
      slot := ops.last_slot(p_now - interval '40 minutes', time '22:40', array[1,2,3,4,5], 'UTC');
      exp_d := (select max(c.d) from ops.market_calendar c where c.d <= (slot at time zone ET)::date);
      lat_d := (select max(x.scan_date) from narrow_range_screener x where x.timeframe = 'D');
      lat_d2 := (select max(x.scan_date) from narrow_range_screener x where x.timeframe = 'H');
      v_ver := lat_d::text || '/' || lat_d2::text; v_asof := ops.d_fmt(least(lat_d, lat_d2)); v_exp := exp_d::text; v_due := slot + interval '40 minutes';
      if least(lat_d, lat_d2) is null or least(lat_d, lat_d2) < exp_d then v_state := 'late';
        v_note := 'the scans of ' || ops.d_fmt(exp_d) || ' are missing (due by ' || ops.et_fmt(v_due) || ')'; end if;

    elsif r.src = 'calendar' then
      lat_d := (select max(c.d) from ops.market_calendar c);
      v_ver := lat_d::text; v_asof := 'to ' || ops.d_fmt(lat_d) || ' ' || to_char(lat_d, 'YYYY'); v_exp := coalesce(lat_d::text, 'empty');
      if lat_d is null or lat_d < (p_now at time zone ET)::date + 60 then v_state := 'late';
        v_note := 'the stored market calendar ends ' || coalesce(lat_d::text, 'empty') || ': refill ops.market_calendar from Alpaca /v2/calendar'; end if;
    end if;

    -- a job of this source still writing: not judged until it stops (a run that stops writing for an hour is marked stopped)
    if v_state <> 'ok' and v_busy then v_state := 'running'; v_note := 'updating now (' || coalesce(v_note, '') || ')'; end if;

    select * into f from ops.freshness_state fs where fs.src = r.src;
    if v_state in ('ok') then v_level := 'green';
    elsif v_state = 'running' then v_level := case when p_now > v_due + interval '3 hours' then 'amber' else 'green' end;
    elsif f.failed_at is not null and f.incident is not distinct from v_exp then v_level := 'red';
    elsif r.kind = 'none' and p_now > v_due + interval '3 hours' then v_level := 'red';
    else v_level := 'amber'; end if;
    if v_state not in ('ok', 'running') then
      v_rerun := case when f.incident is distinct from v_exp then 'checked every 15 minutes'
                      when f.failed_at is not null then 'the automatic re-run ' || coalesce(f.rerun_note, '') || ' did not fix it'
                      when f.rerun_at is not null then 're-run started ' || ops.et_fmt(f.rerun_at)
                      else coalesce(f.rerun_note, 'checked every 15 minutes') end;
    end if;

    src := r.src; label := r.label; page := r.page; sort := r.sort; state := v_state; level := v_level; as_of := v_asof; ver := v_ver;
    busy := v_busy; expect := v_exp; due_at := v_due; note := v_note; rerun := v_rerun; schedule := r.schedule; checked_at := p_now;
    return next;
  end loop;
end $$;



-- ======================================== PART B (with the app) ========================================

-- data_freshness: the usual day's version is 'date/count', so a refresh that adds a name (the catch-up) is read again by the page
-- (v757 reads either form). SEC and the cross-check are judged over the page's names only, as share counts, Yahoo and TipRanks
-- are since A2: a name removed (or gone from the lists at a Saturday rebuild) keeps a row that nothing refreshes, and enough of
-- those would read as a half-finished run. Then the catch-up every 15 minutes, clear of :00 and the */3, */5 and */10 jobs (28 and
-- 58 share the minute with the light */2 level scan overnight).
create or replace function public.data_freshness(p_now timestamptz default now())
returns table(src text, label text, page boolean, sort int, state text, level text, as_of text, ver text, busy boolean,
              expect text, due_at timestamptz, note text, rerun text, schedule text, checked_at timestamptz)
language plpgsql stable security definer
set search_path = public, ops
set statement_timeout = '10s'
as $$
#variable_conflict use_column
declare
  ET constant text := 'America/New_York';
  OKS constant text[] := array['complete', 'completed', 'done', 'ok'];
  r record; f record;
  n_list int; n_have int; n int; n_prev int;
  slot timestamptz; slot2 timestamptz; exp_d date; lat_d date; lat_d2 date; lat_t timestamptz; lat_t2 timestamptz;
  v_state text; v_note text; v_asof text; v_ver text; v_busy boolean; v_due timestamptz; v_exp text; v_level text; v_rerun text;
begin
  select count(distinct s.ticker) into n_list from segmented_lists s;
  for r in select * from ops.freshness_rules fr order by fr.sort loop
    v_state := 'ok'; v_note := null; v_asof := null; v_ver := null; v_due := null; v_exp := null; v_rerun := null;
    v_busy := r.mode is not null and exists (select 1 from pipeline_status ps where ps.mode = r.mode and ps.status = 'running'
                                             and ps.updated_at > p_now - interval '15 minutes');

    if r.src = 'lists' then
      slot := ops.last_slot(p_now - interval '75 minutes', time '13:11', array[6], 'UTC');
      exp_d := (select max(c.d) from ops.market_calendar c where c.d < (slot at time zone ET)::date);
      lat_d := (select max(a.snapshot_date) from adv_tier_lists a);
      v_ver := lat_d::text; v_asof := ops.d_fmt(lat_d); v_exp := exp_d::text; v_due := slot + interval '75 minutes';
      if lat_d is null or lat_d < exp_d then v_state := 'late';
        v_note := 'the Saturday rebuild should have published the lists of ' || ops.d_fmt(exp_d) || ' by ' || ops.et_fmt(v_due); end if;

    elsif r.src = 'shares' then
      slot := ops.last_slot(p_now - interval '45 minutes', time '02:45', array[2,3,4,5,6], 'UTC');
      select count(*), count(*) filter (where m.updated_at >= slot - interval '2 minutes'), max(m.updated_at)
        into n_have, n, lat_t
        from stock_selection_names l join market_universe_full m on m.ticker = l.ticker;   -- v757: every name on Stock Selection (the lists, Other, Shortlist)
      v_ver := floor(extract(epoch from lat_t))::bigint::text; v_asof := ops.et_fmt(lat_t); v_exp := slot::text; v_due := slot + interval '45 minutes';
      if n = 0 then v_state := 'late';
        v_note := 'the nightly refresh due by ' || ops.et_fmt(v_due) || ' has not written them';
      elsif n < 0.95 * n_have then v_state := 'partial';
        v_note := 'only ' || n || ' of ' || n_have || ' names refreshed since ' || ops.et_fmt(slot); end if;

    elsif r.src = 'wholeday' then
      slot := ops.last_slot(p_now - interval '30 minutes', time '01:23', array[2,3,4,5,6], 'UTC');
      exp_d := ops.last_session(slot, time '20:00');
      lat_d := (select max(w.session_date) from wholeday_ranges w);
      n := (select count(*) from wholeday_ranges w where w.session_date = exp_d);
      n_prev := (select count(*) from wholeday_ranges w where w.session_date = lat_d);
      v_ver := lat_d::text || '/' || n_prev; v_asof := ops.d_fmt(lat_d); v_exp := exp_d::text; v_due := slot + interval '30 minutes';
      if lat_d is null or lat_d < exp_d then v_state := 'late';
        v_note := ops.d_fmt(exp_d) || ' not stored yet (due by ' || ops.et_fmt(v_due) || ')';
      elsif n < 0.95 * n_list then v_state := 'partial';
        v_note := ops.d_fmt(exp_d) || ' stored for ' || n || ' of ' || n_list || ' names'; end if;

    elsif r.src = 'usual' then
      lat_d := (select max(w.session_date) from wholeday_ranges w);
      lat_t := (select max(w.computed_at) from wholeday_ranges w where w.session_date = lat_d);
      select max(u.last_d), count(*) into lat_d2, n from wholeday_usual_cache u where u.refreshed_at = (select max(u2.refreshed_at) from wholeday_usual_cache u2);
      v_ver := lat_d2::text || '/' || n; v_asof := 'to ' || ops.d_fmt(lat_d2); v_exp := lat_d::text; v_due := lat_t + interval '45 minutes';
      if (lat_d2 is null or lat_d2 < lat_d) and p_now > lat_t + interval '45 minutes' then v_state := 'late';
        v_note := 'not refreshed with ' || ops.d_fmt(lat_d) || ' (due by ' || ops.et_fmt(v_due) || ')'; end if;

    elsif r.src = 'regime' then
      exp_d := (select max(c.d) from ops.market_calendar c where c.d <= (p_now at time zone ET)::date
                  and ((c.d + time '18:00') at time zone ET) <= p_now);
      select m.asof, m.published_at into lat_d, lat_t from cached_regime_meta m where m.id = 1;
      v_ver := floor(extract(epoch from lat_t))::bigint::text; v_asof := ops.d_fmt(lat_d); v_exp := exp_d::text;
      v_due := (exp_d + time '18:00') at time zone ET;
      if lat_d is null or lat_d < exp_d then v_state := 'late';
        v_note := 'the research lab has not published ' || ops.d_fmt(exp_d) || ' (due by ' || ops.et_fmt(v_due) || ')'; end if;

    elsif r.src in ('yahoo', 'tipranks') then
      if r.src = 'yahoo' then
        slot := ops.last_slot(p_now - interval '45 minutes', time '15:40', array[1,2,3,4,5,6,7], 'UTC'); v_due := slot + interval '45 minutes';
        select count(*), count(*) filter (where y.fetched_at >= slot - interval '2 minutes'), max(y.fetched_at) into n_have, n, lat_t
          from stock_selection_names l join yahoo_ratings y on y.ticker = replace(l.ticker, '.', '-')
         where coalesce(l.asset_type, '') not in ('ETF','ETV','ETN','ETS');   -- v757: every stock on Stock Selection
      else
        slot := ops.last_slot(p_now - interval '200 minutes', time '16:10', array[1,2,3,4,5], 'UTC'); v_due := slot + interval '200 minutes';
        select count(*), count(*) filter (where t.fetched_at >= slot - interval '2 minutes'), max(t.fetched_at) into n_have, n, lat_t
          from stock_selection_names l join tipranks_cache t on t.ticker = l.ticker
         where coalesce(l.asset_type, '') not in ('ETF','ETV','ETN','ETS');   -- v757: every stock on Stock Selection
      end if;
      v_ver := floor(extract(epoch from lat_t))::bigint::text; v_asof := ops.et_fmt(lat_t); v_exp := slot::text;
      if n = 0 then v_state := 'late';
        v_note := 'the run due by ' || ops.et_fmt(v_due) || ' has not written them';
      elsif n < (case when r.src = 'yahoo' then 0.95 else 0.9 end) * n_have then v_state := 'partial';
        v_note := 'only ' || n || ' of ' || n_have || ' stocks read since ' || ops.et_fmt(slot); end if;

    elsif r.src = 'earnings' then
      slot := greatest(ops.last_slot(p_now - interval '30 minutes', time '09:17', array[1,2,3,4,5], ET),
                       ops.last_slot(p_now - interval '30 minutes', time '18:17', array[1,2,3,4,5], ET));
      select count(*), count(*) filter (where e.checked_at >= slot - interval '2 minutes'), max(e.checked_at) into n_have, n, lat_t from cached_earnings e
       where exists (select 1 from stock_selection_names l where replace(l.ticker, '.', '-') = replace(e.ticker, '.', '-'));   -- v757: names on the page only (a name removed or gone from the lists keeps a row nothing refreshes)
      v_ver := floor(extract(epoch from lat_t))::bigint::text; v_asof := ops.et_fmt(lat_t); v_exp := slot::text; v_due := slot + interval '30 minutes';
      if n = 0 then v_state := 'late';
        v_note := 'the SEC read due by ' || ops.et_fmt(v_due) || ' has not run';
      elsif n < 0.95 * n_have then v_state := 'partial';
        v_note := 'only ' || n || ' of ' || n_have || ' stocks read since ' || ops.et_fmt(slot); end if;

    elsif r.src = 'crosscheck' then
      slot := ops.last_slot(p_now - interval '30 minutes', time '16:47', array[1,3,5], 'UTC');
      select count(*), count(*) filter (where x.checked_at >= slot - interval '2 minutes'), max(x.checked_at) into n_have, n, lat_t from earnings_crosscheck x
       where exists (select 1 from stock_selection_names l where l.ticker = x.ticker);   -- v757: names on the page only (as for SEC)
      v_ver := floor(extract(epoch from lat_t))::bigint::text; v_asof := ops.et_fmt(lat_t); v_exp := slot::text; v_due := slot + interval '30 minutes';
      if n = 0 then v_state := 'late';
        v_note := 'the cross-check due by ' || ops.et_fmt(v_due) || ' has not run';
      elsif n < 0.95 * n_have then v_state := 'partial';
        v_note := 'only ' || n || ' of ' || n_have || ' stocks checked since ' || ops.et_fmt(slot); end if;

    elsif r.src in ('screener', 'chop') then
      if r.src = 'screener' then
        slot := ops.last_slot(p_now - interval '75 minutes', time '00:30', array[2,3,4,5,6], 'UTC');
        lat_d := (select max(o.scan_date) from cached_oscillation_screener o)::date;   -- scan_date is text (YYYY-MM-DD) in both scan tables
        n := (select count(*) from cached_oscillation_screener o where o.scan_date = lat_d::text);
        n_prev := 2500;
      else
        slot := ops.last_slot(p_now - interval '75 minutes', time '01:30', array[2,3,4,5,6], 'UTC');
        lat_d := (select max(c.scan_date) from cached_chop_screener c)::date;
        n := (select count(*) from cached_chop_screener c where c.scan_date = lat_d::text);
        n_prev := coalesce(nullif((select count(*) from cached_chop_screener c
                             where c.scan_date = (select max(c2.scan_date) from cached_chop_screener c2 where c2.scan_date < lat_d::text)), 0), 2400);
      end if;
      v_due := slot + interval '75 minutes'; v_exp := slot::text; v_ver := lat_d::text || '/' || n; v_asof := ops.d_fmt(lat_d) || ', ' || n || ' rows';
      if not exists (select 1 from pipeline_status ps where ps.mode = r.mode and ps.status = any(OKS) and ps.started_at >= slot - interval '2 minutes') then
        v_state := 'late'; v_note := 'no finished run since ' || ops.et_fmt(slot) || ' (due by ' || ops.et_fmt(v_due) || ')';
      elsif n < (case when r.src = 'screener' then 0.95 else 0.9 end) * n_prev then v_state := 'partial';
        v_note := 'the scan of ' || ops.d_fmt(lat_d) || ' holds ' || n || ' rows (normally about ' || n_prev || ')'; end if;

    elsif r.src = 'cycles' then
      slot := ops.last_slot(p_now - interval '40 minutes', time '02:11', array[2,3,4,5,6], 'UTC');
      exp_d := ops.last_session(slot, time '20:00');
      lat_d := (select max(c.period_end) from cached_cycles_reports c where c.kind = 'day');
      v_ver := lat_d::text; v_asof := ops.d_fmt(lat_d); v_exp := exp_d::text; v_due := slot + interval '40 minutes';
      if lat_d is null or lat_d < exp_d then v_state := 'late';
        v_note := 'the report of ' || ops.d_fmt(exp_d) || ' is missing (due by ' || ops.et_fmt(v_due) || ')'; end if;

    elsif r.src = 'nrs' then
      slot := ops.last_slot(p_now - interval '40 minutes', time '22:40', array[1,2,3,4,5], 'UTC');
      exp_d := (select max(c.d) from ops.market_calendar c where c.d <= (slot at time zone ET)::date);
      lat_d := (select max(x.scan_date) from narrow_range_screener x where x.timeframe = 'D');
      lat_d2 := (select max(x.scan_date) from narrow_range_screener x where x.timeframe = 'H');
      v_ver := lat_d::text || '/' || lat_d2::text; v_asof := ops.d_fmt(least(lat_d, lat_d2)); v_exp := exp_d::text; v_due := slot + interval '40 minutes';
      if least(lat_d, lat_d2) is null or least(lat_d, lat_d2) < exp_d then v_state := 'late';
        v_note := 'the scans of ' || ops.d_fmt(exp_d) || ' are missing (due by ' || ops.et_fmt(v_due) || ')'; end if;

    elsif r.src = 'calendar' then
      lat_d := (select max(c.d) from ops.market_calendar c);
      v_ver := lat_d::text; v_asof := 'to ' || ops.d_fmt(lat_d) || ' ' || to_char(lat_d, 'YYYY'); v_exp := coalesce(lat_d::text, 'empty');
      if lat_d is null or lat_d < (p_now at time zone ET)::date + 60 then v_state := 'late';
        v_note := 'the stored market calendar ends ' || coalesce(lat_d::text, 'empty') || ': refill ops.market_calendar from Alpaca /v2/calendar'; end if;
    end if;

    -- a job of this source still writing: not judged until it stops (a run that stops writing for an hour is marked stopped)
    if v_state <> 'ok' and v_busy then v_state := 'running'; v_note := 'updating now (' || coalesce(v_note, '') || ')'; end if;

    select * into f from ops.freshness_state fs where fs.src = r.src;
    if v_state in ('ok') then v_level := 'green';
    elsif v_state = 'running' then v_level := case when p_now > v_due + interval '3 hours' then 'amber' else 'green' end;
    elsif f.failed_at is not null and f.incident is not distinct from v_exp then v_level := 'red';
    elsif r.kind = 'none' and p_now > v_due + interval '3 hours' then v_level := 'red';
    else v_level := 'amber'; end if;
    if v_state not in ('ok', 'running') then
      v_rerun := case when f.incident is distinct from v_exp then 'checked every 15 minutes'
                      when f.failed_at is not null then 'the automatic re-run ' || coalesce(f.rerun_note, '') || ' did not fix it'
                      when f.rerun_at is not null then 're-run started ' || ops.et_fmt(f.rerun_at)
                      else coalesce(f.rerun_note, 'checked every 15 minutes') end;
    end if;

    src := r.src; label := r.label; page := r.page; sort := r.sort; state := v_state; level := v_level; as_of := v_asof; ver := v_ver;
    busy := v_busy; expect := v_exp; due_at := v_due; note := v_note; rerun := v_rerun; schedule := r.schedule; checked_at := p_now;
    return next;
  end loop;
end $$;

select cron.schedule('tracked-fill', '13,28,43,58 * * * *', $c$select count(*) from ops.tracked_fill();$c$);

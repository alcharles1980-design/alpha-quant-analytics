-- 9 Dec 2026 (AQA, v767): data_freshness with the Beta return branch. The v762 definition (docs/sql/2026-12-07-choppiness-v762-freshness.sql;
-- live md5 e916a85d85d01863dc1f6532a78ddc04 of pg_get_functiondef, = .claude/skills/stock-selection-page/sql/live_md5.txt at v764, checked
-- before this change) plus the branch below. Revert: apply docs/sql/2026-12-07-choppiness-v762-freshness.sql again.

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

    elsif r.src = 'gamma' then   -- v760: options gamma; each run is due 25 minutes after its slot (ops.gamma_slots), keyed by the ET day
      slot := (select max(x) from generate_series((p_now at time zone ET)::date - 7, (p_now at time zone ET)::date, interval '1 day') dd,
                 ops.gamma_slots(dd::date) x where x + interval '25 minutes' <= p_now);
      select m.made, m.published_at, (m.counts->>'with_figures')::int, (m.counts->>'names')::int into lat_t, lat_t2, n, n_have
        from gamma_meta m where m.k = 'latest';
      v_ver := floor(extract(epoch from lat_t2))::bigint::text; v_asof := ops.et_fmt(lat_t);
      v_exp := ((slot at time zone ET)::date)::text; v_due := slot + interval '25 minutes';
      if slot is not null and (lat_t is null or lat_t < slot - interval '1 minute') then v_state := 'late';
        v_note := 'the run due by ' || ops.et_fmt(v_due) || ' has not published' || coalesce(' (last ' || ops.et_fmt(lat_t) || ')', '');
      elsif n_have > 0 and n < 0.9 * n_have then v_state := 'partial';
        v_note := 'only ' || n || ' of ' || n_have || ' names have figures (the run of ' || ops.et_fmt(lat_t) || ')'; end if;

    elsif r.src = 'choppiness' then   -- v762: choppiness; each run is due 25 minutes after its slot (ops.chop_slots), keyed by the ET day
      slot := (select max(x) from generate_series((p_now at time zone ET)::date - 7, (p_now at time zone ET)::date, interval '1 day') dd,
                 ops.chop_slots(dd::date) x where x + interval '25 minutes' <= p_now);
      select m.made, m.published_at, (m.counts->>'with_figures')::int, (m.counts->>'names')::int into lat_t, lat_t2, n, n_have
        from chop_meta m where m.k = 'latest';
      v_ver := floor(extract(epoch from lat_t2))::bigint::text; v_asof := ops.et_fmt(lat_t);
      v_exp := ((slot at time zone ET)::date)::text; v_due := slot + interval '25 minutes';
      if slot is not null and (lat_t is null or lat_t < slot - interval '1 minute') then v_state := 'late';
        v_note := 'the run due by ' || ops.et_fmt(v_due) || ' has not published' || coalesce(' (last ' || ops.et_fmt(lat_t) || ')', '');
      elsif n_have > 0 and n < 0.9 * n_have then v_state := 'partial';
        v_note := 'only ' || n || ' of ' || n_have || ' names have figures (the run of ' || ops.et_fmt(lat_t) || ')'; end if;

    elsif r.src = 'beta' then   -- v767: Beta return, with the cycles nightly run (02:11 UTC Tue-Sat); the bot day ends at 20:00 ET
      slot := ops.last_slot(p_now - interval '40 minutes', time '02:11', array[2,3,4,5,6], 'UTC');
      exp_d := ops.last_session(slot, time '20:00');
      lat_d := (select max(b.session) from beta_returns b);
      n := (select count(*) from beta_returns b where b.session = exp_d and b.sym in (select x.ticker from stock_selection_names x));
      n_have := (select count(distinct x.ticker) from stock_selection_names x);
      lat_t := (select m.published_at from beta_meta m where m.k = 'latest');
      v_ver := floor(extract(epoch from lat_t))::bigint::text; v_asof := ops.d_fmt(lat_d); v_exp := exp_d::text; v_due := slot + interval '40 minutes';
      if lat_d is null or lat_d < exp_d then v_state := 'late';
        v_note := 'the bot day of ' || ops.d_fmt(exp_d) || ' is not stored yet (due by ' || ops.et_fmt(v_due) || ')';
      elsif n < 0.9 * n_have then v_state := 'partial';
        v_note := ops.d_fmt(exp_d) || ' stored for ' || n || ' of ' || n_have || ' names'; end if;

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

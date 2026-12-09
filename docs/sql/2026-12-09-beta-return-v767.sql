-- 9 Dec 2026 (AQA, v767): Beta return for Stock Selection. Albert, 8 Dec 2026 23:32 ET: "add a new metric and simulation ... called
-- beta return. Increment 0.50% and profit taker of 1.5 based on buying $500 per range"; his choices: Stock Selection, the last session
-- and the previous day, the cycles bot's 8 pm -> 8 pm ET day, the cell shows the return % and the cycles.
--
-- Computed by cycles/beta_rank.py (the cycles bot simulator botsim.py, unchanged, with increment 0.5%, profit taker 1.5%, $500 a level)
-- inside the cycles workflow (cycles.yml: the nightly run, and mode=beta on its own), for every name Stock Selection shows and the last
-- two finished bot days. Written only through the Edge Function beta-publish (checks the job's GitHub OIDC token, audience aqa-beta,
-- workflow cycles.yml on main), which calls beta_publish with the service-role key. SECURITY INVOKER on RLS tables with read-only
-- policies (the v725 / v736 / v760 / v762 pattern, CLAUDE.md 8). Additive: nothing is deleted by the writer; purge_beta_returns keeps
-- 60 sessions.

create table public.beta_returns (
  sym text not null,
  session date not null,                  -- the bot day 20:00 ET the evening before -> 20:00 ET on this date
  net numeric,                            -- (profit - fees) / exposure; null when exposure < $250 (or err)
  ret numeric,                            -- profit / exposure (before fees)
  cycles int,                             -- completed buy-then-sell round trips (sold inside the bot day)
  profit numeric,                         -- $ realised by those cycles
  fees numeric,                           -- $0.005 per share sold
  exposure numeric,                       -- $ in use, time-weighted over the 24 hours
  peak numeric,                           -- most $ held at the end of any minute
  open_lots int,                          -- lots still held at 20:00
  open_cost numeric,
  unreal numeric,                         -- their paper P&L at the last price
  first_px numeric, last_px numeric, low_px numeric, high_px numeric,
  bars int, levels int,
  start_t timestamp, end_t timestamp,     -- first and last 1-minute bar of the bot day (ET wall clock)
  note text,                              -- e.g. a split that took effect on this session
  err text,                               -- why there are no figures (no bars ...)
  run_made timestamptz not null,
  primary key (sym, session),
  constraint beta_returns_one check ((err is null) <> (cycles is null))
);
create index beta_returns_session on public.beta_returns (session);
alter table public.beta_returns enable row level security;
create policy beta_returns_read on public.beta_returns for select to anon, authenticated using (true);

create table public.beta_meta (
  k text primary key default 'latest' check (k = 'latest'),
  made timestamptz not null,
  sessions date[] not null,
  version text,
  settings jsonb,
  counts jsonb,
  seconds numeric,
  published_at timestamptz not null default now()
);
alter table public.beta_meta enable row level security;
create policy beta_meta_read on public.beta_meta for select to anon, authenticated using (true);

create function public.beta_publish(p_meta jsonb, p_rows jsonb, p_dry_run boolean default false)
returns jsonb
language plpgsql
set search_path = public
set statement_timeout to '60s'
as $$
-- AQA v767. One Beta run: its meta and one row per (name, bot day). SECURITY INVOKER: only the service role (the Edge Function
-- beta-publish, after its OIDC check) can write; any other caller is refused by RLS.
declare
  v_made timestamptz;
  v_sess date[];
  v_bad text;
  v_n int;
  v_today date := (now() at time zone 'America/New_York')::date;
begin
  if p_meta is null or jsonb_typeof(p_meta) <> 'object' then raise exception 'beta_publish: meta missing'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'beta_publish: rows missing'; end if;
  if jsonb_array_length(p_rows) > 3000 then raise exception 'beta_publish: more than 3,000 rows in one call'; end if;
  v_made := (p_meta->>'made')::timestamptz;
  if v_made is null or v_made > now() + interval '5 minutes' or v_made < now() - interval '6 hours' then
    raise exception 'beta_publish: meta.made % is not a current run', v_made; end if;
  if coalesce(jsonb_typeof(p_meta->'sessions'), '') <> 'array' or jsonb_array_length(p_meta->'sessions') = 0 then
    raise exception 'beta_publish: meta.sessions missing'; end if;
  select array_agg(x::date order by x::date) into v_sess from jsonb_array_elements_text(p_meta->'sessions') x;
  if exists (select 1 from unnest(v_sess) d where d > v_today or extract(isodow from d) > 5) then
    raise exception 'beta_publish: sessions % include a future day or a weekend', v_sess; end if;
  select string_agg(coalesce(x.sym, '?') || ' ' || coalesce(x.session::text, '?'), ', ') into v_bad
  from jsonb_to_recordset(p_rows) as x(sym text, session date, err text, net numeric, ret numeric, cycles int, profit numeric, fees numeric,
       exposure numeric, peak numeric, open_lots int, open_cost numeric, first_px numeric, last_px numeric, low_px numeric, high_px numeric, bars int)
  where x.sym is null or x.sym !~ '^[A-Z0-9][A-Z0-9.\-]{0,11}$' or x.session is null or not (x.session = any (v_sess))
     or (x.err is null) = (x.cycles is null)
     or (x.err is null and (x.cycles < 0 or coalesce(x.profit, -1) < 0 or coalesce(x.fees, -1) < 0 or coalesce(x.exposure, -1) < 0
         or coalesce(x.peak, -1) < 0 or coalesce(x.open_lots, -1) < 0 or coalesce(x.open_cost, -1) < 0 or coalesce(x.first_px, 0) <= 0
         or coalesce(x.last_px, 0) <= 0 or coalesce(x.low_px, 0) <= 0 or x.low_px > x.high_px or coalesce(x.bars, 0) < 10
         or (x.ret is null) <> (x.exposure < 250) or (x.net is null) <> (x.ret is null)
         or (x.ret is not null and (abs(x.ret * x.exposure - x.profit) > 0.01 or abs(x.net * x.exposure - (x.profit - x.fees)) > 0.01))));
         -- coalesce: a missing value gives null, and a null test would let the row through (CLAUDE.md 5.4, v740, v762)
  if v_bad is not null then raise exception 'beta_publish: bad rows: %', left(v_bad, 400); end if;
  select string_agg(y.k, ', ') into v_bad from (
    select x.sym || ' ' || x.session as k from jsonb_to_recordset(p_rows) as x(sym text, session date) group by x.sym, x.session having count(*) > 1) y;
  if v_bad is not null then raise exception 'beta_publish: duplicate rows: %', left(v_bad, 300); end if;
  if p_dry_run then
    return jsonb_build_object('ok', true, 'dry_run', true, 'rows', jsonb_array_length(p_rows),
      'with_figures', (select count(*) from jsonb_to_recordset(p_rows) as x(err text) where x.err is null));
  end if;
  insert into beta_returns as t (sym, session, net, ret, cycles, profit, fees, exposure, peak, open_lots, open_cost, unreal,
                                 first_px, last_px, low_px, high_px, bars, levels, start_t, end_t, note, err, run_made)
  select x.sym, x.session, x.net, x.ret, x.cycles, x.profit, x.fees, x.exposure, x.peak, x.open_lots, x.open_cost, x.unreal,
         x.first_px, x.last_px, x.low_px, x.high_px, x.bars, x.levels, x.start_t, x.end_t, x.note, x.err, v_made
  from jsonb_to_recordset(p_rows) as x(sym text, session date, net numeric, ret numeric, cycles int, profit numeric, fees numeric, exposure numeric,
       peak numeric, open_lots int, open_cost numeric, unreal numeric, first_px numeric, last_px numeric, low_px numeric, high_px numeric,
       bars int, levels int, start_t timestamp, end_t timestamp, note text, err text)
  on conflict (sym, session) do update set
    net = excluded.net, ret = excluded.ret, cycles = excluded.cycles, profit = excluded.profit, fees = excluded.fees, exposure = excluded.exposure,
    peak = excluded.peak, open_lots = excluded.open_lots, open_cost = excluded.open_cost, unreal = excluded.unreal, first_px = excluded.first_px,
    last_px = excluded.last_px, low_px = excluded.low_px, high_px = excluded.high_px, bars = excluded.bars, levels = excluded.levels,
    start_t = excluded.start_t, end_t = excluded.end_t, note = excluded.note, err = excluded.err, run_made = excluded.run_made
  where excluded.err is null or t.cycles is null;          -- a run that could not read a name keeps figures stored before for that day
  get diagnostics v_n = row_count;
  insert into beta_meta as m (k, made, sessions, version, settings, counts, seconds, published_at)
  values ('latest', v_made, v_sess, p_meta->>'version', p_meta->'settings', p_meta->'counts', (p_meta->>'seconds')::numeric, now())
  on conflict (k) do update set made = excluded.made, sessions = excluded.sessions, version = excluded.version, settings = excluded.settings,
    counts = excluded.counts, seconds = excluded.seconds, published_at = excluded.published_at;
  return jsonb_build_object('ok', true, 'rows', v_n, 'made', v_made, 'sessions', to_jsonb(v_sess));
end $$;
revoke all on function public.beta_publish(jsonb, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.beta_publish(jsonb, jsonb, boolean) to service_role;

-- The page's read: one JSON value (meta, the two newest stored bot days, and one array per (name, day) on the page), so the 1,000-row
-- cap never applies; its own time limit (PostgREST applies a function's statement_timeout to the call, CLAUDE.md 5.2).
create function public.beta_read()
returns jsonb
language sql stable
set search_path = public
set statement_timeout to '15s'
as $$
  with s as (select distinct b.session from beta_returns b order by b.session desc limit 2)
  select jsonb_build_object(
    'meta', (select to_jsonb(m) - 'k' from beta_meta m where k = 'latest'),
    'sessions', coalesce((select jsonb_agg(s.session order by s.session) from s), '[]'::jsonb),
    'rows', coalesce((select jsonb_agg(jsonb_build_array(b.sym, b.session, b.net, b.ret, b.cycles, b.profit, b.fees, b.exposure, b.peak,
                        b.open_lots, b.open_cost, b.unreal, b.first_px, b.last_px, b.low_px, b.high_px, b.start_t, b.end_t, b.note, b.err,
                        b.run_made, b.bars) order by b.sym, b.session)
                      from beta_returns b where b.session in (select s.session from s)
                       and b.sym in (select n.ticker from stock_selection_names n)), '[]'::jsonb))
$$;

-- Retention: 60 bot days (the page reads the newest two). Raises if more remain afterwards, so a failure shows in cron.job_run_details.
select cron.schedule('purge_beta_returns', '51 3 * * *', $c$
do $p$ begin
  delete from public.beta_returns where session < (select min(d) from (select distinct session d from public.beta_returns order by 1 desc limit 60) x);
  if (select count(distinct session) from public.beta_returns) > 60 then raise exception 'purge_beta_returns: more than 60 sessions remain'; end if;
end $p$;
$c$);


-- ======================================== PART B (applied after the first published run) ========================================

insert into ops.freshness_rules (src, sort, label, page, mode, kind, wf, inputs, heavy, budget_min, schedule)
values ('beta', 17, 'Beta return', true, 'cycles', 'gh', 'cycles.yml', '{"mode":"beta"}'::jsonb, false, 30,
        'nightly with the cycles reports at 9:11 pm ET (10:11 in summer), Mon-Fri sessions (the bot day ends at 8 pm ET)');

-- data_freshness: the v762 definition plus the beta branch: docs/sql/2026-12-09-beta-return-v767-freshness.sql (revert = the v762 file,
-- docs/sql/2026-12-07-choppiness-v762-freshness.sql).

-- Names added on the page (Other, Shortlist) or by the Saturday list rebuild: a page name with no row for the newest stored bot day
-- starts cycles.yml mode=beta (all names, the last two bot days), at most once a name in 20 hours, never 02:00-02:45 UTC, not while a
-- cycles run is going or due within 30 minutes. Called with ops.tracked_fill() by the tracked-fill cron job.
create function ops.tracked_fill_beta(p_now timestamptz default now(), p_act boolean default true)
returns table(src text, tickers text[], action text, note text)
language plpgsql
security definer
set search_path = public, ops
as $$
#variable_conflict use_column
declare
  u_hm int := (extract(hour from p_now at time zone 'UTC') * 60 + extract(minute from p_now at time zone 'UTC'))::int;
  u_dow int := extract(isodow from p_now at time zone 'UTC')::int;
  v_lat date; v_miss text[]; v_rid bigint;
begin
  v_lat := (select max(b.session) from beta_returns b);
  if v_lat is null then return; end if;
  v_miss := ops.tracked_fill_untried('beta', array(select distinct t.ticker from stock_selection_names t
              where not exists (select 1 from beta_returns b where b.sym = t.ticker and b.session = v_lat)), p_now);
  if cardinality(v_miss) = 0 then return; end if;
  src := 'beta'; tickers := v_miss;
  if u_hm >= 120 and u_hm < 165 then
    action := 'wait'; note := 'nothing starts 02:00-02:45 UTC (the database freeze window)';
  elsif exists (select 1 from pipeline_status ps where ps.mode = 'cycles' and ps.status = 'running' and ps.updated_at > p_now - interval '15 minutes') then
    action := 'wait'; note := 'a cycles run is going';
  elsif exists (select 1 from workflow_dispatch_log d where d.workflow = 'cycles.yml' and d.at > p_now - interval '30 minutes') then
    action := 'wait'; note := 'a cycles run started in the last 30 minutes';
  elsif (u_dow between 2 and 6 and u_hm >= 101 and u_hm < 131) or (u_dow = 6 and u_hm >= 761 and u_hm < 791) then
    action := 'wait'; note := 'the cycles run (02:11 UTC Tue-Sat, 13:11 UTC Sat) is due within 30 minutes';
  else
    action := 'start'; note := 'cycles.yml mode=beta (every page name, the last two bot days)';
    if p_act then
      v_rid := ops.dispatch_workflow('cycles.yml', '{"mode":"beta"}'::jsonb);
      insert into ops.tracked_fill_log (at, src, tickers, how, req_id) values (p_now, 'beta', v_miss, 'cycles.yml beta', v_rid);
    end if;
  end if;
  return next;
end $$;
revoke all on function ops.tracked_fill_beta(timestamptz, boolean) from public, anon, authenticated;
grant execute on function ops.tracked_fill_beta(timestamptz, boolean) to service_role;

-- the tracked-fill job runs both (the command was: select count(*) from ops.tracked_fill();)
select cron.alter_job((select jobid from cron.job where jobname = 'tracked-fill'),
  command := 'select (select count(*) from ops.tracked_fill()) + (select count(*) from ops.tracked_fill_beta());');

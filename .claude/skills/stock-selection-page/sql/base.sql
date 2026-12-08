-- Stock Selection page: the database objects that predate the docs/sql/ change files.
-- Dumped from the live database (project haeqzegdlwryvaecanrn) on 7 Dec 2026 with pg_get_viewdef / pg_get_functiondef and the
-- catalogue; only the shape of the objects, no data and no keys. Step 1 of sql/MANIFEST.md. Triggers that call ops functions
-- (app_config audit / validate / no-truncate, tipranks_strip_unread) are created by their own change files (MANIFEST 10 and 19).

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- ---------------------------------------------------------------------------------------------------------------------------
-- keys: read by the app and the jobs through get_app_client_keys (the Alpaca pair, the GitHub token); everything else stays
-- server-side. RLS forced, no policy: only the owner and the service role read it.
create table if not exists public.app_config (
  key text not null,
  value text not null,
  updated_at timestamp with time zone default now(),
  constraint app_config_pkey primary key (key)
);
alter table public.app_config enable row level security;
alter table public.app_config force row level security;

create or replace function public.get_app_client_keys()
 returns table(key text, value text)
 language sql
 security definer
 set search_path to 'public'
as $function$
  select c.key, c.value
  from app_config c
  where c.key in ('alpaca_key', 'alpaca_secret', 'github_pat');
$function$;

create or replace function public.set_app_client_key(p_key text, p_value text)
 returns boolean
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if p_key not in ('alpaca_key', 'alpaca_secret', 'github_pat') then
    raise exception 'key % is not settable via this function', p_key;
  end if;
  insert into app_config (key, value, updated_at)
  values (p_key, p_value, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  return true;
end;
$function$;
-- Both stay executable by anon (the app reads its keys with the public key: a known open item, CLAUDE.md §10). The other keys are
-- typed by the user: update app_config / insert ... for finnhub_api_key, dispatch_secret (64 hex), ops_ntfy_topic, regime_writer_sha256.

-- phone push (ntfy); owner and service role only
create or replace function public.ops_push(p_title text, p_body text, p_priority text default 'high'::text)
 returns text
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
-- Phone push via ntfy (https://ntfy.sh): set app_config.ops_ntfy_topic to an unguessable topic and
-- subscribe to it in the ntfy app. No topic configured -> nothing is sent (caller still logs).
declare topic text := (select value from app_config where key = 'ops_ntfy_topic');
begin
  if topic is null or length(topic) < 12 then return 'no push channel configured'; end if;
  perform net.http_post(url := 'https://ntfy.sh/',   -- JSON publish goes to the ROOT URL; posting JSON to /<topic> sends it as raw text
    body := jsonb_build_object('topic', topic, 'title', p_title, 'message', p_body, 'priority',
            case p_priority when 'urgent' then 5 when 'high' then 4 else 3 end, 'tags', jsonb_build_array('warning')),
    headers := jsonb_build_object('Content-Type','application/json'), timeout_milliseconds := 10000);
  return 'push queued';
end $function$;
revoke execute on function public.ops_push(text, text, text) from public, anon, authenticated;
grant execute on function public.ops_push(text, text, text) to service_role;

-- ---------------------------------------------------------------------------------------------------------------------------
-- job progress (every pipeline job writes a row; RLS off: the jobs write with the anon key)
create table if not exists public.pipeline_status (
  id bigserial primary key,
  run_id text not null unique,
  ticker text,
  mode text not null,
  status text default 'running'::text not null,
  current_day text,
  current_stage text,
  progress_pct integer default 0,
  days_total integer default 0,
  days_processed integer default 0,
  days_skipped integer default 0,
  days_error integer default 0,
  total_ticks bigint default 0,
  message text,
  started_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);

-- ---------------------------------------------------------------------------------------------------------------------------
-- the four ADV lists: one row per (snapshot, list, ticker); written only through adv_lists_publish (service role)
create table if not exists public.adv_tier_lists (
  snapshot_date date not null,
  list_name text not null,
  threshold_usd numeric not null,
  ticker text not null,
  rank_in_list integer not null,
  name text,
  universes text[],
  asset_type text,
  adv20_notional numeric,
  median20_notional numeric,
  avg20_trades numeric,
  median20_trades numeric,
  avg20_trade_size_usd numeric,
  last_close numeric,
  market_cap numeric,
  window_start date,
  window_end date,
  created_at timestamp with time zone default now() not null,
  path_er_20d double precision,
  path_pdr_range_20d double precision,
  path_pdr_net_20d double precision,
  path_chop_20d double precision,
  path_window text,
  constraint adv_tier_lists_pkey primary key (snapshot_date, list_name, ticker),
  constraint adv_tier_lists_list_name_check check (list_name = any (array['ADV_OVER_500M'::text, 'ADV_OVER_1BN'::text, 'ADV_OVER_5BN'::text, 'ADV_OVER_10BN'::text]))
);
alter table public.adv_tier_lists enable row level security;
create policy adv_tier_lists_read on public.adv_tier_lists as permissive for select to anon, authenticated using (true);

-- inverse funds never on the lists (the view drops them; the page and the cycles kit drop them again)
create table if not exists public.adv_list_exclusions (
  ticker text not null,
  reason text not null,
  since date not null,
  constraint adv_list_exclusions_pkey primary key (ticker)
);
alter table public.adv_list_exclusions enable row level security;
-- the policy that lets the public key see it (the view below is security_invoker: CLAUDE.md §8) is created by
-- docs/sql/2026-11-25-stock-selector-views.sql (MANIFEST 7); without it the inverse ETFs come through for the page.
insert into public.adv_list_exclusions (ticker, reason, since) values   -- the live rows on 7 Dec 2026
  ('PSQ', 'inverse ETF (Albert standing rule)', '2026-11-17'), ('QID', 'inverse ETF (Albert standing rule)', '2026-11-17'),
  ('RWM', 'inverse ETF (Albert standing rule)', '2026-11-17'), ('SOXS', 'inverse ETF (Albert standing rule)', '2026-11-17'),
  ('SQQQ', 'inverse ETF (Albert standing rule)', '2026-11-17'), ('NVD', 'inverse ETF (Albert standing rule)', '2026-11-25'),
  ('SPDN', 'inverse ETF (Albert standing rule)', '2026-11-25')
on conflict (ticker) do nothing;

create or replace view public.segmented_lists with (security_invoker = true) as
 select
        case list_name
            when 'ADV_OVER_10BN'::text then '$10bn'::text
            when 'ADV_OVER_5BN'::text then '$5bn'::text
            when 'ADV_OVER_1BN'::text then '$1bn'::text
            when 'ADV_OVER_500M'::text then '$500m'::text
            else null::text
        end as list,
        case list_name
            when 'ADV_OVER_10BN'::text then 1
            when 'ADV_OVER_5BN'::text then 2
            when 'ADV_OVER_1BN'::text then 3
            when 'ADV_OVER_500M'::text then 4
            else null::integer
        end as list_order,
    row_number() over (partition by list_name order by l.rank_in_list) as rank_in_list,
    ticker,
    name,
    asset_type,
    adv20_notional,
    avg20_trades,
    last_close,
    snapshot_date,
    window_start,
    window_end
   from adv_tier_lists l
  where snapshot_date = (( select max(adv_tier_lists.snapshot_date) as max
           from adv_tier_lists)) and not (exists ( select 1
           from adv_list_exclusions e
          where e.ticker = l.ticker));

-- ---------------------------------------------------------------------------------------------------------------------------
-- every US ticker (Polygon): type, name, share counts for the market cap. RLS off: sector-refresh writes with the anon key.
create table if not exists public.market_universe_full (
  ticker text not null,
  name text,
  type text,
  primary_exchange text,
  sic_code text,
  sic_description text,
  market_cap numeric,
  gics_sector text,
  sector_source text,
  cik text,
  updated_at timestamp with time zone default now(),
  enriched boolean default false,
  detail_fetched boolean default false,
  price numeric,
  shares_outstanding numeric,
  shares_as_of date,
  constraint market_universe_full_pkey primary key (ticker)
);
create index if not exists idx_muf_sector on public.market_universe_full using btree (gics_sector);
create index if not exists idx_muf_sic on public.market_universe_full using btree (sic_code);
create index if not exists idx_muf_type on public.market_universe_full using btree (type);
create index if not exists idx_muf_mcap on public.market_universe_full using btree (market_cap desc);

-- ---------------------------------------------------------------------------------------------------------------------------
-- the app's own analyst snapshots (written by its jobs with the anon key; RLS off)
create table if not exists public.yahoo_ratings (
  ticker text not null,
  reco_mean numeric,
  reco_key text,
  target_mean numeric,
  target_high numeric,
  target_low numeric,
  current_price numeric,
  num_analysts integer,
  strong_buy integer,
  buy integer,
  hold integer,
  sell integer,
  strong_sell integer,
  fetched_at timestamp with time zone default now(),
  earn_next_start timestamp with time zone,
  earn_next_end timestamp with time zone,
  earn_next_est boolean,
  earn_call_at timestamp with time zone,
  q_earn_ts timestamp with time zone,
  q_earn_start timestamp with time zone,
  q_earn_end timestamp with time zone,
  q_earn_est boolean,
  constraint yahoo_ratings_pkey primary key (ticker)
);

create table if not exists public.tipranks_cache (
  ticker text not null,
  data jsonb not null,
  fetched_at timestamp with time zone default now() not null,
  constraint tipranks_cache_pkey primary key (ticker)
);
create index if not exists idx_tipranks_cache_fetched on public.tipranks_cache using btree (fetched_at);

-- ---------------------------------------------------------------------------------------------------------------------------
-- the cycles kit's schedule (needs ops.dispatch_workflow from MANIFEST 2; the weekly run publishes the lists)
select cron.schedule('cycles-nightly', '11 2 * * 2-6', 'select ops.dispatch_workflow(''cycles.yml'', ''{"mode":"nightly"}''::jsonb);');
select cron.schedule('cycles-weekly', '11 13 * * 6', 'select ops.dispatch_workflow(''cycles.yml'', ''{"mode":"full"}''::jsonb);');

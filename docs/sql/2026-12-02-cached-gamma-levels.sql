-- Gamma levels from the user's quant research lab (lab D-276, 2 Dec 2026): one row per name on the $10bn+ ADV list plus the
-- lab's watchlist (SNXX first), written by the lab through the token-guarded writer below (the lab's writer token, the same
-- one regime_labels_publish checks: app_config.regime_writer_sha256). Labels and explanations travel in cached_gamma_meta.schema
-- (the lab's gamma/schema.json), so the app shows the lab's wording. ~16 rows, ~100 KB.
create table public.cached_gamma_levels (
  sym text primary key,
  ord int not null,
  lists text,
  price real,
  gamma_state text check (gamma_state in ('positive', 'negative')),
  flip real, flip_pct real,
  g1 real, g1_pct real, g2 real, g2_pct real, g3 real, g3_pct real,
  put_wall real, put_wall_pct real, call_wall real, call_wall_pct real,
  net_gamma_musd real, net_gamma_pct_adv real, total_gamma_musd real,
  nearest_expiry date, odte boolean,
  state_all text, flip_all real, flip_all_pct real,
  w_pct real, quotes text, oi_date date, for_session date, as_of timestamptz,
  by_strike jsonb,          -- [[strike, call_musd, put_musd], ...] nearest expiry, within 2 day-ranges
  curve jsonb,              -- [[price, net_near_musd, net_all_musd], ...] step 0.1 day-range across +-3
  updated_at timestamptz not null default now()
);
create table public.cached_gamma_meta (
  id int primary key default 1 check (id = 1),
  made timestamptz, session date, quotes text, oi_date date, version text,
  counts jsonb, names int, schema jsonb, errors jsonb,
  published_at timestamptz not null default now()
);
alter table public.cached_gamma_levels enable row level security;
alter table public.cached_gamma_meta enable row level security;
create policy gamma_levels_read on public.cached_gamma_levels for select to anon, authenticated using (true);
create policy gamma_meta_read on public.cached_gamma_meta for select to anon, authenticated using (true);
revoke insert, update, delete, truncate on public.cached_gamma_levels, public.cached_gamma_meta from anon, authenticated, public;

create or replace function public.gamma_levels_publish(p_token text, p_payload jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'extensions'
as $function$
declare
  h text; n_rows int; n_have int; n_up int; n_del int;
begin
  select value into h from app_config where key = 'regime_writer_sha256';      -- the lab's writer token (regime labels too)
  if h is null or p_token is null or encode(extensions.digest(p_token, 'sha256'), 'hex') <> h then
    raise exception 'not authorised' using errcode = '42501';
  end if;
  if jsonb_typeof(p_payload -> 'rows') is distinct from 'array' then
    raise exception 'payload.rows must be an array';
  end if;
  n_rows := jsonb_array_length(p_payload -> 'rows');
  select count(*) into n_have from cached_gamma_levels;
  if n_rows = 0 or n_rows < n_have / 2 then                       -- a guard refuses; it does not warn (CLAUDE.md 5.6a)
    raise exception 'refused: % rows offered against % stored (a truncated build?)', n_rows, n_have;
  end if;
  insert into cached_gamma_levels as t (sym, ord, lists, price, gamma_state, flip, flip_pct, g1, g1_pct, g2, g2_pct, g3, g3_pct,
      put_wall, put_wall_pct, call_wall, call_wall_pct, net_gamma_musd, net_gamma_pct_adv, total_gamma_musd, nearest_expiry, odte,
      state_all, flip_all, flip_all_pct, w_pct, quotes, oi_date, for_session, as_of, by_strike, curve, updated_at)
  select r.sym, r.ord, r.lists, r.price, r.gamma_state, r.flip, r.flip_pct, r.g1, r.g1_pct, r.g2, r.g2_pct, r.g3, r.g3_pct,
      r.put_wall, r.put_wall_pct, r.call_wall, r.call_wall_pct, r.net_gamma_musd, r.net_gamma_pct_adv, r.total_gamma_musd,
      r.nearest_expiry, r.odte, r.state_all, r.flip_all, r.flip_all_pct, r.w_pct, r.quotes, r.oi_date, r.for_session, r.as_of,
      r.by_strike, r.curve, now()
  from jsonb_to_recordset(p_payload -> 'rows') as r(sym text, ord int, lists text, price real, gamma_state text, flip real,
      flip_pct real, g1 real, g1_pct real, g2 real, g2_pct real, g3 real, g3_pct real, put_wall real, put_wall_pct real,
      call_wall real, call_wall_pct real, net_gamma_musd real, net_gamma_pct_adv real, total_gamma_musd real, nearest_expiry date,
      odte boolean, state_all text, flip_all real, flip_all_pct real, w_pct real, quotes text, oi_date date, for_session date,
      as_of timestamptz, by_strike jsonb, curve jsonb)
  on conflict (sym) do update set ord = excluded.ord, lists = excluded.lists, price = excluded.price,
      gamma_state = excluded.gamma_state, flip = excluded.flip, flip_pct = excluded.flip_pct, g1 = excluded.g1,
      g1_pct = excluded.g1_pct, g2 = excluded.g2, g2_pct = excluded.g2_pct, g3 = excluded.g3, g3_pct = excluded.g3_pct,
      put_wall = excluded.put_wall, put_wall_pct = excluded.put_wall_pct, call_wall = excluded.call_wall,
      call_wall_pct = excluded.call_wall_pct, net_gamma_musd = excluded.net_gamma_musd,
      net_gamma_pct_adv = excluded.net_gamma_pct_adv, total_gamma_musd = excluded.total_gamma_musd,
      nearest_expiry = excluded.nearest_expiry, odte = excluded.odte, state_all = excluded.state_all,
      flip_all = excluded.flip_all, flip_all_pct = excluded.flip_all_pct, w_pct = excluded.w_pct, quotes = excluded.quotes,
      oi_date = excluded.oi_date, for_session = excluded.for_session, as_of = excluded.as_of, by_strike = excluded.by_strike,
      curve = excluded.curve, updated_at = now();
  get diagnostics n_up = row_count;
  delete from cached_gamma_levels
   where sym not in (select x ->> 'sym' from jsonb_array_elements(p_payload -> 'rows') x);
  get diagnostics n_del = row_count;
  insert into cached_gamma_meta as m (id, made, session, quotes, oi_date, version, counts, names, schema, errors, published_at)
  values (1, (p_payload -> 'meta' ->> 'made')::timestamptz, (p_payload -> 'meta' ->> 'session')::date, p_payload -> 'meta' ->> 'quotes',
      (p_payload -> 'meta' ->> 'oi_date')::date, p_payload -> 'meta' ->> 'version', p_payload -> 'meta' -> 'counts', n_rows,
      p_payload -> 'meta' -> 'schema', p_payload -> 'meta' -> 'errors', now())
  on conflict (id) do update set made = excluded.made, session = excluded.session, quotes = excluded.quotes,
      oi_date = excluded.oi_date, version = excluded.version, counts = excluded.counts, names = excluded.names,
      schema = excluded.schema, errors = excluded.errors, published_at = excluded.published_at;
  return jsonb_build_object('rows', n_rows, 'upserted', n_up, 'deleted', n_del);
end
$function$;
revoke all on function public.gamma_levels_publish(text, jsonb) from public;
grant execute on function public.gamma_levels_publish(text, jsonb) to anon, authenticated, service_role;

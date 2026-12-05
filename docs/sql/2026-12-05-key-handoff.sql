-- One-time key handoff for Claude sessions (Albert, 5 Dec 2026 18:27 ET: "Yes to all"; D-318).
-- Applied to AQA's Supabase project haeqzegdlwryvaecanrn as migration key_handoff_one_time_codes.
--
-- Why: a fresh workspace has no keys, and reading them through the Supabase connector puts the values into the session's
-- transcript (a permission check stopped that on 5 Dec 2026). With a code, the keys go from the database straight into the
-- workspace's files: the session sees only a single-use code that expires within minutes.
--
--   mint (owner, through the connector):  select ops.key_handoff_mint('read');                      -- all allowed rows
--                                         select ops.key_handoff_mint('read', array['hf_token']);    -- some rows
--                                         select ops.key_handoff_mint('deposit', array['fintel_api_key']);
--   use (any client, AQA's public key):   python tools/resources.py restore --code CODE    (rpc claude_key_handoff)
--                                         python tools/resources.py deposit fintel --code CODE  (rpc claude_key_deposit)
-- Every use sends a phone push ("AQA keys handed to a Claude session: ..."). Codes: 192 random bits, stored only as sha256,
-- single use, 1-30 minutes. Reads cover the allow-list below; deposits only lab-only rows that are not in app_config.

create table if not exists ops.key_handoff (
  code_sha256 text primary key,
  kind        text not null check (kind in ('read', 'deposit')),
  rows        text[] not null,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  used_at     timestamptz
);
revoke all on ops.key_handoff from public, anon, authenticated;

create or replace function ops.key_handoff_allowed(p_kind text) returns text[]
language sql immutable as $$
  select case p_kind
    when 'read' then array['alpaca_key','alpaca_secret','polygon_api_key','hf_token','finnhub_api_key','fintel_api_key',
                           'telegram_bot_token','telegram_chat_id','stats_db_user','stats_db_password','stats_db_name','stats_bridge_key']
    when 'deposit' then array['fintel_api_key']
  end
$$;

create or replace function ops.key_handoff_mint(p_kind text default 'read', p_rows text[] default null, p_minutes int default 10)
returns text language plpgsql security definer set search_path = ops, public, extensions as $$
declare
  allowed text[] := ops.key_handoff_allowed(p_kind);
  r text[] := coalesce(p_rows, allowed);
  c text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  if allowed is null then raise exception 'kind must be read or deposit'; end if;
  if cardinality(r) = 0 or not (r <@ allowed) then raise exception 'rows must be among %', allowed; end if;
  insert into ops.key_handoff (code_sha256, kind, rows, expires_at)
  values (encode(sha256(convert_to(c, 'UTF8')), 'hex'), p_kind, r, now() + make_interval(mins => least(greatest(p_minutes, 1), 30)));
  return c;
end $$;
revoke all on function ops.key_handoff_mint(text, text[], int) from public, anon, authenticated;

create or replace function public.claude_key_handoff(p_code text) returns jsonb
language plpgsql security definer set search_path = public, ops as $$
declare r ops.key_handoff; out jsonb;
begin
  update ops.key_handoff set used_at = now()
   where code_sha256 = encode(sha256(convert_to(coalesce(p_code, ''), 'UTF8')), 'hex')
     and kind = 'read' and used_at is null and expires_at > now()
  returning * into r;
  if not found then raise exception 'invalid, used or expired code' using errcode = '28000'; end if;
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) into out from (
    select key, value from public.app_config where key = any(r.rows)
    union all
    select v.key, v.value from public.claude_vault v
     where v.key = any(r.rows) and not exists (select 1 from public.app_config a where a.key = v.key)) t;
  perform public.ops_push('AQA keys handed to a Claude session',
    'One-time code used at ' || to_char(now() at time zone 'America/New_York', 'HH24:MI') || ' ET for: '
    || (select string_agg(k, ', ' order by k) from jsonb_object_keys(out) k), 'default');
  return out;
end $$;
revoke all on function public.claude_key_handoff(text) from public;
grant execute on function public.claude_key_handoff(text) to anon, authenticated, service_role;

create or replace function public.claude_key_deposit(p_code text, p_values jsonb) returns jsonb
language plpgsql security definer set search_path = public, ops as $$
declare r ops.key_handoff; k text; v text; saved text[] := '{}';
begin
  update ops.key_handoff set used_at = now()
   where code_sha256 = encode(sha256(convert_to(coalesce(p_code, ''), 'UTF8')), 'hex')
     and kind = 'deposit' and used_at is null and expires_at > now()
  returning * into r;
  if not found then raise exception 'invalid, used or expired code' using errcode = '28000'; end if;
  if p_values is null or jsonb_typeof(p_values) <> 'object' or p_values = '{}'::jsonb then raise exception 'nothing to save'; end if;
  for k, v in select * from jsonb_each_text(p_values) loop
    if not (k = any(r.rows)) then raise exception 'row % is not allowed by this code', k; end if;
    if v is null or v <> btrim(v) or v ~ '\s' or length(v) < 8 or length(v) > 300 then raise exception 'value for % is empty or malformed', k; end if;
    insert into public.claude_vault (key, value, note, updated_at)
    values (k, v, 'saved by a Claude session through a one-time deposit code (D-318)', now())
    on conflict (key) do update set value = excluded.value, updated_at = now();
    saved := saved || k;
  end loop;
  perform public.ops_push('AQA key saved by a Claude session', 'One-time deposit code used for: ' || array_to_string(saved, ', '), 'default');
  return jsonb_build_object('saved', to_jsonb(saved));
end $$;
revoke all on function public.claude_key_deposit(text, jsonb) from public;
grant execute on function public.claude_key_deposit(text, jsonb) to anon, authenticated, service_role;

-- Revert:
-- drop function public.claude_key_deposit(text, jsonb); drop function public.claude_key_handoff(text);
-- drop function ops.key_handoff_mint(text, text[], int); drop function ops.key_handoff_allowed(text); drop table ops.key_handoff;

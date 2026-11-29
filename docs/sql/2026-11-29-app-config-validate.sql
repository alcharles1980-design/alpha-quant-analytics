-- 2026-11-29: app_config refuses an empty, padded or malformed key, whoever saves it.
-- User request (29 Nov 04:30 ET): "Settings still accepts an empty or mistyped key ... blocking it up front".
-- STATUS: applied 29 Nov 2026 (migration app_config_validate_values).
--
-- A BEFORE INSERT / UPDATE trigger on public.app_config, so it covers every writer: the Settings page
-- (set_app_client_key, anon), the Supabase table editor, SQL. Rules:
--   * any key: the value may not be empty or start / end with a space or line break;
--   * the 11 secret keys must match their format (checked 29 Nov: every stored value matches its rule).
-- The refusal is a check_violation (23514); PostgREST returns it as HTTP 400 with the message, which v742's
-- Settings page shows. The message names the key and the length received, never the value.
-- A format that turns out too strict (a provider changes its key format) shows up as a clear refusal; relax the
-- regex here. Revert: drop trigger app_config_validate on public.app_config; drop function ops.app_config_validate();

create or replace function ops.app_config_validate() returns trigger
language plpgsql set search_path to 'public' as $function$
declare v text := new.value; k text := new.key; want text; ok boolean;
begin
  if v is null or btrim(v, E' \t\r\n') = '' then
    raise exception using errcode = 'check_violation',
      message = format('Not saved: the value for %s is empty.', k);
  end if;
  if v <> btrim(v, E' \t\r\n') then
    raise exception using errcode = 'check_violation',
      message = format('Not saved: the value for %s starts or ends with a space or line break.', k);
  end if;
  case k
    when 'alpaca_key' then ok := v ~ '^(AK|PK|CK)[A-Z0-9]{14,40}$';
      want := 'an Alpaca key ID (PK or AK, then capital letters and digits)';
    when 'alpaca_secret' then ok := v ~ '^[A-Za-z0-9]{32,64}$';
      want := 'an Alpaca secret (32 to 64 letters and digits)';
    when 'github_pat' then ok := v ~ '^(github_pat_[A-Za-z0-9_]{60,120}|ghp_[A-Za-z0-9]{36})$';
      want := 'a GitHub token (github_pat_... or ghp_...)';
    when 'polygon_api_key' then ok := v ~ '^[A-Za-z0-9_]{20,64}$';
      want := 'a Polygon key (20 to 64 letters, digits or _)';
    when 'telegram_bot_token' then ok := v ~ '^[0-9]{6,12}:[A-Za-z0-9_-]{30,40}$';
      want := 'a Telegram bot token (digits, a colon, then letters)';
    when 'telegram_chat_id' then ok := v ~ '^-?[0-9]{5,20}$';
      want := 'a Telegram chat id (digits)';
    when 'hf_token' then ok := v ~ '^hf_[A-Za-z0-9]{30,40}$';
      want := 'a Hugging Face token (hf_...)';
    when 'ops_ntfy_topic' then ok := v ~ '^[A-Za-z0-9_-]{12,64}$';
      want := 'an ntfy topic (12 to 64 letters, digits, - or _)';
    when 'regime_writer_sha256', 'dispatch_secret', 'nvda_switch_token' then ok := v ~ '^[0-9a-f]{64}$';
      want := '64 lowercase hex characters';
    else ok := true;
  end case;
  if not ok then
    raise exception using errcode = 'check_violation',
      message = format('Not saved: the %s value does not look like %s (%s characters received).', k, want, length(v));
  end if;
  return new;
end $function$;

revoke all on function ops.app_config_validate() from public, anon, authenticated;

create trigger app_config_validate before insert or update on public.app_config
  for each row execute function ops.app_config_validate();

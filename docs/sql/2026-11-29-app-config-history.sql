-- 2026-11-29: the keys in app_config (Alpaca, GitHub, Polygon, Telegram, ...) can no longer be lost or overwritten without
-- a way back. User request (29 Nov 03:39 ET): "ensure that these saved tokens and keys ... never get lost or overwritten".
-- STATUS: applied 29 Nov 2026 04:2x ET (migration app_config_history_and_guards); tested in rolled-back transactions.
--
-- Why: set_app_client_key (the Settings page's save) is executable with the public anon key and overwrites with no history,
-- so a slip, a bad paste or anyone holding the public key can replace alpaca_key / alpaca_secret / github_pat, and the old
-- value is gone. The free plan has no Supabase backups at all (daily backups start at Pro), so nothing else keeps it.
--
-- What:
--   * ops.app_config_history: every insert / update / delete of app_config, with the old and new value, when and by which role.
--     In schema ops, which PostgREST does not expose; revoked from public / anon / authenticated, so only the owner reads it.
--   * A row trigger writes it, and sends a phone push (ops_push) naming the key and the lengths, never the value.
--     A failed push can never block a save (its own exception block).
--   * A statement trigger refuses TRUNCATE of app_config (row triggers do not see a truncate).
-- Undo a change:  update app_config set value = (select old_value from ops.app_config_history where id = <id>), updated_at = now()
--                 where key = '<key>';
-- Revert this file: drop trigger app_config_audit on public.app_config; drop trigger app_config_no_truncate on public.app_config;
--                   drop function ops.app_config_audit(); drop function ops.app_config_no_truncate(); (keep the history table).

create table if not exists ops.app_config_history (
  id         bigserial primary key,
  key        text not null,
  op         text not null,
  old_value  text,
  new_value  text,
  changed_at timestamptz not null default now(),
  changed_by text not null default current_user
);
revoke all on table ops.app_config_history from public, anon, authenticated;
revoke all on sequence ops.app_config_history_id_seq from public, anon, authenticated;

create or replace function ops.app_config_audit() returns trigger
language plpgsql security definer set search_path to 'public' as $function$
declare k text := coalesce(new.key, old.key); msg text; who text := session_user::text;
begin
  begin                                           -- through the API, record the caller's role (anon / service_role), not the owner
    who := coalesce(nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', ''), who);
  exception when others then null;
  end;
  if tg_op = 'UPDATE' and new.value is not distinct from old.value then
    return new;                                   -- re-saving the same value: nothing to keep, no push
  end if;
  insert into ops.app_config_history (key, op, old_value, new_value, changed_by)
  values (k, tg_op, case when tg_op <> 'INSERT' then old.value end, case when tg_op <> 'DELETE' then new.value end, who);
  msg := case tg_op
    when 'UPDATE' then format('Saved key "%s" was changed by %s (was %s characters, now %s). The old value is kept and can be restored.',
                              k, who, coalesce(length(old.value), 0), coalesce(length(new.value), 0))
    when 'DELETE' then format('Saved key "%s" was deleted. Its value is kept and can be restored.', k)
    else format('New saved key "%s" added (%s characters).', k, coalesce(length(new.value), 0)) end;
  begin
    perform public.ops_push('AQA: saved key ' || lower(tg_op), msg, case when tg_op = 'INSERT' then 'default' else 'high' end);
  exception when others then null;                -- a push problem must never block saving a key
  end;
  return coalesce(new, old);
end $function$;

create or replace function ops.app_config_no_truncate() returns trigger
language plpgsql as $function$
begin
  raise exception 'app_config cannot be truncated (it holds the saved keys); delete single rows instead, they are kept in ops.app_config_history';
end $function$;

revoke all on function ops.app_config_audit() from public, anon, authenticated;
revoke all on function ops.app_config_no_truncate() from public, anon, authenticated;

create trigger app_config_audit after insert or update or delete on public.app_config
  for each row execute function ops.app_config_audit();

create trigger app_config_no_truncate before truncate on public.app_config
  for each statement execute function ops.app_config_no_truncate();

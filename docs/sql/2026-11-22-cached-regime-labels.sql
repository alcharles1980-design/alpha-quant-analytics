-- v703 (Nov 22 2026): the research lab's volatility regime labels for the Stocks By Cycles Returns % List page.
-- Applied as migration `cached_regime_labels`. Plus one app_config row (not here): key 'regime_writer_sha256' = the sha256 (hex)
-- of the lab's writer token; the token itself is never stored in this database.
--
-- Proven after applying (live REST API, anon key): wrong token -> 401 "not authorised"; no token -> 401; direct INSERT into
-- cached_regime_labels -> 401; direct DELETE on cached_regime_meta -> 401; empty rows -> 400 "refused"; the lab's first
-- publish (690 rows) read back with 0 mismatches.

create table public.cached_regime_labels (
  ticker text primary key,
  asof date not null,
  band text,
  label text check (label in ('compression', 'normal', 'elevated', 'extreme')),
  days_in_label integer,
  changed_today boolean,
  p_compression real, p_normal real, p_elevated real, p_extreme real,
  label_exit text check (label_exit in ('compression', 'normal', 'elevated', 'extreme')),
  shift text check (shift in ('up', 'down', 'steady')),
  p_down5 real check (p_down5 between 0 and 1),
  source text,
  note text,
  updated_at timestamptz not null default now()
);
create table public.cached_regime_meta (
  id smallint primary key check (id = 1),
  asof date not null,
  published_at timestamptz not null default now(),
  names integer,
  labelled integer,
  shift_published boolean not null default false,
  odds_published boolean not null default false,
  age_published boolean not null default false,
  legend text, shift_note text, odds_note text, age_note text,
  counts jsonb
);
alter table public.cached_regime_labels enable row level security;
alter table public.cached_regime_meta enable row level security;
create policy regime_labels_read on public.cached_regime_labels for select to anon, authenticated using (true);
create policy regime_meta_read on public.cached_regime_meta for select to anon, authenticated using (true);
revoke insert, update, delete, truncate on public.cached_regime_labels, public.cached_regime_meta from anon, authenticated, public;
grant select on public.cached_regime_labels, public.cached_regime_meta to anon, authenticated;

create function public.regime_labels_publish(p_token text, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $fn$
declare
  h text; n_rows int; n_have int; n_up int; n_del int;
begin
  select value into h from app_config where key = 'regime_writer_sha256';
  if h is null or p_token is null or encode(extensions.digest(p_token, 'sha256'), 'hex') <> h then
    raise exception 'not authorised' using errcode = '42501';
  end if;
  if jsonb_typeof(p_payload -> 'rows') is distinct from 'array' then
    raise exception 'payload.rows must be an array';
  end if;
  n_rows := jsonb_array_length(p_payload -> 'rows');
  select count(*) into n_have from cached_regime_labels;
  if n_rows = 0 or n_rows < n_have / 2 then                       -- a guard refuses; it does not warn (CLAUDE.md 5.6a)
    raise exception 'refused: % rows offered against % stored (a truncated build?)', n_rows, n_have;
  end if;
  insert into cached_regime_labels as t (ticker, asof, band, label, days_in_label, changed_today, p_compression, p_normal,
      p_elevated, p_extreme, label_exit, shift, p_down5, source, note, updated_at)
  select r.ticker, r.asof, r.band, r.label, r.days_in_label, r.changed_today, r.p_compression, r.p_normal, r.p_elevated,
      r.p_extreme, r.label_exit, r.shift, r.p_down5, r.source, r.note, now()
  from jsonb_to_recordset(p_payload -> 'rows') as r(ticker text, asof date, band text, label text, days_in_label int,
      changed_today boolean, p_compression real, p_normal real, p_elevated real, p_extreme real, label_exit text,
      shift text, p_down5 real, source text, note text)
  on conflict (ticker) do update set asof = excluded.asof, band = excluded.band, label = excluded.label,
      days_in_label = excluded.days_in_label, changed_today = excluded.changed_today,
      p_compression = excluded.p_compression, p_normal = excluded.p_normal, p_elevated = excluded.p_elevated,
      p_extreme = excluded.p_extreme, label_exit = excluded.label_exit, shift = excluded.shift,
      p_down5 = excluded.p_down5, source = excluded.source, note = excluded.note, updated_at = now();
  get diagnostics n_up = row_count;
  delete from cached_regime_labels
   where ticker not in (select x ->> 'ticker' from jsonb_array_elements(p_payload -> 'rows') x);
  get diagnostics n_del = row_count;
  insert into cached_regime_meta as m (id, asof, published_at, names, labelled, shift_published, odds_published, age_published,
      legend, shift_note, odds_note, age_note, counts)
  values (1, (p_payload -> 'meta' ->> 'asof')::date, now(), n_rows,
      (select count(*) from jsonb_array_elements(p_payload -> 'rows') x where x ->> 'label' is not null),
      coalesce((p_payload -> 'meta' ->> 'shift_published')::boolean, false),
      coalesce((p_payload -> 'meta' ->> 'odds_published')::boolean, false),
      coalesce((p_payload -> 'meta' ->> 'age_published')::boolean, false),
      p_payload -> 'meta' ->> 'legend', p_payload -> 'meta' ->> 'shift_note', p_payload -> 'meta' ->> 'odds_note',
      p_payload -> 'meta' ->> 'age_note', p_payload -> 'meta' -> 'counts')
  on conflict (id) do update set asof = excluded.asof, published_at = excluded.published_at, names = excluded.names,
      labelled = excluded.labelled, shift_published = excluded.shift_published, odds_published = excluded.odds_published,
      age_published = excluded.age_published, legend = excluded.legend, shift_note = excluded.shift_note,
      odds_note = excluded.odds_note, age_note = excluded.age_note, counts = excluded.counts;
  return jsonb_build_object('rows', n_rows, 'upserted', n_up, 'deleted', n_del);
end
$fn$;
revoke all on function public.regime_labels_publish(text, jsonb) from public;
-- anon may call it, because the lab writes with the public anon key; the token check inside is what refuses everyone else
grant execute on function public.regime_labels_publish(text, jsonb) to anon, authenticated, service_role;

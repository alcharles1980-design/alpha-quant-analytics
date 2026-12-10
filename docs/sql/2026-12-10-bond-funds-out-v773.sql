-- AQA v773 (10 Dec 2026). Bond funds are left out of the four ADV lists and everything built on them, like inverse ETFs (Albert, 10 Dec 2026,
-- 02:33 ET: "remove all bond funds and bond ETFs from the list completely, along with inverse ETFs").
--
-- 1. The 14 bond funds on the lists of 4 Dec 2026 go into adv_list_exclusions. The view segmented_lists leaves out every ticker there (and
--    renumbers rank_in_list), so they leave the Stock Selection page, the view stock_selection_names and every job that reads it (whole-day,
--    gamma, choppiness and chop %, Beta return, Yahoo, TipRanks, SEC, cross-check, share counts) at once; the cycles reports leave them out
--    from the next run (cycles/run_cycles.drop_excluded reads the table); adv_lists_publish refuses a list that holds one.
-- 2. New bond funds are caught by a name rule (funds only; never a name with "equity" in it): the same rule in cycles/exclusions.py
--    (BOND_NAME, the weekly list build), the app (SS_BOND) and below (Other and Shortlist). Checked on 10 Dec 2026 against every fund in
--    market_universe_full: on the lists it catches exactly these 14; no equity fund over $1bn; misses only income funds whose names carry no
--    bond word (JPIE, BINC, CGCP ...), none near $500m a day.
-- 3. ops.stock_selector_names_check (Other and Shortlist) refuses a bond fund with its own message.

insert into public.adv_list_exclusions (ticker, reason, since)
select t, 'bond fund (Albert, 10 Dec 2026)', date '2026-12-10'
from unnest(array['AGG','BIL','BND','EMB','GOVT','HYG','IEF','LQD','MUB','SGOV','TLT','USHY','VCIT','VTEB']) t
on conflict (ticker) do nothing;

create or replace function ops.stock_selector_names_check()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public', 'ops'
as $function$
declare
  INV constant text := '(^|[^a-z])(bear|inverse|ultrashort|proshares short|ultrapro short|[0-9]+x short|short (qqq|s&p|russell|dow))([^a-z]|$)';
  -- v773: bond funds (the rule of cycles/exclusions.py BOND_NAME and the app's SS_BOND; funds only, never a name with "equity" in it)
  BOND constant text := '(^|[^a-z])(i?bonds?|treasur(y|ies)|t-?bills?|munis?|municipal|tax-exempt|fixed income|floating rate|mortgage-backed|mbs|tips|inflation-protected|short maturity|ultra-short|(short|low|limited|intermediate|extended) duration|money market|clo|senior loan|bank loan|high yield)([^a-z]|$)';
  v_band text; v_name text; v_type text; v_n int; v_reason text; v_fund boolean; v_nm text;
begin
  new.ticker := translate(upper(btrim(coalesce(new.ticker, ''))), '-/', '..');
  if new.ticker !~ '^[A-Z]{1,6}([.][A-Z]{1,2})?$' then
    raise exception using errcode = 'check_violation',
      message = format('Not added: "%s" is not a ticker (letters, with a share class after a dot, like BRK.B).', left(new.ticker, 24));
  end if;
  new.name := nullif(left(btrim(coalesce(new.name, '')), 200), '');
  new.added_at := coalesce(new.added_at, now());
  select m.name, m.type into v_name, v_type from market_universe_full m where m.ticker = new.ticker;
  select e.reason into v_reason from adv_list_exclusions e where e.ticker = new.ticker;
  -- the page's rules (SS_INV, SS_BOND): the name tests apply to funds only (they would catch Build-A-Bear otherwise), or to a name of unknown type
  v_fund := v_type is null or v_type in ('ETF', 'ETV', 'ETN', 'ETS', 'FUND');
  v_nm := coalesce(v_name, new.name, '');
  if coalesce(v_reason, '') ~* '^bond'
     or (v_reason is null and v_fund and v_nm !~* INV and v_nm ~* BOND and v_nm !~* 'equity') then
    raise exception using errcode = 'check_violation',
      message = format('Not added: %s is a bond fund, and bond funds are left out of every list.', new.ticker);
  end if;
  if v_reason is not null or (v_fund and v_nm ~* INV) then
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
end $function$;

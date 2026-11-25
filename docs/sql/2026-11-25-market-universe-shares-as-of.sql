-- 2026-11-25 · migration market_universe_full_shares_as_of (applied through the Supabase connector).
-- sector-refresh (pipeline.js) now stores each company's whole-company share count (Polygon weighted_shares_outstanding) and,
-- for the ~70 funds on the four ADV lists, the fund's current share count (share_class_shares_outstanding), each with the ET
-- date it was read. The Stock Selection page (v719) shows Market cap = shares_outstanding x Last and greys a count older than
-- 10 days. Additive and nullable: no rewrite of the table, nothing else reads the column.
alter table public.market_universe_full add column if not exists shares_as_of date;
comment on column public.market_universe_full.shares_as_of is
  'ET date shares_outstanding was last read from Polygon (sector-refresh: companies = weighted_shares_outstanding, list funds = share_class_shares_outstanding). Null = an older count of unknown date.';

-- Check (after a sector-refresh run): every list company and every list fund Polygon has a count for carries today's date.
-- with l as (select distinct on (ticker) ticker, asset_type from segmented_lists order by ticker, list_order)
-- select count(*) names, count(*) filter (where m.shares_as_of >= current_date - 1) fresh,
--        string_agg(l.ticker, ', ') filter (where m.shares_as_of is null or m.shares_as_of < current_date - 1) without
-- from l left join market_universe_full m using (ticker);
-- 25 Nov 2026: 314 names, 310 fresh (all 244 stocks); without: DRAM, ETHA, MUU, SNXX (Polygon has no fund share count).

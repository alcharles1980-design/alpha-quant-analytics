-- v768 (9 Dec 2026): saved views of Stock Selection may hold up to 250 columns (was 120).
-- Why: the Standard view grew to 123 columns in v768 (Overlap and Efficiency replace the 8 choppiness columns with 16), so any view
-- saved from Standard was refused with HTTP 400 (stock_selector_views_cols_check). The page offers 203 columns in all, so 250 leaves room.
-- Found by scripts/ss-audit/ui.js ("save as new": HTTP 400) on the v768 build before it went live.
-- Revert: the same two statements with 120 (only if no saved view holds more than 120 columns:
--   select count(*) from stock_selector_views where jsonb_array_length(cols) > 120;).
alter table public.stock_selector_views drop constraint stock_selector_views_cols_check;
alter table public.stock_selector_views add constraint stock_selector_views_cols_check
  check (jsonb_typeof(cols) = 'array' and jsonb_array_length(cols) <= 250);

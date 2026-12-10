-- Revert of 2026-12-10-bond-funds-out-v773.sql: put the bond funds back on the lists and restore the Other / Shortlist check of v757.
delete from public.adv_list_exclusions where reason like 'bond fund%';
-- then re-apply ops.stock_selector_names_check from docs/sql/2026-12-02-stock-selection-own-lists-v757.sql (the INV-only version).

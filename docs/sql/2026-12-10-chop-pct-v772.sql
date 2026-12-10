-- AQA v772 (10 Dec 2026): Stock Selection's Chop % group (Albert's chop-percent skill). No new table, function, job or schedule: chop % is
-- worked out by the choppiness run (choplab/chopct.py, called by choplab/run.py in .github/workflows/chop.yml) and stored inside each
-- chop_levels row's r jsonb as r.aqa_cpct, the window's dates in chop_meta.bars (jsonb) as bars.min1. chop_publish checks only the lab's
-- keys of r, so it stores the extra key as it is; chop_read returns it with the rest (~0.55 KB a name, ~170 KB in all).
-- The one database change: the freshness rule's label (the health line and the phone push name the source), applied 10 Dec 2026 ~01:35 ET.

update ops.freshness_rules set label = 'Choppiness and chop %' where src = 'choppiness';

-- revert:
-- update ops.freshness_rules set label = 'Choppiness' where src = 'choppiness';

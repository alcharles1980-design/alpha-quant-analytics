-- AQA, 1 Dec 2026 (shipped with app v752). Migration `wholeday_reads_statement_timeout`.
--
-- Why: Stock Selection reads two RPCs with the public (anon) key, whose role limit is statement_timeout = 3s.
--   wholeday_recent2(22): 22 sessions x ~350 names, ~7,700 rows aggregated into arrays, 884 KB of JSON (233 KB gzipped).
--   pg_stat_statements (anon, since the 30 Nov restart): 137 calls, mean 457 ms, max 2,701 ms (completed calls only).
--   On 1 Dec 06:22:31 UTC one call was cancelled at 3 s during a paced checkpoint ("canceling statement due to statement
--   timeout", HTTP 500 after 5.1 s), and the live page showed every whole-day column blank until a reload.
-- What: each function gets its own limit. PostgREST applies a function's statement_timeout to the call: proven in production by
--   nrs_purge (function limit 300s) running 20.9 s as role anon, whose own limit is 3s (pg_stat_statements, Dec 1 2026).
--   The function bodies are unchanged: the REST reply of wholeday_recent2(22) hashed the same before and after (md5 6c96a98aa074...).
-- The app (v752) also retries each of the two reads 1.5 s and 4 s after a failure (sbRpcRetry).

alter function public.wholeday_recent2(integer) set statement_timeout = '15s';
alter function public.wholeday_usual(integer) set statement_timeout = '15s';

-- Check:
--   select p.proname, p.proconfig from pg_proc p where p.proname in ('wholeday_recent2', 'wholeday_usual');
--   -> {search_path=public,statement_timeout=15s}
-- Revert:
--   alter function public.wholeday_recent2(integer) reset statement_timeout;
--   alter function public.wholeday_usual(integer) reset statement_timeout;

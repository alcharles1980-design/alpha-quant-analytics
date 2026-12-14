# For any AI agent working in this repo (Claude, OpenAI, Gemini or any other)

This is Albert's AQA app (Alpha Quant Analytics): one React 18 file built to a static page, deployed on Cloudflare
Workers, backed by Supabase. The rules below and in `CLAUDE.md` apply to every agent, not only Claude.

## Read in this order
1. `docs/IN-FLIGHT.md`: anything half-done right now (trust `git log` over it if they disagree).
2. `CLAUDE.md` §0 (new environment) or §1 (existing one): clone, install, run the checks.
3. `CLAUDE.md` §4 and §4a: the version-bump sweep and the verification gate. Both are mandatory.
4. The top of `CLAUDE.md` §9: the current version and the last few versions; then §5 (failure modes) as needed.
5. Before touching Stock Selection & Opportunities: the skill `.claude/skills/stock-selection-page/` (SKILL.md first).
   Before touching Chart Pattern Scan: `patternscan/README.md`.

Older version notes are in `docs/CHANGELOG-ARCHIVE.md`. `git log` is the record of what shipped.

## Checks (run before and after any change)
```bash
./scripts/system-check.sh   # code + live system (includes the gap check and preflight)
./scripts/prod-check.sh     # the running app, its RPCs and data freshness
```
Behaviour, not just structure: verify in a headless browser (`scripts/verify-app.js`, `scripts/ss-audit/`) at phone
(390 px) and laptop (1280 px) widths, against independently computed values. Block database writes in tests.

## Rules (non-negotiable)
- One `app_vN.jsx` exists; every change is a version bump done by the full sweep in `CLAUDE.md` §4, including a §9 entry
  and, for anything behind Stock Selection, a full update of its skill.
- A push to `main` deploys (GitHub Actions). Push only finished, tested work; check it is live: the live
  `/version.json` hash equals the local build's. Unfinished work goes on a `wip/...` branch.
- Never print, log or commit keys or tokens. App keys live in Supabase `app_config` (read with the Supabase connector).
- Alpaca: AQA's Algo Trader Plus key, market data only; never place orders or call the live trading API.
- Never change Albert's cycles bot (mbot), its database or its settings. Call it "the cycles bot", never "grid bot".
- Supabase is on the free plan (500 MB, a small Nano instance that freezes under load):
  - no `pg_sleep`; estimate a bulk write's size first;
  - run Edge Functions and bulk writers one at a time;
  - space browser test runs apart.
- Spend: up to $1 a run may go ahead (state the cost); above that, ask Albert first.
- "The lists" = the four ADV lists ($10bn, $5bn, $1bn, $500m); inverse ETFs and bond funds are always left out.

## Reporting to Albert
- He reads on a phone: start with one short line naming the objective and the current task, then the result first,
  plain English, short tables.
- Research results: the standout find first. Nothing here is investment advice.

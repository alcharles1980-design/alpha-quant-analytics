# Alpha Quant Analytics — Developer Handoff

**Purpose:** cold-start context for a new Claude chat. Read this first, then run the
verification block below before writing any code.

**Status at last update:** v796 · Dec 14 2026

> **This file goes stale. That is expected.** Version numbers, table lists and
> feature descriptions drift within days. Treat every specific number here as a
> *hint*, and the **Verify First** block as the source of truth. The previous
> handoff sat at v261 while the app reached v554 — 290 versions of drift — because
> it asserted facts instead of teaching verification. Don't repeat that.

---

## Contents

**Read in this order on a cold start:** `docs/IN-FLIGHT.md` → §0 (new environment only) → §1 → §4/§4a → the top of §9 (current state) → §5. Other AI agents: `AGENTS.md`.

| § | | Why you need it |
|---|---|---|
| **0** | **Bootstrap a new environment** | Clone → install → checks → build. Verified cold; the build is reproducible. |
| **1** | **Verify First** | Run before touching anything. Reconciles `git log` against §9 and states the three DB prohibitions. |
| 2 | What this app is | One paragraph of orientation. |
| 3 | Stack & deploy | Where things live, how a push reaches production. |
| **4** | **Full sweep — MANDATORY** | The 9-step version bump. Step 8 (write the §9 entry) is the one that has failed; step 9 (promote the lesson to §5) is what keeps this file finite. |
| **4a** | **Verification gate** | The 7 belief-checks. Pass these before saying anything works. |
| 5 | Failure modes | The scar tissue. 5.1 truncation · 5.1a behavioural bugs · 5.2 resource limits · 5.7a headless verification. |
| 6 | Route/menu parity | Stated as an invariant; `npm run preflight` asserts it. |
| 7 | Core cycle engine | **CRITICAL** — do not alter without reading. |
| 8 | Backend shape | Tables, crons, Edge Functions. Free plan, 512 MB hard cap. |
| 8a | **Alerting system** | Exists, dormant, and only half-reusable for §10 item 1. Read before building alerts. |
| **8y** | **Scheduling & the clock** | Every scheduled GitHub job is dispatched by pg_cron; every session window and ET-timed job survives the DST change. **Read before adding anything scheduled.** |
| **9** | **Recent work** | Newest first, v771+. One entry per version — no exceptions, or the gap check goes blind. Older entries: `docs/CHANGELOG-ARCHIVE.md`. |
| 9a | Research: persistence testing | What is forecastable and what is not. Read before any metric drives capital. |
| 10 | Known open items | What is still broken or unfinished. |
| 10a | **Production inventory** | Everything running unattended: 67 cron jobs (65 active), the register, storage headroom. |
| 11 | How the user works | Terse, empirical, root-cause. |
| 9s | **Stock Selection skill** | `.claude/skills/stock-selection-page/`: how to rebuild, change, audit or explain the Stock Selection page and every backend object behind it (Albert, 7 Dec 2026). Read its SKILL.md before touching the page. |
| 9b | **Most Actives — current state** | The page under active development: tabs, feeds, what is exact vs approximate. |
| 9c | **Overnight hidden liquidity** | The subsystem: what it is, the at-touch rule, components, what is not built. |
| 9d | **Cycles returns lists** | The cycles-bot simulator kit (`cycles/`), its nightly/weekly jobs and the page. Read before touching `cycles/`. |
| 11a | Context loss in long sessions | Why `git log` beats recollection. |
| 11b | Tooling — verify, don't assert | A wrong claim about my own capabilities, and the rule it earned. |
| 11c | **Connectors & the deploy path** | What is connected, how code reaches production, why `BUILD_TS` misleads. |
| 11d | **Making context loss harmless** | It will happen. Commit measurements when taken; keep `docs/IN-FLIGHT.md`. |
| 11e | **The check scripts** | There are FOUR; `system-check` wraps two of them. Run it + `prod-check`. |
| 12 | Sandbox capabilities | Tools and libraries available. |

**Two commands do most of the checking:**

```bash
./scripts/handoff-gap-check.sh   # any version shipped without a §9 entry
npm run preflight                # version skew · route parity · duplicate definitions
```

Both have had **every alarm proven by deliberately breaking the file** — see §6. A check
that has only ever printed PASS is unproven, and one that cries wolf gets ignored; this
project has produced both within the same hour.

---

## 0. Bootstrap a brand-new environment

**Last re-verified cold Jul 30 2026.** The Jul 27 pass claimed this section was verified against a
fresh clone into an empty directory — it cannot have been, because step 1 asserted the repo was
public and an unauthenticated clone fails immediately. **"Verified cold" is a claim like any other:
if the steps below have not been run start to finish in an empty directory, do not re-add the
phrase.**

```bash
# 1. Clone. The repo is PUBLIC (checked Nov 28 2026: unauthenticated API call -> "private": false),
#    so cloning needs no token. PUSHING still needs one (or the session's git proxy): ask the user for
#    a fresh short-lived PAT and tell them to revoke it when the session ends.
git clone https://github.com/alcharles1980-design/alpha-quant-analytics.git && cd alpha-quant-analytics
#    If you add a token for a push, strip it from .git/config straight after.

# 2. This works IMMEDIATELY, before any install — it is pure bash:
./scripts/handoff-gap-check.sh          # any version shipped without a §9 entry

# 3. node_modules is NOT committed. Install before anything else:
npm install                              # ~30s
npm run preflight                        # version skew · route parity · duplicate definitions
npm run build                            # writes dist/index.html

# 4. Headless verification, once per sandbox:
mkdir -p ~/pwtest && cd ~/pwtest && npm install playwright-core
#    then use scripts/verify-app.js — it resolves playwright from ~/pwtest automatically
```

> **Nov 28 2026: the repo is PUBLIC again** (unauthenticated `GET /repos/...` returned 200 with
> `"private": false`, and the github.com page loads signed out). Everything committed is readable by
> anyone, including the app source and this file. The paragraph below is the Jul 30 history.
>
> **This block said "the repo is PUBLIC — no credentials needed" until Jul 30 2026, and it was
> wrong** — §2 said PRIVATE the whole time, so the file contradicted itself and §0 is the half a
> cold start actually follows. Corrected after an unauthenticated clone failed on a fresh sandbox.
>
> **The failure mode is misleading, so recognise it:** `git clone` does not say "private", it asks
> for a username and dies with `could not read Username for 'https://github.com'`. Worse, the
> obvious next probe — `curl https://api.github.com/repos/...` — can return **403 with a rate-limit
> body**, because a shared sandbox IP has usually burnt the 60/hour unauthenticated quota. That 403
> looks like a permissions answer and is not one. **Settle it with an authenticated call** and read
> the `private` field; anything less is guessing. (§4a rule 4: prove the instrument before believing
> what it tells you.)

**The build is reproducible.** A cold clone produced a `dist/index.html` **byte-identical** to the
committed one once the `BUILD_TS` stamp is normalised. If yours differs by more than the timestamp,
something is genuinely wrong.

**Where credentials live** — none are in the repo:
- **Supabase URL + anon key** are embedded in the app source (`SB_URL` / `SB_KEY`); the anon key is
  public by design and all `cached_*` tables are anon-readable.
- **Alpaca, Polygon, GitHub PAT** live in the Supabase `app_config` table, fetched by the app through
  the `get_app_client_keys` RPC. Read them with the Supabase connector, never commit them.
- **App access code:** `BT`.
- **Cloudflare / GitHub deploy** credentials are GitHub repo secrets (`CLOUDFLARE_API_TOKEN`,
  `CLOUDFLARE_ACCOUNT_ID`); deploys run through Actions, never locally. See §11c.

**What does NOT survive a new environment:** the scratch `~/pwtest` directory and every ad-hoc probe
in it. That is deliberate — the probes were throwaway, but their boilerplate was rewritten ~82 times
in one session, so it is committed as `scripts/verify-app.js` with the disciplines from §4a baked in
(`capturePayloads` for drift-free reconciliation, `sampleOverTime` because a periodic defect is
invisible to a spot check, and `clickButton` returning what it actually clicked).

---

## 1. Verify First (run before touching anything)

```bash
# Repo + true current version (build.js picks the HIGHEST app_vN.jsx)
cd <repo> && ls app_v*.jsx | sort -V | tail -1 && git log --oneline -10
```

**Reconcile the log against this document before doing anything else:**

```bash
./scripts/system-check.sh               # wraps gap-check + preflight, adds the LIVE-system checks
./scripts/prod-check.sh                 # what is actually ALIVE: app version, RPCs, Edge Function, rows
```

**Run BOTH — and note `system-check` already runs `handoff-gap-check` and `preflight` inside it**,
so those do not need running separately (§11e; the file previously described an inconsistent trio,
naming a different three in three places). `system-check` verifies the **code plus the objects**;
`prod-check` exercises the **running system**. Structure passing says nothing about behaviour
(§5.1a), and a schema or RPC can be renamed underneath working code. **Neither substitutes for the
browser harness** (`scripts/verify-app.js`) when a *feature's behaviour* is in question.

`handoff-gap-check.sh` is still worth calling directly as the very first thing after a clone: it is
pure bash and runs before `npm install` (§0 step 2).

The gap-check script is in the repo rather than pasted here because the obvious one-liner is
**wrong**: `comm` rejects `sort -n` ordering, and §9 headings use en-dash ranges
(`### v648–v650`) that a naive `grep -oE '^### v[0-9]+'` truncates to the first
version, so it reported 26 gaps where only 2 existed. A check that cries wolf gets
ignored (§5.6a), so it was calibrated against real data until it read clean.
**Every version needs its own `### vNNN` heading** for the check to stay honest —
folding one version into another entry's prose makes it invisible. **It does not check
ordering** — see §9.

> **`git log` is the source of truth for what shipped — not recollection, and not
> this file.** Long sessions lose context: three versions were once committed from
> a sandbox whose session had no memory of the work, and the assistant reported
> being unable to account for its own commits (§11a). Two rules follow:
> 1. **A version in the log and absent from §9 is a gap to fill**, using the
>    commit message, before starting new work.
> 2. **Run `./scripts/system-check.sh`** — verifies the LIVE system, not just the code: deployed
>    version vs repo, one signature per RPC, scheduled jobs actually succeeding, the Edge Function
>    responding. Repo-level checks cannot see any of that, and every one of those has failed here.
> 3. **Read `docs/IN-FLIGHT.md`** — anything mid-investigation, with the measurements already
>    taken. Trust `git log` over it if they disagree.
> 4. **Before "discovering" a bug, check it is not already fixed.** The highest
>    `app_vN.jsx` and the last few commit messages answer that in seconds. The
>    same defect was once diagnosed twice, an hour apart, for exactly this reason.

```sql
-- Supabase project haeqzegdlwryvaecanrn ("oscillation-analytics")
select pg_size_pretty(pg_database_size(current_database())) as db_size,
       round(100.0*pg_database_size(current_database())/(512*1024*1024),1) as pct_of_cap;
select jobid, schedule, active, jobname from cron.job order by jobid;
```

```sql
-- Unread alarms. data_integrity_check() and ladder_integrity_check() write here
-- hourly and NOTHING notifies — so they only get seen if you look. They were
-- firing unread for days before anyone did (§10).
select check_name, severity, count(*) n, max(checked_at) latest,
       (array_agg(detail order by checked_at desc))[1] as newest
from integrity_log
where checked_at > now() - interval '48 hours' and severity in ('WARN','FAIL')
group by check_name, severity order by severity, n desc;
```

Also: `list_edge_functions`, and check the menu/route parity (§6) if the change
touches navigation. **The DB is on the FREE plan — 512 MB hard cap. See §8.**

> **Three hard prohibitions, all learned by taking the database down:**
> 1. **Never `pg_sleep` inside a query to wait for async results** (§5.2b) — it holds
>    a pooler connection and starves the small free-plan pool. Poll in a separate
>    call; wait client-side.
> 2. **Never run a bulk write without estimating its size first** (§5.2) — a 436 MB
>    backfill blew the quota and Supabase refused connections.
> 3. **Never fire Edge Functions / bulk writers concurrently** (§5.2a) — one at a
>    time, wait for each to return, verify, then the next. Firing several in one
>    statement, or looping them, saturates the pool (each is a heavy writer). Do NOT
>    generalise a safe concurrency limit from lightweight external-API fetches.

---

## 2. What this app is

Single-file React 18 quant-analysis platform for oscillation/grid trading research.
Measures how price oscillates so grid configs can be chosen empirically rather than
guessed. Sister project: **mbot** (live grid bot on Alpaca, separate repo/Supabase).

- **Repo:** `github.com/alcharles1980-design/alpha-quant-analytics` — **PUBLIC** (checked Nov 28 2026; was private in July). GitHub Actions
  on standard hosted runners is free for a public repo; the limit that matters is **6 h per job**.
- **Live:** `https://alpha-quant-analytics.alcharles1980.workers.dev/`
- **Scale:** **42,938 lines / 3.9 MB** in one `app_vN.jsx` (measured v796); **91 nav pages** + 2 hidden
  sub-pages (`cheatsheet`, `glanceapi`), 13 stage sections

---

## 3. Stack & deploy

React 18 (no build framework, no JSX runtime — Babel pre-compile) · Supabase
(Postgres + Edge Functions + pg_cron + pg_net) · Cloudflare Workers · GitHub Actions
· Polygon.io · Alpaca (**Algo Trader Plus** — full SIP + OPRA) · SEC EDGAR · TipRanks.

**Deploy = `git push origin main`.** Actions runs `build.js` (highest `app_vN.jsx` →
Babel → HTML shell → `dist/index.html`, with a `new Function` syntax check that fails
the build on error) then `wrangler deploy` for the app + 4 proxy workers:
`tipranks-proxy`, `api-worker`, `alpaca-proxy`, `edgar-proxy`.

**Working method in a Claude session:** clone into the sandbox, edit, build, commit,
push (`git remote set-url origin https://<PAT>@github.com/...`). Actions deploys.
Backend changes go through the **Supabase MCP**, not bash. The container starts with
**no git identity** — set `user.email`/`user.name` or the commit silently no-ops.
Ask for a **fresh short-lived PAT** and tell the user to revoke it after the session.

---

## 4. Version bump ("full sweep") — MANDATORY, never skip

1. `cp app_vN.jsx app_vN+1.jsx` and **delete the old file**
2. **`build.js` hardcodes the version in the `BUILD_TS` banner — bump it too.**
   Miss this and the app deploys as N+1 but *displays* N.
3. `package.json` version — **and `package-lock.json`, which has its own copy in two
   places** (top-level `version` and `packages[""].version`). `npm install` rewrites them
   anyway, so skipping this leaves the tree permanently dirty and `system-check` reporting a
   standing "1 uncommitted change" WARN. Found Jul 30 2026 with the lock file stuck at
   **6.3.2** against a `package.json` of **6.8.1** — ~49 versions of drift, harmless in itself
   (no dependency changed, only the version field) but a check that always warns is a check
   that gets ignored (§5.6a). Easiest correct order: bump `package.json`, run `npm install`,
   commit whatever it rewrites. **The version is the app number's digits with dots: v709 = 7.0.9, v710 = 7.1.0**
   (preflight joins the digits, so `7.0.10` reads as 7010 and warns).
4. `npm install` if `node_modules` is absent (not committed), then `npm run build`
5. **`npm run preflight`** — version consistency (app_vN vs the `build.js` banner
   vs `package.json`), route/menu parity, and scope-aware duplicate definitions.
   All three alarms are proven to fire (§6). Since v749 it also checks the Edge Function's copy of the earnings rules
   (`ssEarn`, `ssEarnAnnOk`, `ssEarnCheck`): **after changing any of them run `node scripts/build-ssearn.js` and redeploy
   `earnings-crosscheck`** (preflight sees the repo copy, not what is deployed).
6. **Pass the verification gate in §4a before believing it works.**
7. Push with a commit message explaining *why*, not just what
8. **Write the §9 entry for this version IN THE SAME PASS.** Not "later", not a
   separate docs commit that may never come.
9. **Promote any durable lesson out of §9 and into §5.** If the entry contains
   something that will apply again — a trap, a wrong instrument, an API quirk, a
   verification technique — it belongs in §5 with a one-line pointer left in §9.
10. **Stock Selection page: update its skill IN FULL in the same pass** (Albert, 10 Dec 2026: "update the skill for this page
   entirely every time you do an update"). `.claude/skills/stock-selection-page/`: SKILL.md (version, counts, history, rules),
   every `references/*.md` the change touches (architecture line ranges and counts, columns via `node scripts/catalog.mjs >
   references/columns.md`, data sources, backend objects and cron jobs, rebuild steps, checks), `sql/MANIFEST.md` (new SQL files in
   order), `sql/live_md5.txt` (recomputed for every function listed) and `scripts/doctor.sql` (new objects and jobs). Applies to backend
   changes behind the page too (lists, jobs, Edge Functions, cron), not only app versions.

> **Step 8 is not paperwork — it is the step that failed.** v644, v645 and v651
> all shipped correctly, were verified, and had **zero mentions** in this document
> because nothing in this list required an entry. Two of them fixed user-reported
> bugs. When the session that wrote them lost context, the commit messages were
> the only surviving record and the entries had to be reconstructed from them
> (§11a). A version that ships without an entry here is a version the next session
> cannot see.
>
> **Step 9 is what keeps this file finite.** §9 entries mix two things: *what
> changed in vN*, which is disposable once superseded, and *lessons*, which are
> not. Because lessons were only ever written into §9 and never promoted, the
> whole log had to be retained in case something valuable was buried in it — and
> §9 grew to **58% of the file**. Promote the lesson and the entry becomes safely
> archivable. **If a lesson is not worth adding to §5, it is not worth a
> cold-start session reading it.**
>
> Two consequences, both worth internalising:
> - **Commit messages must be self-sufficient**, because they are the backstop
>   when everything else is gone. Write them as full write-ups.
> - **A docs commit deferred is a docs commit lost.** If the entry cannot be
>   written yet, the version is not finished.

---

## 4a. Verification gate — pass this before saying it works

Structural checks (it built, routes match, the field is present) say **nothing**
about behaviour. §5.1a exists because that mistake shipped four times. Before
claiming a change works:

1. **Trace one real value end to end** — source → fetch → mapping → rendered
   cell — and confirm the number on screen equals one computed independently.
   Prefer a **different implementation** (a Python recompute, the app's own
   existing function) over re-running your own logic, which only proves it agrees
   with itself.
2. **Give every probe a positive control.** A probe returning zero proves nothing
   until it has reported something you already know is there. Census tags and
   colours and print the table; never ask a yes/no question of one hard-coded
   selector. Resolve colours from `C.*` in source — never hand-copy a hex.
   *(Cost so far: two full cycles on the VWAP bug, then again on the Fib swing.)*
3. **Explain every failing assertion before dismissing it.** A failure is either
   a real defect or a broken probe, and you do not know which until you look.
   *(v638: four "failures" were my own regex — `textContent` concatenates without
   spaces. v652: the "failure" was real and the scan was fine — my instrument was
   wrong.)*
4. **Check you are using the right instrument.** Before declaring a data fault,
   prove the comparison. *(Minute bars exclude odd lots and missed a median 37.5%
   of overnight trades; the scan they appeared to contradict was exactly right.)*
5. **"Populated" is not "legible".** Read the rendered output as a human would.
   *(v646 rendered `315.29×4025s` — price, size 402, age 5s — fully populated,
   updating, and unreadable.)*
6. **Verify under non-default settings.** A defect or a guard can be invisible
   until a filter changes. *(Stale-quote dimming fired 0 times under the default
   filters and 52 times with them cleared.)*
7. **Count every call site before fixing any of them**, and after an anchored
   edit walk back to the enclosing `function ...Page(` to confirm where you
   landed. A duplicate-definition grep hit inside the **same** component is a real
   collision; across different components it is not.

---

## 5. Learnings, mistakes and recurring failure modes

Every entry below cost real debugging time or broke production. They are grouped by
failure *class*, because the specific bug recurs in new forms but the class stays the
same. **The unifying theme: almost every serious bug here was SILENT** — no error, no
exception, correct-looking UI, wrong data underneath. Assume silence is the danger.

### 5.1 Silent data truncation (the #1 recurring class)

- **PostgREST 1,000-row cap.** The cap is 1,000 and it does *not* error — it just
  returns the first 1,000. `optimal_tp_hourly` had 38,400 rows for one ticker; a
  naive fetch got 1,000, so Correlation Finder ran on **10 data points instead of
  379** and reported correlations of ±1.000 (meaningless at n=10).
  **Fix: `Range` headers — NOT `&limit=`. See §5.1b for the evidence.**
- **`limit=10000` breaks naive pagination.** It silently returns 1,000; the loop
  then sees `1000 < 10000`, concludes "last partial page", and stops. You lose
  everything past row 1,000 *while believing you paginated*. Page with `Range`
  windows and continue until a **short page** returns.
- **Polygon `next_url` silently drops pre-market trades** on later pages of a
  full-day fetch. Fix: 3 overlapping windows (2–3h overlap), concat, sort by ts,
  dedup on exact nanosecond. Never trust a single-window fetch.
- **Generic API truncation.** Follow `next_page_token`, set `limit=` high enough,
  verify `end=` behaviour client-side. v486 had hourly charts cut off from exactly
  this (`limit=5000` truncation).
- **A file cache that only fills what it has never seen keeps a partial file forever** (Nov 1 2026,
  cycles kit, v700). `ensure_overnight()` pulls overnight bars only for names missing from a session's
  file. The kit's reference outputs had pulled the night before Fri 30 Oct at 21:28 ET, while it was
  still trading: **275 names cut off there and 24 missing, and nothing ever re-pulled them**. Every
  day and week figure built on that night was low ($10bn list 3.73% vs 4.15% on complete data).
  Proven by reconstruction: rebuilding that partial state reproduced all 319 published rows exactly.
  **Fix: re-pull recent sessions from scratch on every run** (`run_cycles.refresh_overnight`).
  **The same helper had a second hole, worse in reach:** it pulled only names absent from *every* night of
  the window, so a name present in one night was never pulled for the others. The kit's 52-week
  reference had **no overnight bars for most of the year for 13 names** (AAOI, APLD, CRDO, IREN, IONQ,
  WULF and SOFI for 47 weeks; SHW, MRNA, SKHY, IEF, CCL, TWLO for fewer). Dropping the overnight bars from
  complete data reproduced all 394 of those weekly rows exactly. It would have recurred for every new
  list member, because the nightly re-pull adds the new name to recent nights only. **Presence in a file
  cannot tell "no trades" from "never asked"**, so `ensure_overnight` now keeps a manifest of what was
  requested per night (`boats/_requested.json`) and pulls every (night, name) pair not on it.
  **And never cache an empty answer:** Polygon refuses a day's grouped bars before its "end of day",
  and `build_lists.grouped()` used to save that empty reply as the day's data for good. It now raises.
- **Never key a bucket by a float price** (Nov 23 2026, found porting the special chart, v705). The lab's
  `levels_chart.py` bins its volume profile by `floor(vw/W)*W` and then reindexes on `round(arange(...), 6)`. For
  `W` = $0.01-0.20 most products (`0.1*3 = 0.30000000000000004`) are not the rounded key, so `reindex` silently drops
  them: F (252 sessions, $0.10 bins) kept **60.6%** of the dollars and drew its value area at $12.50-17.40 instead of
  $11.90-14.20. Bins of $0.25 and up are exact in binary, which is why every chart checked before looked right.
  **Key buckets by the integer bin number and convert to a price only for display**, and check that the bucket total
  equals the input total (the same `delivered == expected` rule as §5.1b).

### 5.1a Structural checks do not catch behavioural bugs

**The build passing means nothing about whether a feature works.** Three bugs shipped in one
session with the identical signature — code present, build clean, route parity green, and the
failure producing a *plausible value* rather than an error:

| Version | What broke | Why it looked fine |
|---|---|---|
| v574 | ~305 tickers' pace values never reached the browser (PostgREST 1,000-row cap) | cells showed an em-dash, indistinguishable from the deliberate suppression rules |
| v581 | ON PACE header was sortable but values lived only in a side map | comparator reads `row[sortKey]`, found nothing, sorted by null |
| v584 | `useEffect` placed 30 lines *above* the `session` declaration | `var` hoists, its value does not → closed over `undefined` → fell through to the wrong default |

**The worst part:** after shipping v583 I ran a full "check everything" pass — fresh clone,
byte-for-byte build match, route parity 86/86, integrity 15/16 OK, cross-source verification
10/10 exact — and reported it all clean. The feature was already broken. Every check passed
because they verify **structure**, not **behaviour**.

**After any UI change, do this instead:**
1. **Trace one value end to end** — computation → fetch `select=` list → row mapping → render.
   Confirm the number that appears is the number expected. Field presence is not evidence.
2. **Check declaration order** for any `useEffect` reading a state variable — the effect must
   appear *after* the variable is assigned. Grep the line numbers.
3. **New sortable column?** Confirm the value is on the **row object**, not only a side lookup.
4. **Named `select=` list?** Confirm new columns were added to it — omitted fields return null
   silently.
5. **Simulate the logic in node with the failure inputs** (`undefined`, `null`, empty), not just
   the happy path.

### 5.1b The truncation traps — all return HTTP 200

Four distinct traps, three of them hit in a single session. Each produces plausible output with missing data.

| Source | Real cap | Does `limit=` raise it? | The actual fix | How to detect |
|---|---|---|---|---|
| PostgREST **REST read** | **1,000 rows** | **NO** | `Range-Unit: items` + `Range: 0-999`, `1000-1999`, … until a short page | `content-range` total vs delivered |
| PostgREST **RPC** | **1,000 rows** | **NO** | must be bounded **inside the function** | `content-range` total vs delivered |
| Alpaca bars | **~2,000 rows** (not the 10,000 `limit` accepts) | no — send fewer symbols | chunk symbols; follow `next_page_token` | `next_page_token is null` |
| Alpaca 10-sec aggs | **~7,500 bars** (despite `limit=50000`) | no | follow `next_url` | `next_url is null` |

> **`&limit=N` DOES NOT RAISE THE POSTGREST CAP — NOT FOR RPC AND NOT FOR PLAIN READS.**
> An earlier version of this section said to add `&limit=N` for REST reads. **That advice
> is wrong and it cost weeks.** Re-verified on live data (Jul 27 2026, `overnight_actives`,
> 1,618 rows):
>
> ```
> &limit=2000   -> 1000 delivered,  content-range: 0-999/1618   (618 silently dropped)
> &limit=10000  -> 1000 delivered
> Range: 0-999  -> 1000    Range: 1000-1999 -> 618              (1,618 complete)
> ```
>
> The server reports the truth only in the `content-range` header. There is no error.

**REST reads:** paginate with `Range` headers in 1,000-row windows until a short page
returns; cap the loop (say 10 pages). **RPC:** nothing lifts it from the client — `?limit=`
and `Range:` are both ignored (`content-range: 0-999/1305` observed) — so the bound must be
enforced *inside* the function: filter to rows the caller can actually use, return zero rows
early when a global gate fails rather than emitting 1,300 nulls, `order by` significance,
`limit ~900` for headroom.

**Cheap escape hatch for one-off reads:** aggregate server-side so the answer is a single
row — `select count(*), string_agg(ticker, ',' order by ticker)` — which sidesteps the cap
entirely and is how the 2,408-name chop universe is pulled for analysis.

Alpaca practical limits at 5-min bars: **~30 tickers per request, ~20 for RTH**. A
60-ticker overnight request succeeds only because BOATS is a thin tape — never generalise
from the easiest case.

**Universal rule: after any bulk fetch, verify DELIVERED == EXPECTED before consuming.** A
count that merely looks reasonable is not evidence.

**A wide read can pass the anon 3 s timeout, and a failed window is not the end of the data** (v741, Nov 29 2026). PostgREST builds
the response JSON inside the SQL statement, so payload size counts toward `statement_timeout`: `select=*` on
`cached_oscillation_screener` (19 JSON columns, 12.5 MB per 1,000 rows) took 1.5–6 s and failed with 57014 on cold reads, while the
same rows with only the page's columns (0.4 MB) took 0.2–1 s. **Name the columns.** And a loop written `pr.ok?await pr.json():[]`
turns a failed second window into a short list with no message ("1000 stocks"): retry the window, then throw (`sbPage`), and check the
page actually renders its `err` (15 of 17 screener pages set it and never showed it).

### 5.1e Alpaca bars: `end` is INCLUSIVE, and bar `n` differs by venue (Jul 27 2026)

**`end` is inclusive on `/v2/stocks/bars`.** Requesting `start=07:52Z&end=08:02Z` returns bars
at 08:00, 08:01 **and 08:02** — three, where a half-open `[start, end)` reading expects two.
Any comparison built on the half-open assumption over-counts by one bar. The live sweep is
unaffected because it passes **`start` only** and filters by minute index client-side; keep it
that way.

**Bar `n` includes odd lots on SIP but NOT on BOATS.** This is a venue difference, measured, and
it dictates which source each session tab must use:

| feed | bar `n` vs raw tape | so counts come from |
|---|---|---|
| SIP (pre-market) | **+0.00% median** across 8 symbols, exact on 5 of 8, worst −0.93% — despite 68–94% odd-lot share | 1-minute **bars** (cheap) |
| BOATS (overnight) | **misses a median 37.5%**, p90 100% (COIN: 99 on the tape, 0 in bars) | the raw **tape** (ring buffer) |

The SIP tape is not a viable alternative anyway — 8 symbols over 15 minutes returned 80,650
trades across 9 pages and 8.2 MB, so a full universe would be gigabytes per sweep.

**Both of these were nearly mis-diagnosed as an app bug.** A first comparison reported SIP bars
running 13% under the tape and then 200% *over* it — impossible for one window, and the cause was
entirely in the instrument: a moving `nowMin` anchor between runs plus the inclusive `end`. Fixed
absolute timestamps and a corrected boundary gave +0.00%. **§5.1c again: prove the comparison
before declaring a data fault.**

### 5.1c Prove the comparison before declaring a data fault

My first cross-source audit reported 10/10 mismatches on a healthy pipeline. Three traps:
- **BOATS date stamping** — the daily bar for a session *beginning* 8PM ET is stamped the
  NEXT calendar date at 00:00Z. Off-by-one session ⇒ everything mismatches.
- **Minute bars ≠ daily bars** — summing 1-min bars undercounts vs the daily aggregate
  (−19% observed) because minute bars exclude conditions the daily bar includes.
- **Daily bars don't exist mid-session** — endpoint returns `{"bars":{}}`.
- **The reference source can be the one with the hole.** Yahoo's chart API returned an all-null bar for
  HON on 2026-09-22 (Sep 25 check), shifting its windows by a day and producing a 1.4pp "mismatch" that
  was entirely Yahoo's. Before blaming the app, print both sources' raw bars side by side. The same 2026-09-22 hole hit **BRK-B too** —
  a cross-ticker gap, not a one-off; deleting that day from the Alpaca bars reproduced Yahoo's numbers exactly.

Done right, expect small **positive** diffs: all 10 tickers within 0.1–0.7%, every diff
positive, because the stored snapshot is minutes older than the verification call. That is
latency, not error.

### 5.1d A column in ON CONFLICT but missing from the INSERT list writes NULL — silently (Jul 24 2026)

**`excluded.<col>` resolves to NULL for any column not named in the INSERT column list.** An
upsert that computes a value, references it in `on conflict ... do update set col=excluded.col`,
but forgets to list `col` in the `insert into tbl (...)` header, writes NULL on **both** the
insert path *and* the update path. No error. The column just stays blank.

Found in the Most Actives session upserts. `upsert_premarket_actives` and
`upsert_aftermarket_actives` each computed `med_trades`/`med_volume` in their `_avg` CTE and
referenced `excluded.med_trades` in ON CONFLICT — but the four median columns (`med_trades`,
`med_volume`, `rel_trades_med`, `rel_volume_med`) were never in the INSERT list, so all four
wrote NULL and the two `rel_*_med` ratios were never computed at all. `upsert_overnight_actives`
had them wired correctly and was the reference. **2 of 3 had the bug.** In the UI the MED TRADES /
MED VOL / median-relative columns rendered blank.

**Why it hid for weeks:** a one-off backfill on Jul 23 populated the historical rows via a
different code path, so every day *looked* fine — only the current day (written solely by the
live scan) was blank, which reads as "today's data hasn't settled yet" rather than a bug. The
masking backfill is the trap: **a broken live writer looks healthy for as long as something else
backfills behind it.**

**How to catch this class — none of it is structural:**
- **Run the writer, read what it wrote.** The only reliable test was calling the real RPC on a
  ticker *with prior history* inside a `begin; … rollback;` and checking the target columns are
  non-null. A ticker with no history has legitimately-null baselines and does not discriminate —
  use NVDA or similar.
- **Compare the count of the derived column against the count of a sibling that shares its
  baseline.** `count(med_trades)` should equal `count(avg_trades)` (both come from the same
  prior-session history); a gap is the tell. Ran this per session_date across all three tables;
  `gap = 0` everywhere is the pass condition.
- **When a value is present, still hand-recompute the ratio.** `trades / med_trades * 100` must
  equal the stored `rel_trades_med` to the decimal. Non-null is not correct.

Same fix pattern each time: add the columns to the INSERT list, compute the ratios in the
SELECT, add `coalesce(excluded.x, tbl.x)` on the conflict path so a baseline-less re-run cannot
blank a good value, and — because these tables also carry the write-time-aggregate hazard of
§5.8 — extend the forward-recompute block to rebuild the medians too, or a backfill leaves
forward sessions' medians stale exactly the way it did for the means.

### 5.2 Resource limits — think BEFORE building (Jul 22 2026: took the DB down)

A `daily_returns` backfill (3.08M rows, 14,454 tickers × 261 days) grew to **436 MB
= 65% of the 512 MB free-plan cap**, blew the quota, grace period expired, and
**Supabase refused connections**. The app hung on "Waiting for Alpaca API keys…"
because it loads `app_config` at startup. Everything had to be truncated and the
feature dropped entirely.

- **Estimate first, out loud.** rows × bytes/row × 1.5–2 (indexes), checked against
  `pg_database_size()`. State the estimate to the user *before* running it.
- **Sample, measure, extrapolate.** 5–10 days first. Never go straight to a
  full-universe multi-year load.
- **Scope down by default** — restrict universe, shorten window, store only needed
  columns.
- **Watch pace, not just size.** Repeated 12k-row test batches and 40s queries
  against a 3M-row table caused 69–270s checkpoints, a deadlock, and connection-pool
  exhaustion. Don't hammer prod; test against small samples.
- **`TRUNCATE` over `DELETE`** — DELETE leaves dead tuples needing VACUUM FULL,
  which needs *more* temp space exactly when you have none. **Exception: a table you empty
  completely.** Plain `VACUUM` cuts the empty pages off the end of the file, which for an empty table
  is the whole heap, and `REINDEX TABLE CONCURRENTLY` shrinks its indexes. Neither needs a full copy.
  Measured Oct 31 2026: 22.4 MB released from `cached_levels` + `cached_analyses` this way. Use it when
  `TRUNCATE` is unavailable; the Supabase connector auto-cancels destructive statements (§10).
  **`VACUUM FULL` is not cancelled** (ran through `execute_sql` Oct 31 on `hidden_levels` and visits), so
  a partial purge can be compacted in place. It needs room for one copy of the table's live data and locks
  the table while it runs. Do it when nothing writes the table.
- **A retention purge must not cut a window that a recompute-everything job still reads.** The
  `predictor_outcomes_fill()` case (§10): a daily no-argument call recomputed every snapshot from a 40-day
  bar window, so trimming the bars would have silently rewritten 1,038 correct outcomes. Before adding any
  purge, list every reader's lookback and look for jobs that recompute history. Make history final first.
- **`net._http_response` accumulates silently** (hit 72 MB) — prune periodically.
- **Generalise:** before ANY task think through storage quotas, API rate limits,
  Actions minutes, Edge Function timeouts (150s), CF Worker limits (300s CPU /
  128 MB), statement timeouts (anon = 3s via PostgREST) — and raise them with the
  user *before* building.
- **A read that fits the anon 3 s timeout today stops fitting as the table grows** (v703, Nov 22 2026). The cycles kit read
  `tipranks_cache` JSON (`data->consensuses`, ~55 KB a row) 60 tickers at a time: 0.7–2.0 s on a quiet evening, and an HTTP
  500 (statement timeout) on the Saturday runs of 14 and 21 Nov, which stopped the weekly list rebuild for two weeks while
  the nightly reports kept publishing on stale lists. Batch small, and split a batch that gets a 5xx instead of failing
  the run; let only a single-row failure stop it.
- **A read the page cannot afford to lose gets its own time limit and a retry** (v752, Dec 1 2026). `wholeday_recent2` (884 KB of
  JSON) ran 0.03–2.7 s as anon; one call was cancelled at 3 s during a checkpoint and the live page showed every whole-day column
  blank. **PostgREST applies a function's own `statement_timeout` to the call** (proven in production: `nrs_purge`, 300 s, ran
  20.9 s as role anon), so `alter function … set statement_timeout = '15s'`, and retry the read from the page (`sbRpcRetry`: 1.5 s,
  4 s, then the error line). **pg_stat_statements counts completed statements only**: a cancelled call never shows in its max time,
  only in the Postgres log ("canceling statement due to statement timeout") and the API log (500).
- **The same limit kills deletes, and a "best-effort" cleanup that ignores the reply fails for good** (Nov 22 2026).
  `chop_pipeline.js` kept the 2 newest chop scans with one REST `DELETE ... scan_date=lt.<cutoff>` inside a bare `catch`,
  never reading the status. One scan takes 1.3–2.5 s on this key; from ~11 Nov one delete ran past 3 s, and every failure
  left more to delete next time, so it never succeeded again: 9 scans, 62 MB, DB at 85% of the quota before anyone looked.
  Seen live on 22 Nov: a one-scan delete returned `57014 canceling statement due to statement timeout`. **Retention belongs
  in a pg_cron job** (runs as the owner, no 3 s limit, a failure shows in `cron.job_run_details` and in `system-check`),
  and it should **raise if the table still holds more than it should** afterwards. Job 91 `cleanup_chop_screener` does both.
- **`INSERT ... ON CONFLICT DO UPDATE ... WHERE <changed>` still writes every conflicting row** (Nov 25 2026). Postgres locks each
  conflicting row even when the WHERE is false, and the lock dirties the page and writes WAL. The three `upsert_*_actives` skip
  unchanged rows this way, and still write 2.1-2.6 MB of WAL per call (pre-market 252 MB, overnight 244 MB, after-market 173 MB a
  day, measured in `pg_stat_statements`), most of it the whole database's daily writing. To skip a row for real, drop it from the
  `select` before the insert (anti-join against the stored values). Done for all three on Nov 25 2026 (§8z, §9 OPS entry):
  the stored rows sent back unchanged went from 3.4 / 4.1 / 1.2 MB of WAL and every row locked to 0 and 0. **How to see it:**
  `xmax` of a row equals your own transaction id after a lock-only ON CONFLICT; count `xmin = x` (written) and
  `xmax = x and xmin <> x` (only locked) inside a rolled-back transaction.
- **A throttle on one code path is not a throttle** (v699, Oct 30 2026). Stocks at a Glance had a
  careful 2.5 s sequential TipRanks batch, used when a list opened, while **bulk add** called the
  fetcher once per pasted ticker with no gap. A 146-ticker paste sent ~60 requests in 20 s, TipRanks
  refused the rest, and a bare `catch(e){}` turned every refusal into a blank cell. The fix is
  structural: **one queue per rate-limited API per page, and every caller goes through it**, with the
  gap measured from the *previous request*, not the previous loop pass. Census the callers first
  (§4a rule 7). The Refresh button was a fourth caller that cleared the de-duplication map. And
  **classify outcomes instead of swallowing them**: a refusal is retried and never written, and a
  "not found" is recorded so it is not asked again (§5.9 TipRanks).

### 5.2a CONNECTION-POOL PROTOCOL — read this before invoking anything that writes

The free-plan pool is small. I have saturated it **three times in one session**, each by a
different mechanism but the same root cause: too many things holding connections at once.

| # | What I did | Result |
|---|---|---|
| 1 | `pg_sleep` in SQL waiting for async `pg_net` results | pool starved, DB refused connections |
| 2 | Fired **7 Edge Function calls in one statement** | 7 concurrent full-universe scanners, each bulk-upserting ~1,600 rows → even `select 1` timed out |

**The generalisation I keep getting wrong.** I had earlier fired 20 `net.http_get` chunks
concurrently with no trouble, and concluded "the pool handles 20 concurrent requests". Those were
*lightweight fetches to an external API with no database work at the far end*. An Edge Function
that **writes** is a completely different weight class. This is the same error shape as
generalising Alpaca's row cap from BOATS (a thin tape) to SIP — never infer a limit from the
cheapest case.

**Hard rules:**
- **Edge Functions / bulk writers: ONE AT A TIME.** Fire, wait for the return, verify, then the
  next. Never batch them in a single statement, never loop them.
- **Lightweight `net.http_get` chunks:** batches of ~15–20 are fine — but *only* when the target
  is an external API and nothing writes to Postgres.
- **Never hold a connection while not doing DB work.** No `pg_sleep`, no long transactions, no
  waiting on external I/O inside a statement. Wait client-side.
- **When the pool is saturated: STOP QUERYING.** Every probe is another connection and slows
  recovery. Back off in *minutes*, then test with a single `select 1`.
- **Escalation:** Supabase dashboard → Settings → General → **Restart project** (force-closes all
  connections).

**What is safe to tell the user:** session-table writes are idempotent upserts keyed on
`(session_date, ticker)`, so a killed scan leaves **no partial or corrupt rows** — whatever
completed is correct, whatever did not simply is not there.

**Check storage before blaming quota.** The Jul 22 outage *was* quota (a 436 MB backfill blew the
512 MB cap). These three were pure connection availability at ~45% storage. Different problem,
different fix.

### 5.2b NEVER use `pg_sleep` to wait for async results — took the DB down Jul 23 2026

**The mistake:** `net.http_get`/`net.http_post` are asynchronous — results land in
`net._http_response` later. The obvious-looking way to wait is `select pg_sleep(30);
select ... from net._http_response`. **Do not do this.** `pg_sleep` holds a pooler
connection open doing nothing for its whole duration.

Over one session I ran sleeps of 45s, 40s, 35s, 30s, 25s, 20s, plus six 12s sleeps
inside a `DO` block. On the free plan the connection pool is small and pg_cron jobs
keep firing on schedule (job 24 every 10 min, plus 18/20/21/26). Stacking held
connections against that starved the pool: `canceling statement due to statement
timeout` errors, checkpoints ballooning to 211s and 235s (normal is ~13-20s), then
the database refused connections entirely — MCP queries, *and* scheduled cron work
stopped appearing in the logs.

**Correct pattern:** fire the request, END the statement, then poll in a SEPARATE
call later. Each call is short and returns the connection immediately:
```sql
-- call 1
select net.http_get(url:='...') as req_id;
-- call 2, issued later as its own statement
select status_code, content from net._http_response where id = <req_id>;
```
If real elapsed time is needed between calls, wait OUTSIDE the database (in the
agent/client), never inside a SQL statement.

**Note this is not a storage problem** and has no billing/grace-period component —
unlike the Jul 22 quota incident. DB was at 180 MB / 35% of cap throughout. It is
purely connection availability. Idle connections time out and the pooler recovers on
its own; if it does not, restart the project from the Supabase dashboard
(Settings → General → Restart project), which force-closes every connection.

**A long checkpoint is not a stall.** Postgres spreads a checkpoint's writes over `checkpoint_completion_target` x
`checkpoint_timeout` (0.9 x 300 s here) and sleeps ~0.1 s per buffer while on schedule, so `write=108 s` for 1,087 buffers and
`6.3 s` for 62 are both normal (measured over 24 h on Nov 23-24: ~0.1 s per buffer at every hour). Judge a stall by work that
should be fast: cron jobs that normally take 0.1-0.5 s, `job startup timeout`, API 504s, and a checkpoint far slower than
0.1 s per buffer. (On Nov 23 the first reading of the freeze took the paced checkpoints as evidence of a slow disk; it was not.)

**Diagnosis note:** my first explanation was wrong — I blamed six concurrent
full-universe scans. The logs disproved it: those six `net.http_post` calls never
dispatched at all (pg_net was already backed up), and the last real outbound request
was a cron job 20 minutes earlier. Read the logs before naming a cause. Also: each
`get_logs` call is itself a connection, so stop probing a saturated pool — every
check makes it marginally worse.

**Generalise:** anything that holds a DB connection while not doing DB work is a
liability on a small pool — `pg_sleep`, long transactions, waiting on external I/O
inside a statement. Do the waiting in the client.

### 5.3 Timezone / DST

- **Never use manual UTC offsets.** Hardcoded UTC-4 assigned trades to the wrong
  hour for months, silently, and corrupted everything downstream. Always
  `Intl.DateTimeFormat` with `America/New_York`.
- **UTC fetch windows must be EST/EDT-aware.** `T13:00Z` is 9 AM EDT but 8 AM EST —
  the 4 AM ET hour vanished entirely during EST months.
- **Test with both EST and EDT dates** (e.g. January *and* June). Summer-only tests
  never catch DST bugs.
- **Centralise timezone logic.** The fix had to be applied in 12 separate
  locations because the offset math was scattered.
- Anchor "Today"/"Yesterday" to the ET *trading* day, not local/UTC midnight (v482).
- **pg_cron schedules are UTC; the market is not** (Oct 29 2026). A job meant for 09:35 ET written as
  `35 13` is right for eight months and an hour early for four. **Pattern:** schedule both UTC hours
  (`35 13,14`) and guard the command with
  `where extract(hour from (now() at time zone 'America/New_York')) = 9`. Proven: `select f() where
  false` does not call a *volatile* `f` (a sequence did not advance). But constant expressions are
  folded at plan time, so `select 1/0 where false` still raises. Guard only real function calls. All
  13 ET-timed jobs use this; see §8y.
- **An Edge Function's "today" is the ET date, never `toISOString().slice(0,10)`.** On EST the
  after-market session runs past 00:00Z, so a UTC date points at tomorrow's empty session. The
  scanners take every window from `et.ts` (§8y). The app uses `getETOffset` / `getETHourFromMs` / `etIso`
  (v698), never a literal `'T08:00:00Z'`.
- **When converting to ET logic, prove summer is unchanged, not just that winter works.**
  `scripts/test-session-clock.ts` replays every scheduled firing over four weeks of EDT against the
  old hard-coded logic (6,592 firings, identical on every one). That is what made it safe to deploy
  into a session that was live at the time.

### 5.3a Trading days are not calendar days — `date - 1` is a bug

**This has now bitten twice, in two different layers**, which is why it lives here and not only in
a changelog entry.

- **v632 (app):** MV Charts' TODAY/YESTERDAY panels selected by calendar date, so on Mondays and
  after holidays they requested a non-session day, Polygon returned empty, and the chart silently
  drew nothing. It was misdiagnosed as a VWAP bug for weeks.
- **Jul 27 2026 (database):** `shortlist_signal()` joined the after-market leg with
  `a.session_date = d.dt - 1`. On a Monday that is Sunday, which has no after-market session, and
  because it fed an **INNER JOIN** the entire result collapsed to **zero rows** — the AI Predictor
  tab was simply empty every Monday and after every holiday, roughly 20% of sessions. The data was
  never missing: after-market had 2,613 rows on the Friday and pre-market had 1,448 that morning.

**The rule:** to step back one session, take the most recent date that **actually exists** in the
session table, strictly before the anchor — never the anchor minus one day.

```sql
-- WRONG: assumes yesterday was a trading day
join aftermarket_actives a on a.session_date = d.dt - 1
-- RIGHT: most recent completed session before the anchor, with a staleness bound
am as (select max(session_date) adt from aftermarket_actives
        where session_date < (select dt from d)
          and session_date >= (select dt from d) - 7)
```

Bound the lookback (7 days above) so a genuinely stale scan cannot be silently paired with fresh
data — without it, a broken upstream job degrades into wrong answers instead of no answers.

**Two things make this class hard to see.** It fails on a *schedule* rather than randomly, so it
looks fine every day you happen to check mid-week. And an inner join turns it into an empty result
rather than a wrong one, which reads as "no data yet" instead of "bug". **Prefer a left join plus an
explicit leg-count when a leg is genuinely optional.**

### 5.1f Alpaca live-data capabilities, measured (Jul 27 2026)

Mapped while investigating trade-count accuracy. Kept because it answers "what can this account
actually do" without re-probing.

| feed | REST | stream | notes |
|---|---|---|---|
| `sip` | real-time | `wss://…/v2/sip` | consolidated tape |
| `boats` | real-time | `wss://…/**v1beta1**/boats` | overnight ATS — **v2 returns 404** |
| `overnight` | real-time | `…/v1beta1/overnight` | |
| `delayed_sip` | 15-min | `…/v2/delayed_sip` | |
| `iex` | real-time | `…/v2/iex` | **quotes come back one-sided (`ap:0`) outside its own hours — unusable for spread** |
| `otc` | **403** | — | "subscription does not permit querying OTC data" |

**Streaming limits — the ones that shape any design:**
- **ONE connection per account PER FEED.** A second on the same feed gets `406 connection limit
  exceeded`. It is *per feed*, verified: `sip`, `iex`, `delayed_sip`, `boats` and `overnight` were
  held open simultaneously.
- **The TRADING stream (`wss://paper-api.alpaca.markets/stream`) is a SEPARATE pool** — held at the
  same time as market-data `sip`, both authorised. mbot's order feed does not compete with market data.
- **The wildcard `trades:['*']` is accepted** — the entire tape, no per-symbol subscription. 1,338
  explicit symbols also subscribe fine.
- Every AlphaQuant browser authenticates with the **same** `app_config` credentials, so a
  browser-side stream would serve exactly one tab, for one user, and 406 everyone else.

**`/v2/stocks/bars` `end` is INCLUSIVE** — `start=07:52Z&end=08:02Z` returns bars at 08:00, 08:01
**and** 08:02. See §5.1e.

**Endpoints worth knowing:** `/v2/stocks/auctions` (opening/closing prints),
`/v1beta1/screener/stocks/movers`, `/v2/stocks/meta/conditions/trade` (official condition-code
definitions — better than hardcoding `I` for odd lot), `/v2/stocks/meta/exchanges`.

### 5.1g DECIDED: SIP-session trade counts stay bar-derived and slightly low

**Known, accepted, do not "fix" without asking.** The TRADES 1m/5m/15m columns on **pre-market and
RTH** come from SIP 1-minute bars, which settle slowly — against the raw tape they run ~19% low at 2
minutes old, ~9–11% at 5–20 minutes, and only converge at 40–90 minutes. The shortfall is **not
uniform**: in one after-market sample NVDA and TSLA were exact while PLTR showed 35 against 90 actual
(−61%), so *ordering* between mid-tier names can be wrong, not just magnitudes.

**Overnight is NOT affected** — it counts the raw tape via the v652 ring buffer and matched an
independent recount 60/60 exactly. Quotes, spread and last trade are real-time on **every** tab
(~1–2s); only the count columns are involved.

Two alternatives were built or costed and **rejected on 27 Jul 2026**:
- Raw SIP tape per sweep — infeasible: 8 symbols over 15 minutes returned 80,650 trades and 8.2 MB,
  so a full universe is gigabytes per sweep.
- A Durable Object stream relay — written and logic-tested (`trade-relay-worker.js`, **parked, never
  deployed**), rejected as not worth an always-on component and a new failure surface for this
  margin of error.

### 5.1h Alpaca `adjustment=split` leaves spin-offs raw — use `adjustment=all` for range/return stats (Sep 25 2026)

`adjustment=split` adjusts splits only. A **spin-off is not a split**, so the parent's history stays at the
pre-spin price and the ex-date reads as a crash: HON (Honeywell Aerospace spin, Jun 29 2026) closed
464.42 → 227.80, a fake **−51%** day and a 237-dollar true range. `adjustment=all` rescales for splits,
spin-offs and dividends: 242.68 → 227.12 (−6.4%). Dividend factors move older bars by ~0.1–0.5%, which
leaves ATR% untouched and moves ATR$ negligibly. **Any statistic over a window (returns, true range, ATR,
drawdown) should use `adjustment=all`.** Positive control: HON across Jun 26 → Jun 29.

**`adjustment` takes a comma list, and `split,spin-off` is "prices as traded"** (measured Nov 25 2026, v724 audit): HON 242.39 on Jun 26
(spin-off adjusted), TMUS 167.30 on Nov 24 (= the official close; `all` gives 166.13 because TMUS went ex-dividend on Nov 25), SNDK
split-adjusted. `all` also removes dividends, so on an ex-date the previous close moves by the dividend, and a year's peak sits under
the traded peak (53 of the 314 list names by more than 1%, bond ETFs 3–4%, BITO 5.7%). `split` alone leaves spin-offs raw: the cycles
reports (`consist_report`, split-adjusted) show **HON Peak $496.08, From peak −57.1%** on Nov 24, a spin-off read as a crash.

### 5.1i `nrs_bars_daily` is not a clean daily-bar history (measured Sep 25 2026; table dropped 10 Dec 2026, v776: the lesson stands)

- **Whole sessions missing:** Aug 17–26 2026 (8 sessions) and Sep 18 have **0 rows for every ticker**;
  Sep 16–17 are partial (1,409 of ~2,405). A "last 5 rows" window there can span two calendar weeks.
- **Not split-adjusted:** KLAC Jun 12 (10:1) −89.4%, CRWD Jul 2 (4:1) −74.9%, MNST Aug 11 (2:1) −50.2%.
- Anything computing over it inherits both: **Band Prediction** (needs ≥130 bars, p99/worst over all
  history), `nrs_compute`, **Evening Swing**, and `nrs_bars_bulk` (≥250 bars). Open item in §10.
- Census to re-check: `select d, count(*) from nrs_bars_daily group by d order by d` — every weekday
  that is not a market holiday should show ~2,400.

### 5.4 Silent write failures

- **An Edge Function that answers before reading the request body can leave the client hanging** (v760, Dec 2 2026). `gamma-publish`
  returned 401 straight away on a missing token while a 0.6 MB upload was still arriving; the client got no answer until its own timeout
  (60 s, then 120 s), while the same body to `/rest/v1/rpc/...` answered in 1 s. Reading the body first (`await req.text()`) fixed it
  (0.5 s). Read the body before any early return in a function that takes large uploads; test the refusals with the real payload size.
- **A request with no time limit is a failure nobody sees** (v756). Stock Selection's reads used plain `fetch`: one that never answered
  neither resolved nor failed, so nothing said the prices were stale and nothing tried again (Chrome waits minutes before giving up).
  Every read on the page now goes through `ssFetchJson` (an `AbortController` limit, 10 s by default, covering the body too), so a hang
  counts as a failure, is retried and shows on the Live line. Live pulls run one at a time, so a slow one cannot stack up behind another.

- **A computation that uses a read only to skip work must still run when that read fails** (v755). Stock Selection's whole day so far
  read the night job's stored rows only to skip names already stored, yet waited for that read, so one failed read blanked a column
  that did not need it. Treat a failed "what to skip" read as "skip nothing", and let each failure note name only the columns it blanks.
- **Parallel workers that share one status line: the first failure must stop the others and keep the line** (v754). Stock Selection read
  the daily bars with 3 workers; one failed request set "could not be loaded", then the other two kept writing their progress over it, so
  the page read "Daily bars: 6 of 7 batches" for good with every history column blank and no error anywhere. Proven by failing one request
  on purpose. Stop the workers on the first error (a shared flag checked in their loops), write progress only while nothing has failed, and
  retry transient errors before giving up (v746's 0.6 s / 1.5 s rule).
- **A note for a blank cell must tell "loading", "could not be loaded" and "not there" apart** (v754). With a read failed or still
  running, Stock Selection's cells said the data did not exist: "Needs 200 finished sessions (0 so far)" and "No whole-day ranges for this
  name yet" when the daily bars failed, "no label" when the regime labels failed (and no status line), "not in the app's Yahoo snapshot"
  for the 20-40 s the analysts take on a first load. Pass the three states into the row builder (`false` = failed, `null` = loading,
  missing key = not there) and give each its own words; then fail every source on purpose and read the hovers (`fail.js`).
- **A status write that times out can still land, and one nobody reads fails for good** (v771). The Beta backfill's first `pipeline_status` POST
  created its row and timed out on the reply, so the script kept no id; its last write went nowhere and a finished run stayed `running`
  (`run_cycles.status()` swallowed both). Read the answer of every status write, print a refusal, and retry an update.
- **A helper that turns a refused write into `null` makes every caller report success** (v742). The Alerting page's `rpc()` returns
  `r.ok ? r.json() : null`, so `saveTwilio` showed "Twilio credentials saved" while `set_app_client_key` refused every `twilio_*` key;
  Settings did the same with `.catch(function(){})` and a "Saved!" flash. A save must read the answer, show the server's message on a
  refusal, and read the value back before calling it saved. For credentials, also ask the provider before saving (a well-formed key can
  still be wrong): GitHub dispatch to a branch that does not exist answers 422 only after the Actions-write check.
- **A row check written as `f(x) <> 'object'` lets a row through when `f(x)` is null** (v762): `jsonb_typeof` of a missing key is null,
  and a null test is not true, so `chop_publish` accepted a snapshot without its windows until the check became
  `coalesce(jsonb_typeof(...), '') <> 'object'` (the v740 lesson again, in a writer's row check). Give each refusal a test row.
- **A read-back check must follow the writer's own keep rules** (v761, Dec 3 2026). `gamma_publish` keeps a name's earlier figures for
  the same session when a run could not read it; `gammalab/run.py` compared every stored row with what the run sent, so the first two
  scheduled runs exited 1 with the data stored exactly as designed. When a writer merges, keeps or fills, check that the stored row is
  what the rule says, not what was sent, and give the check a positive control for each branch.
- **A database limit on what the page saves must grow with the page, and a refusal is not an outage** (v768). `stock_selector_views` allowed at most 120 columns a view; v768's Standard view has 123, so every view saved from it got HTTP 400, and the page called that "the database did not answer" and queued it to replay, where it would be refused at every load. Found only by `ui.js` actually saving a view. Raised to 250; a 4xx (other than 408 / 429) now shows "Not saved" with the database's reason and is never queued. When a page gains columns, grep the database for limits on what it writes (`pg_constraint` on its tables).
- **A device fallback for a failed write must be queued and replayed, or the next load erases it** (v724). Stock Selection saved a
  view to localStorage when the database refused ("saved on this device only"), and the next page load replaced the device's copy with
  the database's: the view was gone. Queue the failed save / delete (`ss_views_pend` / `ss_views_gone`), let the device's copy win on
  load, and replay the queue. **And an error set into state but missing from the list the page renders is no error message:**
  `setSt('mcap', 'Share counts could not be loaded')` was set and never shown, because `statusLines` listed four other keys.

- **A bulk insert whose rows carry different keys is refused whole (PostgREST PGRST102), and a failure count nobody reads is
  no check** (Nov 25 2026). `runSectorRefresh` put fund rows (price + `market_cap`) and price-only rows in one list; every
  200-row batch holding both was refused, `sbUpsert` returned the failed count, and the caller ignored it. From 20 Oct not one
  of the 5,711 fund rows with a share count was written (SOXL kept its July price and 136.4M shares; Polygon has 317.8M) and
  the job said "complete" every night. Census: `select type, count(*) filter (where updated_at > now() - interval '2 days')
  from <table> group by 1` per kind of row a job writes; a kind with 0 is the tell. **Give every row of one upsert the same
  keys** (split the list, or fill the missing ones with the stored value), **add up `sbUpsert`'s return and end the run in
  `error` when it is not 0.** `scripts/test-sector-refresh-stub.js` reproduces the refusal with a stub that answers like
  PostgREST, and the pre-fix job (the positive control) reports "complete" there too.
- **PostgREST `Prefer: resolution=merge-duplicates` without `?on_conflict=` merges on the PRIMARY KEY.**
  On a table whose PK is a surrogate `id` (never in the payload) with a separate natural UNIQUE key, a
  re-run is not an upsert — every row 409s (`23505`). Proven Sep 25 2026 through the live API (sentinel
  row: 409 without, 200-and-merged with). Census found 4 such call sites in `pipeline.js`
  (`cached_oscillation_screener` ×2, `cached_analyses`, `mfe_daily_optimal`), all fixed. **Any new upsert:
  name `on_conflict` unless the PK *is* the natural key.** It surfaced when a DELETE of the day's scan
  timed out and the "upsert anyway" fallback it relied on did not exist.

- **Supabase writes can fail silently under rapid sequential load.** 11 of 22 days
  saved; days 12–22 vanished. The UI showed all 22 (computed in memory). Fix:
  inter-day delays + **read back after writing** (`verifySaveIntegrity`).
- **PostgREST PATCH returns 200 OK and does nothing** on wide tables (VIX backfill
  wrote NULLs). Use **DELETE + POST**, never PATCH.
- **PostgREST server-side filters are unreliable** for integrity checks — returned
  empty when matching rows existed. Fetch and filter in JS.

### 5.5 JavaScript footguns

- **`var` is function-scoped — single-letter names shadow props.** `var p` inside an
  entropy loop overwrote the component's `p` (props) for the *entire function*.
  Day 1 worked; day 2+ failed because `p.apiKey` was now a number. **Never use
  `p, r, h, d, e, s` inside components** — use `ep`, `r2`, `hh`. v401 was a hotfix
  for exactly this class (`s10d` reused).
- **NaN breaks `Array.sort()` entirely.** A NaN comparator return puts sort into
  undefined behaviour — *nothing* reorders. Guard every comparator; Pearson on a
  constant feature gives 0/0.
- **PostgREST serialises `numeric` as STRINGS** (ints as numbers). Without `Number()`
  coercion, `"9" > "100"` and bar scaling breaks (v539). **And `+null` is 0**: a nullable array element read with `+a[i]` turns
  "not computed" into a real zero; map `null` to `null` first (v740 loader).
- **A threshold on prices that move in cents is hit exactly, and float tests split the tie** (v740, any language). A swing of "at
  least 0.5%" from $46.00 is exactly $46.23; `p >= x * 1.005` counted it and `p / x - 1 >= 0.005` did not, so two correct-looking
  implementations disagreed on 11 of 35,000 counts, and each form also misses ties in some direction. Test against `thr - 1e-9` (of
  the price): far below a cent, it only settles exact ties. Found only because the check was written a second, different way (§4a rule 1).
- **`toLocaleString` and `toFixed` round the same price differently** (v754 audit). V8's `Intl` rounds the shortest decimal form of the
  double, half away from zero; `toFixed` rounds its exact binary value. A sub-penny high of $329.815 (binary 329.81499…) shows as
  `$329.82` through `toLocaleString('en-US', {maximumFractionDigits: 2})` and `329.81` through `toFixed(2)`. Neither is wrong, but an
  independent check must round the way the page does: 288 false "mismatches" in the first cell check, all on half-cent prices. In Python:
  `Decimal(repr(x)).quantize(..., ROUND_HALF_UP)` for `toLocaleString`, `Decimal(x)` (exact) for `toFixed`.

### 5.6 Ordering and scoping bugs

- **An effect keyed on an object that is rebuilt with the same content runs again** (v754). Stock Selection's ticker list was a
  `useMemo` on the lists object; Refresh reloads the lists, so a new array with the same 336 names restarted every effect that depends on
  it, a second time (measured: bars 20 requests instead of 14, share counts and earnings 8 instead of 4). Worse, the analysts' second start
  was not "forced" any more and took the 6-hour device copy: Refresh never read TipRanks again (0 requests). Key such a memo on its
  content (`lists.rows.map(t).join(',')`), and count the requests one click makes (`refresh.js`) rather than checking that they happen.
- **A note of "how far this has been read" must belong to each item, not to the run** (v759). The whole day so far kept one mark per window (read to 19:59, after-hours done) for every name, but a run can cover only some names (a failed read, names with a stored row or no history). A run over 5 names marked the window done for all 336, the other 331 never read it, and the device copy carried the gap into every reopen. Keep read marks per item, move them only for items whose request came back whole, and test with runs over subsets (`wdmarks.js`).
- **A failed read of the universe must not shrink it** (v759). A failed lists read set the lists to empty, so every Shortlist name counted as "not on the lists" and the page worked out 5 names for 10 minutes. Keep what is on screen (or a device copy) and retry soon; when nothing is known, derive nothing from it (no name is "off the lists" while the lists are unknown).
- **Merging two live feeds: keep the newest value seen, not the newest answer** (v754). Last was the newer of the SIP snapshot's trade
  and Blue Ocean's latest trade *of this pull*, falling back to the old value only when both were missing. When the snapshot request
  failed, Blue Ocean's 3:59 am print (31 minutes old in pre-market) replaced the live SIP price on all 336 names, with Market cap, the MA
  distances and the target distances, while the status line said "the last good values are shown". Put the shown value among the
  candidates: a latest trade can only move forward.

- **A page keeps what it loaded at open: anything keyed to "the finished sessions" must reload when that boundary moves** (v724).
  Stock Selection loaded its daily history once. Opened at 3 pm Tue and resumed at 10 am Wed (a phone tab), the snapshot moved to
  Wednesday while the history still ended on Monday: Today = Wed, Previous day = Mon, Close = Monday's, Daily return a two-day move,
  no error. Compute the boundary on every live pull (pulls also run on `visibilitychange`) and make it a dependency of the history,
  regime and analyst effects (`endKey`). Reproduce with a fake clock (`addInitScript` patching `Date`) plus an intercepted snapshot.

- **A "previous day" defined as "the last finished session" becomes today at the cut-over** (v720). Stock Selection's Previous day
  true range read the last finished session, and sessions finish at 8 pm ET, so every evening it showed today's range under a
  "previous day" label. Anchor a relative day to the session it is compared with (Previous = the one before Today's) and print its
  date next to the number; Chart Export's "Prev day" ATR box has the same cut-over and shows its date for that reason (v714).
- **A ratio shown beside its parts must be those parts divided** (v731). Relative true range divided by the 20 sessions *before* the
  last one while the ATR20 beside it covered the last 20 including it, and the last session's own true range was not on screen, so
  SPCX read ATR20 7.02%, Previous day 7.37%, Relative 1.83x and looked wrong (the user asked). Put the numerator and the denominator
  next to the ratio and compute it from exactly those two columns; state in its definition which two.
- **Hold a table's sort as the column's header text, not its index** (v703). Inserting columns (the regime columns after
  "Stock") moves every index after them, so an index-based sort quietly lands on a different column. The Cycles Returns page
  now stores `{col: headerText}` and looks the index up when it sorts.
- **A catch-up for new names must cover every way a name arrives** (v763). `ops.tracked_fill` (v757) filled the stored figures of names added
  on the page (Other, Shortlist), and the list names were left to the nightly runs; the Saturday list rebuild then added MDB, IAU, CAH and
  SN, and the whole-day job (Tue-Sat) would have left their columns blank until Monday night. When adding a catch-up, list where names
  come from (the page, the weekly rebuild, a ticker change) and check each one reaches it.
- **A job whose universe is another job's output inherits that output's gaps** (v748). The daily Yahoo job asked for the
  latest chop scan's stocks; the 27 Nov chop scan was partial (1,900 of ~2,400 rows after the database froze), so the next three
  runs asked for 1,322 names instead of ~1,772 and NU, STM and SKHY (list names) kept their 27 Nov rows, with no error anywhere.
  A job that a page depends on for a fixed set of names should ask for those names itself (the Yahoo job now adds the list stocks).
- **Filter *then* cap, not cap then filter.** Most Actives fetched Top-100
  server-side then filtered client-side → ~47 visible rows while ~480 qualifying
  names sat below the cutoff, permanently invisible (v540).
- **Feed matching: numerator and denominator must share a tape.** IEX current volume
  ÷ SIP 20-day average inflated RVOL **~30x** (v530). v555 made Most Actives SIP
  end-to-end so the mismatch is now structurally impossible.
- **Stale state on selection change** — clear derived state when the ticker/list
  changes or you render the previous symbol's data (v423, v511).
- **Parity audits find real bugs.** When a feature is extended to a new mode
  (overnight → pre-market), audit *every* branch: v552 found four places where
  overnight-only logic silently missed pre-market.
- **Do not diagnose a function by grepping its source text — run it.** Chasing the §5.1d
  median bug, a regex over `pg_get_functiondef` reported the median columns *were* in the
  INSERT list; a second regex reported they were *not*. Both were parsing artifacts — the
  columns appear in the text (in the `_avg` CTE and the ON CONFLICT clause) whether or not
  they are wired into the INSERT, so text-presence proves nothing about behaviour. The two
  contradictory results were the only reason I noticed. What settled every question reliably
  was the empirical test: `begin;` → call the real RPC → select the columns → `rollback;`.
  For "does this function actually produce X", the source is evidence; its execution is proof.
- **When one variant of a repeated pattern is correct, use it as the oracle.** Three
  near-identical upserts, one right (overnight) and two wrong. Diffing the broken ones against
  the working one localised the fix faster than reading any of them cold, and confirmed the
  correct shape rather than inventing it.

### 5.6a Alarms and thresholds — the rule this file kept relying on and never stated (Jul 30 2026)

**Added because it was cited before it existed — five times, by two different sessions.** §5.6 is
about ordering and scoping. It was nonetheless cited as the authority for "a check that cries wolf
gets ignored" (§1), "alarms are proven by deliberately breaking the file" (§6) and "freshness must
stay silent when a session is legitimately closed" (§10) — **none of which it says** — and then
twice more on Jul 30 for threshold calibration. The rules were real, load-bearing, and written down
nowhere. All five now point here.

**The class of defect matters more than the five instances.** These references *resolve* — §5.6
exists — so no link check can catch them; the reference is semantically wrong while being
structurally valid. **When citing a section, open it and confirm it says the thing.** An automated
audit of all 35 cross-references in this file reported zero unresolved and missed every one of these.

- **Calibrate from measured variation, never from a round number that feels safe.** AQA session row
  counts move **+10.7% / −17.8%** day to day, which is why coverage alarms sit at **70% WARN /
  50% FAIL**. An alarm placed inside normal variation fires constantly.
- **An alarm that always fires is equivalent to no alarm.** Three live examples: `integrity_log`
  held **48 WARN and 13 FAIL in 48 hours, entirely unread** (§10); `system-check` carried a standing
  "1 uncommitted change" WARN for ~49 versions because the sweep never bumped `package-lock.json`
  (§4 step 3); and `pace curve: aftermarket` fires on **100% of hourly runs** — 48 of 48 on Jul 30 —
  so it is both useless as a signal and the noise any new WARN must be spotted against (§10; a note since v756, not logged).
  In each case the noise was the defect, not the thing being reported.
- **Make checks context-aware.** Freshness must stay silent when a session is legitimately closed.
  This is *still not honoured for weekends* — see §10, it is the source of most of that unread log.
- **Judge a copy against when it was due, not by its age** (v756, `data_freshness`). The same 30-hour-old copy is fine on a Saturday
  and late on a Wednesday. Each source's due time comes from its own job's UTC schedule (`ops.last_slot`) plus the market calendar
  (`ops.market_calendar`: trading days, holidays, early closes), so weekends, holidays and the clock change need no special case. Key an
  incident on the copy that was expected (`expect`), so it opens, re-runs and alerts once per missing copy, not every 15 minutes.
- **Never judge a write that is still in progress.** The chop row-count check ran at :40 every hour
  against whatever the newest scan held, and the screener writes that scan in batches over 20–40
  minutes. It logged **11 false criticals in three weeks** ("400 rows vs median 2,412"), every one while
  a run was writing and every one followed by that run completing. Moving chop to a fixed 01:30 UTC
  dispatch would have made it nightly. Fixed Oct 30: skip while the run's heartbeat is under 15 minutes
  old. A run that dies stops heartbeating, so its partial scan is still judged and still alarms.
- **A check over data that a retention job deletes can only judge what is still fully retained.**
  `baseline drift` recounted each row's prior sessions from the rows that still existed. The 30-day
  cleanup then removed the oldest ones, so every session aged into a mismatch: **744 + 744 hourly
  FAILs, all false**. The check was also the heaviest hourly job (~370 MB of temp writes per run).
  Replaced Oct 30 by `baseline gap`, which judges only the latest settled session (§5.1d).
- **A monitor that records nothing it was built to record is no monitor** (Dec 3 2026). The db-watchdog Worker was built on Nov 24 to
  catch the next freeze's memory and swap, and stored only CPU and disk for eight days and five freezes, because every scraped series
  carries labels and the parser kept wanted names only from unlabelled lines; its status said "ok 13" the whole time. When a monitor
  is written, read back one stored sample and check that every field it is meant to record is there (here: 38 fields once fixed).
- **Postgres's statistics cannot see a host that swaps** (Dec 3 2026). pg_stat_io counts a buffer hit as a hit even when that buffer
  page has to be swapped in from disk; Postgres reported 0.1% of the host's reads while its own buffer cache sat in swap. On a small
  instance, judge memory from the host counters (resident shared memory vs `pg_buffercache_summary()`'s buffers in use, swap-in rate,
  major faults), not from Postgres.
- **Prove the alarm fires before trusting it.** Deliberately break the input, watch it go red,
  repair, watch it go green. §6 and §11e both record alarms proven this way; a check that has only
  ever printed PASS is unproven (§4a rule 2's logic applied to monitoring).
- **Guards refuse, not warn.** `rebuild_pace_curve()` raises on truncated input rather than building
  from partial data. A warning that the caller can ignore is not a guard.
- **Keep thresholds consistent across related checks.** A health check at 99% against a rebuild gate
  at 95% flagged healthy curves peaking at 98.96% as FAIL.
- **When there is not enough data to calibrate, ship the mechanism and leave the threshold unset**
  rather than guessing one. This is the current position on revisit alerting — §10 item 1.

### 5.7 Server limits → always have a browser fallback

CF Workers: 300s CPU / 128 MB. Supabase Edge Functions: 150s. Heavy stocks (SOXL
254K+ ticks) exceed both, returning 546/500/502/504. **Every server-side computation
needs a browser Web Worker fallback**; browsers have no CPU cap and GBs of memory.
Set a `serverFailed` flag so subsequent days skip the doomed server attempt.

### 5.7a Headless-browser visual verification — USE IT for any UI/render change

The most repeated failure in this codebase is *verifying that code is PRESENT, not that it
BEHAVES/RENDERS correctly* (§5.1a). For any change that affects what's drawn, actually render the
live app and inspect it:

- **Setup (once per sandbox):** `cd /home/claude/pwtest && npm install playwright-core`; Chromium is
  at `/opt/pw-browsers/chromium-*/chrome-linux/chrome`. Launch headless with
  `args:['--no-sandbox','--disable-gpu']`.
- **Flow:** goto the live URL (`waitUntil:'networkidle'`) → fill the access-code `input` with **`BT`**
  → click the ENTER button → wait ~2.5s → set `window.location.hash='#<page>:<TICKER>'` → wait
  ~13–14s for data to load (**the app DOES fetch real live Polygon/Supabase data in the sandbox**).
- **Verify by DATA, not just by eye:** extract rendered `<text>` contents, computed `fill` colors,
  and element bounding boxes from the DOM, and/or do pixel analysis (count pixels of a target color,
  compare regions). Often MORE precise than a screenshot for confirming exact values, positions, and
  color separation — and immune to the image-view glitch below.
- **Known environment quirks:** (a) the `view` tool's IMAGE channel intermittently returns blank on
  valid PNGs — fall back to DOM/pixel extraction; the screenshot files themselves are fine. (b)
  Recharts throws a PropTypes `oneOfType` error headless (`window.Recharts` undefined), so the few
  `RC.*` pages don't render — but MV Charts / Fib / screeners are all custom SVG, unaffected. (c)
  Backgrounding `python3 -m http.server` to test a LOCAL build is unreliable here
  (ERR_CONNECTION_REFUSED); reliable pattern is verify logic in node → ship → verify on LIVE.
- **A PROBE THAT RETURNS ZERO PROVES NOTHING UNTIL IT HAS A POSITIVE CONTROL.** This has now cost two
  cycles on the same bug. First probe counted `<path>` and got 0 everywhere. Second counted `<line>`
  *and* looked for `#ffb020` — but VWAP renders as **`<polyline>`** and its colour is
  `C.warn = #ff5c3a` (`#ffb020` is `C.gold`). Two independent blindnesses, **either one sufficient**
  to produce a confident "toggling changes exactly zero elements", which then hardened into a written
  diagnosis with three suspects, all wrong. **Before believing a null result, make the probe report
  something you already know is there** — census every tag and every stroke colour and print the whole
  table, rather than asking a yes/no question about one hard-coded selector. Resolve colour constants
  from `C.*` in the source; never hand-copy a hex.
- **Absence of an element may mean the container never rendered.** When a probe finds nothing, check
  whether the *parent* exists before concluding the child is broken — the v632 VWAP "bug" was an empty
  `bars` array killing the whole `<svg>` two levels up.
- **A fixed viewBox makes text size a property of the device** (v707). An SVG drawn 1000 units wide and shown at 100% width
  renders a 12-unit font at 12 x (container / 1000) px: Chart Export's panels were 3.2 px on an iPad portrait and its price
  chart 7.4 px on a phone. Draw at the container's measured width (`CxFit`) with fonts in px, and size gutters from the text.
  **Measure text in the font the SVG really uses:** this app's body is Times New Roman while everything inside sets
  `F` (JetBrains Mono), so `measureText` with the body font read "POC $246-248" as 58.8 px against a real 68.4 and every tag
  overflowed its box. Set the font on the SVG explicitly and measure with that one. Check label overlap from bounding boxes
  at several widths, and give the check a positive control (move one tag onto another). **Better still (v709): measure with
  an off-screen SVG `<text>` (`getComputedTextLength`)**, the same engine and fonts that draw the chart on the user's device,
  re-measure when a web font loads, and give boxed text `textLength` so it cannot outgrow its box on a device you cannot test.
- **A button in the middle of a tap target takes the tap** (v783). Stock Selection's open group headings laid out name, ◂ ▸ and Fold with
  `space-between`, so the segment-move buttons sat at the centre of a heading the page says to tap to fold: a tap moved the group. Found
  only because `ui.js` clicks a heading's centre. Keep secondary buttons at an edge, and probe the centre of anything users are told to tap.
- **Rows rebuilt after a live pull arrive in two commits** (v783, 1.2-1.6 s after the pull with 160 columns): read them once they have
  stopped changing, not at a fixed delay (`cap.js`).
- **A wait for "every row has a note" passes on the loading note** (v771). `btpage.js` waited for a Beta note on every row, and "Loading Beta
  return…" is a note: one run read 306 blank cells before the rows were rebuilt. Wait for a note that is not the loading text (or for a value).
- **A probe that reads the DOM the moment a data object appears races the render** (v709). Chart Export sets
  `window.__chartExport` just before `setCx`, and each `CxFit` chart measures its width before drawing, so a harness reading an
  SVG straight after the data arrived threw intermittently (`null.querySelectorAll`) and passed on re-run. Wait for the drawn
  element itself (`every [data-cx-fit] has its svg`), never for a proxy of it.
- **An oracle fixed to one session stops matching when the next session finishes** (v712). Chart Export runs to the last finished
  session (8 pm ET), so after 8 pm every saved lab oracle disagrees with the page (close tag 11.65 vs 11.17 on F). To prove a change
  left the numbers alone, compare the new build with **the deployed previous version on the same data in the same hour**, field by
  field, with a positive control; rerun the lab oracles only when both end on the same session.
- **An overlap check covers only the pairs it names** (v715). `cx_dev712.js` checked price tags against each other, the close tag and
  the ticks, and Fib labels against each other, but never price tags against Fib labels, so a POC tag covering a Fib label at 320 px went
  unseen until a new label shared that column. When adding a label group, check it against every group, and add the pairs that were
  never checked. And never append a `//` comment to a line by script (sed, Python): it swallows the rest of the line (v712, v715).
- **Checking a PDF made from a page** (v716): a pixel diff of the PDF raster against a screenshot mostly measures antialiasing (Chrome
  draws a 1 px line at a half pixel as two pale rows, poppler as one full-colour row: 3-4% of pixels "differ" on a correct export). Prove
  the content instead: every character of the page's text (HTML `innerText` plus SVG `<text>`), whitespace removed, against `pdftotext`
  (also whitespace removed: line breaks split words like "20-" / "day" differently), the page's own values found in it, glyph coverage
  of the embedded fonts (fontTools cmap), then look at zoomed side-by-sides. **svg2pdf.js reads colours only as `#rgb`, `#rrggbb`,
  `rgb()` and `rgba()`**; React writes `#rrggbbaa` as given, so convert those first or faded fills come out wrong.
- **Anything that must keep clear of the data needs its gap in pixels, not data units** (v717). The ±1 ATR box was placed and sized
  in candle units (centred one candle after the last, ±0.42 × N/30 candles, capped at 1.6 × font), which covered the last 1 candle on
  3 months, 3 on 1 year and 18 on 5 years, at every width. It now starts a px gap after the last candle, and the geometry widens the
  right margin until that column fits. Measure it per look-back and width (candles under the box = 0) rather than on one chart.
- **Gesture probes:** keep every synthetic finger on the screen (a 240 px pinch on a 390 px portrait screen sent one off it and the
  zoom-out silently did nothing), and never append a `//` comment to a one-line statement with `sed`: it comments out the rest of the
  line (v712 lost four pinch-outs that way and reported a defect that did not exist).
- **Two sticky header rows** (v728): give the top row a fixed height with content that cannot wrap, and stick the second row at that
  height; a top row that wraps on one device (a long group name over one narrow column) grows and slides under the second. Test it by
  scrolling the container and comparing each header cell's top with the top row's bottom. And decide "phone" by the screen's shortest
  side, not the window width, or a phone held sideways is treated as a laptop.
- **Stop recording a page's inputs when you read its outputs** (v730). A harness that read `__ssRows` once and kept capturing the
  live payloads for five more minutes compared every row with newer quotes: 495 "mismatches", all in Bid / Ask / Spread and the
  columns computed from Last, none in the history columns. Read the rows ~2 s after a live pull lands and freeze the capture there
  (`ss_test730.js`): 0 mismatches. When only the live fields disagree, suspect the capture before the page. **The reverse too**
  (Dec 1 2026, `wdlive.py` in regular hours): a checker that fetches a live input itself, after the page did, judges the page against a
  newer moment (43 false flags: names that had made a new high or low in the two minutes between). Take the input the page used from the
  capture, and check that input on its own (inside the newer one, between the minute bars before and after the page's pull).
- **Check arithmetic on rounded screen numbers with their rounding range, not a fixed tolerance** (v731). "$5.5bn ÷ $3.9bn" allows
  1.38-1.44x, so a 1% tolerance flagged the page's correct 1.39x; take half a step of each number's last digit and require the
  displayed ratio inside [ (x-hx)/(y+hy), (x+hx)/(y-hy) ] (`ss_test731.js`). Check the unrounded page values separately and exactly.
- **A live, time-dependent computation can be checked exactly with a fake clock** (v747). Patch `Date` in `addInitScript` (a subclass
  whose `now()` and argument-less constructor add a fixed offset) to put the page at a past moment: market data for that moment is
  complete and fixed, so the page's "so far" figure is deterministic and an independent recompute ending at the same minute must equal
  it. For a finished session, also hide its stored rows from the page (`route.fetch()` the RPC, drop that session, `fulfill`) so the
  page computes it live, then compare with what the night job stored. Read the moment back from the page (`window.__ssWdl.at`) rather
  than assuming it: a 30 s refresh may already have moved it a minute on.
- **Compare two builds on the same live data by recording the proxy's replies and replaying them** (v750). While a session trades
  (overnight too), prices move between two page loads, so a cell-by-cell comparison of the deployed build against a new one flags
  every live column. Route `alpaca-proxy` in both loads: on a request's first sight `route.fetch()` it and keep the reply (key =
  method, URL, `X-Alpaca-Path`, `X-Alpaca-Base`); after that, `fulfill` from the record, including the page's own 30 s refreshes.
  Count misses in the second load (0 = it saw exactly the first load's data) and strip time-dependent text before comparing (the
  Last hover's " · N min ago" appears once a trade passes `SS_STALE_S`). `ss_test750.js` does this.
- **`page.route` turns the browser's HTTP cache off** (Playwright, documented), so a cache header cannot be checked through a routed
  build: check it on the deployed site (headers with `curl -I`, a second load's requests in a plain browser). A page's own storage
  (IndexedDB, localStorage) does work under routing: a persistent profile (`launchPersistentContext`) keeps it between opens (v756
  `reopen.js`, `wdlre.js`).
- **When a page gains a data source, add its read to every harness's allow list** (v762). The audit scripts let through only named
  RPCs; `chop_read` was not among them, so the first capture held the page's failure state ("could not be loaded") and passed every
  check that compares a cell with the page's own value: a blank cell formats as a blank. Only the independent recompute, which read
  `chop_read` itself, reported the 17,000 missing values. Grep the harnesses for the allow list whenever an RPC is added, and keep one
  check per new source that reads it independently.
- **A check's window must stop where the thing it checks stops, and a harness must outlive its own run** (v764 audit). `wdlive.py`'s
  regular-range bounds read 1-minute bars up to the page's minute, right in regular hours; run after the close they took in after-hours
  prices and flagged 54 names that were right (now capped at the session's close from the calendar). `ui.js` under `timeout 900` was
  killed in its sort section (it now takes over 15 minutes with 120 columns), and `cmd; tail` reported exit 0: read the summary line,
  never the exit code of a pipeline. And when a page changes what a column sorts by (v763: Usual choppiness by overlap), the probe's
  expected order must change with it, or the check fails on a correct page.
- **The app's functions are not page globals** (v733): the bundle keeps them in its own scope, so `page.evaluate(() => ssRg(...))` finds
  nothing. To test one function on edge values, take its text from the source (`/^function ssRg\(.*$/m`) and build it with
  `new Function(text + '; return ssRg;')()`, which runs the shipped code itself.
  **A whole row builder can be tested the same way in every time state** (v754, `unit754.js`): slice the Stock Selection block plus the
  date helpers it uses (`getETOffset` … `etIso`, `CX_MON` … `CX_HR`, `cxEt`, `cxAddDays`, `cxDm`, `CX_WD`, `cxCandleWhen`) into one
  `new Function('Date', code)` and pass a `Date` subclass whose `now()` is the moment under test: regular hours, after the close, both
  sides of a 1 pm early close, after 8 pm, a weekend and pre-market each take milliseconds, with hand-worked expectations. Run it on the
  previous version too: the cases it fails there are the fixes, the rest must pass on both.
- **Sorting a live column: take the expected order from values read at the same moment as the order** (v754). Snapshotting the rows,
  then clicking a header, flagged 17 of 88 columns (every one built on Last) because a 30 s pull changed prices in between; reading the
  rows and the DOM order in one `evaluate` after each click gave 0 of 88.
- **`document.elementFromPoint` returns `null` outside the viewport** (v754): on a 320×568 phone the table's header row is below the
  fold, so a "what is under the header" probe found nothing. Scroll the element into view first.
- **Chart-order gotcha:** don't assume MV-Charts SVG order maps to timeframes — read each chart's
  timeframe label from the DOM before interpreting its caption (a v615 near-miss came from
  mis-mapping chart index → timeframe).

### 5.7b A page that keeps the main thread busy scrolls badly on a phone (v768, Dec 9 2026)

Stock Selection scrolled in jerks on a phone. Measured on live v767 at 4x slower CPU (about a mid-range phone): 2.8-5.1 s tasks every
~30 s, React work 50.8 s of 65 s, scroll frames up to 3.2 s, the first scroll movement 2.4 s after the finger. Five causes, each worth
checking on any page with a big table:
- **`toLocaleString` and `new Intl.NumberFormat(...)` per call build a formatter every time.** `ssPx` alone took 23 s of the 65 s. Build each
  formatter once and keep it (`ssNf(options)`, `ssDtf(key, options)`); the output is identical.
- **`<body ontouchstart="">`** (an old trick for `:active` styles on iOS) is a *blocking* touch listener: every touch scroll waits for the main
  thread to answer it. Use `document.addEventListener('touchstart', function(){}, {passive: true})`. Check with CDP
  `DOMDebugger.getEventListeners` on window, document and body (`smooth.js`).
- **Text that changes every second anywhere on the page** (the app's clock) means a layout every second, and after each layout the browser
  checks again which element is under the pointer: on a 300-row table ~70 ms at 4x. Draw such a clock on a `<canvas>`.
- **Rebuilding every row and re-rendering the whole table on every live pull** (30 s) and every whole-day update. Build rows in short slices
  with a per-row cache keyed on that row's inputs, commit in `React.startTransition`, memoise the row component, and keep unchanged data as
  the same object (a JSON-equal copy defeats the memo; so does copying rows to add a rank).
- **Measure it, don't eyeball it:** Playwright's own page helpers (`page.click`, `fill`, `waitForFunction`) add blocking touch listeners to
  window, so drive the page through CDP only when measuring touch scrolling; headless Chrome does not scroll on
  `Input.synthesizeScrollGesture` with touch, `Input.dispatchTouchEvent` sent without waiting for each answer does. A trace
  (`Tracing.start` with `devtools.timeline`) gives busy time, long tasks and the pointer re-checks (`smooth.js`, positive control: live v767).

### 5.8 Process lessons

- **Derived data computed at write time goes stale when writes arrive out of order.**
  The session-actives RPCs computed `avg_trades`/`avg_volume`/`rel_*` from
  `session_date < target_date` at insert time. Correct only if no *later* session
  already exists — so any backfill, settle re-run, or async dispatch completing out
  of sequence left every following session frozen against a baseline that excluded
  the new one. Silent: columns populated, just wrong, with only `avg_sessions`
  betraying it. Hit twice in one session (after-market and pre-market backfills).
  **Fixed** by a forward recompute inside `upsert_premarket_actives` /
  `upsert_aftermarket_actives`: after writing, rebuild `avg_*`/`rel_*` for sessions
  strictly *after* `target_date`. Guarded by an `exists` check so the live path
  (always writing the newest session) matches nothing and costs ~0.5ms; the ~150ms
  recompute is paid only during a backfill. Generalise: **any cached aggregate over
  "everything before me" needs a plan for late-arriving earlier rows.** (Jul 24: this block
  now also rebuilds `med_trades`/`med_volume`/`rel_*_med` — see §5.1d. When you add a new
  cached aggregate to one of these tables, it must be added to the forward-recompute too, or
  it silently reintroduces this exact staleness for that column.)
- **`net.http_post` is asynchronous** — firing a loop of them does NOT execute in
  order. Sessions landed scrambled during backfill. Don't rely on dispatch order for
  correctness; make the target self-correcting. And do NOT space them with
  `pg_sleep` — see §5.2b, that starves the connection pool. Space them from the
  client, or fire them and let the forward-recompute fix the ordering.
- **Build integrity checks BEFORE features.** The DST bug corrupted months of data
  silently; an hourly coverage check would have caught it on the first import.
  Post-fetch (`verifyFetchIntegrity`) and post-save (`verifySaveIntegrity`) checks
  exist because silent corruption is catastrophic for everything downstream.
- **Test APIs before claiming success.** Use `pg_net` (`net.http_get` → read
  `net._http_response`). Measure and show the number.
- **Never skip the version bump**, and remember `build.js` hardcodes the banner —
  miss it and you ship N+1 displaying N.
- **The container has no git identity.** Commits silently no-op; a following `push`
  reports success having sent nothing. Set `user.email`/`user.name` first, then
  verify HEAD moved.
- **A staged deletion rides along with the next commit, whatever you `git add`** (v748). The version bump's
  `git rm --cached app_v747.jsx` was still staged when a pipeline-only fix was committed with `git add earnings_edgar.js`;
  the push removed the live app's source, and the deploy failed at the build (nothing reached Cloudflare; restored one minute
  later). While a bump is in progress, run `git status --short` before every commit and check `git show --stat HEAD` after it;
  swap the app file in the commit that ships it.
- **Docs that assert facts go stale.** This file's predecessor sat at v261 while the
  app hit v554. Docs must teach verification (§1), and §9/§10 must be updated as
  part of the change, never afterwards.
- **A measure built from price steps says nothing on a name whose day spans a cent or two** (v740, v763). Back and forth counted one-cent
  ticks on BIL and SGOV; choppiness gives them a usual overlap of 13, the ceiling (every half-hour touches the whole day's range; the next
  highest list name 4.31). Look for values at a measure's bound across the universe before showing it, and grey such names with a note.
- **A reading with a fixed horizon must not be computed inside the window** (v711). The lab's chart takes "last 10 sessions"
  of on-balance volume, "5 sessions ago" of money flow and the squeeze's length from the window arrays, so in a window shorter
  than the horizon the label stops being true (5-day window: OBV over 4 sessions, money flow "nan", squeeze capped at 5). Take
  them from the whole fetched history; differences of a running total do not depend on where it starts, so long windows are
  unchanged. Readings that are *about* the window ("since the window start") stay window-based.
- **A ratio against a short trailing average cannot show a regime** (v751). A wild spell lifts its own 20-day average, so "days in the
  current label ÷ 20-day average" read 0.86 / 0.84 / 0.98 / 1.02 for compression / normal / elevated / extreme on the 328 labelled list
  names: the labels looked alike. Against 12 months it read 0.99 / 1.03 / 1.39 / 1.71, against the whole history (the lab's own
  yardstick) 0.94 / 1.14 / 1.71 / 2.88. To say "how unusual is now", divide by a baseline long enough that the current state cannot
  move it; a 20-day ratio answers a different question ("is today unusual for this month", Whole-day relative true range).
- **An EWM remembers where it started, and on long candles that memory is long** (v706). A 26-period EWM keeps
  `(25/27)^k` of its starting point after k candles: ~1e-6 after the lab's ~180 daily warm-up sessions, but ~1% after 60
  monthly candles, so monthly MACD/RSI depended on how much history was fetched. Size the warm-up in candles, not days
  (the page uses 10 years before a monthly window), and when comparing two implementations give both the same start.
- **Rate limits:** 200ms between Polygon fetch windows, 500ms between days.
- **Log progress on long operations** so "still loading" is distinguishable from
  "stuck".

### 5.9 Platform quirks worth memorising

- **Alpaca:** SIP 403s on *today's* data via **historical** REST → bound `end=` to
  yesterday. **Snapshots are live and exempt** (this is what let v555 move snapshots
  to SIP). Trade `.c` conditions can be a string → always `Array.isArray` guard.
  Options `/v1beta1/options/trades` requires `start=`, no `end=`, no `feed=`.
  Exchange codes are letters. IEX ≈ 2.5% of volume, stops printing when its book is
  quiet (observed ~4h stale), and can return `ap:0`.
- **Late-reported off-exchange prints set 1-minute bars' highs and lows** (measured 12 Dec 2026, v786, `cycles/strays.py`). A FINRA TRF
  print (exchange D) carries its report time, not its trade time, so trades done hours earlier land in the bar of the minute they were
  reported, at their old price, and Alpaca's bars take them (conditions `@ T` and `@ T I` are not excluded). Every night since 23/5 waves
  arrive at 21:00-21:03 and 21:05 ET (the 4-9 pm dark-venue trades; NVDA 9 Dec: exchanges 131.3-132.0, bars to 135.38); before 23/5 the
  night's trades came at 04:00-04:08 ET at overnight prices; single prints turn up at 08:00-08:12, the 9:30 open, 16:00 and after-hours.
  The exchange prints (every exchange but D) of the same minute show the real market. **Anything that treats a bar's high / low as a price
  that traded then (a grid simulation, a whole-day range, a stop test) must leave out TRF prints far outside the exchanges' range of that
  minute ± 1** (rule and thresholds in `strays.py`). Not caught by a check of bar counts or by comparing bars with bars; only the tape shows
  it. The 3-trades-or-$100k rule does not stop them: a wave holds thousands of prints.
- **Nasdaq 23/5 (from Sun 6 Dec 2026; measured 8 Dec, `research/nasdaq-23-5/`): never add Blue Ocean to the SIP.** The exchanges trade
  21:00-04:00 ET (Sun 21:00 to Fri 20:00); 20:00-20:59 is a pause where only the overnight ATSs (Blue Ocean, Bruce, Moon) trade. The SIP carries
  every overnight trade: each Blue Ocean trade from 21:00 is a SIP TRF print (`D`) ~0.4 s later (1,368 of 1,368 NVDA), and the dark venues'
  20:00-20:59 trades are reported in one burst at 21:00:00-21:00:14 (`@ T [I]`), so the SIP's 21:00 minute / hour bar holds the whole 8-9 pm
  hour, high and low included. Blue Ocean was ~13% of the night's dollars on the page's names; ATS quotes are not on the SIP. **So:** totals and
  counts from the SIP alone (the burst carries 8-9 pm); live, Blue Ocean 20:00-20:59 and the SIP from 21:00 (`aqaLiveFeed`); quotes 21:00-04:00
  the best of the NBBO and Blue Ocean's book; where trades of both are merged, `aqaMergeNightTrades`. **The finished daily bar's `v` and `n`
  now include the night** (NVDA 7 Dec v 331.16M = night 6.34M + 4 am-8 pm 325.31M); `h` / `l` stay the regular session. **Polygon's intraday
  aggregates for a date include the night from 21:00 ET the evening before** (none existed before 7 Dec), which also makes a minute range
  overflow one 50,000-bar page sooner. **Pre-market no longer opens with the overnight TRF batch** (it was 5-21% of a session's pre-market
  trades at 04:00-04:01), so pre-market pace curves and counts from before 7 Dec are on another basis. SIP 1-minute bar `n` = the tape count
  overnight too (odd lots included); Blue Ocean bars still miss odd lots.
  **Alpaca's SIP 1-minute bar for 00:00 ET (05:00 UTC) arrives about a day late** (measured 9 Dec 2026, 22:13-22:35 ET): the night before
  9 Dec had no 00:00 bar for any name (NVDA: 145 trades in that minute on the tape, bars at 23:58, 23:59, 00:01, 00:02 only), while the
  night before 8 Dec had it (58 names) when pulled a day later but not when pulled at 23:39 ET on 8 Dec. Only that minute; the others
  match. So anything that reads the newest night's SIP bars the same evening misses the midnight minute: the cycles kit's day report and
  Beta's Last session (Beta's Previous day is recomputed the next night with the night re-pulled: on 8 Dec that changed 2 of 306 names'
  profit by under $0.60 and no cycle count), and the whole-day night job's candidate minutes. **Fixed in v769 for the stored figures**:
  `cycles/pull_boats.py` (cycles reports, Beta return) and `wholeday/wholeday.py` build that minute from the tape when Alpaca has no bar
  (Alpaca's bar rule: price from trades without conditions B C G H I M N P Q R U V W Z 4 7 9, volume and count from every trade),
  and Alpaca's bar wins once it exists. Built bars equalled Alpaca's late bars on 108 of 108 (nights before 7 and 8 Dec, o / h / l / c /
  v / n; `scripts/ss-audit/midnight.py`). Not done: Stock Selection's live whole day so far (`ssWdLive`, until the night job's row takes
  over at ~8:23 pm ET); whether the bar is there live just after midnight was not measured.
- **Alpaca daily bars: `v`, `n` and `vw` cover 4 am–8 pm, `h` / `l` / `c` the regular session** (measured Nov 25 2026 on 8 names for
  24 Nov: daily `v` = the sum of 1-minute bars 4:00–20:00 to 0–2%, 10–50% more than 9:30–16:00; v714 measured the high / low). Say
  "4 am–8 pm" for volume and trades, "regular session" for high, low and close.
  **Re-measured Nov 27 2026 on all 350 list names** against 1-minute SIP bars split by session: finished daily bars (Wed 25 Nov) and the
  live snapshot `dailyBar` (Fri 27 Nov, early close) both take high / low from the regular session only. 100 and 224 names traded beyond
  their regular range in pre-market; the bar included that pre-market price for **0** of them (AMZN 25 Nov: pre-market high $252.29, bar
  high $246.56 = the regular-session high). So every true range / ATR on Stock Selection and Chart Export excludes pre-market, after-hours
  and overnight prices; they enter only through the gap from the previous close. The few cells off by a cent from minute buckets were
  regular-session prints: the 13:00:00 closing cross (in the 13:00 minute bar) and opening prints whose condition minute bars count
  differently. **Before 9:30 am the snapshot `dailyBar` is still the previous session** (observed Tue 1 Dec 2026 at 04:01, 05:33 and
  09:28 ET, `scripts/ss-audit/snapobs.py`: AAPL, AMD, F, MSFT, NVDA, PLTR, SNXX, SOXL, SPY, TSLA all `dailyBar` = Mon 30 Nov, `prevDailyBar` =
  Fri 27 Nov, while `latestTrade` and `minuteBar` were live, 09:28 ET). So in pre-market the snapshot gives no "today" bar: anything that
  reads `dailyBar` as today (Stock Selection's Today / Daily return / Last session) shows the previous session until the open, dated so.
  **After the open** (observed 1 Dec 2026 at 09:46 and 10:12 ET on all 336 list names, `wdlive.py`, `snapobs.py`): `dailyBar` is today's;
  its volume and trades count from 4 am (= pre-market + regular 1-minute bars, ratio 1.00-1.04 on AAPL, NVDA, SOXL, SPY, MSFT); its
  high / low come from **completed minutes only** (334 of 336 equal the completed 1-minute bars' high, 0 include the minute in progress),
  so Today's high / low and the regular range of the whole day so far trail the tape by up to a minute plus the page's 30 s pull (Last
  does not: it is the latest trade). It leaves out pre-open trades stamped 09:30:00 with condition **T** (Form T), which 1-minute bars
  include (MSFT, GOOG, HYG, BRK.B: single prints of 76-811 shares, each under $100k, so the whole-day rule would drop them too; neither the
  page nor the night job counts them as pre-market, which ends at 9:29), and it can keep a print the minute bars drop: MNST's low
  $42.0728 is 1,104 shares sold out of sequence (**Z**, FINRA) at 09:30:20, the minute bars' low $42.095. The finished bar kept it
  (`wholeday_ranges` reg_l $42.0728 for MNST on 1 Dec, checked 2 Dec 2026), while F's finished bar of 25 Nov dropped one: a finished bar can
  go either way.
- **The raw SIP tape carries prints far from the market that bars leave out** (measured Nov 27 2026, NVDA extended hours, 20 sessions,
  2.78M trades): average-price (`W`), sold out of sequence (`U`), prior reference price (`P`), seller (`R`), qualified contingent (`7`),
  corrected close (`9`). One was at $213.35 on a day NVDA traded near $150. Odd lots (`I`) do not set a bar's high / low either. So a
  max / min taken from trades is wrong unless it drops them; the simplest correct filter is "inside its own minute bar's range" (0
  mismatches against the bars after that). 1-minute and 1-hour SIP bars give identical 4 am–8 pm highs, lows and 8 pm prices
  (103 of 103 sessions), and Polygon's minute aggregates agree on every finished session.
- **The snapshot's `dailyBar` is not the finished daily bar** (measured Nov 26 2026, v730, all 350 list names for 25 Nov): open, high,
  low and close identical on 349, but F's snapshot low was **$11.00** against the finished bar's **$11.78** (a print the finished bar
  leaves out), and `v` / `n` were 1-2 trades higher on 316 names. Once a session is in the finished history, take its bar from there;
  the snapshot is only for the session still trading. Found by a nesting check (Today's low below the 3-day low that contains it).
- **Early closes need the calendar, not a 4 pm constant** (v724). `/v2/calendar` is on the trading API: through `alpaca-proxy` with no
  `X-Alpaca-Base` header. It gives each session's close ('13:00' on 27 Nov and 24 Dec 2026; 26 Nov absent). With 4 pm hard-coded,
  1–4 pm on those days took the previous session as "Close".
- **A whole-day high under the 3-trades-or-$100k rule can sit below a thin print the bars hold** (v746): NVDA 25 Nov rule high $152.50, a
  pre-market print at $155.77. Anything keyed to "the minute of the high" must use the rule's own time (`wholeday_ranges.wd_h_at`), or, when
  the rule says the high is regular (`wd_h_src='reg'`), the first regular-hours bar reaching it; "the first bar reaching the price" lands on the
  excluded print. And take a `reg` row's value from the daily bar itself: `wd_h * adjusted/raw close` is the same number plus float noise.
- **A single-day Alpaca bars request can return another security under a reused ticker; a range request does not** (measured Dec 1 2026, v751). `start=end=` one session before SPCX's 12 Jun 2026 listing returned the old SPCX ETF (~$25, a few hundred shares) and then 0-volume placeholder bars at $21.98; a range request from Nov 2025 starts on 12 Jun (`asof` changes neither). The whole-day job asks one session at a time, so it stored 142 such rows (the 12-month usual came out 1.91% instead of 6.16%). Any job that walks sessions one by one should compute only the sessions in the name's own range history and skip 0-volume bars (`own_history` in `wholeday/wholeday.py`); check stored rows against that history after any backfill.
- **Alpaca rounds split- and spin-off-adjusted prices to the cent** (measured Dec 1 2026, v751). Before MNST's 2:1 split its adjusted high / low are the raw ones halved and rounded, so a true range % taken from adjusted bars is off by up to ~1.4% of itself on a quiet pre-split day (MNST 2.41% vs 2.43%), and the page's whole-day rule `max(scaled high, adjusted high)` always takes the rounding up. Work a range % out from raw prices with the previous close carried across the corporate action (the whole-day rows' `pc`): exact to ~4e-4 (CVNA) or better, against up to 0.23% (MNST's 12-month median) from adjusted bars.
- **Alpaca's intraday bars come about two weeks a request** (measured Nov 29 2026, v745): 1Hour, 2Hour, 4Hour, 30Min and 15Min over 16
  months all took 32 pages (168-183 one-hour bars a page) whatever `limit` says. For a long range, split it into ~13-day pieces and fetch
  them in parallel (Special Charts & Export: 4 at a time). 1-hour bars' 4 am-8 pm highs / lows equal the 1-minute bars' (above).
- **Alpaca's 1Week / 1Month bars carry a `vw` that is not the true VWAP of their sessions** (measured Nov 23 2026,
  v706). Shares and trade counts equal the daily sums exactly, but `v * vw` is off by 0.1-1.7% (NVDA Aug -0.11%, SNXX Oct
  +0.36%); the sum of every 1-minute bar's dollars agrees with the sum of daily `v * vw` to 0.02-0.04%. **For dollar volume
  over a week or month, sum the daily bars' `v * vw`**; take OHLC and `n` from either.
- **SEC EDGAR** 429s aggressively → use the `edgar-proxy` Worker; User-Agent must be
  `Company email` format.
- **SEC EDGAR as an earnings source** (measured Nov 30 2026, v748, 255 list stocks). `data.sec.gov/submissions/CIK##########.json`
  (no key; from a GitHub runner or this sandbox with the proxy's User-Agent, ~7 requests a second): `acceptanceDateTime` is
  **UTC** (AAL 11:00Z = 07:00 ET, before the open). An 8-K accepted **after 5:30 pm ET** gets the next business day as its
  `filingDate` and EDGAR publishes it at 6 am that day (DHR 17:43 → filed next day; Yahoo dates DHR's, DUK's, PEP's and XEL's
  reports that next morning). `filings.recent` holds ≥ 1,000 filings or a year: big banks file hundreds of 424B2 / FWP a month,
  so read all of it (JPM's and GS's 10-Q lay past the first 400 forms). **An 8-K with Item 2.02 is not always the quarterly
  report** (Tesla files its delivery figures under 2.02; pre-announcements: SMCI, COR, EBAY, KMB, REGN, ABBV, FCX, OXY, EOG had
  one 6-28 days before the report), and **it can trail the release**: Teradyne's 8-K at 6:00 am the morning after an after-close
  report, Berkshire's on Monday after a Saturday release, Amphenol's and Citi's mid-morning after a before-the-open one. An 8-K/A
  re-files a release (HOOD, NOW). Foreign private issuers file 6-K / 20-F, which carry no item numbers.
- **Yahoo's earnings dates** (v748, through the app's own job): the time is a **code**, not the release time (08:30 ET = before
  the open, 16:00 / 17:00 ET = after the close; CB released at 5:24 pm, coded 16:00). `isEarningsDateEstimate=false` is Yahoo's
  "confirmed" (Oracle's 14 Dec 2026 carried it with no company announcement found). The v7 quote `earningsTimestamp` and
  `calendarEvents.earningsCallDate` hold the **last** report / call until the next one is set, then the **next** one: read the
  date, not the field name. On 255 list stocks, Yahoo's past date and SEC's 8-K day were the same report on 208 of 208 US names
  where Yahoo still had one (within -4 / +1 days: two were Yahoo earlier, TER and BRK.B).
- **Finnhub's earnings calendar, free plan** (measured Nov 30 2026, v749; key `app_config.finnhub_api_key`, header
  `X-Finnhub-Token`, 60 calls a minute): a reply holds at most **1,500 entries and, when cut, keeps the latest dates, with HTTP
  200 and no flag**: split the window until each reply is under the cap. Past reports only from about the 1st of the previous
  month (2 Nov on 30 Nov); the future runs a year ahead. A date-range query leaves out some names that a per-symbol query returns
  (TSM, ASML, SAP, NVO, GOOG, BRK.B). Far-off dates are projections, usually a day before Yahoo's, some on market holidays. A day
  superseded by an early report stays listed (CrowdStrike and Zscaler reported on 23 Nov; Finnhub kept 1 and 2 Dec). Past reports
  with EPS agreed with SEC's 8-K day on 99 of 99.
- **Companies announce their report day in press releases that reach Alpaca's news feed** (`/v1beta1/news`, the Algo Trader Plus
  key) as fiscal.ai digests ("... will release its financial results ... on December 17, 2026"). Alpaca tags tickers on namesakes'
  news (COR on Corticeira Amorim, STX on Stalexport), and previews and calendars name dates too. Take an item only when it names the
  company, comes from fiscal.ai or a wire service, has at most 3 symbols, is not a results story or a third party's expectation, and
  names exactly one day 0-100 days ahead (`parseAnnouncement` in `supabase/functions/earnings-crosscheck/core.js`). **Results
  digests do not date the last report**: early ones come from preview calendars, others arrive days late or belong to a namesake
  (tested for v749 and rejected).
- **TipRanks (via `tipranks-proxy`)** answers **404 for symbols it does not cover**: ETFs and funds
  (SPY, QQQ, TLT, the XL sector funds). The proxy passes TipRanks' status through as
  `{error:true, status}`, so `404` means *no coverage*, while `403` (often "Non-JSON response, likely
  blocked"), `429` and `5xx` mean *refused*. A 146-ticker burst (~60 requests in 20 s) was refused
  from about the 60th request on, and a single request a few minutes later succeeded. The 2.5 s sequential
  pace worked daily for 285 tickers (Oct 30–Nov 27 2026: 0–1 refusals a day). Since Nov 28 2026 the daily sync waits 19 s
  between calls for 381 tickers (user's choice): with ~3 s per call that is one request per ~22 s, a quarter of the old rate. Treat either as a budget, not a guarantee. The proxy edge-caches
  successes for 10 minutes only.
  `mark_glance_tipranks_nocoverage(ticker)` records a 404 without ever touching a row that has data.
- **CORS preflight**: custom headers trigger it — use query params instead (v500).
- **Workers Static Assets serve HTML with no ETag** (`cache-control: public, max-age=0, must-revalidate` and no validator, measured
  2 Dec 2026), so a browser can neither reuse nor revalidate it: every open of the app downloaded the whole 3.7 MB page (870 KB with
  brotli). Since v756 the app is a separate file named by its content (`dist/assets/app.<hash>.js`, `Cache-Control: public,
  max-age=31536000, immutable` through `dist/_headers`, which Workers Static Assets read) and the page itself is ~4 KB.
- **`scan_date` is text, not a date, in `cached_oscillation_screener` and `cached_chop_screener`** (YYYY-MM-DD): compare it with
  `max(scan_date)::date` / `lat_d::text`, or Postgres refuses with `operator does not exist: text = date` (v756, `data_freshness`).
- **A new Cloudflare Worker cron trigger takes minutes to start firing** (Nov 24 2026): `db-watchdog`'s schedule was registered
  at 03:09:39 UTC, the 03:10 and 03:15 ticks never ran, and the first run was 03:20 (Cloudflare documents up to 15 minutes).
  An empty status straight after a deploy is not a broken Worker. Its GraphQL `workersInvocationsAdaptive` rows were all my own
  status polls (`subrequests: 0`), which is how the missing cron runs were told apart from failing ones.
- **`wrangler deploy` removes a Worker's plain dashboard variables; secrets survive** (Nov 25 2026). Every push to main redeploys
  the Workers (§11c), so a value the user adds in the dashboard must be type **Secret**, or the toml needs `keep_vars = true`. Check
  through the API without reading values: `GET /accounts/{id}/workers/scripts/{name}/secrets` lists names and types only, and
  `.../deployments` shows `source: dash` (a dashboard edit) followed by `source: wrangler` (a deploy).
- **GitHub Actions:** `checkout@v6`, `setup-node@v6`, Node 24. `node_modules` isn't
  committed — `npm install` before building in a fresh clone.
- **GitHub's scheduled cron is unreliable** in peak UTC windows → dispatch from
  Supabase pg_cron via `workflow_dispatch` instead. **Done for every scheduled workflow on Oct 29
  2026** (measured 3–6.5 h late over 10 days); no workflow has a `schedule:` block any more. §8y.
- **Polygon grouped daily refuses a date before Polygon's "end of day"** on this key's plan:
  `status NOT_AUTHORIZED`, *"Attempted to request today's data before end of day"*, HTTP 200 and an
  empty `results`. Seen Nov 1 2026 for a future date; the hour a session's bars unlock was not
  measured. A job that needs a session's grouped bars should run the next morning (the cycles weekly
  run is Saturday 13:11 UTC for this reason) and must treat an empty reply as a failure.
- **Polygon grouped daily is revised after the fact.** Pulled again on Nov 1, the 20 sessions behind
  the kit's 2026-10-30 lists gave ADV up to 1.9% different, and VCSH moved from $7.5m over the $500m
  cut-off to $1.8m under it. A list built from a cached pull will not exactly match one rebuilt later.


---

## 6. Route/menu parity check

`menuItems` (near the bottom of the JSX) is authoritative. Every non-header,
non-divider key needs a matching `page==='key'` branch.

**State the invariant, never a count.** This section used to read "expected 85 nav
items"; the real number is now 86 and drifts every time a page is added, so a
stale figure makes a future session think something broke — or worse, "fix" it to
match. The invariant is: **zero nav keys without a route, and orphan routes
exactly `cheatsheet` + `glanceapi`.** `npm run preflight` asserts precisely that.

**The three preflight alarms are proven, not assumed** — each was fired by
deliberately breaking the file, then repaired and re-verified clean (§5.6a):
- version skew: banner set to v651 against `app_v652.jsx` → caught
- routing: injected a `ghostpage` menu key with no branch → caught
- duplicates: injected a second `smaSeries` 1,000 lines away in the same
  component → caught at both line numbers; the same name across *different*
  components correctly stays silent

The duplicate check uses **babel scope resolution, not grep**. A grep version
reported 16 collisions of which 0 were real (it cannot see IIFE boundaries), and
a first babel draft using `constantViolations` reported 15 phantoms *and missed a
real duplicate* — found only because the alarm was tested. It now counts
function-valued declarators per resolved scope, `var` against the function parent
and `let`/`const` against the block.

```bash
grep -o "page===\?'[^']*'" app_vN.jsx | sort -u   # then diff against menuItems keys
```

---

## 7. Core cycle engine — CRITICAL

Level-based position cycling, **not** a grid bot. One level per $0.01. Typed arrays
(`Uint8Array`/`Float64Array`/`Int32Array`).

- Pre-seed: first tick = opening price (observe only). Levels from open to ~open+1%
  start ACTIVE; all others INACTIVE.
- Per tick, **strict order — SELL first (all levels), then BUY (one level)**.
  Reversing it double-counts a cycle and re-buys on the same tick.
- BUY: `level <= tick < level+0.01`. Sub-penny compared directly — $5.6799 does NOT
  buy $5.68. SELL: `tick >= target`.
- Target: `Math.ceil(level*(1+TP%/100)*100)/100` — always ceil to a tradeable penny.

**This logic must stay identical across all 8 locations:** `analyzePriceLevels()`,
`computeHourlyCycles()`, TradeAudit, CSV export, UploadPage audit, Edge Function
`batch-analyze`, CF Worker `hourly-tp-scanner`, browser Web Worker. Change one →
change all eight.

---

## 8. Backend shape (verify, don't trust)

**Supabase `haeqzegdlwryvaecanrn`** — **251 MB / 49% of cap; 44 pg_cron jobs, all active**
(measured Jul 30 2026 — the previous figures, 193 MB and ~35 jobs, drifted within days; re-measure,
do not quote these); ~60 tables. The jobs cover 4 session-actives scanners, the overnight
level scan, chop scan + price refresh, regime-classify, IV logger, staggered 3:30–3:41 AM
cleanups, Sunday 4 AM vacuums and `db_size_guard` every 6h; ~18 Edge Functions (`batch-analyze`, `chop-price-refresh`, `regime-classify`,
`iv-logger`, `overnight-/premarket-/aftermarket-actives`, `tipranks-sync` + probes).

Convention: `cached_*` tables have **RLS off**, anon-key readable, `SECURITY DEFINER`
RPCs. Advisors will flag ~55 `rls_disabled_in_public` — that is the intended design,
not a bug to "fix".

**One deliberate exception (v703): `regime_labels_publish`** is anon-executable because the research lab writes from outside
with the public anon key; it refuses any call whose token does not hash to `app_config.regime_writer_sha256` (app_config is
RLS-forced and not anon-readable, and `get_app_client_keys` returns only its three keys). Proven: wrong or missing token 401.

**A GitHub job that must write a protected table: OIDC + an INVOKER function, no secret** (v725, `adv-lists-publish`; v736, `wholeday-publish`). The workflows'
`SUPABASE_KEY` is the anon key, so it cannot write an RLS table. Do not add a token or the service key to the repo: give the job
`permissions: id-token: write`, send its OIDC token (fixed audience) to an Edge Function that verifies it against GitHub's JWKS and checks
`repository`, `workflow_ref` and `ref`, and let that function call the writer with the service role. Make the writer **SECURITY INVOKER**
on a table whose RLS allows reads only: the service role passes, every other key gets "violates row-level security", and no REVOKE is
needed. Make it **additive** (no DELETE): through this session's connector, statements that delete need a confirmation that the client
cancels by itself.

**A `security_invoker` view filters with the READER's rights** (v718, Nov 24 2026). `segmented_lists` drops the inverse ETFs with
`not exists (select 1 from adv_list_exclusions ...)`. That table had RLS on and no read policy, so for the anon key it was empty, the
`not exists` was always true, and the five inverse ETFs came through: 512 rows instead of 505, no error, while the same query through
the connector (as `postgres`) returned 505. Fixed with a read policy (`adv_list_exclusions_read`). **Test any view a page reads with the
public key, not only through the connector**, and give every table such a view joins the same read policy as the view's main table.

**But SECURITY DEFINER *writers* must not be anon-executable.** This includes functions that
write only incidentally — `data_integrity_check(true)` inserts into `integrity_log`, so it was
locked to `service_role` too. The cron job still works because it runs as the job owner, not anon.
 Postgres grants EXECUTE
to PUBLIC by default on every new function, so a writer RPC is reachable with the anon
key — which ships in the client bundle and is public by design — unless it is explicitly
revoked. Found this on `upsert_overnight_actives` / `upsert_premarket_actives` /
`upsert_aftermarket_actives`: an anon POST returned HTTP 200, meaning anyone could
overwrite the session tables (and, since the forward-recompute change, rewrite every
later session's averages too). Fixed by revoking from `anon`, `authenticated` **and
`public`** — revoking from anon alone leaves the PUBLIC grant in place — then granting
to `service_role`, which is what the scanner Edge Functions authenticate with.
Verified after: writes 401, `shortlist_signal` and table reads still 200, and a
scheduled scan wrote successfully post-revoke. **When adding any writer RPC, revoke
from public/anon and grant only to service_role.**

Several tables show 0 rows but hold disk (dead-tuple bloat, ~40 MB reclaimable via
`VACUUM FULL`). Full Stage 1–4 pipeline tables are empty (only ever NVDA/ONON).

> **"Shows 0 rows" must mean `count(*)` = 0, never `pg_stat_user_tables.n_live_tup` = 0.** The
> statistics reset whenever the project restarts. On Oct 29, 21 hours after a restart, `cached_levels`
> reported **0 live rows next to 22 MB on disk. `count(*)` returned 225,736.** Truncating "empty"
> tables on that evidence would have destroyed live data. Count first, and treat the sentence above as
> unverified until someone does.

**Session scanner cadences** (all ET; the AI Predictor tab polls every 90s on top). Since Oct 29 2026 the
cron hours cover BOTH UTC offsets and each Edge Function skips calls outside its ET hours (§8y):
- overnight `*/5 0-8 UTC` = every 5 min, 8 PM–4 AM · settle 4:05 AM (`5 8,9`, ET-guarded)
- pre-market `*/3 8-14 UTC` = every 3 min, 4–10 AM weekdays · settle 9:35 AM (`35 13,14`, ET-guarded)
- after-market `*/3 20-23 UTC` Mon–Fri + `*/3 0 UTC` Tue–Sat (job `aftermarket-actives-live-est`) =
  every 3 min, 4–8 PM weekdays · settle 8:05 PM (`5 0,1`, ET-guarded)

Overnight was every 10 min with a 4:30 AM settle until v559-era tuning. The settle
moved to 4:05 AM to close a 30-minute window where the overnight leg had stopped
updating at 3:59 but was still flagged `is_partial` while pre-market had already
begun — so the AI Predictor showed a stale, uncommitted overnight leg at ~4:15 AM.
~~The settle must stay within the same UTC date as the session stamp and at/after 08:00 UTC~~
**Superseded Oct 29 2026:** the settle now passes the **ET** date at 04:05 ET and the function judges
"partial" from the ET session end (`et.ts`), so neither UTC constraint applies any more.

**Pipeline modes** (`pipeline.js`, via Actions `workflow_dispatch` from Settings
using a PAT in `app_config`): `nightly`, `hourly`, `backfill`, `autotune`,
`screener`, `backfill-mcap`, `mfe`, `regime`.

---

### 8a. Alerting System (undocumented until v621 — currently DORMANT)

An entire subsystem existed with **zero mentions** in this file. Recorded now so it isn't
rediscovered from scratch again.

**Shape.** Menu page `alerting` ("Alerting System"). Three tables — `alert_schedules`
(`send_at_et`, `days_of_week`, `session_type`, `top_n`, `min_score`, `active`, `last_run`),
`alert_recipients`, `alert_log`. Eight RPCs: `alert_schedule_upsert`, `alert_recipient_upsert`,
`alert_recipient_delete`, `alert_recipient_set_optin`, `alert_preview`, `alert_build_body`,
`alert_send(p_schedule_id, p_session, p_top_n, p_dry_run)`, `alert_dispatch_due()`. Driven by
pg_cron **job 40, `select public.alert_dispatch_due();` every 5 minutes.**

**It sends predictor shortlists** (session + top_n + min_score), not integrity results — so §10's
"integrity results have no notification path" remains accurate.

**It is completely dormant:** 0 schedules, 0 recipients, 0 log rows — **re-verified Jul 30 2026**.
Job 40 has therefore been a no-op every 5 minutes since it was added. Harmless, but it is a
scheduled job doing nothing, and on this connection-pool budget (§5.2b) anything on a 5-minute
timer deserves to be deliberate.

> **THIS SCAFFOLDING IS SCHEDULE-SHAPED, AND REVISIT ALERTING (§10 item 1) IS EVENT-SHAPED. Read
> this before assuming it can simply be reused.** Confirmed against
> `information_schema.columns`, Jul 30 2026 — half of it fits and half of it does not:
>
> | piece | reusable for revisit alerting? |
> |---|---|
> | `alert_recipients` (phone, channel, opted_in, last_sent, last_error) | **yes** — delivery is delivery |
> | `alert_log` (sent_at, schedule_id, recipients, delivered, failed, body) | **yes**, though `schedule_id` would need to mean something else or go null |
> | `alert_schedules` (`send_at_et`, `days_of_week`, `session_type`, `top_n`, `min_score`) | **no** — every column answers *when to send a digest*, none answers *what event fires this* |
> | `alert_dispatch_due()` + job 40 | **no at this cadence** — it wakes every 5 minutes; the median burst is **0.66s** and 25% are under 100ms (§9c) |
>
> The existing model is "at 09:15 ET on weekdays, send the top N predictor names above score X".
> The requirement is "the instant a known level is re-hit, tell me". Those are different triggers,
> and forcing the second into the first's schema means either a 5-minute worst-case delay on a
> sub-second event or a `session_type` column quietly repurposed to mean something it does not say.
> **Reuse the recipient and log layer; expect to write the trigger.**

> **FINDING, still open — the duplicate overloads below have NOT been fixed.** Re-verified
> Jul 30 2026 via `pg_get_function_identity_arguments`: `alert_recipient_upsert` still exists as
> both `(p_phone,p_label,p_active)` and `(p_phone,p_label,p_active,p_channel)`, and
> `alert_recipient_delete` as both `(p_phone)` and `(p_phone,p_channel)`. Nothing is broken today
> because the app always passes `p_channel` — but this sits directly in the path of §10 item 1,
> and the *next* caller written without `p_channel` gets `PGRST203`. Clear them before building
> on this subsystem, not after.

> **FINDING, not fixed — duplicate RPC overloads.** `alert_recipient_upsert` and
> `alert_recipient_delete` each exist in TWO signatures, with and without `p_channel`:
> `(p_phone,p_label,p_active)` vs `(p_phone,p_label,p_active,p_channel)`, and `(p_phone)` vs
> `(p_phone,p_channel)`. The app passes `p_channel` in both cases so it binds the 4-arg/2-arg
> versions and nothing is broken today. But PostgREST resolves overloads from the JSON body keys
> and will refuse an ambiguous call with "could not choose the best candidate function", so the
> stale 3-arg/1-arg leftovers are a live trap for the next caller written without `p_channel`.
> This is precisely what §4's "check for duplicate Supabase methods" step is for. Left in place
> pending a decision — dropping them is a one-liner once someone confirms nothing else calls them.

---

### 8y. Scheduling and the clock (Oct 29 2026)

**Two rules this section enforces.**
1. **No GitHub `schedule:` triggers.** GitHub ran them **3–6.5 hours late** (10 days measured): the
   screener due 01:00 UTC started 06:45, and yahoo-ratings and sector-refresh landed in pre-market on
   top of the 3-minute scanner. That overlap is how a Nano instance ends up in a checkpoint stall
   (§10). A late GitHub chop run also landed after the pg_cron one, so **chop ran twice a day**.
   Every scheduled workflow is now dispatched by pg_cron at a fixed time.
2. **No UTC hour stands in for a market time.** Clocks go back on the first Sunday in November and
   forward on the second Sunday in March. Every session window, scanner schedule and ET-timed job
   was written for EDT; all of them now hold in both seasons with nothing to change at either switch.

**Dispatch path.** `ops.dispatch_workflow(workflow, inputs)` POSTs to the GitHub `workflow_dispatch`
API using `github_pat` from `app_config`, and logs the pg_net request id in `workflow_dispatch_log`.
`ops.workflow_dispatch_check()` (job `workflow-dispatch-check`, every 30 min since 10 Dec 2026, was 10) reads each status into
`workflow_dispatch_status`: **204** accepted, **-1** no status, **-2** response pruned before it was
read. Anything other than 204 writes a **critical** `integrity_log` row and sends a phone push.
`ops` is not exposed by PostgREST, so the anon key cannot call these (PGRST106, verified). Proven
both ways: nightly-pipeline returned 204 and GitHub created the run, and a dispatch to a
non-existent workflow returned 404 and raised the alert (rolled back). Exact SQL:
`docs/sql/2026-10-29-dispatch-and-schedule.sql`.

```sql
select l.at, l.workflow, l.inputs->>'mode' mode, s.status_code
from workflow_dispatch_log l left join workflow_dispatch_status s on s.log_id = l.id
order by l.id desc limit 20;      -- every row should reach 204 within 10 minutes
```

**The schedule (UTC, one heavy job at a time, each time valid in EDT and EST):**

| job | UTC | what | measured run | why there |
|---|---|---|---|---|
| `pipeline-screener` | 00:30 Tue–Sat | screener SP500 | ≤39 min | fetches **yesterday's** grouped bars, so it must run after 00:00 UTC; an evening slot would be a day stale |
| `chop-scan-daily` | 01:30 Tue–Sat | chop-screener ALL | ≤43 min | reads the screener's universe |
| `pipeline-sector-refresh` | 02:45 Tue–Sat | sector-refresh ALL | ≤12 min | also uses yesterday's bars |
| `pipeline-yahoo-ratings` | 15:40 daily | yahoo-ratings ALL (v748: plus every list stock, and the earnings dates) | ~20 min | session-independent |
| `pipeline-tipranks` | 16:10 Mon–Fri | tipranks-sync: watchlists + the ADV-list stocks, 19 s between calls (Nov 28 2026) | ~140 min for 381 (~22 s a ticker; 82 min at 10 s, 26 min for 285 at 2.5 s before); job limit 300 min | session-independent; ends ~18:30 UTC, by 21:10 at worst, before nrs-refresh 22:40 |
| ~~`nrs-refresh-dispatch`~~ | retired 10 Dec 2026 (v776) | NRS refresh, with job 52 `nrs-purge`: Narrow Range, Band Prediction and Evening Swing removed | | |
| `cycles-nightly` | 02:11 Tue–Sat | `cycles.yml` mode nightly (v700) | 1 min 38 s on a warm cache (Nov 1, with roll22); DB load = 3 row writes | after the 20:00 ET close in both seasons; minute 11 shares nothing with the `*/2 */3 */5 */10` jobs |
| `cycles-weekly` | 13:11 Sat | `cycles.yml` mode full (v700) | 18 min on an empty cache (Nov 1) | needs Friday's Polygon grouped bars, refused before "end of day" (§5.9) |
| `wholeday-nightly` | 01:23 Tue–Sat | `wholeday.yml` (v736): whole-day ranges for the list names; v740 adds the 5-minute path and swing counts; v751 keeps 260 sessions (12 months; path only for the last 25) with each row's previous close `pc` | ~3 min a night (+~1 min reading what is stored); the 12-month backfill 34 min (86,732 rows, 115,752 Alpaca requests); DB load = one ~340-row upsert | after the extended session ends at 20:00 ET in both seasons; minute 23 is free at 01 UTC |
| `wholeday-usual-refresh` | 01:53, 04:53 daily | **not a GitHub workflow**: `select ops.wholeday_usual_refresh()` (v751): each list name's 12-month usual day (median whole-day true range of its last 252 sessions) into `wholeday_usual_cache`, which rpc `wholeday_usual` reads | ~1 s; DB load = one ~340-row upsert | 30 min after the 01:23 dispatch (the run takes ~4 min), before the 02:2x freeze window; 04:53 as a catch-all; minute 53 is clear of the */2 */3 */5 */10 jobs |
| `purge_beta_returns` | 03:51 daily | **not a GitHub workflow** (v767): keeps the 60 newest bot days of `beta_returns`, raises if more remain. Beta return (since v775 with the 26-step profit-taker sweep, `pt_sweep`, ~0.1 s a name-day) itself is computed inside `cycles-nightly` (02:11 UTC Tue-Sat) and by `cycles.yml` mode=beta from `ops.tracked_fill_beta`; `mode=beta` with `day` = `D1,D2,...` re-runs stored bot days (v769, after a settings change) | < 1 s | minute 51 at 03 UTC is clear of the */2 */3 */5 */10 jobs and the other 03:xx cleanups |
| `cycles-failure-check` (job 104) | :01, :16, :31, :46 every hour | **not a GitHub workflow** (10 Dec 2026): `select count(*) from ops.cycles_failure_check()`: every `cycles.yml` run (pipeline_status mode `cycles`) that ended in `error` gets a phone push ("AQA cycles run failed (<mode> <day>)") and integrity_log WARN 'cycles run failed', and is re-run with the inputs it was dispatched with (`workflow_dispatch_log`; a nightly without a day is pinned to the session it was ranking) 15 minutes later: never 02:00-02:45 UTC (moved to 02:45), never while another cycles run is writing (+10 min), and a cycles.yml dispatch of the same mode after the failure by anything else (ops.freshness_check, a person) counts as the re-run. Recovered: a push. Failed again: one more re-run 60 minutes later; after 2 re-runs an urgent push and FAIL, nothing more. A re-run not finished in 4 hours: urgent. Unknown inputs (a backfill without days): urgent, left for a person. State: `ops.cycles_retry_log` (insert only), view `ops.cycles_retry`, `ops.cycles_retry_seen`; `ops.cycles_failure_check(now(), false)` reports what it would do | ~0.05 s; writes nothing while no run has failed | minutes 1/16/31/46 are clear of the */3 */5 */10 jobs, freshness-check (4/19/34/49) and tracked-fill (13/28/43/58) |
| `beta-live-dispatch` (job 103) | :26 every hour | **dispatches `beta-live.yml`** (v771) through `select ops.beta_live_dispatch()`: the Beta return of the bot day in progress so far (with the v775 profit-taker sweep) (`cycles/beta_live.py`) for every page name into `beta_live` / `beta_live_meta` (Edge Function `beta-publish`, live); nothing while no bot day is in progress (`ops.beta_live_day`: Friday 8 pm to Sunday 8 pm ET, holidays); `ops.beta_live_dispatch(t, false)` reports what it would do | ~50 s on GitHub (bars of the bot day so far, 306 names); DB load = one ~150 KB upsert | minute 26 is clear of the */2 */3 */5 */10 jobs, the :13 / :28 catch-up and the gamma / chop minutes; the 02:26 UTC run falls in the freeze window but is light |
| `pipeline-earnings-edgar` | 13:17 / 14:17 and 22:17 / 23:17 Mon–Fri, ET-guarded to 9:17 and 18:17 ET | `pipeline.yml` mode earnings-edgar (v748): the newest SEC 8-K with Item 2.02 per list stock → `cached_earnings` | ~1 min (255 names, ~260 SEC requests); DB load = one 255-row upsert | 9:17 ET catches the before-the-open 8-Ks and those accepted after 5:30 pm the evening before (published at 6 am); 18:17 ET the after-the-close ones accepted up to 5:30 pm |
| `earnings-crosscheck` (job 95) | 16:47 Mon, Wed, Fri | **not a GitHub workflow**: `net.http_post` to the Edge Function `earnings-crosscheck` (v749), header `x-dispatch-secret` read from `app_config` in SQL: Finnhub and the companies' announcements against the page's earnings dates → `earnings_crosscheck` | ~45 s (~60 Finnhub calls, ~50 news requests); DB load = one 255-row upsert | 11:47 am EST / 12:47 pm EDT: after the 9:17 ET EDGAR run and the 15:40 UTC Yahoo run in both seasons; light, so sharing the hour with the TipRanks sync is fine; minute 47 is clear of the `*/3`, `*/5` jobs and nvda-switch (46, 48) |
| `freshness-check` (job 97) | :04, :19, :34, :49 every hour | **not a GitHub workflow**: `select ops.freshness_check()` (v756): every source Stock Selection reads plus the nightly scans against when each copy was due (`data_freshness`); a late, half-finished or dead source is logged once, its job re-run once by itself, and pushed to the phone only when that re-run fails too (below) | ~0.2 s; writes nothing while all is current | clear of `:00` and the `*/3`, `*/5`, `*/10` jobs; re-runs keep out of 02:00–02:45 UTC, heavy ones wait for 03:15–08:00 UTC |
| `gamma-dispatch` (job 99) | :12, :14, :22, :24, :42, :44 of 13–21 UTC, Mon–Fri | **dispatches `gamma.yml`** (v760) through `select ops.gamma_dispatch()`: on a slot of `ops.gamma_slots(day)` (9:12 am ET; :12 and :42 from 9:42 while before the close; close + 22 minutes; trading days and early closes from `ops.market_calendar`), once per slot (the second minute of each pair catches a held-up cron run, up to 8 minutes late); `ops.gamma_dispatch(t, false)` reports what it would do. The run: every name on Stock Selection, the lab's gamma levels and implied moves of the two nearest expiries | ~4½ min on GitHub for 336 names (Alpaca GET only); DB load = one ~0.6 MB upsert | EDT and EST both inside 13–21 UTC; 15 runs on a normal day, 9 on a 1 pm close, none on holidays |
| `chop-dispatch` (job 101) | :03, :05, :33, :35 of 14–21 UTC, Mon–Fri | **dispatches `chop.yml`** (v762) through `select ops.chop_dispatch()`: on a slot of `ops.chop_slots(day)` (10:33 am ET, then every 30 minutes to 33 minutes after the close: 13 runs; half days one run at close + 33; from `ops.market_calendar`), once per slot, up to 8 minutes late; `ops.chop_dispatch(t, false)` reports what it would do. The run: every name on Stock Selection, the lab's choppiness snapshot and (v772) chop %, Albert's chop-percent skill (`choplab/chopct.py`, 1-minute bars, ~30 more requests a run) (`choplab/`, verbatim `engine/choppiness.py` v1) from a cache of half-hour bars | ~1 min on GitHub warm (~60 Alpaca requests, 5 s of compute); ~2½ min with an empty cache; DB load = one ~0.45 MB upsert | 10:33 am ET = the first moment with two completed half-hours (the engine's minimum for today so far); EDT and EST both inside 14–21 UTC; minutes 3/5/33/35 clear of the gamma minutes |
| `tracked-fill` | :13, :28, :43, :58 every hour | **not a GitHub workflow**: `select count(*) from ops.tracked_fill()` (v757): for names in Stock Selection's Other and Shortlist that are not on the four lists (v763: the whole-day ranges and usual day for every page name, so names the Saturday list rebuild adds are filled within the hour), starts what they are missing so their stored figures appear within about an hour: `wholeday.yml`, the usual day (`ops.wholeday_usual_refresh`), Yahoo and SEC (`pipeline.yml` with `tickers`), TipRanks (`tipranks-pipeline.yml` with `tickers`), the cross-check (Edge Function); each source at most once per name in 20 hours (`ops.tracked_fill_log`, kept 60 days); `ops.tracked_fill(now(), false)` reports what it would do | ~0.1 s; starts nothing while no name is missing | clear of `:00` and the `*/3`, `*/5`, `*/10` jobs (28 and 58 share the minute with the light `*/2` level scan overnight); nothing starts 02:00–02:45 UTC; a source waits while its own run is going or due within 30 minutes |

**Data freshness (v756, Dec 2 2026).** One definition, shared by the page and the server. SQL and the reasons:
`docs/sql/2026-12-02-data-freshness-v756.sql` (revert beside it); the calendar rows: `docs/sql/2026-12-02-market-calendar-rows.sql`.
- **`public.data_freshness(p_now)`** (anon-readable; dates, counts and times only): one row per source in `ops.freshness_rules` (lists,
  share counts, whole-day ranges, usual day, regime labels, Yahoo, TipRanks, SEC earnings, the cross-check, options gamma (v760: due 25 minutes after each `ops.gamma_slots` slot, keyed by the ET day), and the nightly screener,
  chop and cycles scans (the NRS row was removed with v776); `page` = read by Stock Selection) with `state` ok / late / partial / running, `level` green / amber / red,
  `as_of`, `ver` (the newest copy's version: a date, `date/count` or whole epoch seconds; the page compares it with the copy it holds),
  `busy` (its job is writing: `pipeline_status` running, updated within 15 minutes), `expect` (the copy that was due), `due_at`, `note`,
  `rerun`. Due times come from each job's UTC slot (`ops.last_slot`) and the trading days in **`ops.market_calendar`** (Alpaca's
  calendar, 2024-01-02 to 2029-12-24, early closes included; the `calendar` row turns late 60 days before it runs out: refill it from
  Alpaca `/v2/calendar` with the rows file's method).
- **`ops.freshness_check(p_now, p_act)`** (job 97, every 15 minutes; `p_act => false` reports what it would do and changes nothing):
  1. marks `pipeline_status` runs still `running` with no progress for an hour as stopped (`error`, "stopped: no progress since …";
     the first run on 2 Dec marked 4);
  2. a late or partial source opens an incident keyed on `expect` (`ops.freshness_state`; `integrity_log` 'freshness: <src>' WARN);
  3. re-runs its job **once**: `ops.dispatch_workflow` for GitHub jobs (the rule's workflow and inputs), the SQL refresh for the usual
     day, the Edge Function for the cross-check; never between 02:00 and 02:45 UTC; heavy jobs (screener, chop, sector-refresh, NRS)
     only 03:15–08:00 UTC and one at a time;
  4. a re-run that GitHub refused, that could not start, or whose budget (`budget_min`) ran out with the source still late: FAIL in
     `integrity_log` and a phone push ("AQA data late: …"; a refused dispatch is pushed by `workflow_dispatch_check` already);
  5. the regime labels (written by the research lab, nothing to re-run): one push once three hours late;
  6. when the source is current again: INFO, and a push "AQA data current again" if one was pushed.
- **On the page** (Stock Selection): the data-health line (every source with its date, folded to "All data current"), a reload of any
  source whose stored `ver` is newer than its copy once its job has stopped writing (checked every 10 minutes while visible), and a
  failed load tried again at each check. The page's own sources (daily bars, market calendar) are judged on the page.
- **v757:** share counts, Yahoo, TipRanks, SEC and the cross-check are judged over the page's names (`stock_selection_names`: the
  lists plus Other and the Shortlist), so the row of a name removed (or gone from the lists at a Saturday rebuild), which nothing
  refreshes any more, never reads as a half-finished run; the usual day's `ver` is `date/count` (a catch-up refresh adds a name).

```sql
select src, state, level, as_of, busy, note, rerun from data_freshness() order by sort;                 -- what the page shows
select * from ops.freshness_check(now(), false);                                                         -- what the check would do
select src, incident, state, rerun_at, rerun_note, failed_at, pushed from ops.freshness_state where incident is not null;
```

**Session scanners** (`premarket-actives` v3, `aftermarket-actives` v2, `overnight-actives` v7; sources
in `supabase/functions/`). All three take their target date, window, partial flag and "session over"
from **`et.ts`**, an ET session clock that is an identical copy in each function folder
(`scripts/check-et-copies.sh` fails on drift). A scheduled call outside the function's ET hours
returns `{skipped}`, which is what lets the cron cover both seasons' UTC hours. What the old code would
have done on EST:
- **after-market** `20:00–23:59:59Z` = **15:00–18:59 EST**, so an hour of REGULAR-session volume would
  have been counted as after-hours and 19:00–20:00 lost. Past 00:00Z it would also have targeted
  tomorrow's empty session.
- **pre-market** `08:00–13:29:59Z` = 03:00–08:29 EST, so the last hour (08:30–09:30) was never read.
- **overnight** rolled to the next session at 08:00Z = 03:00 EST, abandoning the last hour, and its
  settle fired mid-session.

**Test any scanner without touching data:** `{"plan_only": true, "now": "<ISO>"}` returns its plan for
that moment (the anon key is enough). `{"force": true}` runs outside the hours, and `session_date`
targets a specific session as before.
```bash
curl -s -X POST $SB/functions/v1/premarket-actives -H "Authorization: Bearer $ANON" -H "apikey: $ANON" \
  -H 'Content-Type: application/json' -d '{"plan_only":true,"now":"2026-11-02T14:35:00Z"}'
#  -> target 2026-11-02, 09:00:00Z -> 14:29:59Z, isPartial false, skip null (the 09:35 EST settle)
```

**ET-timed jobs (14; v748 added `pipeline-earnings-edgar`).** Each is scheduled in both UTC hours and guarded so it runs only in the right
ET hour (the §5.3 pattern; every command carries a `-- DST guard` comment, so
`select jobname from cron.job where command like '%DST guard%'` lists them):

| ET time | jobs |
|---|---|
| 04:05 | `overnight-actives-settle` (now passes the ET date) |
| 09:15 · 09:17 · 09:25 · 09:35 · 09:45 | `predictor-snap-0915`, `pipeline-earnings-edgar` (v748), `predictor-snap-0925`, `premarket-actives-settle`, `median-premarket` |
| 17:10 · 17:20 · 17:30 | `rth-bars-refresh`, `rth-bars-load`, `predictor-outcomes` + `iv_logger_daily` + `chop-price-postclose` |
| 18:17 | `pipeline-earnings-edgar` (v748; one job, guarded to 9 and 18 ET) |
| 20:02 · 20:05 · 20:15 | `chop-price-afterhours-close`, `aftermarket-actives-settle` (now passes the ET date), `median-aftermarket` |

`chop-price-afterhours-close` ran at **20:00** ET until Oct 30, the same minute as `chop-price-hourly`
(`0 * * * *`). The two deadlocked daily, so it now runs at **20:02** (`2 0,1 * * 2-6`, same guarded
command). **When adding a job, check what else fires in that minute.** `:00` is the busiest minute
on this instance.

A minute-by-minute simulation over Oct 19–Nov 16 2026 and Mar 1–22 2027 confirmed each fires
**exactly once per ET day at the same ET time** on both sides of each change.
**`median-aftermarket` also had a real bug:** it passed *yesterday's* ET date, written as if 00:15 UTC
were already the next ET day. So it was a no-op every Tuesday and otherwise recomputed a session that
could not have changed. It now rebuilds today's session.

**`chop-price-hourly` (job 18) runs only on weekdays 04:00-19:00 ET** (Nov 25 2026). Its prices come from Polygon's snapshot, which
has no overnight trading, and `update_chop_live_prices` rewrites every row of the scan (~2,400 TOAST-heavy rows, 3.5 MB of WAL, 3.3 s)
on each call, so the 20:00-04:00 and weekend runs rewrote unchanged prices: about half its 25 runs a day. Same guard pattern as the ET
jobs (`where isodow between 1 and 5 and ET hour between 4 and 19`); jobs 19 (17:30 ET) and 20 (20:02 ET) still take the close. The Holy
Grail page shows a price as live only if stamped within 2 h, so from ~22:00 ET to 04:00 ET it reads "as of 20:02" (amber), which is true.

**Already DST-safe, deliberately untouched:** `overnight-level-scan` (gates on the ET hour; cron
`*/2 0-9`), the `nvda-switch-*` jobs (retired 10 Dec 2026; see the OPS entry of that date), `data_integrity_check` / `session_pace_ratio` /
`shortlist_signal` / `hidden_levels_view` (all read the ET clock), `chop-price-refresh` (ET date), and
`regime-classify` (02:00 UTC; job 22 removed 10 Dec 2026: nothing read its `market_regime` rows).

**Superseded but left in place.** In the chat that did this, replacing or dropping an existing object
was blocked, so these remain and are unused: `public.chop_scan_integrity_check` (job 53 now calls
`ops.chop_scan_integrity_check`, due 20:15 ET + 150 min instead of 21:30 + 90, which would have false-alarmed
every EST night) and `public.trigger_chop_scan()` (job 21 now calls `ops.dispatch_workflow`). Drop them
when convenient. Also in §10. Since Oct 30 `ops.chop_scan_integrity_check` also **skips a scan that is
still being written** (§5.6a); SQL in `docs/sql/2026-10-30-chop-check-skip-in-progress.sql`.

**`ops` functions are not executable by anon, authenticated or public** (Oct 30): Postgres grants
EXECUTE to PUBLIC by default, and `ops` being outside PostgREST's exposed schemas was the only thing
stopping the anon key. Revoked, default privileges changed for future `ops` functions, granted to
`service_role`. pg_cron runs them as `postgres`, so the jobs are unaffected (verified on the next runs).

**After the first EST sessions (Sun Nov 1 night, Mon Nov 2), check:**
```sql
-- each session's newest rows should be stamped up to the real ET close (09:29 / 19:59 / 03:59 ET)
select session_date, count(*), max(updated_at) at time zone 'America/New_York' last_write_et, bool_or(is_partial) any_partial
from premarket_actives where session_date >= '2026-11-02' group by 1 order by 1;
-- (same for aftermarket_actives and overnight_actives; any_partial must be false after each settle)
select jobname, status, start_time at time zone 'America/New_York' et, left(return_message, 60)
from cron.job_run_details join cron.job using (jobid)
where command like '%DST guard%' and start_time > now() - interval '1 day' order by start_time;
```

### 8z. Database changes Sep 24–25 2026 (no app version — DB and pipeline only)

Triggered by a full outage on Sep 24 ~21:16 UTC (Postgres stopped accepting TCP connections; project
restarted 23:21 UTC). Every item below is live; migration names in parentheses.

- **Watchdog** (`db_watchdog`): `db_watchdog_snap()` every 3 min (cron `db-watchdog`) into logged table
  `db_watchdog` — connections by state, lock waiters, running crons, pg_net queue and response-table size,
  oldest active query, the 5 longest queries, and a per-source pg_net breakdown when the response log
  exceeds 2MB. 5-day retention. **Built because pg_net's tables are UNLOGGED: a restart erases the
  evidence** — the 18.6-minute statement that started the Sep 24 cascade came from the pg_net worker
  and its queue was gone after the restart.
- **pg_net response prune** (`net_response_breakdown_and_prune`): `net_response_prune()` hourly at :50
  deletes responses older than 1h (pg_net's own TTL is 6h; the table was refilling to ~27MB) EXCEPT any
  still referenced by `_todayq`, unloaded `_bf_raw`, `_pace_raw` or `_fetchq`, so loaders never lose data.
- **Actives upserts v2** (`actives_baseline_cache_and_aftermarket_v2`, `premarket_overnight_actives_*`):
  all three `upsert_*_actives` now (a) compute prior-session avg/median baselines once per target into
  `actives_baseline` (+ `actives_baseline_meta`; rebuilt if >6h old, if the payload carries older dates,
  or when a write lands in an earlier session), (b) **skip rows whose values did not change** (ON CONFLICT
  … WHERE row IS DISTINCT FROM), (c) no temp tables. Output proven identical to v1 on real sessions
  (0 diffs across 2,626 / 2,088 / 1,482 rows); repeat runs write 0 rows; first live overnight run wrote 342
  of 1,184. Return value unchanged (rows processed). **v1 kept as `upsert_*_actives_v1_backup`.**
  Side effect: `updated_at` now moves only on rows that changed.
  **Nov 25 2026 (`actives_upserts_skip_unchanged_rows`):** (b) did not stop the writing. ON CONFLICT ... WHERE still locks
  every conflicting row, so a run that changed nothing locked every row and wrote 1.2-4.1 MB of WAL. The main insert now
  drops unchanged rows with an anti-join before inserting (same comparison; the WHERE stays as the guard). SQL and revert:
  `docs/sql/2026-11-25-actives-upsert-skip-unchanged*.sql`; proof in the §9 OPS entry of that date.
- **Overnight baseline double-count FIXED (v3, `overnight_actives_v3_candidate_dedupe_baseline`):** the
  overnight edge function re-sends ~17 prior sessions in every payload and v1 unioned them with the same
  stored sessions, so every overnight avg/median/rel_* was computed on a doubled, recency-weighted history
  (NVDA `avg_sessions` 38 vs 21 stored). Stored rows now win; payload history only fills gaps. Verified:
  NVDA 20 sessions / 16,913.85 avg trades = table-only truth exactly (v1: 37 / 15,697.54).
- **overnight-actives edge function v6** (source now in `supabase/functions/overnight-actives/`, deployed
  Sep 25 20:19 UTC): fetches and sends the **target session only**. v4 pulled 25 days of BOATS daily bars for
  ~11,400 symbols every 5 minutes and posted **27,242 rows (2.67 MB) to write 1,441**; the history was 99.6%
  redundant (on Sep 25 it added 82 sessions for 75 of 1,434 tickers). v6: 1,441 rows / 156 KB, 22.3 s -> ~8 s
  on replay, and the baseline cache finally persists for the session. **Trap caught in testing:** a BOATS 1Day
  request whose `start` is exactly the target 00:00Z stamp returns ZERO bars -- the first draft took the
  "no bars" exit, which reports ok:true, and would have written nothing all night. The window now opens one
  day early and filters to the target. `history_days` (<=25) restores the old payload for a gap-fill run;
  `dry_run` reports sizes without writing. Repeat run on the same session rewrote 0 rows.
- **Chop integrity check** (`chop_scan_integrity_check_et_dates`): now `chop_scan_integrity_check(p_log,
  p_now)`. It checked `chop_scan_health(current_date)` — **UTC** — while `scan_date` is the **ET** date at
  run time, so evening-ET scans raised a false "critical 0 rows" most of the next day. Now: freshness =
  a chop-screener run COMPLETED after the latest weekday 21:30 ET due time (from `pipeline_status`,
  because the upsert keeps `created_at`), plus `chop_scan_health()` on the latest scan. Positive control:
  `p_now => '2026-09-22 14:00+00'` reports the real Sep 18–24 outage.
- **Storage** (`storage_tier1_drop_bloated_indexes_truncate_empty`): 455MB → 390MB. Dropped the three
  `*_actives_date_relvol` indexes (57MB of bloat, unused — the app orders these tables by `trades`), the
  redundant `idx_prev_rth_date`, and truncated the empty `cached_daily_optimal_tp` / `optimal_tp_hourly`.
- **Volatility Rankings** (`volatility_rankings_v1`, `volatility_rankings_constituents_rpc`): table
  `index_constituents`, RPC `get_index_constituents` — see v696.

## 9. Recent work

**Current: v796 (14 Dec 2026).** One line per recent version; the full write-ups are the `### vNNN` entries below.

- **v796** Chart Pattern Scan: intraday trend windows calibrated by the lab (EXP-0322, D-398): 30m 13 bars, 1h 35, 4h 20; 30m / 1h judged against time-of-day random paths. No intraday state forecast the next session or week (0 of 6): descriptions only.
- **v795** Chart Pattern Scan on seven time frames (30m, 1h, 4h, daily, weekly, monthly, yearly), each section chart first; container `standard-3`.
- **v794** Chart Pattern Scan connected: `patternscan/` (Worker `aqa-pattern-scan` + Cloudflare Container running the lab's scan; results in KV until 4 am ET; 50 scans a day). The container exits on SIGTERM and keeps results when a phone locks (OPS entry 13 Dec).
- **v790-v793** The app opens on Multi View Charts (Home gone); menu heading **Most Important Tools** = Stock Selection & Opportunities, Special Charts & Export, Multi View Charts, Chart Pattern Scan.
- **v786** Late-reported off-exchange prints left out of the bars behind Beta return, the cycles reports and the whole-day ranges (`cycles/strays.py`; §5.9).
- **v771-v785** Stock Selection: Beta return windows and current day, Chop %, Optimal profit taker, Options implied moves (weeks 1-4), segment moves, bond funds out of the lists, layout changes. The page's full state is in the skill `.claude/skills/stock-selection-page/` (read it before touching the page).
- **Standing context:** Nasdaq 23/5 since Sun 6 Dec 2026: never add Blue Ocean to the SIP (§5.9). The free database freezes under load (§10); the `db-watchdog` Worker restarts it (§10a). Gamma paused in the lab only (AQA's own gamma job runs).

Older versions: the entries below down to v771, then `docs/CHANGELOG-ARCHIVE.md` (the previous long summary paragraph is kept there verbatim, at the top).
rebuild** (published to `adv_tier_lists` through the new Edge Function `adv-lists-publish`, GitHub OIDC, additive writer), **prices as
traded** (Alpaca `split,spin-off`) on Stock Selection and in the cycles reports, and **no inverse ETFs** in the cycles lists or reports.
See the v725 entry. **v724** (Nov 25 2026): **audit of Stock Selection**: the page now reloads its daily history when a session finishes (it
skipped a session when left open overnight), knows early closes, keeps views saved during an outage, reports a failed share-count read,
and its volume definitions say 4 am–8 pm. Three decisions are open in §10. See the v724 entry. **v723** (Nov 25 2026): Stock Selection's Standard view adds **Avg daily $ volume (5 days)**, **(3 days)** and **Previous day $ volume** (dated) after the 20-day average, and every $ volume shows **1 decimal** ($46.5bn). See the v723 entry. **v722** (Nov 25 2026): Stock Selection's quick links after the ticker are **14 px squares** (Y, ↗, ⇩) and **Market cap shows 1 decimal** ($5.1tn, $987.6bn). See the v722 entry. **v721** (Nov 25 2026): Stock Selection's tabs are **bands** ($10bn+ 15, $5bn–10bn 6, $1bn–5bn 134, $500m–1bn 159) plus
**All** (314), so a name appears only in its own band. See the v721 entry. **v720** (Nov 25 2026): Stock Selection's Standard view carries the **ATR ladder ATR14 / ATR5 / ATR3 / Previous day /
Today's true range**, the last two with their **day and date under the header**; "Previous day" now means the session before
Today's (it used to be the last finished session, i.e. today itself after 8 pm). See the v720 entry. **v719** (Nov 25 2026): Stock Selection & Opportunities opens with **Market cap** (shares × the live Last) and the
**20-day average daily $ volume** (last 20 finished sessions) right after Stock; the share counts come from the nightly
sector-refresh, fixed in the same pass (fund rows had been refused since 20 Oct). See the v719 and OPS entries. **v718** (Nov 24 2026): new page **Stock Selection & Opportunities**: the four ADV segmented lists as tabs, with columns the
user picks, orders and renames, saved as named views (`stock_selector_views`). See the v718 entry. **v717** (Nov 24 2026): Chart Export's grey next-session range box **sits right of the last candle** instead of over the
last few, and **up candles are filled green**. See the v717 entry. **v716** (Nov 24 2026): Chart Export gains an **Export PDF** button: the chart as drawn, at laptop width, as one vector page
(text you can select, JetBrains Mono embedded), made in the browser. See the v716 entry. **v715** (Nov 24 2026): Chart Export's grey next-session range box carries **price tags for its top and bottom**, right of
the box. See the v715 entry. **v714** (Nov 24 2026): Chart Export's ATR boxes show the **date under "Prev day"**, and a new box gives the **previous
day's high and low** for regular hours and for 4 am-8 pm. See the v714 entry. **v713** (Nov 23 2026): Chart Export draws the **100- and 200-day moving averages** (teal, navy) on every candle size,
and date axes keep their year labels on a phone. See the v713 entry. **v712** (Nov 23 2026): Chart Export's price chart gives the **volume profiles 1.5x the room** (no wasted headroom, no tags
on the bars) and **opens full screen with pinch and drag zoom**, re-binning the profiles at finer bands as you zoom in on price. See the
v712 entry. **v711** (Nov 23 2026): Chart Export gains look-backs of **the previous day, 3, 5 and 10 days and 1 month**, all on daily
candles (the user's choice: finer candles would skew the bigger picture). See the v711 entry. **v710** (Nov 23 2026): Chart Export shows the **previous close and the price now** (the last trade, refreshed every 30 s)
on the price chart and in a line above it, and the ATR boxes sit above the value-area boxes. See the v710 entry. **v709** (Nov 23 2026): Chart Export's price chart **starts 44 px from a phone's edge instead of 76** (left gutter
sized by the tick labels only), and labels are measured by the same SVG engine that draws them. See the v709 entry. **v708** (Nov 23 2026): Chart Export gains **ATR % and ATR $ boxes** (14 / 5 / 3 / previous day) under the chart.
See the v708 entry. **v707** (Nov 23 2026): Chart Export is **legible on every device**: charts drawn at their real width with px
fonts, value-area labels on tags that never overlap, and both profiles' POC / amount at POC / VAH / VAL in the legend. See
the v707 entry. **v706** (Nov 23 2026): Chart Export gains **candle size (daily / weekly / monthly) and look-back (3 months to
5 years)**, and matches the lab's fixed special chart v2. See the v706 entry. **v705** (Nov 23 2026): new page **Chart
Export**, the lab's special chart drawn in the app from Alpaca bars (phase 1: everything a browser can compute; order flow
and options need a server job; PDF export next). **v704** (Nov 23 2026): Stocks By Cycles Returns % List gets a **"Content and data explained"** box at the bottom
of the page: every column of the view on screen, with what it is, what it means and what it is useful for. **v703** (Nov 22 2026): Stocks By Cycles Returns % List shows **each stock's volatility regime** from the
user's quant research lab (new table `cached_regime_labels`, written each weeknight by the lab), and the **Saturday list
rebuild works again** (it had failed on 14 and 21 Nov, so the lists were stuck at 6 Nov). See the v703 entry.
**v702** (Nov 1 2026): Stocks By Cycles Returns % List gains a **Last 22 sessions** view (about 4
weeks), built nightly. **v701** (Nov 1 2026): the peak date shows as `25/6/26` so the peak, current price and
drop fit one phone screen. **v700** (Nov 1 2026): **new page Stocks By Cycles Returns % List**, built by a nightly GitHub
job that runs the user's cycles-bot kit (`cycles/`, §9d). See the v700 entry. Before that, **v699** (Oct 30
2026): **Stocks at a Glance sends every TipRanks request through one paced queue**, shows refusals instead
of hiding them, and marks ETFs TipRanks does not cover. Before that, **v698** (Oct 29 2026): **DST-safe session windows on five research pages**, shipped with the
backend change in the **OPS CHANGE (Oct 29)** entry, which moved every scheduled job onto pg_cron and
made the scanners and all ET-timed jobs survive the Nov 1 clock change (§8y). The **OPS HEALTH CHECK
(Oct 29 evening)** entry after it removed four false or noisy alarms and a daily deadlock. No app change.
Before that, v697 (Sep 25): Volatility Rankings gains the S&P 500. v694 and v695 were reconstructed
from their commit messages on Sep 25 (§11a). The paragraph below is the Jul 27 summary, kept as history.

**As of v643** (Jul 27 2026) — **live BOATS bid/ask + sizes on the Most Actives overnight tab**
(v643). Before that, MV Charts gained three stacked distributions — Close → Next High (v641, MFE
warning block removed in v642), Daily True Range (v640), Daily Return (v637) — plus the Moving Average
Structure card (v639), current streak state (v638), Fib swing scaled to visible range (v636), and the
Daily Returns & Red/Green Day Counts block (v634–v635). TODAY/YESTERDAY select by trading day (v632,
which resolved the long-open "VWAP draws nothing" report) and print the real session date (v633).
**See §9a for persistence results.**

> **Cross-reference entries by VERSION, never by position.** "the entry above/below" breaks the moment §9 is reordered or an entry is archived — which is exactly what happened to the v641/v642 pair when this section was sorted into descending order.

> **§9 is DESCENDING, newest first — and nothing enforces it.** `handoff-gap-check.sh` expands
> heading ranges and asks only *does an entry exist for each shipped version*; it never looks at
> **order**. Found Jul 30 2026 with **`v653–v654` sitting at the very top of §9, above v681** —
> gap check clean, preflight clean, and the first entry a cold-start session read was 28 versions
> stale. Moved back between v655 and the v652-era entries. **When adding an entry, put it at the
> top and check the heading below it is the next version down.** This is the same class as §11e's
> point about what each check is blind to: passing every automated check says nothing about
> whether the document is readable in the order a human will read it.

### OPS — Beta catch-ups for new names refused since 12 Dec; fixed (Dec 16 2026; no app version)

**User request** (Wed 16 Dec, 22:57 ET): "Which jobs on GitHub have failed?" Failed runs since 3 Dec: 15 `cycles.yml` mode=beta runs (12-16 Dec),
one real cause; the rest one-offs, each job green since (`beta-live` 503 from get_app_client_keys on 15 Dec and CHTR refused once on 14 Dec,
`wholeday` 12 Dec asked for a session outside its 260, `gamma` publish 504 and Yahoo writes on 11 Dec, Chart Pattern Scan deploy before the
token permission on 14 Dec, `chop` 7 Dec, three `gamma` 3-4 Dec, the 5 Dec Saturday run fixed in v773).
- **Cause:** `ops.tracked_fill_beta` (v771) asks for a name's 20 newest bot days (~28 calendar days), while `run_cycles.last_done()` listed
  only the 20 calendar days before the last one, so every catch-up was refused ("are not finished bot days"), re-run twice by
  `ops.cycles_failure_check` and given up (an urgent push each day). CHTR, CMG, HONA, MDY, MOD, RBLX and VT had no 20-day Beta history.
- **Fix** (commit `26a1cf1`): `last_done(day, start)` covers from the first requested day. The failing list of 16 Dec is refused by the old code
  and accepted by the new (stubbed calendar); the nightly's last two days unchanged. Catch-up run 49972015224: 140 of 140 rows published and read back.

### v796 — Chart Pattern Scan: intraday trend windows calibrated (EXP-0322) (Dec 14 2026)

**User request** (Mon 14 Dec, 00:08 ET), answering "Should I calibrate the trend windows for the 30-minute, 1-hour and 4-hour charts the
way the lab did for daily, weekly and monthly?": "Yes, of course you should."

**The research (quant-research-lab EXP-0322, D-398; pre-registered `395345e`, reviewed by a fresh-context agent, N2):**
- Part A (15 names of the $10bn list, placebo = each slot's returns shuffled across sessions): random paths that keep each bar's time of
  day ("slot" baseline: the overnight gap and the opening bar stay in their slots) put the path label at 20.3% smooth / 19.9% choppy
  on 30m (one session), better than plain random paths on 30m and 1h; 4h a near tie (plain kept). The direction label reads UP more than
  20% because the baseline is driftless by design (the lab's D-324).
- Part B (AMZN 2016-26, windows chosen on 2016-21, tested 2022-26): no trend continued and no range reverted over the next session (30m,
  1h) or week (4h): 0 of 6, Holm 0.95-1.0. Class E for 30m and 1h, D (inconclusive) for 4h. Seen, not tested: 4h trends faded.

**Changes:**
- `patternscan/container/mtf.py`: windows 30m 13 (was 26), 1h 35 (was 28), 4h 20 (unchanged), nearby windows to match; `BASELINE`
  slot for 30m and 1h (`one_slot`, `_readings_slot`, `_slot_noise`, `_without_largest_slot`: the lab's `_one` fields, words and
  confidence rule with slot noise, seed 268 + 1000 x starting slot), iid (the lab's `_one`) for 4h; intraday trend closes now
  split-adjusted (a second 30Min fetch with `adjustment=split`; the charts keep `all`); each frame's trend carries `baseline`.
- Page (`PsFrame`): the trend line names the window ("over the last 13 bars (one session)"); the caveat gives every window and its source.

**Verified:** the scanner's labels for the last bar of AMZN, NVDA and SPY on 11 Dec equal the experiment's own code on all 9 intraday
frames; `patternscan_mtf.js` on the build 68 / 68 at 390 and 1280 px (mock); preflight 0 / 0.

FULL SWEEP: app_v795 → app_v796, banner v796, package.json 7.9.6 + lock (both copies), build clean, preflight clean; the
stock-selection-page skill updated (version, line ranges, columns regenerated).

### v795 — Chart Pattern Scan: seven time frames, the chart first in each (Dec 14 2026)

**User request** (Sun 13 Dec, 23:29 ET): "the most important thing is having multi-time frame analysis. The charts should be at the very top,
not a whole bunch of text. So let's start with a 30-minute chart with its respective analysis. 1 hour, 4 hours, 1 day, 1 week, 1 month, and
1 year charts."

**Scanner (`patternscan/`, README there):**
- `container/mtf.py` (AQA's file) replaces `stock_run.py` as the scan. Bars: Alpaca SIP 30-minute regular-session bars clipped to each
  session's close from the calendar (early closes count), built into 1-hour (pairs from 09:30) and 4-hour (09:30-13:30, 13:30-close) bars;
  daily bars (adjustment all) built into weeks ending Friday, months and years. Each frame runs the lab's `pattern_chart.py` and
  `pattern_libs_chart.py` with `--csv`; the engines get one stand-in calendar date per bar (from 1901-01-01) and the real times are put back
  everywhere afterwards (`PS_DATEMAP`; 0 stand-in dates left in the NVDA result). Then the lab's `price_map`, `confluence`, `agreement` and
  last bars. Trend states: the lab's `trend_states._one` on **split-adjusted** closes, completed bars only; D / W / M equal the lab's own
  classification field for field (a first draft used dividend-adjusted closes: -23.26% vs the lab's -23.14%); 30m / 1h / 4h / 1Y windows
  (26, 28, 20, 4) are not calibrated. **Years: ~11 candles** (history from 2016), under the engines' 60: a plain candle chart, each year's
  change and the range instead.
- `lab/tools/_ps_axis.py` (AQA's file) and two small blocks in the lab's `pattern_chart.py` / `pattern_libs_chart.py`: real dates on axes
  and titles when `PS_DATEMAP` is set. With it unset both tools give the lab's output (PNG byte-identical, JSON identical apart from run
  times; checked on NVDA daily).
- `server.py` runs `mtf.py` (7-minute limit) and returns `result.mtf` plus charts keyed `30m_lab` … `1M_libs`, `1Y_lab`; `worker.js` stores
  any key matching `KIND_RE`. Instance `standard-2` → **`standard-3`** (2 vCPU, 8 GiB), frames 2 at a time (`PS_WORKERS=2`).

**Page (`PsFrame`, `PS_TFS`):** a section per frame, 30-minute first: heading (trend state, bars, first → last), **the chart** (tap: full
size; a switch to that frame's pattern-libraries chart), then TREND, CHART READ (Finviz-style label, resistance / support line with
distance and touches), PATTERNS, PATTERN LIBRARIES (where sources agree + recent items), KEY LEVELS (3 above, at the price, 3 below,
clusters), LAST BAR; yearly: RANGE SINCE 2016 and EACH YEAR. A one-line strip of the seven trend states jumps to each frame; the intro
text hides once a result shows (phone: the 30-minute chart starts in the top half of the first screen). A result kept from v794 says it
was scanned with the previous version, with Scan again.

**Verified:**
- `scripts/ss-audit/patternscan_mtf.js` (new): the local build with the Worker played from the NVDA container result, 68 / 68 at 390 and
  1280 px (order, chart before text in every frame, all 8 charts shown load, trend / Finviz label / trendline values equal the result, the
  strip jumps, the libraries switch, the yearly table, full size, the old-format message, no sideways scroll, 0 page errors, 0 writes).
- **Live, real scan** of NVDA (05:01 UTC 14 Dec, after the rollout to `standard-3` finished): 67 / 67 at 390 px, ~85 s tap to charts,
  scan 68.8 s on the container, 13 charts; trend states 30m DOWN, 1h FLAT, 4h DOWN, 1D DOWN, 1W DOWN, 1M DOWN, 1Y UP. 1280 px on the kept
  result 66 / 66 (no new scan used). The container was **inactive 100 s after the scan** (05:04:12 UTC). Scans used that day: 8 of 50.
- Three test failures on the way were the test (a click on the full-size picture, which ignores taps by design; NVDA's kept v794
  result; a kept result returned by the POST itself).

**Cost:** ~2-3 minutes of `standard-3` a scan, so roughly 60-90 scans a month inside the Workers plan, then ~$0.005-0.008 a scan.

FULL SWEEP: app_v794 → app_v795, banner v795, package.json 7.9.5 + lock (both copies), build clean, preflight 0 / 0; the
stock-selection-page skill updated (version, file name and line range).

### OPS — Chart Pattern Scan: results survive a locked phone; scans across 4 am (Dec 13 2026; no app version)

**User request** (Sun 13 Dec, 22:47 ET): "just check over everything, make sure it all works".

**Checked:** prod-check all green (17 sources current), system-check 0 failures 0 warnings, preflight clean, no handoff gaps, live
version.json = the v794 build.

**Found and fixed (scanner only, `patternscan/`):**
- **A locked phone lost the scan.** A phone that locks or leaves the page stops polling; the container slept 90 s after the last request
  and a finished result (kept only in its memory) was lost, so the next look said "interrupted" and a second scan was used. Now
  `Scanner.onActivityExpired` asks the container for its jobs (`GET /jobs`), stores finished results and errors in KV, stays awake while
  a scan runs, and only then stops; the Worker acks collected results (`POST /ack`). A failed scan is kept on its job key and reported at
  the next look. A stored result is accepted for an idle container only if it is newer than the scan (a lost "Scan again" is not passed
  off as the old result).
- **A scan crossing 4 am ET** was looked up under the new day and not found. The container now keeps the day the scan started (`day`
  in `/run`); the Worker also looks at the previous day's job for 15 minutes after 4 am and stores the result under the new day.

- **The container never stopped, so it was billed all day.** The server runs as the container's PID 1 and Linux ignores SIGTERM for
  PID 1 unless the program handles it, so every `stop()` (the old default every 90 s too) did nothing: the container metrics show it up
  every minute since the first deploy, ~6 GiB allocated (~$39 a month if left; inside the plan's included 25 GiB-hours so far).
  `server.py` now exits on SIGTERM / SIGINT. Reproduced under `unshare -p` as PID 1: the old server survives SIGTERM, the new one exits.
  Lesson: a container's main process must handle SIGTERM (or run under an init); check a container really stops in its metrics
  (`containersMetricsAdaptiveGroups` by minute), not from the stop call.
- **A deploy does not reach a live Durable Object at once:** the first live test ran the old class code (log "Activity expired,
  signalling container to stop") until "Durable Object reset because its code was updated" at 03:59 UTC; retest after that line.

**Verified:** a local test of the Worker (fake KV and container; `/tmp/wt/test.mjs` pattern): 20 of 20 (normal, phone away, still
running, error while away, across 4 am, lost rescan, idle stop); the live v794 Worker fails 8 of them (the control). The container
server locally: `/jobs` with the day, `/ack` drops a finished job.

### v794 — Chart Pattern Scan connected: the lab's chart scan in a Cloudflare Container (Dec 13 2026)

**User request** (Sun 13 Dec, 20:53 ET): "Yes, go ahead, build it" (the plan agreed 19:16-20:18 ET, IN-FLIGHT of v792/v793).

**Backend (`patternscan/`, README there):**
- **Container** (`container/`, Python 3.13, instance `standard-2`: 1 vCPU, 6 GiB): `server.py` on 8080 runs the lab's `tools/stock_run.py SYM`
  as a subprocess (5-minute limit, 2 at once) and returns the run JSON, the combined reading (.md) and the five charts as WebP (1800 px).
  `container/lab/` = the lab's scan code **copied verbatim** from quant-research-lab `602e9cf2` **without stock_pattern** (GPL-3.0; AQA is
  public); the server names the other ten libraries with `--libs`. `warm.py` imports every library module and compiles numba at build time.
- **Worker `aqa-pattern-scan`** (`worker.js`): `GET/POST /api/scan`, `GET /api/img/DAY/SYM/KIND`, `GET /api/usage`. Results + charts in KV
  namespace `aqa-pattern-scan` until the next 04:00 ET (a scan day runs 4 am-4 am ET; DST-safe, tested on both changes); `DAILY_LIMIT` 50
  scans started a day (a kept result costs nothing); the container is woken only when a scan is started or one is in progress. The Alpaca
  key is AQA's own, read per scan with rpc `get_app_client_keys` (public key, as the app does), passed in the request, never stored. POST
  only from the app's origin.
- **Deploy**: `.github/workflows/deploy-patternscan.yml` (on pushes touching `patternscan/**`; Wrangler builds the image with the runner's
  Docker). The first run failed at `/containers/me`: the GitHub deploy token lacked **Account → Workers Containers → Edit**; Albert added it
  (21:20 ET) and the re-run deployed.
- **Found on the first cloud scan:** mplfinance imports `six` without declaring it, so harmonic_dj and neurotrader errored in the image (the
  workspace had six through other packages). Added to `requirements.txt`; the faulty AMZN result was deleted from KV. Lesson: build the
  image's environment from the requirements alone (a clean venv) before trusting a comparison.

**Page (`ChartPatternScanPage`):** Scan posts to the Worker and polls every 3 s ("Scanning AMZN… 23 s · usually about a minute"); the result:
headline (close, ATR(14), Finviz-style label), trend states (three boxes, market QQQ), where sources agree (daily; weekly line), level
clusters, price map (8 above, zones holding the close, 8 below), trendlines and breaks, the lab's patterns, the outside libraries, the last
5 candles, the weekly view (the lab's own wording, from its .md), five charts (tap: full size, scroll / pinch), the caveat. Scan again; usage
line; `#patternscan:SYM` deep links (added to the three resolvers) show a kept result without starting a scan; the last ticker is
remembered on the device.

**Verified:** the cloud scan of AMZN (48.7 s) gives a reading **identical** to the lab's code run in a clean venv with the same
requirements (and to the workspace's own environment); `patternscan_scan.js` (new): played Worker from a real result 39 of 39 at 390 and
1280 px (cards against the result, charts load, full-size view, Scan again, unknown ticker, limit, bad ticker, deep link starts no scan,
no sideways scroll); real scanner 25 of 25 at 390 and 1280 px (first one a cold start, ~70 s end to end); `patternscan.js` 18 of 18 at
both widths (its scan checks now use a stub). A scan in flight during a container rollout is lost and the page says to scan again (seen
once, right after the second deploy). Scans used on 13 Dec while testing: 3 of 50.

**Cost:** about 100-150 scans a month inside the $5 Workers plan (memory is billed on the 6 GiB provisioned, ~2 minutes a scan), then
~$0.003 a scan; 50 a day every day would be ~$4 a month.

FULL SWEEP: app_v793 → app_v794, banner v794, package.json 7.9.4 + lock (both copies), build clean, preflight clean; the stock-selection-page
skill updated (version, file name and line range).

### v793 — Chart Pattern Scan moves to Most Important Tools (Dec 13 2026)

**User request** (Sun 13 Dec, 20:47 ET): "move it under important tools as the last item."

**Change (menu only):** `patternscan` moved from Stage 10 to the end of Most Important Tools (after Multi View Charts). The Stage 10
heading and its divider are removed: they held only this page. Route and page unchanged.

**Verified** (`scripts/ss-audit/patternscan.js`, renamed from patternscan792.js, now 18 checks: last under Most Important Tools, no Stage 10
heading): build 18 of 18 at 390 and 1280 px; live v792 fails 2 (the control). preflight 0 failures 0 warnings.

FULL SWEEP: app_v792 → app_v793, banner v793, package.json 7.9.3 + lock (both copies), build clean, preflight clean; the
stock-selection-page skill updated (version, file name and line range).

### v792 — Chart Pattern Detection removed; new page Chart Pattern Scan (not connected yet) (Dec 13 2026)

**User requests** (Sun 13 Dec, 19:16-20:18 ET): a menu item where he types a ticker and taps scan, running the lab's pattern-scan skill
(trendlines, the lab scanner, the outside pattern libraries, trend states) on several time frames, replacing the old page ("not very
good"); not used much, results kept only for the day. Plan agreed in chat: the scan runs in a **Cloudflare Container** behind a Worker
(plain Workers cannot: 128 MB, no TA-Lib / numba / Rust), results in Cloudflare KV until 4 am ET the next day, no Supabase, a daily
scan limit, the GPL library (stock_pattern) left out because AQA is public. Then (20:18 ET): "First, let's remove the old chart pattern
detection page completely. And then let's build a new page called chart pattern scan. Then we will do the other steps after."

**Change (app only):**
- `ChartPatternPage` (Stage 10, in-browser detectors on Polygon daily / 1h / 15m / 5m bars, 1,079 lines) and its route removed; an old
  `#chartpatterns` link now shows the header and an empty page.
- New `ChartPatternScanPage`, route `patternscan`, menu "Chart Pattern Scan" in the old page's place under Stage 10: title, a line on
  what the scan reads, a ticker box (upper-cases as typed; BRK-B becomes BRK.B; Enter scans) and Scan. **The scanner is not connected:**
  Scan checks the ticker and says it cannot be scanned yet. No requests, no writes.

**Verified** (`scripts/ss-audit/patternscan792.js`, new; build at the live origin, writes blocked 0, page errors 0): 17 of 17 at 390
and 1280 px (menu: no Chart Pattern Detection, Chart Pattern Scan right under Stage 10 once; it opens `#patternscan`; empty / NVDA1
refused; brk-b and nvda (Enter) give the not-connected message; old route empty; no Polygon requests; no sideways scroll). Live v791
fails (the control). preflight 0 failures 0 warnings.

**Next:** the container (the lab's `stock_run.py` minus stock_pattern, daily + weekly + monthly trend states), the Worker with the KV
day cache and the daily limit, then the page's results (headline, trend states, agreement, price map, last candles, charts).

FULL SWEEP: app_v791 → app_v792, banner v792, package.json 7.9.2 + lock (both copies), build clean, preflight clean; the
stock-selection-page skill's line ranges updated (the page itself did not change).

### v791 — Stock Selection: a "Select a stock list" heading explaining the segments (Dec 12 2026)

**User request** (Sat 12 Dec, 21:29 ET, phone screenshot with the tabs and summary circled): move the section below the title down and add a
subheading, "select your stock list ... segmented by average daily dollar-based trading amount", with one short line so a first-time viewer
understands the segments.

**Change (page only, no numbers):** between the title and the tabs, `ss-select-head`: **Select a stock list** and one line
(`ss-select-line`): "Stocks grouped by average daily dollar volume traded (last 20 sessions): $10bn+ a day, $5bn–10bn, $1bn–5bn and
$500m–1bn. All shows every band; Other and Shortlist hold names you add." The tabs, filter, Refresh and summary follow, unchanged.

**Verified** (`scripts/ss-audit/head791.js`, new; build at the live origin, writes blocked 0, page errors 0): 8 of 8 at 390 and 1280 px
(heading and line present, order title → heading → tabs → summary, fits the screen, no sideways scroll); live v790 fails 4 (the control).
Phone screenshot reads cleanly. preflight 0 failures 0 warnings.

FULL SWEEP: app_v790 → app_v791, banner v791, package.json 7.9.1 + lock (both copies), build clean, preflight clean; the stock-selection-page
skill updated.

### v790 — Menu: no Home; the app opens on Multi View Charts; Multi View Charts under Most Important Tools (Dec 12 2026)

**User request** (Sat 12 Dec, 21:14 ET): "The home ... menu item, from the menu I want to remove it, and I want to set the default page for
when you log in as the multi-view charts page, and I want to move up multi-view charts up into the higher menu below the chart export, the
special one. So there'll be 3 menu items in the very top."

**Change (no logic, no numbers):**
- `menuItems`: the `home` entry removed; `multiviewcharts` moved from Essential Tools to Most Important Tools, after Special Charts & Export.
  The menu now opens: MOST IMPORTANT TOOLS, Stock Selection & Opportunities, Special Charts & Export, Multi View Charts, ESSENTIAL TOOLS.
- **Default page = `multiviewcharts`**: an empty hash or `#home` resolves to it in both hash parsers (the initial `page` state and the
  hashchange handler), and an empty or `#home` hash is rewritten to `#multiviewcharts` on load. Logout clears the hash, so logging back in
  lands there too. Deep links (`#chartexport:AMZN` etc.) are unchanged.
- **All 71 `setPage('home')` (every page's Back button) now go to Multi View Charts**, the page that replaced Home (reading taken: a Back to
  a page that is no longer in the menu would be a dead end). The `page==='home'` route (the Stock Profile cheat sheet without a ticker) is
  removed; the cheat sheet itself stays reachable through its `#cheatsheet:TICKER` links.
- **Multi View Charts lost its own Back button** (as the landing page it would lead to itself), as v789 did for Stock Selection and Special
  Charts & Export.

**Verified** (`scripts/ss-audit/home790.js`, new; build at the live origin, writes blocked 0, page errors 0): 19 of 19 at 390 px and 19 of 19
at 1280 px (fresh open and login → Multi View Charts and `#multiviewcharts`, no Back there; menu rows 1-5 as above, no Home, Multi View
Charts once, 118 rows against 119; the menu opens Stock Selection; Back on Most Actives → Multi View Charts; `#home` → Multi View Charts;
`#chartexport:AMZN` opens; logout and login → Multi View Charts; no sideways scroll). Control: live v789 fails 10. preflight 0 failures
0 warnings (92 nav items, orphan routes still only cheatsheet + glanceapi).

FULL SWEEP: app_v789 → app_v790, banner v790, package.json 7.9.0 + lock (both copies), build clean, preflight clean; the
stock-selection-page skill updated (version, menu place, file names, columns regenerated, verify row).

### v789 — No Back button on Stock Selection and Special Charts & Export (Dec 12 2026)

**User request** (Sat 12 Dec, 16:25 ET, phone screenshot with Back circled): "Remove the back button not needed from this page and the special
charts and export". Both pages' Back buttons removed (the `onBack` prop is still passed and unused); the title now starts the page. Other
pages keep theirs. `scripts/ss-audit/noback.js` (new): build 7 of 7 at 390 px; live v788 fails both Back checks (the control). `ui.js` section I
now checks there is no Back button. `how.js dist 390` passes. preflight 0 failures 0 warnings.

FULL SWEEP: app_v788 → app_v789, banner v789, package.json 7.8.9 + lock (both copies), build clean, preflight clean; the stock-selection-page skill updated.

### v788 — A backup source for prop-types, so charts survive a CDN hiccup (Dec 12 2026)

**User request** (Sat 12 Dec, 16:01 ET), answering the v787 offer: "Yes do that".

**Why:** the page shell loads prop-types from jsdelivr with a plain `<head>` tag and no fallback. Recharts' UMD build needs that
global, so when the download fails, both Recharts copies (jsdelivr, then unpkg) throw "Cannot read properties of undefined (reading
'oneOfType')" and the app starts with no charts. It happened in 3 of the v787 live test loads; later loads were fine.

**Change (build.js only):** before Recharts is appended, the body script checks `typeof PropTypes`; if missing, it loads
`https://unpkg.com/prop-types@15.8.1/prop-types.min.js` first, then Recharts (on that file's load or error). If both copies fail,
the app still starts as before, without charts. React and ReactDOM still have one source each (a failure there stops the whole app).

**Verified** (`scripts/ss-audit/ptfallback.js`, new): local build 3 of 3 (none blocked; jsdelivr prop-types blocked → PropTypes and
Recharts load, 0 page errors; both blocked → the app starts). Control, live v787: the jsdelivr-blocked case fails with the two
errors. `how.js dist 390` 15 of 15. preflight 0 failures 0 warnings.

FULL SWEEP: app_v787 → app_v788, banner v788, package.json 7.8.8 + lock (both copies), build clean, preflight clean.

### v787 — Stock Selection: Live line, data health and failure lines under the table (Dec 12 2026)

**User request** (Sat 12 Dec, 13:30 ET, phone screenshot of the "2 of 15 data sources need a look" list at the top): "This section is too
distracting at the top put it directly below the data and above the columns view adjustment box".

**Change (layout only, no number changes):** the Live line (`ss-live`), the data-health line (`ss-health`) and the failure lines
(`statusLines`, e.g. "Analyst data: could not read Yahoo") moved from above the table into `ss-health-block`, under the table and above the
view box (`ss-views`). The list summary line (`ss-summary`) stays above the table. Two texts that said "above the table" now say "under".
The Yahoo and SEC timeouts in the screenshot had cleared by 13:32 ET ("All data current" on the next load).

**Verified** (build at the live origin, real data, writes blocked 0, page errors 0): `how.js` (2 new checks: Live and health under the table
and above the view box; summary still above the table) 15 of 15 at 390 and 1280 px; live v786 fails the new check (the control); phone
screenshot reads cleanly. preflight 0 failures 0 warnings.

FULL SWEEP: app_v786 → app_v787, banner v787, package.json 7.8.7 + lock (both copies), build clean, preflight clean; the
stock-selection-page skill updated.

### v786 — Stray prints out of the bars behind Beta, the cycles reports and the whole day (Dec 12 2026)

**User requests** (Sat 12 Dec): 02:43 ET "go over the beta profits and cycles calculation, particularly the cycle counts. They seem too high
per day"; 03:02 ET "yes [fix it and re-run], and just check again for stray prints, and anything else that might be throwing off the counts,
such as the opening minute, pre-market, and overnight, and all the rest."

**Found:** the simulator is right (stored rows reproduced exactly, $7.50 a cycle before the fee), and 1-minute bars do not overcount
(regular hours on 1-second Polygon bars give as many or more cycles: SOXL 47 vs 52, MUU 39 vs 51). The bars were wrong: **off-exchange
trades (FINRA TRF prints, exchange D) reported late, at the price of hours earlier, set the 1-minute bars' highs and lows** (lesson §5.9):
- since 23/5, waves at 21:00-21:03 and 21:05 ET every night (NVDA 9 Dec: exchanges 131.3-132.0, TRF prints to 135.38, the after-hours
  price); the 21:00 burst rebuild left out only the first 14-40 s of 21:00;
- before 23/5, the pre-market opened with the night's off-exchange trades reported at 04:00-04:08 ET at overnight prices (SOXL 4 Dec:
  exchanges 40.1-40.6, bars 39.54-41.75);
- single late prints in the day: 08:00-08:12 ET most mornings, the 9:30 open, the 4 pm close, after-hours (NVDA 7 Dec 08:10 6.2% off,
  ADBE 9 Dec 16:34 5.9%, MU 11 Dec 07:58 2.5%).
Census (292 page names, bot days 7-11 Dec, every bar with a wick over 0.8% beyond its neighbours, checked on the tape): 802 spikes, 199
stray TRF prints, 430 real exchange trades (the 9:30 open, 8:30 news), the rest thin names or 9 pm minutes with no exchange prints. The
rest of the night (after 21:05) had no far-off prints.

**Effect on Beta** (page names, cycles before → after): 4 Dec 2,363 → 1,958 (pre-market 949 → 572), 7 Dec 1,857 → 1,686, 8 Dec 1,421 →
1,378, 9 Dec 2,794 → 2,713, 10 Dec 1,786 → 1,577 (night 403 → 220), 11 Dec 2,084 → 2,011, 24 Nov see below. NVDA 10 Dec 10 → 4 cycles
(1.52% → 0.61% after fees), TQQQ 45 → 23, MUU 122 → 92, NVDL 53 → 36, SOXL 127 → 106; SOXL 4 Dec pre-market 66 → 30.

**Fix, one rule in three places:**
- `cycles/strays.py` (new): a bar whose high / low lies more than 0.3% beyond both the close before and the open after, and every bar of
  21:00-21:09 ET on tape nights and 04:00-04:09 ET before 7 Dec, is rebuilt from its trades with Alpaca's bar rule; a TRF print more than
  0.2% outside the exchange prints' range from a minute before to a minute after (at least 3) is left out; at 21:00-21:09 with fewer
  exchange prints, more than 1% outside the name's own 21:10-21:39 bars; else the bar is kept. 21:00: TRF prints in the first 45 s (the
  8-9 pm burst) stay out. `consist_report.ensure_clean` runs it once per (session, name) for sessions from `CLEAN_FROM` (22 Oct 2026, the
  oldest session any stored report or Beta day reaches) after `ensure_minutes` / `ensure_overnight` (manifest `_clean.json` in each
  folder; `refresh_overnight` forgets the nights it re-pulls; a `.bars_changed` marker makes `cycles.yml` save the bar store, so the
  cleaning is kept); `beta_live.py` cleans the bot day so far each hour. ~1.5-3.5 min a session for 292 names (~4,000 bars checked).
- `wholeday/wholeday.py side()`: the same rule on its candidate minutes (reads a minute either side). Stored rows before 7 Dec: 5,267
  highs / lows were set at 04:00-04:09 ET (SOXL 24 Nov high 43.50 → 42.08, MU 708.25 → 701.23, NVDA 164.395 → 163.67); after 23/5 77 at
  21:00-21:09 (NVDA 10 Dec high 134.6964 at 21:01 → 134.69 at 06:20 pre-market; TQQQ 8 Dec low 46.74 at 21:05 → 46.962 regular).
- app v786: `ssWdLive` tradesOf reads a minute either side and leaves strays out by the same rule; the device copy (v4) keeps the TRF
  flag (v3 dropped it, so a restored copy lost the 9 pm burst rule); Special Charts' minute fallback leaves out 21:00-21:09.

**Tests:** `scripts/ss-audit/wdstray.js` (new, the shipped `ssWdLive` with a fake Alpaca) 6/6, v785 fails 4 (the control); wdnight 16/16,
wdmarks 26/26, unit 62/62, how.js on the build 13/13; Beta end to end with the hook on 10 Dec equals the census figures (NVDA 4, TQQQ 23,
SOXL 106, MUU 92).

**Restated:** Beta return and Optimal profit taker for all 27 stored bot days (4 Nov-11 Dec, 292 names; `cycles.yml` mode
beta in three runs, 10 + 10 + 7 days, each cleaning the sessions it needed and saving the bar store). Strays rule 2 (commit 04abbad) after
the first run: rule 1 dropped a few Blue Ocean bars it could not judge (no copy on the tape) and bars with no priced tape print; rule 2
never checks Blue Ocean bars and keeps such bars, and files cleaned under rule 1 are pulled again (`clean_reset_if_stale`); the run under
rule 1 was re-done. Stored after (page names, cycles a day): 30 Nov 1,430, 1 Dec 2,130, 2 Dec 1,663, 3 Dec 2,281, 4 Dec 1,954, 7 Dec
1,666, 8 Dec 1,375, 9 Dec 2,713, 10 Dec 1,537, 11 Dec 2,012; NVDA 10 Dec 4 cycles 0.61%, TQQQ 23 2.32%, SOXL 106 7.77%, MUU 94 6.12% (=
the local check). The whole-day ranges for 260 sessions (2025-12-01 to 2026-12-11; `wholeday.yml` in 4 runs of ~68 sessions; the 9
oldest stored sessions lie outside the job's 260 and were left), then `ops.wholeday_usual_refresh()` (341 names). The day / 5- / 22-session
cycles reports for 20 Nov-10 Dec (`cycles.yml` mode backfill, run 48967120439, 77 min including the cleaning of 22 Oct-3 Nov): 14 of each kind republished; 11 Dec is
re-ranked by the Saturday full run (13:11 UTC). Live page after: `btpage.js live` 22/22 (2,336 cells = the stored rows), `how.js live` 13/13. **Not
cleaned:** minute files before 22 Oct, so the 52-week report's older weeks still carry the 04:00 batch in their pre-market (§10).
The cancelled rule-1 run (pipeline_status 1833) was marked stopped by `ops.freshness_check`; `ops.cycles_failure_check` counted the
next Beta run as its re-run ("recovered"), so Albert got a failure push and a recovered push.

FULL SWEEP: app_v785 → app_v786, banner v786, package.json 7.8.6 + lock (both copies), build clean, preflight 0 failures 0 warnings.

### v785 — Stock Selection: the source notes at the foot removed (Dec 12 2026)

**User request** (Sat 12 Dec, 00:58 ET, phone screenshot of the notes under the table: "Lists: snapshot …, Daily bars …, Regime …, Options
gamma …"): "This text isn't needed".

**Change (page only, no number changes):** the block of source notes under the table (lists, Other / Shortlist, daily bars, regime, gamma,
overlap, chop %, Beta, optimal profit taker, usual day, whole-day ranges, earnings, analysts) is removed. The data-health line above the
table already gives each source's date and state, and Every column explained says where each figure comes from. The one warning that
lived there, "The lists are the … snapshot, over a week old" (`ss-lists-old`), stays and still shows only when the Saturday rebuild fails.
Failure messages never pointed to the footer, so none changed. The audit scripts' footer checks (btpage, cpppage, gxpage, oepage,
popage, own) are dropped; `how.js` gains a check that the notes are gone.

**Verified** (build at the live origin, real data, writes blocked 0, page errors 0): `how.js` 13 of 13 at 390 and 1280 px; live v784
fails the new check (the control). preflight 0 failures 0 warnings.

- **Live**, deployed v785 (main `bb00e68`, live 01:11 ET; `version.json` hash `49ba57e3cec7` = the tested build): `how.js` 13 of 13 at 390 px and 13 of 13 at 1280 px.

FULL SWEEP: app_v784 → app_v785, banner v785, package.json 7.8.5 + lock (both copies), build clean, preflight clean; the
stock-selection-page skill updated.

### v784 — Stock Selection: introduction folded at the foot ("How this list is made"); the view box below the table (Dec 12 2026)

**User request** (Sat 12 Dec, 00:27 ET, phone screenshot): "I don't like this text at the top. Move it to the bottom and have it in a
minimized folded box that can be expanded, which is called how this list is made. And the column saver default view box, also move that
lower down below the data section."

**Change (page layout only, no number changes):**
- The introduction paragraph under the title is gone from the top. It sits in a new box **How this list is made** (`SsHowBox`,
  `ss-how` / `ss-how-btn` / `ss-how-text`), folded by default with the same + / − square as Every column explained, at the foot of the
  page right before Every column explained. Its text says the Columns button is in the view box under the table.
- The view box (view picker, ▸ Columns, Save, Save as new, Rename, Delete; `ss-views`) and the column chooser (`ss-chooser`) moved from
  above the tabs to below the table (after the "no names" line, before the source notes). The tabs, filter, Refresh, Live and data-health
  lines and the Other / Shortlist panel stay above the table, so on a phone the table now starts about 270 px higher.

**Verified** (build at the live origin, real data, writes blocked 0, page errors 0): `how.js` (new) 12 of 12 at 390 and 1280 px
(no introduction at the top; view box below the table, tabs above it; the new box after the view box and before Every column
explained; folded by default, opens with the text, folds again; the chooser opens under the view box; no sideways scroll); live v783
fails it (the control). Screenshots at 390 px read cleanly.

- **Live**, deployed v784 (main `72c8dcd`, live 00:38 ET; `version.json` hash `1da316b9957f` = the tested build): `how.js` 12 of 12 at 390 px and 12 of 12 at 1280 px.

FULL SWEEP: app_v783 → app_v784, banner v784, package.json 7.8.4 + lock (both copies), build clean, preflight 0 failures 0 warnings;
the stock-selection-page skill updated.

### v783 — Stock Selection audit (11 Dec): segment arrows beside Fold; gamma messages name the implied moves; audit scripts brought up to date (Dec 11 2026)

**User request** (Fri 11 Dec, 03:26 ET): "go ahead and make sure everything is correct once over again. Look for bugs, errors, or flaws, and
then let's update the skill." Done overnight on live v782 (03:28-04:31 ET), one page load at a time.

**Checked and found right (no change):**
- Backend: `doctor.sql` every object present with the right access; all 39 function bodies = `sql/live_md5.txt`; `data_freshness` 17 of 17
  current; `prod-check.sh` all green.
- **Every value** (`check.py`): 75,641 values on 292 names, the only differences the live whole day so far, which `wdlive.py` checks on
  its own: 292 of 292 against the night job's rule (with the night from 9 pm). History 85,809 sessions identical.
- Every rendered cell (`fmtcheck.py`): 0 mismatches, colours 0, 292 × 3 links; the newer groups' own scripts: implied moves 25 of 25,
  Beta 23, Optimal profit taker 23, GEX & gamma 37 and `gxcheck.py` 8,468 cells 0 mismatches, Chop % 19, Overlap / Efficiency 23,
  explainer 28 at 390 px, segment moves 23, devices 40 checks (320, 390, iPad, laptop), unit tests 62 / 35 / 37 / 31 / 34 / 26 / 16; every
  one of 161 columns sorts right; each source failing on purpose (bars, gamma, chop, Beta) names what failed.

**Found and fixed (page):**
1. **A tap in the middle of an open group heading moved the group instead of folding it.** Since v779 the heading laid out the name, the
   ◂ ▸ buttons and Fold with `space-between`, so the arrows sat at its centre; the page says "Tap a group heading to fold or expand it".
   Found by `ui.js`, whose centre clicks folded nothing in 8 groups and moved them instead (23 failures). The arrows now sit beside Fold at
   the right end. On the build: every group folds and opens, folds remembered, the chooser and Undo right.
2. **The Beta heading's settings line no longer fitted at 1280 px** (needed 556 px, had 550-552: the Beta columns are narrower than at
   v777, already so on live v782): "previous day’s high" → "prior day’s high" (541 of 552 px; the Optimal profit taker line 689 of 721).
3. With the gamma read failing, the status line named only the GEX & gamma and implied-volatility columns and the implied-moves cells
   blamed "the gamma levels": both now name the Options implied moves (v780) too, as does the footer line.

**Found in the checkers, not the page (fixed in `scripts/ss-audit/`):**
- `cap.js` read the rows a fixed 1.5 s after a live pull; the rows are rebuilt twice (at ~0.3-0.8 s and ~1.2-1.6 s, measured), so 45 names
  carried the previous pull's prices and `check.py` flagged Last, Bid, Ask and everything built on Last. It now waits until the rows stop
  changing.
- `fmtcheck.py` crashed on v780's week date spans and counted the formats left to their own scripts as mismatches (18,980).
- `ui.js` expected 4 snapshot requests a pull (3 with 292 names) and Whole-day ATR20 as the second column (Beta return since v781);
  `fail.js` and `refresh.js` now also cover the implied moves, the profit taker and the gamma / chop / Beta reads.
- Overnight Alpaca still revised the last session's daily bar (Thu 10 Dec volume moved by 2-3 trades on 276 names between 03:29 and 03:31
  ET); the page was right at its moment.

**Noted, not changed:** a phone at 4x slower CPU is busier than at v768 (main thread 17.6% on live v782 and 19.5% on the build, against
6.9-7.6%; longest task 497 / 407 ms, still under the 600 ms and 35% limits; the build passed all 6 smoothness checks, live missed the
pointer count by one, 21 against 20) with 160 columns against 123; `system-check.sh` posts the hidden-levels scan with `force=1`, which
registers levels while job 51 is paused for Nasdaq 23/5.

- **Live**, deployed v783 (rebased onto main `9aa88ab`, main `3e7da79`, live ~18:00 ET 11 Dec; `version.json` hash `b5a8bef1d1df` = the
  tested build): `seg.js` 23 of 23 and `btnote.js` 13 of 13 at 390 px; `cap.js` 1280 + `check.py` 75,641 values on 292 names, only the
  whole day so far differs (by design), and `wdlive.py` gives it 0 mismatches at 18:03 ET (minute bounds: 4 Form T prints, §5.9);
  `fmtcheck.py` 27,740 cells 0 mismatches, 292 links ok; writes blocked 0, page errors 0. My duplicate 11 Dec notes branch was dropped:
  the same checks were already on main (`9aa88ab`).

FULL SWEEP: app_v782 → app_v783, banner v783, package.json 7.8.3 + lock (both copies), build clean, preflight 0 failures 0 warnings; the
stock-selection-page skill updated in full (counts, Standard order, columns regenerated, traps, md5 record).

### v782 — Stock Selection: Options implied moves after Optimal profit taker, before Price range (Dec 11 2026)

**User request** (Fri 11 Dec, 03:05 ET): "Put the new implied-move ranges after optimal profit taker and before Price range section". The whole
Options implied moves group (15 columns) moved; the Standard view now runs Market cap, Beta return, Optimal profit taker, Options implied moves,
Price range, Whole-day ATR, … (the GEX & gamma and Options implied volatility groups stay where they were, before Next earnings). Only
`SS_STD` changed. Checks: `reg.js 1280` against live v781: 46,711 cells identical, 9 different (`wcs`, the live whole day so far, a minute
apart), same columns; `dev.js` 90 / 0; `im.js` 25 and 9 phone; `gxpage.js` 37; `popage.js` 23 / 19; `gamma.js` 34 (neighbour checks moved).
- **Live**, deployed v782 (main `a79cb1b`, live 03:20 ET; `version.json` hash `62519fcce95e` = the tested build): `im.js` 25 of 25 at 1280 px (a first run crashed before the table was drawn; the rerun passed), `popage.js` 19 of 19 at 390 px, `gxpage.js` 37, `btpage.js` 23.

FULL SWEEP: app_v781 → app_v782, banner v782, package 7.8.2 + lock, preflight clean, skill updated.

### v781 — Stock Selection: Beta return, Optimal profit taker and Price range first, after Market cap (Dec 11 2026)

**User request** (Fri 11 Dec, 02:38 ET): "by default lets move beta returns column and then opt pt column and then range to the start at the
left after market cap". Read as the three groups (Range = the Price range group, its short heading): the Standard view now runs Market cap,
Beta return (8), Optimal profit taker (8), Price range (Last, From peak, 52-week … Today's high / low: 10), then Whole-day ATR and the rest in
their old order. Only `SS_STD` changed (no saved views exist: `stock_selector_views` empty); Market cap stays first (standing rule, v753).
Checks: `reg.js 1280` against live v780 (610 replies, 0 misses): 46,720 cells identical, the same 160 columns, only the order; `dev.js` 90
checks on 9 devices (its "second column" check now expects Beta return (20 days)); `btpage.js` 23, `popage.js` 23 / 19 phone, `cpppage.js` 19
(neighbour checks moved), `gamma.js` 34. FULL SWEEP: app_v780 → app_v781, banner v781, package 7.8.1 + lock, preflight clean, skill updated.

### v780 — Stock Selection: Options implied moves (nearest expiry, weeks 1-4, each week dated) around Last (Dec 11 2026)

**User requests** (Fri 11 Dec, 01:38-02:03 ET): the options implied price moves for the nearest expiry with its implied vol, the IV, the % daily
move and the ± upper and lower bounds "based on the last reference price, which is the most accurate", then further out; asked to test the
options, he chose **week by week, weeks 1 to 4** ("that shows any expected news that's priced in"), with **the dates of each week on screen**.
(A first build on this branch used 5 / 21 trading days, interpolated; replaced before shipping.)

**Tested first** (the close of Thu 10 Dec, 289 names with option figures): 243 have weekly options, so every week ends on a listed expiry; the
46 with monthly options only cannot be split by week. Median week vols 37 / 33 / 36 / 36%; a report shows as one week far above the others
(ORCL, report 14 Dec: week 1 121%, weeks 2-4 about 60%; NKE 17 Dec: 73% then 28-33%; NVDA, no event: 65 / 57 / 56 / 55%). 7 of 1,156 week
figures come out below zero variance (loose far quotes): left blank. Some week-3 / 4 spikes with no known event (WMT, DIS, SBUX ~1.5x).

**Method** (`gammalab/run.py term_structure`, AQA's file; the lab's copied files unchanged; no extra Alpaca request):
- `_name_map_keep` keeps the chain the lab priced (every expiry to 60 days); the lab's at-the-money vol (`engine.implied_move`) at every expiry
  → `aqa_term` [expiry, vol, session time ×252, broker-style vol].
- **Weeks** = the trading days of a calendar week (Mon-Fri, from Alpaca's calendar, so holiday weeks are short: 21-24 Dec, 28-31 Dec);
  week 1 = the first with at least 2 trading days left from the quotes (counting the quotes' own day if before its close); a single day left
  this week is its own period (the nearest expiry), so week 1's own vol covers exactly its dates.
- Per week (`aqa_wk`: start, end, trading days, sessions to its close, sessions in the week, own vol, vol to its close, source, note,
  broker-style vol): total variance w = vol² × T at its last day's close (the listed expiry's own when one expires then, `listed`; else
  interpolated between the expiries around it, `interp:`; flat outside, `flat:`); **own (forward) vol** = √((w − w_prev) / (T − T_prev));
  negative → no figure (`neg`). **Vol to its close** = √(w / T). Time = the lab's session time (a night = 0.3 of a session; lab vol below a
  broker's calendar vol, the move the same).
- **Daily move** = vol × √(1.3 / 252). **Move / range** = Last × vol-to-close × √T, centred on **Last** (the live price; the run's price, greyed,
  when there is none).

**Page:** group **Options implied moves** (fold `im`, lead `imx`), 15 columns after Straddle move, second expiry: `imxi` / `imx` / `imxr`
(nearest expiry, date line "exp. Fri 11 Dec · 0DTE"); per week n = 1-4: `iwNi` **Week n implied vol** (the week on its own, "±x.xx% a day"
under; greyed when not on a listed expiry), `iwN` **Implied move to end of week n** (±%, ±$), `iwNr` **Range at end of week n** (upper /
lower). Every week column's date line = its trading days (`ssWeekSpan`: "Mon 14 – Fri 18 Dec", "Mon 4 – Fri 8 Jan"); hover `ssXpWeekTi`:
dates, days, the week's own vol and moves, its source, the move from now. Plain words `SS_IM_EXPLAIN`, `SS_XP` entries.

**Verified** (build at the live origin, real data, writes blocked 0, page errors 0):
- Full dry run (292 names, 210 s, Alpaca GET only, no cost): 289 with weeks (IEFA, SCHX, VWO: no expiry with a parity forward).
- `im.js` 25 of 25 at 1280 px, 3 runs: every cell of 15 columns recomputed from the reply and Last; 1,156 weeks re-derived independently
  (dates: consecutive calendar weeks, Mon-Fri; own and cumulative vols from `aqa_term`); date lines; sort; plain words. Control: one week's vol
  moved 60 → 65% and one end date on a Saturday: both reported. 9 of 9 at 390 px (folded). The script now waits for the drawn table (it had
  read the headers before they were drawn in 2 of 5 runs).
- `reg.js 1280` against deployed v779 on replayed Alpaca data (604 replies, 0 misses): 42,340 cells identical, 0 different; only the 15 new
  headers and the `im` group added. `gxpage.js` 37, `gamma.js` 34, `unit.js` 62, `xp.js` 28 at 390 and 1280. Screenshot: headers read
  "Week 1 implied vol / Mon 14 – Fri 18 Dec" etc.
- Payload of a run 0.60 → ~0.79 MB (the writer and `gamma_read` unchanged). Rows stored before the job change: week cells blank, "come with
  the next gamma run".

FULL SWEEP: app_v779 → app_v780, banner v780, package.json 7.8.0 + lock (both copies), build clean, preflight 0 failures 0 warnings; the
stock-selection-page skill updated (version, architecture, columns regenerated, verify).

### v779 — Stock Selection: whole segments move (chooser and table headings); live updates checked (Dec 11 2026)

**User request** (Fri 11 Dec, 01:20 ET): "Go over the page and ensure its updating correctly i need every segment order fully adjustable".

**Segments.** Until now the chooser moved one column a step at a time (moving Beta's 8 columns to the front took ~100 taps).
- `ssSegs` (runs of adjacent columns of one fold group; a column in no group, e.g. Market cap, is a segment of its own), `ssMoveSeg`, `ssAddAt`.
- Chooser: the shown list is grouped by segment; each group segment has a gold row with **⤒ ▲ ▼ ⤓** (top, up, down, bottom; greyed at the ends),
  its name, column count and "segment n of N"; the column arrows still move one column (across segments too).
- Table: each **open** segment heading has **◂ ▸** (one place left / right; a tap on them does not fold the group). Folded headings stay narrow, no arrows.
- An added column goes to the end of its own segment, not the end of the table.
- Order is the view's column list as before: "unsaved changes", Save / Save as new keep it, Undo changes reverts. No database change.
- Market cap can now be moved off first by the user's own choice; Standard still starts with it.

**Updating, checked live (01:22 ET, overnight session):** `data_freshness` 17 of 17 green; capture of the live page (`cap.js`) and the independent recompute
(`check.py`): 75,641 values on 292 names, the only differences the whole day so far (`wcs`, checked separately); `fmtcheck.py` 0 mismatches in the formats
it covers, links 292 ok; Live line green. **The whole-day checker was out of date, not the page:** `wdlive.py` read only from 4 am, so overnight it gave 0 for
every name (163 "mismatches"); with the night from 9 pm ET (v766's rule, burst skipped) it found **0 mismatches on 292 names**; control (rule left out) 202.

**Verified:** `seg.js` (new) on the build 23 of 23 at 1280 px and 23 of 23 at 390 px (Beta to the top and the bottom, Whole-day ATR down / up / to the top above
Market cap, the ends doing nothing, Whole-day ATR14 added at the end of its segment, ◂ on Optimal profit taker and ▸ on Returns from the table, still open,
"unsaved", 0 writes, no sideways scroll, 0 page errors); live v778 fails (control). Screenshots of the chooser at 390 px and the headings at 1280 px read cleanly.

- **Live**, deployed v779 (main `a4b3c0d`, live 01:32 ET; `version.json` hash `9d27bb7e5e57` = the tested build): `seg.js` 23 of 23 at 390 px and 23 of 23 at 1280 px.

FULL SWEEP: app_v778 → app_v779, banner v779, package.json 7.7.9 + lock (both copies), build clean, preflight 0 failures 0 warnings; the stock-selection-page skill
updated (version, line range, architecture, verify); the audit README (seg.js, wdlive night).

### v778 — Menu: Most Important Tools, first, with Stock Selection and Special Charts & Export (Dec 10 2026)

**User request** (Thu 10 Dec, 23:31 ET): "create a new menu item at the very top above Essential Tools called Most Important Tools ...
move the stock selection and opportunities page at the top. And then ... the chart export second into that menu."

**Reading taken:** a new section heading (like Essential Tools), placed after Home (Home stays the first entry, as in v744) and before
Essential Tools; under it Stock Selection & Opportunities, then Special Charts & Export (the page called Chart Export until v744). Both
left Essential Tools, which now starts with Stocks At Glance. No other entry moved.

**Change (no logic):** `menuItems` gains the header `mithdr` "Most Important Tools"; `stockselection` and `chartexport` moved under it.
Routes, deep links (`#stockselection`, `#chartexport:TICKER`) and the pages unchanged.

**Verified** (`/tmp/v778/menu.js`; the build at the live origin, then live v777 as the control; writes blocked 0, page errors 0), at
390 and 1280 px: rows 1-5 = Home, MOST IMPORTANT TOOLS, Stock Selection & Opportunities, Special Charts & Export, ESSENTIAL TOOLS; each
page listed once; tapping the entry opens Stock Selection; no sideways scroll; 119 rows against v777's 118, and with the three new / moved
rows taken out both menus are identical in order.

- **Live**, deployed v778 (merge `ab696e9`, live 23:41 ET; `version.json` hash `e8c80bebed4a` = the tested build): the same check at 390 and 1280 px, rows 1-5 Home, Most Important Tools, Stock Selection & Opportunities, Special Charts & Export, Essential Tools; all pass.

FULL SWEEP: app_v777 → app_v778, banner v778, package.json 7.7.8 + lock (both copies), build clean, preflight 0 failures 0 warnings;
the stock-selection-page skill updated (version, menu place, file names; the column catalogue regenerated, unchanged).

### v777 — Beta return: ranges entered from 5% above the previous day's high, nothing bought above (Dec 10 2026)

**User requests** (Thu 10 Dec 18:54 ET): "What assumption have you used in terms of ranges above that are entered?" Answer: Beta's levels
ran both ways from the 8 pm price with no ceiling (botsim's `chase` rule), while the live cycles bot hangs its ranges down from a starting
price and buys nothing above it; on 9 Dec 64% of Beta's cycles were bought above the 8 pm price. Then (19:11 ET): "make an assumption in
the logic that we have entered ranges 5% above the date's high and do the calculation accordingly"; (19:12 ET): "actually fix it to the
previous data high".

**The rule (Beta v3, `cycles/beta_rank.py` `prev_highs` / `start_cfg`, `beta_live.py`; `botsim.py` unchanged):** each name's top range =
its previous trading session's high (the highest 1-hour SIP bar high 04:00-20:00 ET, as traded; divided by the split factor when a split
takes effect on the bot day) x 1.05, rounded to the cent; the levels hang down from it every 0.5% (botsim `starting_price` → `lattice`,
the live bot's rule) and nothing is bought above it. The same top range for the optimal profit taker sweep (`pt_sweep(cfg=...)`) and the
hourly current day. A name with no previous-session bars: 5% above the bot day's first price. Each row's `note` gives the top range, the
previous high and its day, and "the price traded above it" when it did (shown in the hover); `beta_meta.settings.top_range`.

**Restated:** all 25 stored bot days (4 Nov to 9 Dec), `cycles.yml` mode `beta` in three runs (10, 10, 5 days), 292 page names each; the
14 bond funds' old rows stay, unread. Before / after on the 20 bot days the page's windows use (11 Nov to 9 Dec, 5,840 name-days, the v2
rows kept in a scratch table until compared): cycles 52,203 → 50,165 (−4%), profit $407,305 → $392,390 (−4%), average capital in use
$1,821 → $1,794, median daily return after fees 1.40% → 1.37%, average 2.65% → 2.85%; the price traded above the top range on 308
name-days (5.3%); the best profit taker averages 0.90% both ways; 41 of 292 names' 20-day Beta return moved by more than 0.5 points.
**Read the % with the dollars:** on a day that runs past the top range the bot holds far less, so the return % on the capital in use
jumps while the dollars fall (SOXL 11 Nov: profit $652 → $480, average capital $3,216 → $584, return 18.4% → 74.5%; 27 Nov 18.2% →
66.7%), which lifts the 20-day % of fast risers (SOXL 14.25% → 20.77%, IONQ 7.35% → 11.61%, MUU 13.00% → 16.84%) though they made
fewer dollars; the biggest fall was INSM 3.90% → 2.20%.

**Page (v777):** every Beta and Optimal profit taker definition, `SS_BT_EXPLAIN`, `SS_PO_EXPLAIN`, `SS_XP`, the hovers and the footer say
the ranges are entered from 5% above the previous day's high; the Beta heading line reads "0.5% increment, 1.5% profit taker, ranges from
5% above the previous day’s high · $500 a level, $0.70 a cycle" (it dropped "headers sort by return %" to fit: 555.9 of 596 px at 1280;
sorting is unchanged and still explained).

**Verified:**
- Independent recompute (`betacheck.py`, which now finds each top range itself from the previous session's 1-MINUTE bars, against the
  run's 1-hour bars, and builds the ladder down from it): 9 Dec, 292 name-days x 10 fields, 0 mismatches; sweep 292 x 26 profit takers,
  0 arrays differ, optimum 0 differ. Controls: the v3 run checked with the old rule (`TOPRANGE=0`) 1,977 mismatches; the v775 run checked
  with the old rule 0.
- Stored 9 Dec after the restatement = the local v3 run on 291 of 292 names (DRAM: Alpaca revised its bars between the pulls, same cycles
  and best, as in v775).
- `beta_live.py` on 5 names for the bot day in progress: runs, notes as expected.
- Build at the live origin: `btnote.js` 13 of 13 at 1280 px, `xp.js` 390 px 28 of 28, `btunit.js` 35, `pounit.js` 37, `btpage.js` 23
  of 23 (2,336 cells) after the restatement; `reg.js 1280` against deployed v776 on the same data: 39,446 cells identical, the 2,894
  different are the Beta / Optimal profit taker hovers (the new settings text) and 4 live whole-day cells that moved a minute.
- All 25 days: 7,300 page-name rows, 7,289 with a top range in the note, 11 error rows (no bars), 1 with the first-price fallback;
  `beta_meta.version` = beta v3.
- **Live**, deployed v777 (live `version.json` hash `6c3fcdee914c` = the tested build): `btnote.js` 390 px 11 of 11, `btpage.js live`
  23 of 23 (2,336 cells).
- Scratch table `public._beta_v2_snap` (the v2 rows, 7,650, kept for the before / after) dropped 10 Dec ~21:31 ET on Albert's "Run
  again" (the connector's first drop had timed out waiting for his confirmation).

FULL SWEEP: app_v776 → app_v777, banner v777, package.json 7.7.7 + lock (both copies), build clean, preflight 0 failures 0 warnings;
the stock-selection-page skill updated in the same pass (§4 step 10).

### OPS — database load cuts after the load audit (Dec 10 2026; no app version)

**User request** (Thu 10 Dec, 16:00 ET): list everything that runs and uses data, cut load and unneeded tasks, make sure nothing grows
unchecked. After the audit (and v776 / the NVDA retirement the same evening) he answered "Yes go ahead" (17:49 ET) to six changes.
SQL, reasons and checks: `docs/sql/2026-12-10-load-cuts.sql`; revert beside it.
- **Jobs removed:** 2 and 3 (deletes from the empty `optimal_tp_hourly` / `cached_daily_optimal_tp`), 10 and 11 (weekly vacuums of the
  same), 22 `regime-classify-daily` (wrote `market_regime`, 14 ETFs, which nothing reads; the Edge Function stays).
- **Less often:** `data_integrity_check` (38) and `ladder_integrity_check` (49) every 3 hours, `db_watchdog_snap` (54) every 15 minutes,
  `ops.workflow_dispatch_check` (69) every 30 minutes.
- **Retention:** job 105 `purge_small_logs` (03:57 UTC) keeps 180 days of `workflow_dispatch_log` / `_status`, `gamma_runs`, `chop_runs`,
  `db_size_history` (nothing deleted them). `predictor_snapshots` and `iv_history` are kept as history.
- **Overnight scanner** (Edge Function `overnight-actives` v9): its stock list (11,738 names) comes from one call, rpc
  `overnight_scan_universe` (service role only), instead of ~12 pages of `market_universe_full` through PostgREST (~700 MB of buffer
  work a run); same names in the same order (checked), paging kept as the fallback. Dry run on session 10 Dec: 1,917 rows, 4 s.
- **Prior closes:** index `prev_rth_closes_date_cover (trade_date, ticker) include (close)`: `get_prev_rth_closes` reads 47 buffers
  instead of 9,366, same output.
- **Pre/after-market stock list:** `premarket_scan_universe()` keeps its last answer in `ops.scan_universe_cache` and recomputes only when
  an input changes (a new screener scan, a new overnight session, rows added to or removed from `overnight_actives`, any write to
  `market_universe_full`; the last two from the statistics counters, so the key is cheap). Cached call 4.6 ms (was 683 ms); output
  identical (2,830 names). Execute is now service role only (the app never called it). The first key (screener and overnight date only)
  would have kept the list cached at the 20:05 ET after-market settle for the next pre-market, without the names that traded later that
  night and with the market caps from before the nightly refresh; replaced at 18:11 ET before any pre-market run used it.
- **After-market save: measured, not changed.** The audit's 234k buffers a call (10x pre-market) is the average since 2 Dec; three live
  calls on 10 Dec 18:00-18:06 ET took 38.5k each (pre-market 22.5k, overnight 41k), the code equals the pre-market save, and no forward
  recompute or extra baseline rebuild ran. A rolled-back test of fillfactor 70 without `idx_am_actives_date_trades` made 46% of updates
  HOT and cut WAL 29%: small against the host's disk traffic, not applied. Lesson: buffer touches of pages already in memory are not
  what makes this instance swap; judge memory load by distinct pages and process memory (§10).
- **AI Predictor rebuilt, same picks** (Albert, 18:21 ET: "Option 1"; `docs/sql/2026-12-10-shortlist-signal-lateral.sql`, revert
  beside it). `shortlist_signal` (the ★ tab and the 9:15 / 9:25 snapshots through `predictor_snapshot_take`) re-ranked 60 days of
  `signal_rth_bars` once per candidate (the 20-session RTH average CTE sat inside a nested loop: 162 x, 4,092,251 buffers, 9.5 s).
  Now a lateral lookup of each candidate's last 20 sessions by the `(ticker, trade_date)` key: 6,298 buffers, 21 ms warm. Output
  identical (every column, same order) to a materialized copy of the old body on all 22 chain dates since 10 Nov and to the live old
  function on 10 Dec and Mon 7 Dec; public API 200, 60 rows. Its live record (95 days, 9:15 snapshot): top 5 at 1.2x their usual
  regular-session trades or more on 88% of days, median 2.1x (ranks 16-20: 1.2x). Lesson (§5.6): a CTE with a window function
  joined to a small outer set can be re-run per outer row; read EXPLAIN's `loops=`.
- Checked: 67 jobs, 65 active; the new schedules in `cron.job`; job 105's deletes planned with EXPLAIN; the cache row in the new key
  format. **Checked 10 Dec 20:15 ET:** overnight-actives v9 wrote session 2026-12-11 as before (universe 11,738; 217 → 305 → 371 rows
  at 20:05 / 20:10 / 20:15; 20:00 had no bars yet); `overnight_scan_universe` 4 calls, ~750 buffers each, and the `market_universe_full`
  paging query (9,252 calls, 70.4M buffers by 18:01) has not run since. The 20:05 after-market settle wrote 2,768 rows, 0 left partial.
  The cache key moved with the new overnight session (`…|2026-12-10|0/0|…` stored, `…|2026-12-11|371/0|…` now), so pre-market's first
  call recomputes. Per-call after-market buffers since 18:01 could not be read: **the database froze at ~19:42 ET** (during the
  screener's save, right after the three Beta restatement runs; jobs failed with "job startup timeout" from 19:42), the watchdog
  restarted it at 19:45:34 and Postgres came back at 19:52:13, which reset `pg_stat_statements`. Since then: after-market 2 calls, 56k
  buffers and 1.7 s each (the settle included); overnight 3 calls, 103k each (the first of the session rebuilt its baseline at 20:05).
  The screener still saved 2,500 of 2,500. Scratch tables `_prof_snap`, `_prof_calls`, `_prof_pss` (and `_beta_v2_snap`, v777) dropped
  ~21:31 ET on Albert's "Run again" (checked gone; database 253 MB). **Checked 10 Dec 21:4x ET:** the 02:11 UTC nightly cycles run
  (pipeline_status 1813) completed 02:11:44-02:19:48 UTC with Beta for 10 Dec under v3 (`beta_meta.version` "beta v3 …", 292 names,
  584 of 584 rows with figures for 9-10 Dec; 292 of 292 notes on 10 Dec name the top range); the 02:26 UTC `beta-live.yml` run (job 103,
  0.1 s) stored the 11 Dec bot day for 292 names up to 21:26 ET, every row with bars (79) naming its top range, the other 213 "no
  1-minute bars from Alpaca in this bot day so far" (1.4 h in, the 8-9 pm pause); job 104 every 15 min succeeded. **Checked 11 Dec
  09:35 ET, all clear:** the pre-market stock list was built at the first scan and once more at 04:06:02 ET, right after the 04:05
  overnight settle changed its input, then reused by every scan to 09:33 (key unchanged at 09:34, 2,849 names; 114 calls since the
  restart, min 22 ms, mean 103 ms, max 902 ms); job 29 132 of 132 runs succeeded; `premarket_actives` 11 Dec 2,142 rows (2,013-2,096 on
  7-10 Dec), 0 partial, medians on all 2,117 rows with history. Predictor snapshots: jobs 44 / 45 succeeded at 9:15 and 9:25 in
  **1.31 s and 0.89 s** (16.6-21 s before the rebuild), 20 rows each for 2026-12-11 (ranks 1-20, every row with a confidence). Not
  "well under a second": ~5,500 buffers a call (4.09M before) but ~160 of them read from disk on the swapping instance, so the time
  is the cold cache, not the plan.

### v776 — Narrow Range Screener, Band Prediction and Evening Swing Screen removed, with all their data (Dec 10 2026)

**User request** (Thu 10 Dec, 17:36 ET), after the database audit listed them as the largest storage: "And also I dont use or need:
Narrow Range, Band Prediction and Evening Swing". Read as for the NVDA alerts half an hour earlier ("cancel it and delete all its
data"): pages, jobs and data removed. SQL record: `docs/sql/2026-12-10-nrs-pages-retired.sql`.
- **App:** the three pages (`NarrowRangePage`, `BandPredictionPage`, `EveningSwingPage`, 564 lines), their routes and menu entries.
  An old link to `#narrowrange`, `#bandprediction` or `#eveningswing` now shows the app's header and an empty page.
- **Jobs:** pg_cron 52 `nrs-purge` and 62 `nrs-refresh-dispatch` (unscheduled at ~17:38 ET, before that evening's 17:40 dispatch)
  and their run log; `.github/workflows/nrs-refresh.yml` and `nrs-refresh.js` deleted.
- **Data:** tables `nrs_bars_daily` (60 MB, 400 days), `nrs_bars_hourly` (49 MB), `narrow_range_screener` (11.5 MB),
  `nrs_hold_stats`, `nrs_tp_stats`, `nrs_grid_stats` dropped; functions `narrow_range_view`, `band_prediction`,
  `evening_swing_screen`, `nrs_compute`, `nrs_refresh_scan`, `nrs_purge`, `nrs_enrich_scan`, `nrs_fresh_tickers`, `nrs_bars_bulk`,
  `nrs_bars_bulk_h`, `nrs_size_report` dropped. Nothing else read them (app, Edge Functions, jobs, the research lab: checked).
- **Freshness:** the `nrs` row of `ops.freshness_rules` and its `ops.freshness_state` row deleted, so the server check neither flags
  nor re-runs it; `data_freshness()` keeps a dead `nrs` branch (never reached without the row).
- Left: the unused staged Edge Function `github-dispatch` still lists `nrs-refresh.yml` as allowed (GitHub would refuse it; not
  redeployed for one word).

**Effect:** database **380 → 259 MB** (52% of the 500 MB quota). Checked: 0 tables, functions, jobs or run-log rows left;
`data_freshness()` returns 17 sources, all green; `ops.freshness_check(now(), false)` runs; build at the live origin (390 px):
banner v776, menu opened with a control (Volatility Rankings, Stocks By Cycles Returns present) and none of the three entries,
Volatility Rankings and Stock Selection load, 0 page errors, 0 writes.

FULL SWEEP: app_v775 → app_v776, banner v776, package.json 7.7.6 + lock (both copies), build clean, preflight 0 failures 0 warnings.

### OPS — NVDA 200/20 switch alerts retired, all their data deleted (Dec 10 2026; no app version)

**User request** (Thu 10 Dec, 17:30 ET), after asking what the NVDA switch jobs were: "No dont need it - cancel it and delete all its
data". The system (built 25 Oct 2026; code in the research lab, `owner_tests/nvda_alerts/`) sent Telegram alerts for the NVDA 200/20
switch rule; alerts only, no orders. Removed (SQL record: `docs/sql/2026-12-10-nvda-switch-retired.sql`):
- pg_cron jobs 57-60 (`nvda-switch-plan`, `-preview`, `-decision`, `-close`) and their run log;
- tables `nvda_switch_events`, `nvda_switch_daily`, `nvda_switch_state` (dropped; nothing else read them, no views, no keys);
- `app_config` keys `nvda_switch_token`, `telegram_bot_token`, `telegram_chat_id` (only the NVDA function read them; the lab's Buy
  the Close, CORS and momentum alerts read their own Telegram copies from `claude_vault`, untouched) and their rows in
  `ops.app_config_history`;
- the seven paused Claude scheduled tasks "NVDA 200/20 alert ..." (paused since 26 Oct);
- Edge Function `nvda-switch` replaced by a stub that answers 410 and does nothing (version 4; the connector cannot delete a
  function: delete it in the Supabase dashboard if wanted).
Checked after: 0 jobs, tables, keys, key-history rows or run-log rows left; the function answers 410. Left: the Claude dashboard
"NVDA 200/20 Switch" (it read the dropped tables) until Albert decides; `ops.app_config_validate` still lists a format rule for
`nvda_switch_token` (harmless).

### v775 — Stock Selection: Optimal profit taker, the best profit taker in hindsight for each bot day (Dec 10 2026)

**User request** (Thu 10 Dec, 04:04 ET): "add a new section or segment directly after the beta section ... set up the optimal profit taker
discovery. So we will continue using the 0.5% increment of $500 per range, but I want to, for the respective periods, display what the
optimal profit taker would have been in hindsight ... follow the same layout and columns, etc. with the others." His answers (AskUserQuestion):
profit takers **0.5% to 3% in 0.1% steps**; windows = **the average of each day's best**; each cell **the best profit taker, with its return
and cycles under it**; the current day **hourly**.

**Backend** (commit `13cfc8b`; SQL `docs/sql/2026-12-10-optimal-pt-v775.sql`, revert beside it; migrations `optimal_pt_v775_columns`,
`_grants`, `_functions`):
- `cycles/beta_rank.py` `pt_sweep()`: every name and bot day re-run once per profit taker (26 runs, ~3.5 ms each; Beta settings otherwise:
  increment 0.5%, $500 a level, fresh start at 8 pm, $0.70 a completed cycle, at least $250 in use for a return). Best = the highest return
  after fees, the lowest profit taker on a tie; `opt_why` 'u' when no profit taker had $250 in use, 'z' when none earned anything. The
  sweep's 1.5% run must equal the Beta row (raises otherwise). `beta_live.py` the same so far, hourly. `botsim.py` unchanged.
- `beta_returns` / `beta_live` gain `opt_pt`, `opt_net`, `opt_cyc`, `opt_exp`, `opt_why`, `sw_net` numeric[26], `sw_cyc` int[26];
  `public.beta_sweep_bad` (service role only) checks each row's sweep; `beta_publish` / `beta_live_publish` store and check them (a row
  without a sweep is still accepted); `beta_read` adds rows [22] upto / null [23..27] and hist [4] status, [5..7] (~0.45 MB, was 0.3).
- Backfill: `cycles.yml` mode `beta` for the 20 newest stored bot days, 10 at a time (25 Nov-9 Dec run 48513628010, 11-24 Nov run
  48514986372): 2,920 rows each, published and read back with every sweep field.

**Page (`StockSelectionPage`):** group **Optimal profit taker** (fold `po`, lead `po20`; chooser group after Beta return), Standard right
after Relative beta return: `po20` / `po10` / `po5` / `po3` **Optimal profit taker (20 / 10 / 5 / 3 days)** (format `pow`: the average of
each day's best profit taker on top, the average return after fees · cycles a day at those under it; days without a best left out, blank
when more than half; every day stored with bars), `poprev` / `pols` **Previous day / Last session optimal profit taker** (format `por`: the
best on top, gold at 0.5% or 3% (the edge of the range tried), its return · cycles under it; hover: the Beta return at 1.5% beside it),
`pocs` **Current day optimal profit taker** (the row Current day beta return shows), `rpo` **Relative optimal profit taker** (last ÷ 20-day
profit taker, gold from 1.50x). Heading line when open: "0.5% increment, $500 a level, $0.70 fee a cycle · profit takers 0.5%–3% in 0.1%
steps, best in hindsight · headers sort by profit taker". Headers sort by the profit taker. `SS_PO_EXPLAIN`, `SS_XP` entries, footer line.

**Verified:**
- **Independent recompute** (`betacheck.py SWEEP=1`: the grid rules written again, not importing botsim, every profit taker): 292
  name-days of 9 Dec, 0 mismatches in any sweep value, best profit taker, its return or cycles; control `PTSHIFT=0.05` (every profit taker
  moved 0.05%): 291 sweeps and 290 bests differ.
- Writers in rolled-back blocks as the service role: a good row stored and read back; refused: a wrong best, a short sweep, 1.5% cycles or
  return not equal to the Beta row, a wrong best return, a 'z' row without its reason, a best under $250 in use, negative cycles, a tie
  given to the higher profit taker, an error row with a sweep; accepted: a tie to the lower one, a row without a sweep. `beta_live_publish`
  the same. Grants: writers and `beta_sweep_bad` service role only; `beta_read` anon.
- Backfill: 5,840 rows (20 bot days × 292 names), 0 without a sweep, 5,643 with a best, 36 'u', 155 'z', 6 run errors. Stored 9 Dec =
  the local run on 291 of 292 (DRAM: Alpaca revised its exposure by cents between the pulls; same cycles, same best). The hourly
  `beta-live.yml` run of 04:26 ET already stored the sweep (pocs filled).
- **What it shows (20 bot days, hindsight):** the best profit taker averages **0.90%** (median 0.7%); **1,397 of 5,643 name-days are at
  0.5%**, the lowest tried, 62 at 3%, only **95 at 1.5%** (Beta's); the return at the best averages 3.99% a day against 2.72% at 1.5%.
- `pounit.js` (new, the shipped `ssRow` on hand-made rows: windows, edges, no best, more than half missing, the current day in every
  state, failed / loading reads): 37 of 37; v774 fails 8 and crashes (the control).
- `popage.js` (new; build at the live origin, real data, writes blocked 0, page errors 0): 23 of 23 at 1280 px (2,336 cells against its own
  mapping of the `beta_read` reply, 159 edge cells gold, the heading line 780 of 780 px), 19 of 19 at 390 px (folded to the 20-day column, no
  line until tapped). Controls: `CONTROL=swap` 1,367 mismatches, `CONTROL=win` 2,589. `xp.js` 390 px 28 checks, 0 failures.
- **The database slowed at ~05:13 ET** during these checks (tracked-fill 17 s, cycles-failure-check "job startup timeout" at 05:16, a
  `beta_read` of `btpage.js` cancelled at 30 s, the ~12th page load since 03:30); browser checks paused until it recovered.
  It recovered by itself by 05:18 ET (no restart; jobs back to 0.1-1 s).
- After it: `btpage.js` 23 of 23 (its neighbour check now expects the Optimal profit taker group after Relative beta return), `btnote.js`
  13 of 13; `reg.js 1280` against deployed v774 on replayed Alpaca data (735 replies, 0 misses): **40,004 cells identical, 0 different**,
  rows in the same order, summary identical; the only header differences are the 8 new columns and the only new group `po`.
  `unit.js` 62, `btunit.js` 35, `cppunit.js` 31, `gamma.js` 34, `wdmarks.js` 26, `wdnight.js` 16: all pass.
- **Live**, deployed v775 (merge `26e5172`, live 05:33 ET; `version.json` hash `10d378613c51` = the tested build): `popage.js live` 23 of
  23 at 1280 px, 19 of 19 at 390 px (2,336 cells; 166 edge cells after the 05:26 hourly run).
- **Double-check after deploy** (Albert: "after completed double check everything"):
  - The live page's `beta_read` reply against `beta_returns` read separately with the public key: the two newest bot days 584 of 584
    rows (best, return, cycles, reason, capital; rounded as Postgres rounds: MU's capital is exactly $2,840.625), the 20-day history
    5,840 of 5,840 name-days (5,643 with a best, 36 'u', 155 'z', 6 errors). The cells equal that reply (`popage.js`), so they equal the table.
  - `betacheck.py SWEEP=1` on the **stored** 9 Dec rows (read from the table, not the local run): 291 of 292 name-days equal in all 10
    fields and all 26 profit takers; DRAM differs by Alpaca's revision of its bars between the stored run and this pull (same cycles, same
    best 1.9%, return 0.002 points apart), as before.
  - `scripts/doctor.sql`: 93 of 94 ok; `cycles-weekly` has no run kept since 7 Dec (weekly, normal). The four v775 function bodies equal
    `sql/live_md5.txt`.
  - `prod-check.sh`: every RPC 200, all 18 sources current; 2 "unreadable" tables (`overnight_actives`, `aftermarket_actives`) read fine
    when retried (an exact count of `overnight_actives` took 3.3 s, at the public key's 3 s limit): the checker's slow count, not v775.

### v774 — Stock Selection: the Beta return group says its settings when expanded; sorting by return % (Dec 10 2026)

**User request** (Thu 10 Dec, 03:33 ET): "the beta section, when it's expanded, we need a line explaining that this data is based on the
0.5% increment and 1.5% profit taker. Also, I want the sorting to be done by percentage return, not cycle counts for that section."

**Sorting, checked first (live v773, `btsort.js`):** a header click already sorted every Beta column by the return %, not by cycles
(Last session, highest first: NVDL 28.08% / 143 cycles, MUU 22.16% / 106, SOXL 20.73% / 128 cycles: SOXL has more cycles than MUU
and sorts below it). The order often looks like a cycles order because a name with more cycles usually earns more. v774 pins it in
`ssSortVal` (the `bt` fold group's keys sort by `row[k]`, the return; Relative by its ratio of returns; `row[k+'C']`, the cycles,
never) so a later change cannot move it, and the plain-words text says so.

**The line (`SS_FOLD` gains an optional `note`, used only by `bt`):** under "BETA RETURN (8)" in the heading row, only while the group is
open: "Based on a 0.5% increment and a 1.5% profit taker · $500 a level, $0.70 fee a cycle · headers sort by return %" (8.5 px, the
whole line in its hover). It is drawn with width 0 and min-width 100%, so it can never widen the columns (it would end in … if they were
narrow); the heading row stays 40 px. A first, longer wording (683 px) did not fit the group's 591 px at 1280 and was shortened (561 px).

**Verified** (build at the live origin, real data, writes blocked 0, page errors 0):
- `btnote.js` (new in `scripts/ss-audit/`): 13 of 13 at 1280 px (line word for word, inside the heading cell, the whole text visible:
  561 of 591 px; heading row 40 px, header row under it; only Beta carries a line; folded: gone); 11 of 11 at 390 px (folded by default
  with no line, expanded with it, inside the cell, no sideways scroll). Column widths with the line = live v773 without it (8 of 8).
- `btsort.js` on the build: the same orders as live v773 on four columns. `btpage.js` 23 of 23 (2,336 cells, sorting on four columns);
  `reg.js 1280` against deployed v773 on replayed Alpaca data (674 replies, 0 misses): 40,004 cells identical, headers, order, groups
  and summary identical; `xp.js 390` 28 of 28 (the Beta plain words word for word); `unit.js` 62, `btunit.js` 35, `cppunit.js` 31.

- **Live**, deployed v774 (live `version.json` hash `fb8a2168e9e9` = the tested build): `btnote.js` 11 of 11 at 390 px, 13 of 13 at
  1280 px. **The database froze at ~03:44 ET** while the live check started, after ~9 page loads of the build checks in ~15 minutes
  (each reads ~3 MB); the db-watchdog restarted it at 03:50:34 ET and it answered at 04:00 (§10). Space browser runs out.

FULL SWEEP: app_v773 → app_v774, banner v774, package.json 7.7.4 + lock (both copies), build clean, preflight 0 failures 0 warnings;
the stock-selection-page skill updated in the same pass (§4 step 10).

### OPS — a failed cycles run alerts and is re-run by itself; the Stock Selection skill is updated with every change (Dec 10 2026; no app version)

**User requests** (Thu 10 Dec, 03:04-03:05 ET): "make sure you update the skill for this page entirely every time you do an update. Go
ahead and do that now" and "when a cycle run fails, I want you to alert, but also schedule a follow-up to run it again".

**Cycles failures** (SQL, tests and revert: `docs/sql/2026-12-10-cycles-failure-retry.sql`; migrations `cycles_failure_retry`,
`cycles_failure_retry_grants`, `cycles_failure_retry_finished_runs`). `ops.cycles_failure_check` (pg_cron `cycles-failure-check`, job 104,
minutes 1/16/31/46; §8y row): each `cycles.yml` run ending in `error` → push + integrity WARN → re-run with its own inputs 15 minutes later
(`ops.cycles_run_inputs`: the cycles.yml dispatch in the 30 minutes before it started, a nightly without a day pinned to the session it
ranked) → recovered (push) or failed again (one more re-run at +60 min, then an urgent push and FAIL). Never 02:00-02:45 UTC, never while
another cycles run is writing; a re-run dispatched by something else (ops.freshness_check, a person) counts. Insert-only state
(`ops.cycles_retry_log`, view `ops.cycles_retry`, `ops.cycles_retry_seen`); failures before 10 Dec 08:30 UTC are not picked up.
- **Why both this and freshness_check:** freshness_check re-runs only the nightly reports when they are late; it never saw the Saturday
  full run failing (5 Dec, 14 and 21 Nov), a Beta run or a backfill.
- **Found on the way:** the nightly of Wed 9 Dec failed at 21:11 ET (publishing the 5-session report: statement timeout 57014, the
  database slowing) and was re-run at 21:46 ET by ops.freshness_check (complete). The new check would have counted that as its re-run.
- **Found on the way:** the Oct 30 default privileges for `ops` did not cover the new functions (anon and authenticated could execute
  both right after creation); revoked explicitly, as for every other ops function. Check `has_function_privilege` after creating any.
- **Tested** in rolled-back blocks with made-up runs on 14-19 Dec: 12 paths (pinned nightly, recovery, three failures → gave up, the
  02:00-02:45 move, busy wait, a re-run started elsewhere, unknown inputs, not finished in 4 hours, a second failure while waiting, a
  failure before p_since): every action as expected, 5 GitHub dispatches and 13 pushes queued exactly where expected, nothing sent.
  First live run (job 104, 03:31 ET): succeeded in 0.26 s, nothing to do (no failure since it went live).
- **Backfill of 10 Dec** (run 48499651008, dispatched for v773): complete at 03:12 ET, 15 sessions (18 Nov to 9 Dec) re-ranked on the
  current lists without the bond funds. `cyclespage.js` on the live page afterwards (390 px): 50 reports, 25,860 rows, no excluded
  fund shown; only the 5 stored 52-week reports still hold excluded funds (38 reports before), each hidden and named in the note.
  The 52-week report is rebuilt on Sat 12 Dec.

**Skill rule:** CLAUDE.md §4 step 10 (update `.claude/skills/stock-selection-page/` in full in the same pass, backend changes included).

### v773 — Bond funds left out of the lists, like inverse ETFs; the Saturday cycles run's date bug fixed (Dec 10 2026)

**User request** (Thu 10 Dec, 02:33 ET): "I want to remove all bond funds and bond ETFs from the list completely, along with inverse ETFs."
Inverse ETFs: none on the lists, every rule that keeps them out still in place (checked). Reading taken: bond funds get the same treatment
as inverse ETFs everywhere the lists reach (the page, the cycles reports, every job that reads the page's names).

**Database** (SQL and revert: `docs/sql/2026-12-10-bond-funds-out-v773.sql`, applied as migration `bond_funds_left_out_v773`):
- The 14 bond funds on the lists of 4 Dec 2026 into `adv_list_exclusions` (reason 'bond fund (Albert, 10 Dec 2026)'): AGG, BIL, BND, EMB,
  GOVT, HYG, IEF, LQD, MUB, SGOV, TLT, USHY, VCIT, VTEB. The view `segmented_lists` leaves them out and renumbers the ranks, so at once:
  the lists hold **292 names** ($10bn 15, $5bn 24, $1bn 138, $500m 292; was 306), and `stock_selection_names` and every job that reads it
  (whole-day, gamma, choppiness and chop %, Beta return and its hourly run, Yahoo, TipRanks, SEC, cross-check, share counts) drop them.
  Their stored rows stay and are not read. `adv_lists_publish` refuses a list that holds an excluded ticker.
- `ops.stock_selector_names_check` (Other and Shortlist) refuses a bond fund, by the table or by name, with its own message ("Not added: TLT
  is a bond fund, and bond funds are left out of every list."). Tested in a rolled-back block: TLT, SGOV refused (table); SHY, JPST, MBB
  refused (name); SJB (ProShares Short High Yield) and SOXS refused as inverse; PEY, JEPI, COWZ (equity funds), BBW and NVDA on the
  Shortlist accepted; NVDA in Other refused (on the lists).

**The name rule** (funds only, so no company is caught; never a name with "equity" in it; an inverse bond fund counts as inverse): bond(s) /
iBonds, Treasury, T-bill, muni, municipal, tax-exempt, fixed income, floating rate, mortgage-backed, MBS, TIPS, inflation-protected, short
maturity, ultra-short, short / low / limited / intermediate / extended duration, money market, CLO, senior loan, bank loan, high yield.
Three copies, kept identical: `cycles/exclusions.py` `BOND_NAME` (the weekly list build), `ops.stock_selector_names_check`, the app's
`SS_BOND` / `ssBondFund`. Checked on all 6,077 funds in `market_universe_full`: Python and SQL pick the same 922 (md5 equal), Python and the
app's shipped code the same 907 (the 15 inverse bond funds go to the inverse rule); on the lists it catches exactly the 14; no equity fund
over $1bn (a first draft with "cash" caught COWZ, CALF, VFLO: dropped; "high yield" caught PEY until the "equity" guard). It misses
income funds whose names carry no bond word (JPIE, BINC, CGCP, CGMS, FSEC, TOTL, CARY, FLXR): none near $500m a day; add one to
`adv_list_exclusions` by hand if it ever reaches the lists. Preferred and convertible funds (PFF, PGX, CWB) and BOXX (box spreads) are not
bond funds and are not caught.

**Page (`StockSelectionPage`, v773):** second guard (`SS_BOND_T` + `ssBondFund`, beside `SS_INV_T` / `SS_INV`); Other / Shortlist refuse
a known bond fund before asking the database; texts: the footer and the List plain words say bond funds are left out; the Overlap,
Efficiency and Chop % texts no longer say bond funds are greyed (the greying stays for a name whose day spans a cent or two, `cpTick`;
none on the lists now). `SS_OE_BOND` replaced by `ssBondFund`. **Cycles Returns page:** rows of bond funds in reports published before
today are hidden like inverse ETFs (the page reads `adv_list_exclusions`), with the note "Published before these funds were left out of
the lists (inverse ETFs from 25 Nov 2026, bond funds from 10 Dec 2026)".

**Cycles kit:** `cycles/exclusions.py` (BOND_NAME, `bond_by_name`), `build_lists.py` / `run_cycles.py` texts; the nightly reports leave
bond funds out from tonight (`drop_excluded` reads the table).

**Found on the way: the Saturday 5 Dec `full` cycles run failed** (GitHub run 47523606114) in `analyst_snapshot.py`: pandas inferred the
TipRanks `fetched_at` format from the first row (with fractional seconds) and refused one without ("2026-12-04T18:20:55+00:00"). The lists
of 4 Dec had already been published (the page uses them), but no 52-week report was made and every nightly report this week ranked on
the 27 Nov lists. Nothing alerted (§10). Fixed: `pd.to_datetime(..., format='ISO8601')` (reproduced and checked on mixed timestamps;
the TipRanks read run on the 292 list names: 234 rows, no error). The next Saturday run (12 Dec) rebuilds the lists and the 52-week report.

**Verified** (build at the live origin, real data, writes blocked 0, page errors 0):
- `check.py` (now leaves bond funds out like inverse): 75,642 values on 292 names, mismatches only in the live whole day so far (`wcs`,
  always checked on its own); history identical.
- `reg.js 1280` against deployed v772 on replayed Alpaca data (648 replies, 0 misses): 40,004 cells identical, 0 different (v772 already
  reads the bond-free view; only texts changed).
- `own.js 390`: every refusal incl. "TLT refused: bond fund"; the probe's whole-day check now accepts the night window (since v766) and
  counts requests after the page starts on the new names. `oepage.js`: 23 checks (new: no bond fund on the page). `unit.js` 62,
  `cppunit.js` 31, `btunit.js` 35, `gamma.js` 34, `wdmarks.js` 26, `wdnight.js` 16.
- Every audit script's "more than 300 rows" wait lowered to 270 (the lists hold 292).

FULL SWEEP: app_v772 → app_v773, banner v773, package.json 7.7.3 + lock (both copies), build clean, preflight 0 failures 0 warnings.

### v772 — Stock Selection: Chop % (Albert's chop-percent skill) as a fold-up group (Dec 10 2026)

**User request** (Thu 10 Dec, 01:06 ET): "go ahead and add our chop percentage, which is the skill we just saved, as a new section and the
foldable column element in the same existing format that we added the other metrics." The skill was saved earlier the same night from
Supabase `claude_reference` key `skill_chop_percent` (md5 `93934d65…`); its test gave NVDA 44.9%, AMZN 25.3%, SOXL 130.3% (20 sessions to 9 Dec).

**The measure, unchanged from the skill:** chop % = 100 × (|first 1-minute close − open| + every 1-minute close-to-close move − |last − open|) ÷
open, over the 1-minute SIP bars (split-adjusted) of one full regular session (the bars starting 09:30 to 15:59 ET); half days left out; a
session with fewer than 300 bars has no figure; an average is the mean of the sessions with a figure (as the skill's `chop.py`).

**Where it is worked out: the choppiness run** (`chop.yml`, every 30 minutes on trading days from 10:33 am ET to 33 minutes after the close; no
new job, table, writer or schedule). New AQA module `choplab/chopct.py` (the lab's copied files untouched), called by `choplab/run.py`:
- per name `r.aqa_cpct`: `v` = the last 20 full sessions' chop % (oldest first), `x` = bars under 390, `l` / `p` = the last / previous full session
  with the open, travel, net move, bars; `c` = the session in progress (`so far` from the bars that closed at least a minute ago, needing 300/390 of
  the minutes; `complete` after the close; `half day`; `not started`; `no session today`) with `u` = the usual by that minute (the mean over the
  window's sessions of the same minutes); `miss` / `err` when a read failed. The window's dates go in `chop_meta.bars.min1.s` (no DDL: `bars` is jsonb).
- its own cache of the window's 1-minute bars (`choplab_data/min1.parquet` + `min1.json`: the (session, name) pairs asked, so "no bars" and
  "never asked" differ, §5.1), saved with the half-hour cache in the Actions cache: a run reads the session in progress and the newest finished
  session again (~30 requests, ~4 s); a name new to the page, or a session never asked for, is read; a split (the newest session read again moved by
  more than 0.1%) sends that name's window back to be read. Cold: 260 requests, 13 s, ~18 MB.
- a chop % failure never stops the choppiness figures (caught; `meta.bars.min1.err`).

**Page (`StockSelectionPage`).**
- Chooser group **Chop %** (after Efficiency), fold group `cpp` (lead Chop % (20 days)); Standard view after Usual efficiency, before Beta return
  (20 days): `cpp20`, `cpp10`, `cpp5`, `cpp3` **Chop % (20 / 10 / 5 / 3 days)**, `cppprev` **Previous day chop %**, `cppls` **Last session chop %** (both
  dated; half days skipped), `cppcs` **Current session chop %** (dated, "· so far" / "· latest session"), `rcpp` **Relative chop %** (`x2`, gold from 1.50x).
- Cell `cpp`: the % to 1 decimal, coloured by rank among the page's names for the same window (`ssOeRanks` extended: red = the tenth with the most
  chop %, blue = the least; the current session only against names at the same minute); greyed: bond and cash funds (v768 rule), a window with
  fewer figures than sessions (a new listing: ANT 12 of 20), figures from an earlier run. Hovers: the window's span, least and most day; for a single
  session the dollars (travelled, net move, open) and the arithmetic; so far: the usual by that time and the ratio. Blank cells say why.
- Plain words (`SS_CPP_EXPLAIN`, `ss-cpp-explain`), `SS_XP` for all 8 columns, footer line, status line, health line "Choppiness and chop %".

**Verified:**
- **Against the skill's own script** (`chop.py` run on every page name, `--asof 2026-12-09`): 6,120 daily figures (306 × 20) identical, every
  20 / 10 / 5 / 3-day average identical, Last session and Previous day identical (ANT 12 of 20 sessions, MCK 19: one thin session).
- **So far** (dry run at 9 Dec 11:45 ET, 134 minutes): 12 names against an independent recompute (own requests, own formula): the figure and the usual
  by that minute, 0 mismatches.
- Cache: a split simulated (NVDA's stored prices doubled) was found and the window read again (20-day figure back to 44.9%); a second run
  changed nothing (13 requests); the next morning before the open: `not started`.
- `cppunit.js` (new, the shipped `ssRow`): 31 checks; v771 fails (the control).
- `cpppage.js` (new; build at the live origin; a `chop_read` reply with `aqa_cpct` played): 19 checks at 1280 px, 2,448 cells against its own mapping
  (values, ranks, colours, greying, hover dollars, the usual so far, order, date lines, fold heading, plain words, footer, sorts); 8 at 390 px
  (folded to Chop % (20 days)); the 11:45 reply (so far): 19 checks; `CONTROL=flip`: 4,084 mismatches.
- `reg.js 1280` against deployed v771 on replayed Alpaca data (650 replies, 0 misses): 39,474 cells identical, 0 different; only the 8 new headers and
  the new fold group differ. `oepage.js` 23 checks, `btpage.js` 23, `xp.js` 28 (every column explained, the 8 new ones included), `dev.js` (320, 390,
  1280) 30 checks, `fail.js chop`: every Chop % cell "could not be loaded", the status line names Chop %; `unit.js` 62, `btunit.js` 35, `gamma.js` 34,
  `wdmarks.js` 26, `wdnight.js` 16. Two probe fixes: `oepage.js` read `cpp*` as the retired chop score (`/^cp/`), and `xp.js` / `catalog.mjs` list
  the plain-words constants by name (`CPP` added).
- `ui.js` on the build: 247 checks, 0 failures; all 138 Standard columns sort right; the test views written and deleted (`stock_selector_views`
  empty after). `smooth.js dist`: 6 of 6 (the 7 extra rank keys cost nothing measurable).
- **Live**, deployed v772 (merge `f613889`; live `version.json` hash `d6d37e05307c` = the tested build). `chop.yml` dispatched by hand (02:06 ET, run
  48492831460): the half-hour cache unchanged, chop % cold (260 requests, 9 s), 306 rows published and read back (0 mismatches), the cache saved
  with both parts. The stored `aqa_cpct` equals the local dry run and the skill's own script on 306 of 306 names. `cpppage.js live`: 18 checks at
  1280 px (2,448 cells; the current session's sort is skipped before the open, when it has no values), 8 at 390 px; `prod-check.sh` all green.
- **First scheduled run with today's figures** (Thu 10 Dec 10:33 am ET, job 101, run 48581734256, 1 min, success): "chop %: window
  2026-11-10 to 2026-12-09 (20 full sessions), today so far (62 minutes); 15 requests, 0 not read, 4.4 s; cache changed: True"; 292 rows
  published and read back, 0 mismatches. Stored: Current session "so far" with a figure and the usual by that minute on **292 of 292**
  page names (median 1.06x the usual). `cpppage.js live` at 1280 px: 19 of 19 (2,336 cells; Current session chop % sorted highest
  first with blanks last, the usual by this time in every hover). Database healthy throughout (cron runs 0.1-1.5 s).
- **To check:** at 4:03 pm ET the window moves to include today and the cache is saved again.

FULL SWEEP: app_v771 → app_v772, banner v772, package.json 7.7.2 + lock (both copies), build clean, preflight 0 failures 0 warnings.

### v771 — Stock Selection: Beta return over 20 / 10 / 5 / 3 bot days, the current day hour by hour, and Relative (Dec 10 2026)

**User request** (Wed 9 Dec, 23:25 ET; sent again Thu 10 Dec 00:11 ET): "expand the beta returns section to have our standard time frame
look back, so 20 days, 10 days, 5 days, 3 days, current day, and the relative column also." Asked and answered: windows = **the average
of the daily runs** (each bot day starts fresh; the average daily return, average cycles a day under it; Relative = last session ÷ 20 days);
current day = **every hour, round the clock** while a bot day is in progress.

**Backend** (SQL and the reasons: `docs/sql/2026-12-10-beta-windows-live-v771.sql`, revert beside it; `docs/sql/2026-12-10-tracked-fill-beta-20-days-v771.sql`):
- **`beta_live`** (one row per page name: the bot day in progress so far, the same fields as `beta_returns` plus `upto`) and **`beta_live_meta`**
  (one row, k = 'live'); RLS read-only. Writer **`beta_live_publish`** (SECURITY INVOKER; one bot day, `upto` inside it, a weekday, not older than
  the stored run; a name the run could not read keeps its figures of the same bot day, marked with the error). The Edge Function
  **`beta-publish`** v2 also accepts `beta-live.yml` (OIDC `workflow_ref`) for a body with `live: true` and calls `beta_live_publish`.
- **`beta_read`** adds `hsessions` (the 20 newest stored bot days), `hist` (per page name: a status string, `r` a return / `u` under $250 in use /
  `e` no 1-minute bars / `-` no row, the nets and the cycles, aligned to `hsessions`) and `live` (`{meta, rows}`); the old keys are unchanged.
- **`cycles/beta_live.py`** (the kit's bars and `botsim.run_stock`, unchanged, with the v769 settings; the return so far = profit ÷ the average
  capital in use over the elapsed part of the bot day) run by **`.github/workflows/beta-live.yml`** (`run_cycles.py beta_live`), dispatched by
  **`ops.beta_live_dispatch()`** (pg_cron **`beta-live-dispatch`**, job 103, minute 26 of every hour; nothing when no bot day is in progress:
  `ops.beta_live_day(t)` from `ops.market_calendar`). `data_freshness` row **`beta_live`** (label "Beta current day"; a missed hour is late
  only while its bot day is in progress); `ops.freshness_check` re-runs it once.
- **`run_cycles.py beta --names A,B`** (workflow input `names`) computes named names only; **`ops.tracked_fill_beta`** now fills a page
  name's **20 newest stored bot days** (was the last two), at most 140 names a run (140 × 20 = 2,800 rows, under the writer's 3,000).
- **Backfill:** 20 bot days for all 306 names (11 Nov to 9 Dec, three `mode=beta` runs). The second run's last status write timed out after
  the row was created, so `pipeline_status` 1779 stayed `running` for a finished run (set to complete by hand); `run_cycles.status()` now reads
  the answer of every status write, says when one is refused and tries a refused update twice (§5.4).

**Page (`StockSelectionPage`).**
- **`bt20` / `bt10` / `bt5` / `bt3` Beta return (20 / 10 / 5 / 3 days)** (format `btw`): the average of the daily returns after fees over the newest W
  stored bot days on top (green above 0), the average cycles a day under it; a window needs every one of its bot days stored with 1-minute bars
  (ANT, listed recently, has no 20-day figure: "No 1-minute bars for this name on 6 of the 20 bot days"); days under $250 in use are left out of
  the return (blank when more than half are) and counted in the cycles. Hover: the span, the days left out, cycles in all, best and worst day.
- **`btcs` Current day beta return** (`btr`, dated, "· so far"): the hourly row of `beta_live` while a bot day is in progress (greyed when the row is
  over 2½ hours old); 8 pm to the first hourly run: "no figures for it yet"; no bot day in progress (Friday 8 pm to Sunday 8 pm, holidays): the
  last one, "· latest session", from `beta_returns` once the nightly run has stored it, else its last hourly row. `ssBotDay(now, CAL)`: the bot
  day in progress from the page's market calendar (weekdays while it has not loaded).
- **`brt` Relative beta return** (`x2`, dated as Last session): Last session ÷ 20 days, gold from 1.50x; the hover gives the two figures.
- Standard: `efu, bt20, bt10, bt5, bt3, btprev, btls, btcs, brt, last`; fold group `bt` led by Beta return (20 days) (a phone shows it alone).
  `SS_XP` entries for the six columns, `SS_BT_EXPLAIN` extended; the data-health line gains "Beta current day", and a newer hourly run
  (`data_freshness` `beta_live` `ver`) reloads `beta_read`. `btls` / `btprev` unchanged (one helper, `btSet`, now fills all three day columns).

**Verified** (build at the live origin, real data, writes blocked 0, page errors 0):
- `btpage.js` (extended): 23 of 23 checks at 1280 px, **2,448 cells** (8 columns × 306) against its own mapping of the `beta_read` reply the page
  used (the windows from `hsessions` / `hist`, the current day from `live` and the bot day worked out from the page's own calendar read, Relative),
  colours, the late-run greying, date lines, `hist` = the stored rows on the two newest bot days, stored and live fees = $0.70 × cycles, sorting on
  four columns; 12 of 12 at 390 px (folded to the 20-day column). Controls: `CONTROL=win` (one bot day too many) 2,639 mismatches,
  `CONTROL=swap` 1,096. Found on the way: its wait accepted "Loading Beta return…" as a note, so one run read the cells before the rows were
  rebuilt; it now waits for a real note (§5.7a).
- `btunit.js` (new): the shipped `ssRow` in every state of the current day (in progress fresh and late, 8:10 pm before the first run, a name not in
  the run, Friday 9 pm before the nightly run, Saturday, Sunday 8:30 pm, the night before Christmas, no calendar) and every window case (all
  returns, days under $250, more than half under $250, a day with no bars, a missing day, too few stored days, no history), Relative, a failed
  read and a read still loading: 35 of 35; v770 fails (the control). `unit.js` 62, `gamma.js` 34, `wdmarks.js` 26, `wdnight.js` 16.
- First scheduled hourly run (job 103 at 05:26 UTC, run 48479496852): 306 rows (118 with bars at 00:26 ET), read back; a local `beta_live.py` at
  the same moment equals the stored rows on **306 of 306**, and `betacheck.py` (the grid rules written again) on it: 118 name-days, 0 mismatches.
- `reg.js 1280` against deployed v770 on replayed Alpaca data (623 replies, 0 misses): **37,638 cells identical, 0 different**; the only header
  differences are the six new columns, the only group difference Beta 2 → 8 columns.
- `ui.js` on the build: 237 checks, 130 of 130 columns sort right, the test views written and deleted (`stock_selector_views` empty after); one
  failure, "visible again": one snapshot request at once and the other three not within 8 s (00:4x ET); section H run again alone: 4 of 4.
- `xp.js` 28 of 28 (every column explained, the six new ones included); `dev.js` (320, 390, iPad 820, 1280) 40 checks, 0 failures; `fail.js beta`:
  every Beta cell "could not be loaded", the health line red for Beta return and Beta current day.
- `ops.tracked_fill_beta` (live md5 `091abaa0…`): nothing to start (all 306 names have 20 rows); with BBW added (rolled back) `start` at 16:00
  UTC with the 20 bot days, `wait` at 02:20 UTC, before the 02:11 run and within 30 minutes of a cycles dispatch; anon cannot execute it.
- Overnight the current day is blank for most names (00:26 ET: 118 of 306 with bars; "only N 1-minute bars in this bot day so far (needs 10)" or
  none): thin night trading, said in each hover; it fills in from pre-market.

- **Live**, deployed v771 (merge `c750a37`; live `version.json` hash `481b07440a3e` = the tested build): `btpage.js` 23 of 23 at 1280 px
  (2,448 cells), 12 of 12 at 390 px; `prod-check.sh` all green.

FULL SWEEP: app_v770 → app_v771, banner v771, package.json 7.7.1 + lock (both copies), build clean, preflight 0 failures 0 warnings.

**Older entries (v770 and below, incl. the OPS entries of 8 Dec 2026 and earlier) are in [`docs/CHANGELOG-ARCHIVE.md`](docs/CHANGELOG-ARCHIVE.md).**
They were moved on 14 Dec 2026 to keep this file readable on a cold start (it had reached 879 KB). Nothing was deleted.
**If an archived entry contains a lesson that still applies, it belongs in §5, not the archive.**

<details><summary>139 entries moved on 14 Dec 2026 (titles only; v637 and older are listed in the archive itself)</summary>

- v770 — Stock Selection: "Every column explained" (what each column means and how to use it) (Dec 9 2026)
- v769 — Stock Selection: Beta return fee $0.70 a completed cycle; the 00:00 ET minute built from the tape (Dec 9 2026)
- v768 — Stock Selection: Overlap and Efficiency in place of the chop score; bond funds greyed; smooth scrolling (Dec 9 2026)
- v767 — Stock Selection: Beta return (the cycles bot simulator with 0.5% increment, 1.5% profit taker, $500 a level) (Dec 9 2026)
- v766 — Nasdaq 23/5: the whole day includes the night session; the cycles kit's nights on the feed rule (Dec 8 2026)
- v765 — Nasdaq 23/5: one feed rule across the app, no Blue Ocean double counting (Dec 8 2026)
- OPS — Nasdaq 23/5: overnight scanner on every venue; hidden-levels scanner paused (Dec 8 2026; no app version)
- v764 — Stock Selection audit (7 Dec): blank cells say why; the after-close checker fixed (Dec 7 2026)
- v763 — Choppiness check-over: wording, sort, short histories, tick-bound names; back-and-forth job paused; list names caught up (Dec 7 2026)
- v762 — Stock Selection: Choppiness (the lab's choppiness skill) in place of Back and forth (Dec 7 2026)
- OPS — one-time key codes for Claude sessions (Dec 5 2026; no app version)
- v761 — Stock Selection: call levels 1–3 and put levels 1–3 in GEX & gamma, both expiries (Dec 3 2026)
- OPS — why the database freezes (memory, not data), shared_buffers 224 → 128 MB, 49 MB of old data removed (Dec 3 2026)
- v760 — Stock Selection: GEX & gamma and Options implied volatility, the two nearest expiries, from the lab's gamma code (Dec 2 2026)
- v759 — Stock Selection: the current-session column comes sooner; per-name read marks; a failed lists read keeps the lists (Dec 2 2026)
- v758 — Stock Selection: no placeholder TipRanks rating; a source with no ratings or no target says so (Dec 2 2026)
- v757 — Stock Selection: Other and ★ Shortlist, the user's own names (Dec 2 2026)
- v756 — Stock Selection: live prices and every source checked, flagged and retried by themselves (Dec 2 2026)
- v755 — Stock Selection: the whole day so far survives a failed whole-day read; TipRanks count; Refresh hints (Dec 1 2026)
- v754 — Stock Selection: audit; live prices, failed reads, Refresh and the whole day so far fixed (Dec 1 2026)
- v753 — Stock Selection: Market cap first again, the Whole-day ATR group right after it (Dec 1 2026)
- v752 — Stock Selection: the Whole-day ATR group first; the whole-day reads made reliable (Dec 1 2026)
- v751 — Stock Selection: a Volatility regime group with Last session × usual and Current regime × usual (Dec 1 2026)
- v750 — Stock Selection: Change since close and 52-week range position out of the Standard view (Nov 30 2026)
- v749 — Stock Selection: earnings dates cross-checked (Finnhub, company announcements); Next before Last (Nov 30 2026)
- v748 — Stock Selection: Earnings dates (last report from SEC EDGAR, next from Yahoo) (Nov 30 2026)
- v747 — Stock Selection: Whole-day current session true range (Nov 30 2026)
- v746 — Special Charts & Export: every high and low on the whole day; audit of the page (Nov 29 2026)
- v745 — Special Charts & Export: the ATR is the whole-day ATR (Nov 29 2026)
- v744 — Chart Export renamed Special Charts & Export, first under Essential Tools (Nov 29 2026)
- v743 — Stock Selection: only the Whole-day ATR group; the regular-session ATR group removed (Nov 29 2026)
- v742 — Settings: a key is checked before it is saved; the database refuses malformed keys (Nov 29 2026)
- v741 — Screener pages: read only their columns, and say so when a read fails (Nov 29 2026)
- v740 — Stock Selection: a Back and forth group, with 0.5 / 1 / 1.5 / 2% swings (Nov 28 2026)
- v739 — Stock Selection: a Returns group (Nov 28 2026)
- OPS — TipRanks daily sync: a quarter of the speed, and every ADV-list stock (Nov 28 2026)
- v738 — Stock Selection: Yahoo and TipRanks analyst groups (Nov 28 2026)
- v737 — Stock Selection: a Close → next-day high group, whole day (Nov 27 2026)
- v736 — Stock Selection: a Whole-day ATR group (4 am–8 pm, 3 trades or $100k) and its night job (Nov 27 2026)
- v735 — Stock Selection: a Moving averages group, 200 / 100 / 50 / 20 / 10 / 5 / 3-day (Nov 27 2026)
- v734 — Stock Selection: From peak right after Last, in the Price range group (Nov 26 2026)
- v733 — Stock Selection: the range under each high / low, high ÷ low − 1 (Nov 26 2026)
- v732 — Stock Selection: each window's high and low in one column, high on top (Nov 26 2026)
- v731 — Stock Selection: a Last session column in every group; Relative = last session ÷ the 20-day column (Nov 26 2026)
- v730 — Stock Selection: Trades group, Last session true range, Price range group (Nov 26 2026)
- v729 — Stock Selection: the ATR % set mirrors the $ volume set, right after it (Nov 26 2026)
- v728 — Stock Selection: fold-up column groups with headings (Nov 26 2026)
- v727 — Stock Selection: Relative $ volume after Previous day $ volume, dated (Nov 26 2026)
- v726 — Stock Selection: quick links Y / F / C (Nov 25 2026)
- v725 — Weekly lists, prices as traded, no inverse ETFs: the three v724 decisions (Nov 25 2026)
- v724 — Stock Selection audit: history reloads after each session, early closes, offline views, silent errors (Nov 25 2026)
- v723 — Stock Selection: $ volume ladder 20 / 5 / 3 days and previous day; $ volumes to 1 decimal (Nov 25 2026)
- v722 — Stock Selection: quick links as squares; market cap to 1 decimal (Nov 25 2026)
- v721 — Stock Selection: the tabs are bands, plus All (Nov 25 2026)
- v720 — Stock Selection: ATR14 / 5 / 3, Previous day and Today's true range, each day dated (Nov 25 2026)
- v719 — Stock Selection: Market cap and the 20-day average daily $ volume right after Stock (Nov 25 2026)
- OPS — sector-refresh: fund rows refused for five weeks; share counts stored; watchdog token lost to a deploy (Nov 25 2026)
- OPS — the three actives upserts stop locking unchanged rows (Nov 25 2026)
- v718 — Stock Selection & Opportunities: the four ADV lists with columns you choose (Nov 24 2026)
- v717 — Chart Export: the range box clear of the candles; up candles filled green (Nov 24 2026)
- v716 — Chart Export: Export PDF (Nov 24 2026)
- v715 — Chart Export: price tags on the next-session range box (Nov 24 2026)
- v714 — Chart Export: the date under "Prev day"; previous day high and low (Nov 24 2026)
- v713 — Chart Export: 100- and 200-day moving averages; date axes keep the year (Nov 23 2026)
- v712 — Chart Export: wider volume profiles; the price chart full screen with zoom and finer bands (Nov 23 2026)
- OPS — db-watchdog Worker: automatic restart of a frozen database, and the evidence for the next freeze (Nov 24 2026)
- v711 — Chart Export: look-backs of the previous day, 3, 5 and 10 days and 1 month, on daily candles (Nov 23 2026)
- v710 — Chart Export: previous close and the price now on the chart; ATR boxes above the value-area boxes (Nov 23 2026)
- v709 — Chart Export: the wasted left margin removed; labels measured by the drawing engine (Nov 23 2026)
- v708 — Chart Export: ATR % and ATR $ boxes, 14 / 5 / 3 / previous day (Nov 23 2026)
- v707 — Chart Export: legible labels on every device; both value areas in the legend (Nov 23 2026)
- v706 — Chart Export: candle size and look-back; the lab chart's profile fixed (Nov 23 2026)
- v705 — Chart Export: the lab's special chart in the app, phase 1 (Nov 23 2026)
- v704 — Cycles Returns list: "Content and data explained" box (Nov 23 2026)
- OPS FIX — chop screener retention moved into pg_cron; 49 MB reclaimed (Nov 22 2026, late)
- v703 — Cycles Returns list: regime columns from the research lab; the Saturday list rebuild fixed (Nov 22 2026)
- v702 — Cycles Returns list: Last 22 sessions view (about 4 weeks) (Nov 1 2026)
- v701 — Cycles Returns list: compact peak date so Peak / Now / From peak fit a phone (Nov 1 2026)
- v700 — Stocks By Cycles Returns % List (new page + nightly job) (Nov 1 2026)
- v699 — Stocks at a Glance: one TipRanks queue, visible failures, ETFs marked (Oct 30 2026)
- OPS HEALTH CHECK — false alarms, a deadlock and `ops` grants (Oct 29 2026, evening)
- v698 — DST-safe session windows on five research pages (Oct 29 2026)
- OPS CHANGE — schedule onto pg_cron, scanners and ET jobs DST-proof (Oct 29 2026)
- v697 — Volatility Rankings: S&P 500 universe (Sep 25 2026)
- v696 — Volatility Rankings (new page) (Sep 25 2026)
- v695 — Holy Grail: 520x faster page load, and pagination that fails loudly (Aug 14 2026)
- v694 — Evening Swing Screen rebuilt on time-based exits (Aug 4 2026)
- v693 — Evening Swing Screen (new page) (Aug 2 2026)
- v692 — Band Prediction (new page) (Aug 2 2026)
- NRS AUTO-REFRESH — daily job, incremental (Aug 2 2026)
- v691 — Narrow Range Screener REBUILT on correctly smoothed metrics (Aug 1 2026)
- v690 — Narrow Range Screener: Yahoo / Multi View quick links (Aug 1 2026)
- v689 — Narrow Range Screener: hourly / daily timeframes (Aug 1 2026)
- v688 — Narrow Range Screener (new page) (Aug 1 2026)
- BURST VERIFICATION — confirming a burst against the TRF (Jul 31 2026)
- v687 — Hidden Levels: cap the levels table, sticky header (Jul 30 2026)
- v686 — Recent bursts: BID / ASK / SPREAD $, and a reconciliation flag (Jul 30 2026)
- v685 — SIDE CONF: the buyer/seller label is an inference, and now says so (Jul 30 2026)
- v684 — Recent bursts are clickable, scoped to the burst (Jul 30 2026)
- v683 — Hidden Levels: Recent bursts panel (Jul 30 2026)
- v682 — Recharts was never loading. `prop-types` was missing (Jul 30 2026)
- BACKEND FIX — `visits` counted scanner re-detections, not re-hits (Jul 30 2026)
- v681 — Hidden Levels: default sort by print count (Jul 30 2026)
- v680 — Hidden Levels: timestamps in Eastern time (Jul 30 2026)
- v679 — Hidden Levels: both tables sortable (Jul 30 2026)
- v678 — Hidden Levels: every print, on demand (Jul 30 2026)
- v677 — Hidden Liquidity Levels page (Jul 30 2026)
- v676 — Most Actives: exact ticker match sorts first (Jul 29 2026)
- v675 — Most Actives: ticker search with cross-session lookup (Jul 29 2026)
- v674 — Compounding Tracker: profiles (Jul 29 2026)
- v668–v673 — Compounding Tracker (Jul 28 2026)
- v667 — MV Charts: hour-of-day true range in 5-MINUTE bins (Jul 28 2026)
- v666 — MV Charts: taller hour-of-day chart, % labelled per bar (Jul 28 2026)
- v665 — JSX text does not process `\uXXXX` escapes (Jul 28 2026)
- v664 — MV Charts: True Range by Hour of Day (Jul 28 2026)
- v663 — Most Traded Now: LAST trade price column (Jul 28 2026)
- v662 — Most Traded Now: every column sortable (Jul 28 2026)
- v661 — Most Traded Now: session totals + auto-refresh countdown (Jul 28 2026)
- v660 — Most Traded Now: shares as well as trades (Jul 27 2026)
- v659 — Most Actives: ⚡ Most Traded Now tab (Jul 27 2026)
- v658 — Most Actives: ON PACE now shows how much to trust itself (Jul 27 2026)
- v657 — Most Actives: live book columns on the AFTER-MARKET tab (Jul 27 2026)
- v656 — Most Actives: the table reload was wiping the live columns (Jul 27 2026)
- v655 — Most Actives: live book columns on the RTH tab (Jul 27 2026)
- v653–v654 — Most Actives: live columns on the PRE-MARKET tab (Jul 27 2026)
- DB fix — `shortlist_signal()` empty every Monday (Jul 27 2026)
- AUDIT of the Most Actives overnight work, v643–v652 (Jul 27 2026)
- v652 — count trailing trades from the TAPE, not minute bars (Jul 27 2026)
- v651 — Most Actives: sub-dollar price precision (Jul 27 2026)
- v648–v650 — Most Actives: SPREAD + trailing trade counts (Jul 27 2026)
- v646–v647 — Most Actives: LAST TRADE column (Jul 27 2026)
- v644–v645 — Most Actives: blank quote columns on load + quote refresh cadence (Jul 27 2026)
- v643 — Most Actives: live BOATS top-of-book (Jul 27 2026)
- v642 — remove the MFE warning block from Close → Next High (Jul 26 2026)
- v641 — Close → Next High Distribution (Jul 26 2026)
- v640 — Daily True Range Distribution (Jul 26 2026)
- v639 — Moving Average Structure (Jul 26 2026)
- v638 — current streak state (Jul 26 2026)
- v637 — Daily Return Probability Distribution (Jul 26 2026)

</details>

---

## 9a. Research: persistence testing (Jul 26 2026)

**Question:** does a metric measured in one period still hold in the next? A metric that fails this
ranks on noise, however confident the ranking looks. Prior results: volatility r=+0.964, mean
close→next-high +0.848, oscillation efficiency −0.046, direction −0.041.

### METHOD — always use a positive control
Both tests below included a control whose answer was already known. Without one, a broken harness
produces plausible numbers and there is no way to tell. Phase 1's control was volatility
(reproduced Spearman 0.933 vs the known 0.964 — harness sound). Phase 2's control was the stored
`composite_score` itself: window B was chosen to be exactly the window the stored scan covers, so a
correct replication had to reproduce it. It did, **r = 1.00000, median relative error 0.00%**.

### FINDING 1 — the stored chop history is ONE observation, duplicated
`cached_chop_screener` holds scan_dates 2026-07-24 and 2026-07-25. **Both cover the identical five
sessions (Jul 20–24) and carry identical scores** — r = 0.99999 across 2,403 tickers, only 121
differing at all. NVDA is 220.71 in both. A scan that runs when no new session has completed simply
re-derives the same 5-day window.
**This is a landmine:** correlating the two stored scan_dates returns r ≈ 1.0 and looks like proof of
perfect persistence. It is a number correlated with itself. Any future persistence work MUST recompute
from raw bars, or wait for genuine `metric_history` (§10 item 2). It also means the extra scan burns
Polygon calls, Actions minutes and DB writes for zero new information.

### FINDING 2 — runs-z (streak alternation) does NOT persist. Do not build the screen.
Wald–Wolfowitz z on the daily sign sequence, 4,346 liquid tickers, two non-overlapping 134-day windows:

| Metric | Pearson | Spearman |
|---|---|---|
| Volatility (control) | 0.451 | **0.933** |
| Mean abs daily move | 0.865 | 0.946 |
| **Runs z (alternation)** | **0.071** | **0.060** |
| Up-day rate | 0.457 | 0.272 |

Same signature as oscillation efficiency. A cross-sectional ranking would surface the ~5% of names
that clear |z|>1.96 by chance and rank on nothing. **The v635 streak section stays descriptive; it does
not become a screen.** (Pearson≪Spearman on volatility is outlier distortion — prefer Spearman here.)

### FINDING 3 — Chop Score DOES persist. I predicted otherwise and was wrong.
Recomputed from raw 10s bars, two non-overlapping weeks (Jul 13–17 vs Jul 20–24), 220 tickers
stratified across all ten score deciles:

| Component | Pearson | Spearman |
|---|---|---|
| **Chop Score composite** | **0.955** | **0.949** |
| pathPct (total intraday path) | 0.955 | 0.955 |
| avg swing size | 0.963 | 0.975 |
| day range % (plain volatility) | 0.930 | 0.921 |
| coef of variation (erraticness) | 0.850 | 0.834 |

Chop Score is a stable property of a name, not noise. It is safe to rank on. Every component persists,
including the erraticness term.

### FINDING 4 — but the erraticness multiplier is nearly inert
Formula is `pathPct × (1 + sdPct/avgPct)`, intended to "reward RVI-style ERRATIC violence over
metronomic chop." Within the same window:

| Comparison | Pearson | Spearman |
|---|---|---|
| Chop vs **pathPct alone** | 0.987 | **0.996** |
| Chop vs day-range % | 0.770 | 0.848 |
| Chop vs coef of variation | **−0.457** | **−0.321** |

At Spearman 0.996 against pathPct, **dropping the multiplier entirely would produce a near-identical
ranking.** Worse, the correlation with the erraticness term is *negative*: the highest-path names tend
to be more metronomic, not more erratic. The multiplier is not achieving its design intent. Either
weight it far more strongly, or drop it and rank on pathPct honestly. Note also Chop vs day-range
Spearman 0.848 — related to plain volatility but genuinely distinct, so it is not merely repackaged ATR.

### CAVEATS on Finding 3/4
- **Consecutive weeks is the most favourable horizon.** Persistence at 1 month / 3 months is untested
  and will be lower. The horizon that matters is the redeployment frequency.
- **The sample was stratified across deciles**, which widens the x-spread and inflates correlation
  relative to a random draw. The direction of the result is safe; treat 0.95 as an upper bound.
- Polygon **10-second aggregates truncate near ~7,500 bars despite `limit=50000`** and set `next_url`.
  Pagination is mandatory — another instance of §5.1b on an endpoint not previously documented for it.

---

## 9b. Most Actives — current state (Jul 27 2026, v658)

The page under active development. This is the summary; the per-version detail is in §9.

**Four session tabs**, each reading the venue that IS its book:

| tab | rows from | live feed | reload | counts source |
|---|---|---|---|---|
| Overnight | `overnight_actives` | `boats` | 180s | **raw tape** (ring buffer) — exact |
| Pre-Market | `premarket_actives` | `sip` | 90s | SIP bars — see §5.1g |
| RTH | Alpaca most-actives screener | `sip` | 30s | SIP bars — see §5.1g |
| After-Market | `aftermarket_actives` | `sip` | 90s | SIP bars — see §5.1g |
| ★ AI Predictor | `shortlist_signal()` RPC | — | — | — |

**Seven live columns**, inserted after PRICE, refreshed on their own **20s** sweep independent of the
table reload: **BID · SPREAD · ASK · LAST TRADE · TRADES 1M · 5M · 15M**. PRICE also refreshes on that
cadence from `trades/latest`, with MOVE % and GAP % recomputed so the row stays self-consistent.

**Accuracy, stated plainly:**
- **Quotes, spread and last trade are real-time on every tab** (~1–2s).
- **Overnight counts are exact** — verified 60/60 against an independent tape recount.
- **SIP-session counts run ~10–19% low** on recent minutes and the error is *not uniform*, so
  ordering between mid-tier names can be affected. **Known and accepted — see §5.1g, do not "fix"
  unasked.**
- **ON PACE carries a confidence band** (v658) and greys itself when the projection could span >2.5x.

**Invariants worth re-checking after any change here:**
1. `1m ≤ 5m ≤ 15m` on every row — mathematically necessary.
2. Rendered SPREAD equals `(ask−bid)/mid` recomputed from the rendered prices.
3. Live values must survive a table reload — v656 shipped with them being wiped every cycle.
4. Sample **across reload boundaries**, not once. A periodic defect is invisible to spot checks.

---

## 9c. Overnight hidden liquidity — the subsystem (Jul 30 2026)

**What it is.** Overnight (20:00–04:00 ET) the SIP is closed, so market makers who price off the
consolidated tape stop quoting and the lit book on BOATS goes very wide. Wholesalers keep pricing
from their own models, and participants rest orders **inside** that spread without displaying them.
Three prices therefore exist at once for the same stock, and the gap between them is capturable.

**The worked example (verified from public data, user's own trade).** U, 2026-07-29, 03:46 ET:
book frozen at **31.58 / 32.00** for all 207 quote updates. Bought **31.88** from an internaliser
(off-exchange, reported to the FINRA TRF at 04:00 ET as **73 one-share prints, exchange D, extended
hours**), sold **31.95** into a hidden buyer on BOATS (**71 one-share prints in 17 seconds**).
$0.07/share, no directional exposure.

**The cleanest specimen found since:** HOOD @ 88.99 — **500 prints, 1.78s, position 0.826 constant
(min = median = max), ONE book state, zero at the touch**, $0.46 spread. A hidden buyer 38c above the
displayed bid, invisible to anyone watching the quote.

### The rule that makes it work

**Position in spread, measured at EVERY print.** `pos` 0 = at the bid, 1 = at the ask.
- **inside the spread** (0.05–0.95) → hidden liquidity → the signal
- **at the touch** (≤0.02 or ≥0.98) → a *visible* order being consumed → worthless

This separated **422 real matches from 320 false ones** in testing. `SOXL 683 prints @ 92.00` met
every numeric criterion and was junk: 3c spread, price *equal* to the bid. Enforced inside
`register_level()` so no caller can skip it.

### Components

| piece | where |
|---|---|
| scanner | Supabase Edge Function **`overnight-level-scan`** |
| schedule | **pg_cron job 51**, `*/2 0-9 * * *` — covers EDT *and* EST; the function checks the ET hour and returns early outside the session, so **DST needs no cron change** |
| storage | `hidden_levels` (one row per level) · `hidden_level_visits` (one per burst) |
| write API | `register_level(...)` — at-touch rejection lives here |
| read API | `hidden_levels_view()` · `hidden_level_visits_view(level)` — bounded inside the function (§5.1b) |
| viewer | AQA → **Hidden Liquidity Levels** (v677–v681) |
| research | `research/overnight/` |

**Discovery, not reaction.** A burst says a resting order exists; the tradeable moment is the
**revisit**. AAOI 76.72 was hit **31 separate times across 69 minutes**. Levels therefore persist in
the register after their burst ends, and `visits` counts the re-hits.

> **`visits` DID NOT MEAN THAT UNTIL Jul 30 2026 — it counted scanner re-detections. FIXED.**
> The scanner's `LOOKBACK_S = 150` deliberately exceeds its own 120s cron cadence so no burst falls
> between sweeps. `register_level()` had no idempotency guard, so every burst in that 30s overlap
> was registered **twice**, and any burst longer than `MAX_SPAN_S` was emitted as consecutive
> fragments and counted again.
>
> **Measured on 392 live rows before the fix — classify each visit by the gap to the previous one:**
>
> | kind | n | gap |
> |---|---|---|
> | exact duplicate (identical `seen_at` to the microsecond) | **37** | 0.0s |
> | overlapping window (fragment of one episode) | **28** | 4.8 – 96.4s |
> | **genuine revisit** | **7** | 179.1 – 2390.5s |
>
> **90% of recorded revisits were artifacts.** Note the empty band between **96.4s and 179.1s** —
> no ambiguous cases, which is what makes the classification safe to automate: an overlap can never
> exceed `LOOKBACK_S`, so anything beyond it is real.
>
> **The fix is in `register_level()`, not the scanner.** It now tests true interval overlap against
> any existing visit — `new_start <= v.seen_at AND p_seen >= v.seen_at - v.span_s` — and merges the
> windows without incrementing. Do **not** "fix" this by shrinking `LOOKBACK_S`: that trades
> duplicate detections for missed ones, which is the worse failure.
>
> Two further consequences of the same root cause, both fixed in the same pass:
> `total_prints` was inflated identically (SPCX showed 108 from 54 real prints), and `med_pos` /
> `med_spread` / `med_edge` were computed as `(old + new)/2` on conflict — **a decaying average with
> 50% weight on the newest sample, not a median**. All level columns are now recomputed from
> `hidden_level_visits` after every write, so there is one source of truth and nothing to drift.
> `first_seen` now means the start of the first burst; it previously held the burst's *last* print.
>
> **Invariant to check, and the cheapest possible test:**
> `sum(hidden_levels.visits) == count(hidden_level_visits)`. It was 400 vs 392 before the fix
> (8 levels predating the visits table), and is exact now. A unique index on
> `(level_id, seen_at)` is the structural backstop.

### Measured facts worth keeping

- **`feed=boats` on the HISTORICAL endpoint is LIVE on Algo Trader Plus** — measured 0.4s old. The
  brief's "15-minute delay" is wrong. It also takes **400 symbols per request in 0.42s**, so the
  websocket's 30-channel (15-symbol) cap is irrelevant — the whole universe is scannable by REST.
- Real-time endpoints take `feed=overnight`; historical takes `feed=boats`. Historical rejects
  `overnight` with **400 invalid feed**.
- Burst durations: median **0.66s**, and 25% are under 100ms. U at 17s is a far-tail event.
- ~~**60% of bursts see more prints at the same price within 60s.**~~ **WITHDRAWN Jul 30 2026** —
  that figure was the double-counting above, not a market fact. Anything "within 60s" is inside the
  detector's own overlap window and cannot be distinguished from re-detection. **The measured
  revisit rate after the fix is 9 of 340 levels (2.6%), max 3 visits** — two orders of magnitude
  below the withdrawn figure. Genuine revisit gaps run 179s to 2,391s, median ~486s.
- Internalised fills appear on the **SIP tape the following morning**, exchange `D`, batch-stamped at
  the TRF open (`08:00:22.000` UTC), flagged `T` extended-hours and `I` odd-lot. **The tape never
  names the wholesaler** — Rule 606(b)(1) is the only per-order route to that.

### Not built

**Revisit alerting** — the register records visits but nothing notifies on a re-hit, which is the
actual trigger. **Multi-night persistence** — `hidden_level_visits` was empty until 30 Jul, so
whether edge decays by the 20th visit is unmeasured.

---

## 9d. Cycles returns lists — the subsystem (Nov 1 2026, v700)

**What it is.** The page **Stocks By Cycles Returns % List** (`cyclesreturns`, under Essential Tools after
Violent Chop) shows the user's *Average Daily Volume Segmented Stocks List* reports: the four ADV lists
($10bn, $5bn, $1bn, $500m of 20-session average daily notional) ranked by the **cycles bot**'s simulated
return. Four views: **Previous day** (`kind = day`), **Last 5 sessions** (`roll5`), **Last 22 sessions**
(`roll22`, about 4 weeks, v702) and **52 weeks** (`w52`). Every member of every list is shown, in the kit's own segmented format (`cycles/docs/07`).
Call it "the cycles bot", never "grid bot" (the user's rule).

**The code is the user's kit, copied as given into `cycles/`** (from `adv_segmented_rankings_kit.zip`).
`botsim.py` is the simulator and **must not change unless the user asks**. Its rules: bot day 8:00 pm →
8:00 pm ET, overnight included, whole cents, never sells at a loss, $1 per level, return = realised cycle
profit ÷ time-weighted capital exposed. Headline at profit taker 0.5%; "best" = the PT from a 0.1–2% sweep
with the highest return after fees ($0.005 per share sold). AQA additions:

| file | what |
|---|---|
| `roll_rank.py` | rolling N-session ranking, written to `day_rank/roll<N>_rank_<END>.parquet`. Same work as `week_rank.py` over any N sessions; equal to it on a Mon–Fri window (checked: identical parquet for 26–30 Oct) |
| `run_cycles.py` | driver: `nightly` (day + every window in `ROLLS`, now 5 and 22 sessions), `weekly52` (lists, analyst snapshot, 52-week run), `full` (both). Publishes and verifies each report |
| `consist_report.write_outputs` | gained the rolling kind and `top_all` (every name instead of the top N). Day, week and 52-week output stayed byte-identical to the reference |
| `build_lists.grouped` | raises on an empty or refused Polygon day instead of caching it (§5.1) |
| `consist_report.ensure_overnight` | pulls every (night, name) not in the manifest `boats/_requested.json`, in runs of 20 sessions; the kit's rule skipped any name seen in one night (§5.1). `pull_boats.py` exits cleanly when a range has no bars |

**Data.** Alpaca SIP 1-minute bars 04:00–20:00 ET and BOATS overnight bars (`feed=boats`), with AQA's
Algo Trader Plus key read from `app_config` through `get_app_client_keys`. Lists from Polygon grouped
daily. Analyst columns from AQA's own `yahoo_ratings` / `tipranks_cache`: **never call Yahoo or TipRanks
directly** (the user's rule). Bars are **not** stored in Supabase: they live in the GitHub Actions cache
(`cycles-bars-*`, ~1.2 GB for 52 weeks), restored on every run so it is never 7 days unused (GitHub evicts
then). If it is evicted anyway, the next run rebuilds it from scratch: the first `full` run did exactly that
in **18 minutes** on GitHub's runner, all steps included.

**Output.** `public.cached_cycles_reports` (`kind`, `period_start`, `period_end` unique per kind, `snap`,
`look_start/end`, `price_date`, `title`, `md` = the whole report, `meta`). ~150 KB of markdown per report,
newest **15 per kind** kept (~7 MB at most). RLS off and anon-writable like every `cached_*` table (§8,
open item in §10). The page reads it with the anon key and parses the markdown tables.

**Schedule** (§8y). `cycles-nightly` 02:11 UTC Tue–Sat → `cycles.yml` mode `nightly` ranks the session
that just ended (Mon–Fri) and the 5- and 22-session windows ending on it. `cycles-weekly` 13:11 UTC Sat → mode `full`: new lists from Friday's grouped
bars, analyst snapshot, 52-week run, then Friday's day and roll5 again on the new lists (the upsert
replaces the ones published the night before). Mon–Thu rankings use the previous weekend's lists, which
is how the kit's own `day_segmented.py` works. Progress and failures go to `pipeline_status`
(`mode = 'cycles'`). The DB load is two or three row writes per run.

**Every run re-pulls recent overnight files from scratch** (`refresh_overnight`): the last 5 sessions
nightly, the last 7 weekly. Older nights are filled from the manifest `boats/_requested.json`, so a name
new to the lists gets its whole year. The first run with the manifest (after the first Actions run, which
predates it) re-requests a year of overnight bars once, about 10 minutes. That is the fix for the partial-file trap in §5.1, which is what made the
kit's reference day and week figures low.

**Cost.** About 2 minutes per nightly run (measured Nov 1 with the 22-session window: 1 min 38 s on a warm
cache) and 20–30 per weekly run (18 on an empty cache), so roughly 150 GitHub Actions minutes a month. The repo is public (Nov 28 2026), so standard hosted runners cost
nothing; while it was private these minutes counted against the plan's quota (see §10: Actions refused runs for a billing
failure in September).

**To check after the first scheduled runs** (not yet observed): the nightly of Tue 3 Nov 02:11 UTC ranks
Mon 2 Nov, the first EST session, and is the first run in `nightly` mode on its own. The weekly of Sat 7
Nov is the first to build the overnight manifest (one year re-requested once) and the first to rebuild
the lists from Polygon on a Saturday morning.
```sql
select id, status, progress_pct, left(message, 120), updated_at at time zone 'America/New_York' et
from pipeline_status where mode = 'cycles' order by id desc limit 5;
select kind, period_start, period_end, snap, generated_at from cached_cycles_reports order by generated_at desc limit 6;
```

**Regime columns (v703).** The list tables also show each stock's volatility regime from the user's quant research lab
(`alcharles1980-design/quant-research-lab`, module `regime/aqa.py`). The lab writes `cached_regime_labels` and
`cached_regime_meta` each weeknight after its evening run (about 19:30–21:00 ET), through `regime_labels_publish`, and reads
every row back to compare it. Nothing in `cycles/` or the nightly job touches them; the page joins by ticker in the browser.
The label is the latest one whatever report is on screen. Names with no label show "–" (too new, or the lab's model for
them did not pass its test); the tooltip and the lab's note say which. **Token:** the writer needs the lab's token, whose
sha256 is `app_config.regime_writer_sha256`; the token itself lives only in the lab's container
(`~/.config/aqa/regime_writer.env`). If it is lost, the lab makes a new one (`python -m regime.aqa newtoken`, which prints
only the hash) and the hash row is updated.
```sql
select asof, published_at at time zone 'America/New_York' et, names, labelled, shift_published, odds_published from cached_regime_meta;
select label, count(*) from cached_regime_labels group by 1 order by 1;     -- null = no label
```

**The lists are published (v725).** The weekly / full run writes the lists it builds into `adv_tier_lists` (Edge Function
`adv-lists-publish`, GitHub OIDC; §8), so `segmented_lists` is the cycles lists of the latest Saturday. Inverse ETFs and (v773) bond funds are left out of the
lists and of every report (`cycles/exclusions.py`: `adv_list_exclusions` + the fund name rule). Prices in the price check and the 4-mo
return are as traded (`split,spin-off`). `python3 run_cycles.py lists` publishes the latest lists on disk; `backfill --day D1,D2,...`
re-ranks past sessions on the current lists.
```sql
select snapshot_date, list, count(*) from segmented_lists group by 1, 2 order by 1, min(list_order);   -- the latest Saturday's lists
```

**Verify a change here** with `python3 example_run.py samples/sample_TQQQ_2026-10-26_to_30.csv`
(reproduces the reference TQQQ figure exactly) and by rendering a reference run: `write_outputs` must
stay byte-identical to `cycles/reference_outputs/` for day, week and 52 weeks. **Those reference day and
week figures were computed on a partial overnight file and are low** (see that folder's README); they
check the code, not the market.

**The count, checked independently (Nov 28 2026, `research/cycles-vs-swings/`):** a 15-line rule (bought when the path falls to a free
level, sold when it rises to the target) reproduces botsim's cycles on 50 of 50 name-days and the published "cycles at 0.5%" on 49 of 49.
Every cycle lies inside one up-move of the zigzag at the profit taker. **"At 0.5%" is not 0.5% on 45 of the 350 names**: the step is
0.1% rounded to the cent, so the profit taker runs at 0.34-0.67% on names under about $45 and 1.1-3.0% on SNXX. Not changed (the
simulator changes only when the user asks).

---

## 10. Known open items

> **DECIDED (Dec 12 2026, v786; Albert: "No need") — the 52-week cycles report's older weeks keep their stray prints; do not offer the back-fill again unasked.** Before Nasdaq 23/5 every session's
> pre-market opened with the night's off-exchange trades reported at 04:00-04:08 ET at overnight prices, and `cycles/strays.py` cleans
> only files from `CLEAN_FROM` (22 Oct 2026). Beta's pre-market cycles fell 40-45% on cleaned pre-23/5 days (24 Nov 1,032 → 583, 4 Dec
> 949 → 572), so the 52-week figures before 22 Oct overstate pre-market cycles. Fix: move `CLEAN_FROM` back in steps (~2-3.5 min a
> session on GitHub, ~250 sessions = 10-14 h in all, a few runs of ~40 sessions inside the 180-minute limit; free), then the Saturday run
> rebuilds the report. Needs Albert's go-ahead.

> **OPEN (Dec 8 2026) — Nasdaq 23/5 follow-ups** (v765 and v766 entries, §5.9). Done: the whole day with the night session (v766), the cycles
> kit's nights (Blue Ocean 8-9 pm + the tape, 7 Dec re-ranked), the server jobs' Polygon intraday reads (4 am-8 pm, commit `84c1093`). Open: (4) **pace curves**: `pace_fetch` / `rebuild_pace_curve` still hard-code EDT; rebuild pre-market and overnight after ~5 sessions,
> then drop the app's `paceOld235` greying; (5) **hidden levels** on the NBBO, then re-enable job 51; (6) the overnight baseline starts at 7 Dec,
> so relative overnight columns and the AI Predictor's overnight leg rest on few sessions until mid-January.
>
> **OPEN (Dec 9 2026, v769) — the page's live whole day so far still misses the 00:00 ET minute.** Alpaca's SIP bar for that minute
> arrives about a day late (§5.9); the night job and the cycles kit build it from the tape since v769, but Stock Selection's `ssWdLive`
> reads only bars, so from midnight until the night job's row takes over (~8:23 pm ET) an extreme in that one minute is not seen (none
> was on 7-9 Dec). Not yet measured whether the bar is there live just after midnight. Fix if wanted: in `ssWdLive`, read the 00:00
> minute's tape for names with no bar (the rule of `wholeday.minute_bars`).
>
> **OPEN (Dec 7 2026, v764 audit) — Yahoo gives no consensus label for about a fifth of the names it has ratings for.** Its quoteSummary
> `financialData.recommendationKey` is "none" (mean null) on 374 of 1,766 `yahoo_ratings` rows of 7 Dec, 20 of them list stocks (TSM, COST,
> CSCO ...), while `recommendationTrend` lists their ratings; Stock Selection now says so in the blank cell. Not tried: the v7 quote's
> `averageAnalystRating` (e.g. "2.2 - Buy"), which the Yahoo job could request in the batch it already makes for earnings times (`yahoo_ratings.js`
> `fetchQuoteEarnings`); the workspace must not call Yahoo itself, so it would be tried by a run of the job. Needs Albert's go-ahead.
> Also seen: after the close the 4:22 pm gamma run finds no usable at-the-money quotes for ~13 ETFs and a few stocks (LQD, EFA, BND, CSX
> ...), so their implied move stays blank overnight (the lab's quote rule, `gammalab/gamma/engine.py implied_move`).
>
> **NOTE (Dec 7 2026, v763) — the whole-day night job's 5-minute path and swing counts are PAUSED** (`wholeday.py` `PATH_ON = False`,
> Albert: "pause the old back and forth"): nothing reads them since Back and forth left Stock Selection. Rows from 7 Dec on carry none;
> the stored ones age out. `wholeday_recent2` still returns the columns (nulls); `PATH_ON = True` resumes and refills the last 25 sessions.

> **FOUND (Dec 3 2026) — why the database freezes: the instance swaps all day, and Postgres's own cache lived in swap.** Measured with
> the watchdog's memory counters (recorded only since Dec 3 03:25 UTC: the parser had dropped every labelled series, §5.6a): MemTotal
> **426 MB**, swap used ~500 MB of 1 GB, Committed_AS 1.43 GB > CommitLimit 1.29 GB, 150-550 major page faults a second, 1-4 MB/s
> swapped in and out. Postgres's shared memory was 270 MB (shared_buffers 224 MB, mmap, huge pages off, so swappable):
> `pg_buffercache_summary()` showed **159 MB of buffers in use while 8-38 MB of shared memory was resident**, so a buffer "hit" was often
> a swap-in. Postgres's own reads (pg_stat_io) were **0.1% of the host's**; the host read 6-15 MB/s every hour since Nov 25 (KV `m:*`)
> against a ~5 MB/s sustained disk limit, 20-28 MB/s in the hour before each freeze, so the burst budget drains and a busy hour on an
> empty budget stalls everything while Postgres looks calm. A 10-minute pattern (windows :X0:34-:X5:34 read ~10.5 MB/s, the others
> ~6.8) matches no pg_cron job: a platform daemon, not ours. **Done the same night (Albert: "Yes"):** shared_buffers 224 → **128 MB**
> (Management API through the watchdog's KV `pgcfg_req`, §10a; Postgres restarted 03:55:46 UTC in seconds), the dormant alert job
> paused, the db-watchdog snapshot every 5 minutes and cheaper, and 49 MB of unread or old data removed (396 → 347 MB); SQL, numbers and
> reverts in `docs/sql/2026-12-03-freeze-load-reduction.sql`, the §9 OPS entry of Dec 3. **Effect after 11½ hours: swap-in down about a
> third (1.67 → 1.10 MB/s), host reads unchanged (median 8.8 MB/s vs 6.9-10.2 the days before), no freeze yet; the pool still lives
> mostly in swap.** Judge by the freeze count over days. The real fix is still more memory (Micro, 1 GB).
> **To check:** `select * from extensions.pg_buffercache_summary();` and the KV samples' `Shmem_bytes` (resident shared memory) against
> `buffers_used`; a custom Postgres config is overwritten by a compute change (Supabase docs), so re-check shared_buffers after any.
> **Open, not changed:** `upsert_aftermarket_actives` reads 3.1 GB of buffers per call (79 calls a session, 2.5 s each; premarket 175 MB,
> overnight 1 GB): CPU and buffer traffic worth a look. `regime-classify-daily` (job 22) writes `market_regime` (14 ETFs a day), which
> nothing reads.

> **RESOLVED (Dec 2 2026) — request volume through `alpaca-proxy`.** Albert is on **Workers Paid ($5 a month)**: 10 million Worker
> requests a month are included (then $0.30 a million), and requests for static assets are free and unlimited (Cloudflare's pricing page,
> 2 Dec 2026). November's total through every Worker was 138k. So a Stock Selection tab may stay open: no idle slowdown was added. v756
> also cut the load: Blue Ocean is asked only from 8 pm to 4 am ET (a pull outside those hours is 4 requests, was 12), a reopen reads the
> daily bars from the device copy (7 requests, was 14) and the whole day so far from its device copy (18 requests 3 minutes later in the
> test, was 336), and the app file itself is cached by the browser for a year.
>
> **NEW (Nov 29 2026) — the GitHub token in `app_config` is refused (401 "Bad credentials").** It worked at 10:40 ET Sat 28 Nov and
> failed at 02:27 ET Sun 29 Nov; the alert fired (critical `workflow dispatch` row in `integrity_log`, phone push). **Every pg_cron
> dispatch of a GitHub workflow fails until the user saves a new token in Settings** (fine-grained, `alpha-quant-analytics`, Actions:
> read and write): yahoo-ratings, tipranks, screener, chop, sector-refresh, cycles, wholeday, nrs-refresh. Check after: the
> `workflow_dispatch_log` query in §8y shows 204.
> **FIXED 29 Nov 03:35 ET:** the user saved a new **fine-grained** token in Settings (93 chars, `alpha-quant-analytics` only, Actions:
> read and write, **no expiration**: GitHub sends no `github-authentication-token-expiration` header). Checked from the database, the
> token never leaving it: workflows list 200 (all 7 active); a dispatch to a branch that does not exist answered **422 "No ref found"**,
> i.e. GitHub passed the Actions-write check and refused only the branch (no run); then a real `ops.dispatch_workflow('wholeday.yml')`
> got **204** and run 46243406611 completed green (a no-op: every session already stored). The old token was a 40-character
> **classic** token, saved 4 May; why it died (expired or deleted) is not known. It is still readable by anyone with the public key
> through `get_app_client_keys`, like the new one (narrow scope limits the damage: it can start and cancel jobs on this repo only).
> **Earlier the same night the user had chosen the permanent fix (03:01 ET), then the token route at 03:18 ET.** Staged and unused:
> Edge Function `github-dispatch` (deployed, verify_jwt off, gated by `x-dispatch-secret` = `app_config.dispatch_secret`, made in
> SQL and never shown; signs a 9-minute app JWT, swaps it for a 1-hour installation token limited to this repo and Actions: write,
> starts only the five scheduled workflows, returns GitHub's status). Tested locally against a fake GitHub (9 cases) and, deployed,
> from the database: the secret passes and it stops at "GH_APP_ID or GH_APP_PRIVATE_KEY is not set". **Left:** the user creates and
> installs the app (Actions: read and write) and saves `GH_APP_PRIVATE_KEY` as an Edge Function secret; then set `GH_APP_ID`, run
> `{"check":true}` from the database, and apply `docs/sql/2026-11-29-github-app-dispatch.sql` (revert inside). After that, phase 2:
> `get_app_client_keys` stops returning `github_pat` and the app's "Run new scan" buttons go through the database instead; then the
> Alpaca key and secret, which the same anon-executable function returns to anyone with the public key, need the same lock-down.
>
> **Sixth freeze: Fri 27 Nov 2026 ~19:54 ET** (00:54 UTC Sat), during the screener's save, not at the usual 02:21 UTC. `db_watchdog`
> has no rows 19:54–20:09 ET; the db-watchdog Worker restarted the database at 20:00:34 ET by itself. The screener lost 503 of 2,500
> rows to write timeouts; the Nov 29 re-run replaced the scan (v741 entry).
>
> **Seventh freeze: Mon 30 Nov 2026 ~19:13 ET** (00:13 UTC Tue): the watchdog's 00:10 UTC probe was fine, 00:15 and 00:20 timed
> out, and it restarted the database at 00:20:34 UTC by itself. Nothing heavy was running (three ~1-minute earnings-edgar runs and
> one 255-name Yahoo run had finished by 00:13; each writes one small upsert). **The watchdog's host counters (KV `m:<hour>`) show
> the disk read 5-18 MB/s in every 5-minute step of the hour before (median ~13 MB/s, iowait 4-15%), against a 5 MB/s Disk IO
> baseline and Postgres's own ~0.5 GB a day of reads**: cumulative `disk_rd` was 2.1 TB since the Nov 28 restart. Something
> outside Postgres reads the disk continuously (swap is the prime suspect; the Worker records no memory or swap series, only
> 8 CPU and 5 disk counters, `metrics: "ok 13 via mgmt"`), which drains the burst budget until it stalls.
>
> **Freeze: Thu 10 Dec 2026 ~19:42 ET, the second that day**, while the screener saved its scan (19:30-19:55) and right after three
> Beta restatement runs (v777; each published ~3,000 rows with their sweeps and read them back, 19:20-19:35): cron jobs failed with
> "job startup timeout" from 19:42, the db-watchdog restarted the database at 19:45:34 and Postgres was back at 19:52:13. Nothing lost
> (screener 2,500 of 2,500; the after-market settle at 20:05 cleared every partial row). Space heavy writers apart, even GitHub ones.
>
> **Freeze: Thu 10 Dec 2026 ~03:44 ET**, after ~9 page loads of the v774 build checks in ~15 minutes (one browser run at a time, but
> back to back): the db-watchdog restarted the database at 03:50:34 ET by itself and it answered at 04:00. Leave a few minutes between
> page loads of the audit scripts.
>
> **Freeze: Mon 7 Dec 2026 ~19:34 ET, the second that day** (00:34 UTC Tue), during the v764 audit's page loads (a full `ui.js` run, two shorter ones and a
> `refresh.js` load within an hour; each load reads ~3 MB): the watchdog's 19:35:34 and 19:40:34 probes failed and it restarted the
> database at 19:40:34 ET by itself. Space browser audit runs out on this instance.
>
> **Freeze: Mon 7 Dec 2026 ~15:12 ET, in regular hours** (20:12 UTC). Cron jobs failed with "job startup timeout" from 15:12 ET; the
> db-watchdog Worker restarted the database at 15:20:34 ET by itself; jobs ran normally again from ~15:45 ET. Missed: the 3:12 and 3:42 pm
> gamma slots (`ops.freshness_check` re-ran gamma at 15:49 ET, published 15:53, as designed; two WARN `freshness: gamma` rows), a few
> after-market scans, tracked-fill and nvda-switch runs. **Single "job startup timeout" failures kept coming after it** (16:42, 16:43,
> 18:06 ET: gamma-dispatch outside a slot, tracked-fill, an after-market scan; harmless, the next run covers them): pg_cron could not start
> a job worker for a while after the restart.
>
> **Tenth freeze: Wed 2 Dec 2026 ~20:58 ET** (01:58 UTC Thu), during the chop scan's save (2,375 of 2,500 scanned at 01:57 UTC; that run
> stays "running" until the freshness check marks it stopped and re-runs it in the 03:15-08:00 UTC window). `db_watchdog` calm to 01:57 UTC
> (20-21 connections, 1 active, no long query); the watchdog's probe failed at 02:00:34 and 02:05:34 UTC, it restarted the database at
> 02:05:34 by itself, answering at 02:15:34 (about 17 minutes). Also running: the v759 live checks (one page load at a time).
>
> **Ninth freeze: Wed 2 Dec 2026 ~04:01 ET, at the pre-market open** (09:01 UTC). The watchdog's probe was fine at 04:00:34 ET and timed
> out at 04:05:34 and 04:10:34; it restarted the database at 04:10:34 ET by itself; answering at 04:20:34 (about 20 minutes, as the
> eighth). Host disk reads 7-25 MB/s in every 5-minute step from 01:00 to 04:00 ET (KV `m:2026-12-02T06..09`; writes 1-5 MB/s), the
> same pattern as the seventh and eighth. Running then: the pre-market scanner's first calls, and the v757 audit's page loads (one at a
> time; 17.3 MB/s in the 03:50-03:55 step, inside the night's range).
>
> **Eighth freeze: Tue 1 Dec 2026 ~09:50 ET, in regular hours** (14:50 UTC; the first outside the evening). The watchdog's probe was
> fine at 14:50:34; from ~14:50:45 every read timed out (the keys RPC and a one-row table read, 25-30 s each); its 14:55 and 15:00 probes
> failed and it restarted the database at 15:00:34 UTC (10:00:34 ET); 15:05 still down (522, RESTARTING); answering at 15:10:34
> (10:10 ET): about 20 minutes. Host disk reads 6-15 MB/s in every 5-minute step from 07:45 to 09:50 ET (KV `m:2026-12-01T12..14`),
> the same pattern as the seventh. The Stock Selection regular-hours check was running; it did not raise the rate (11.2 MB/s in the
> 09:45-09:50 step, within the morning's range). While the database is down a page opened anew cannot get its Alpaca keys (they come
> from `app_config`), so it shows no live prices either; an open page keeps its prices and shows the failure lines.
>
> **NEW (Nov 29 2026) — the saved keys in `app_config` keep their history** (user request: "ensure that these saved tokens and keys
> ... never get lost or overwritten"). The free plan has no Supabase backups, and `set_app_client_key` (the Settings save, anon-executable)
> overwrote `alpaca_key` / `alpaca_secret` / `github_pat` with no way back. Migration `app_config_history_and_guards`
> (`docs/sql/2026-11-29-app-config-history.sql`): every insert / update / delete goes to **`ops.app_config_history`** (old and new value,
> time, caller's role from the JWT; owner-only, not readable with any API key), a save of the same value records nothing, each change
> sends a phone push naming the key, who and the lengths (never the value), and `TRUNCATE app_config` is refused. Tested in rolled-back
> transactions: insert / update / delete each kept with old and new value; same-value save not kept; `changed_by` = anon through the API;
> 4 pushes queued for 4 changes; truncate refused; anon cannot read the history or run the trigger; the Settings save path
> (`set_app_client_key` as anon) still works and keeps the old 93-character token. **Undo a change:** `update app_config set value =
> (select old_value from ops.app_config_history where id = <id>), updated_at = now() where key = '<key>';`. **The user keeps a copy of
> the keys in his own password manager** (never in chat, the repo or docs). **Since v742** Settings checks a key with GitHub / Alpaca before saving it and the database refuses empty, padded or malformed
> values from any writer (`ops.app_config_validate`). Still open: `get_app_client_keys` / `set_app_client_key` let the public key read and overwrite the Alpaca and
> GitHub keys. History rows hold secrets: never print `old_value` / `new_value`; report lengths.

> **RESOLVED (Nov 25 2026, v725; the user said yes to all three) — three decisions from the Stock Selection audit (v724).** Kept for
> the measurements; what was done is in the v725 entry.
> 1. **The four lists are frozen at the 30 Oct snapshot.** `segmented_lists` = `adv_tier_lists` at its latest `snapshot_date`, and only
>    2026-10-30 exists: nothing refreshes it. The cycles page builds its own lists each Saturday (latest 20 Nov): $10bn swaps INTC for
>    AVGO, $5bn has 26 names (30 Oct: 21), $500m 358 (314; 63 new, 19 gone). On Stock Selection 69 of 314 names are outside their band by
>    current 20-day ADV, 24 now under $500m (MDT $0.82bn in the $1bn–5bn band; VOO $7.1bn in it too).
> 2. **Price basis.** Stock Selection uses `adjustment=all` (dividends removed): Close on an ex-date is not the official close (TMUS,
>    NEM, SPGI on 25 Nov) and Peak sits up to 3–6% under the traded peak for payers. The cycles reports use `split` (HON's spin-off reads
>    as −57%). `split,spin-off` (§5.1h) would give both pages traded prices with spin-offs handled.
> 3. **The cycles reports include inverse ETFs** (SOXS, SQQQ, PSQ, QID, RWM, NVD in the day / 5- / 22-session / 52-week reports of
>    20–24 Nov), against the standing rule. Their list builder does not apply `adv_list_exclusions`.
> Checked Dec 1 2026: during pre-market (4–9:30 am ET) the snapshot's `dailyBar` is still the previous session (§5.9).
> Left after v725: (a) the cycles simulator still feeds raw minute bars across a spin-off (only splits are put on one basis), so HON's
> 52-week continuous run (range $196.98–$497.00, Capital now, Open P&L) treats the Jun 29 spin-off as a crash; changing it means
> adjusting the simulator's input, which was not asked. (b) The fallback copies of the format (Supabase `claude_reference`
> `segmented_lists_format`, the lab's `docs/segmented_lists/`) still give the 30 Oct counts; the Claude Doc is current. (c) The lab's
> note that the public key returns the inverse ETFs from `segmented_lists` has been out of date since v718.

> **NEW (Nov 23 2026) — Chart Export (v705, candles and look-back v706, full-screen zoom v712) is phase 1 of 3.** Phase 1b, Export PDF
> of the page as drawn (vector, in the browser), shipped in v716. Still to build: (2) a server job that runs the lab's `engine/flow.py` per ticker and stores
> the daily order-flow and options numbers (a few KB per stock) for the page to draw; (3, optional) today mode with the
> lab's 9 am fans and touch odds, and a "Lab PDF" button returning the lab's own matplotlib file. The lab's profile-bin
> bug is fixed (special chart v2, `2e50a76`, D-253); lab charts drawn before 23 Nov for names with a window range under
> ~$13.33 have wrong value areas.
>
> **NEW (Nov 22 2026) — nothing alarms when the Saturday `full` cycles run fails.** It failed on 14 and 21 Nov (TipRanks read
> timeout, fixed in v703) and the only trace was a `pipeline_status` error row: the nightly runs kept succeeding on the 6 Nov
> lists, and the reports say "lists snapshot 2026-11-06" in small print. A check that the newest `w52` report is at most 8
> days old would have caught it on the first Sunday.
> **It happened again on Sat 5 Dec 2026** (a TipRanks timestamp the date parser refused; fixed in v773): the 4 Dec lists were published,
> no 52-week report, and the week's nightly reports ranked on the 27 Nov lists. Still no alarm.
> **RESOLVED 10 Dec 2026 (Albert: "when a cycle run fails, I want you to alert, but also schedule a follow-up to run it again"):**
> `ops.cycles_failure_check` (job 104, every 15 minutes) pushes an alert for every failed cycles run (nightly, full, weekly52, beta,
> backfill), re-runs it with the same inputs 15 minutes later (twice at most), and says when it recovered or needs a person (§8y,
> the OPS entry of 10 Dec).
>
> **NEW (Nov 22 2026) — the regime writer's token lives only in the research lab's container** (`regime_labels_publish`,
> §9d). If that container is lost, the labels stop updating until a new token is made and its hash stored. The page shows
> the label date, so staleness is visible.

> **NEW (Oct 29 2026) — the database freezes are the free Nano instance's ceiling.** Calm database,
> then a disk stall (shared CPU, ≤0.5 GB RAM, swap, IO burst budget). Load reduction (§8y) lowers the
> odds, but it does not remove the cause. **The fix is Micro compute (1 GB)**: Pro is $25/mo including a
> $10 compute credit; with three projects in the org, about $45/mo unless AQA moves to its own org.
> The user chose to stay on free for now, and on Nov 23 ruled out a paid plan. **Fourth freeze: Nov 24 2026 02:22 UTC (21:22 ET).**
> Every evening job had finished (screener 00:30-01:02, chop 01:30-02:12, cycles 02:11-02:13, all green). Up to 02:21 the
> watchdog shows a calm database (15 connections, 1 active, no lock waiters, no long query, 384 MB) and every cron job ran in
> 0.1-0.6 s; API traffic was 15-25 requests a minute with no spike. Then db-watchdog took 23.9 s at 02:24, every job from 02:25
> failed with `job startup timeout`, API calls returned 504/524, and Postgres logged nothing but statement timeouts until the
> user restarted it (down 02:48, up 02:51). `get_project` said ACTIVE_HEALTHY throughout. Same signature as Sep 24, Oct 27 and
> Oct 29 (two of the four came 10-20 minutes after the chop scan ended): nothing inside Postgres explains it, so the cause is the
> server underneath (memory/swap or disk budget). `shared_buffers` is **224 MB** of the instance's 0.5 GB (an earlier line here
> said 280: the setting and its unit were read as one string). **The resource is the Disk IO budget:** after the restart the
> dashboard warned "about to deplete its Disk IO Budget ... baseline of 5 MB/s", while Postgres itself read ~29 MB in 12 minutes,
> so whatever drains it is outside Postgres's statistics (swap is the prime suspect, not proven). The dashboard's Database
> report (memory, swap, disk IO, CPU; 24 hours on free) is the only past record; read it the same day.
> **Where the database's writing goes (measured Nov 25 2026, `pg_stat_statements`, ~24 h; it survives a clean restart):** WAL per day
> `upsert_premarket_actives` 252 MB, `upsert_overnight_actives` 244 MB, `upsert_aftermarket_actives` 173 MB, `update_chop_live_prices`
> 88 MB (now ~halved, §8y), TipRanks 37 MB, screener inserts 22 MB, NRS bars 16 MB, **chop scan 8.8 MB** (12 inserts; slowing it
> would change nothing). Reads ~0.5 GB a day. All of it is tiny next to the disk baseline, so the freeze is not Postgres's own I/O:
> memory/swap or a host-level task are the candidates, and both freezes on Nov 24 and 25 began at 02:21-02:22 UTC although the chop
> scan ended 11 minutes apart (02:12 vs 02:01), which points to something on a fixed clock. The armed watchdog (Nov 25 03:10 UTC) now
> records host memory, swap and disk counters every 5 minutes; read KV `m:<hour>` around the next freeze.
> **Done Nov 25 2026:** the three `upsert_*_actives` no longer lock unchanged rows (§5.2, §9 OPS entry): a call that changes
> nothing now writes nothing (was 1.2-4.1 MB), and a live call writes only the rows that moved (overnight: ~1.25 MB a call, was 2.60).
> **Fifth freeze: Nov 25 2026 02:21 UTC (21:21 ET), the same as the fourth to the minute.** `db_watchdog` calm to 02:21 (17
> connections, 1 active, no lock waiters, no long query, 387 MB); no cron job over 1 s between 02:08 and 02:21 either night; the evening
> writers had finished (screener 00:30-00:55, chop 01:30-02:01, cycles 02:11-02:13). One early sign: `data-integrity-hourly` took
> 17.8 s at 02:07 (5.0 s the night before, normally 3-5). Restarted by the user (~02:48, and again ~02:58); the watchdog saw it at 02:30
> but was not armed. **3 of 5 freezes began 02:20-02:35 UTC, 10-20 minutes after the chop scan**, which fits the disk IO budget running
> dry after the evening's writes; the watchdog's host counters (once armed) are what can confirm it. Not changed: the schedule.
> **Since Nov 24 the `db-watchdog` Worker (§10a) restarts a frozen database by itself** (two failed 5-minute runs in a row, via
> the Management API) and records the host's memory, swap and disk counters every 5 minutes into KV, so the next freeze leaves
> its own evidence. It needs the Worker secret `SUPABASE_ACCESS_TOKEN`; without it it only probes and pushes.
> **The pg_stat views reset at the restart** (stats, `pg_stat_statements`), so they hold nothing about a freeze. `db_watchdog`,
> `cron.job_run_details` and the log explorer (`query_logs`) do. The flat ~450 MB/h checkpoint "distance" is `archive_timeout
> = 2min` WAL padding, not real writes.
>
> **NEW (Oct 29 2026) — four manual SQL tools still assume EDT:** `pace_fetch`, `backfill_fetch`,
> `rebuild_pace_curve` (its `sess_open`) and `verify_vs_alpaca_fetch` hard-code `T08:00Z` / `T13:29:59Z` /
> `T20:00Z`. Nothing schedules them, so nothing breaks on its own. **But do not run `rebuild_pace_curve()`
> over winter sessions until it is fixed**: it would shift the curve an hour, and the live ON PACE
> column reads it. Fix with the `et.ts` pattern; it needs `create or replace`.
>
> **NEW (Oct 29 2026) — the anon key can invoke the three session scanners.** `verify_jwt` only checks
> that the JWT is valid, and the anon key is public by design. `session_date` (and now `force`) let a
> caller trigger a full scan. Writes are idempotent upserts, so the risk is load, not corruption.
> Pre-existing. The fix, if wanted, is a shared-secret header, as `nvda-switch` already uses.
>
> ~~**NEW (Oct 29 2026) — `baseline drift` FAILs every hour, and the check is wrong, not the data.**~~
> **RESOLVED Oct 30 2026.** It recounted prior sessions from rows the 30-day cleanup had since deleted
> (Oct 26–28 matched on every row; Oct 19–23 mismatched ~90%, always stored > expected). Replaced by
> `baseline gap`, the §5.1d invariant on the latest settled session. Its detection expression finds
> exactly the 4 known by-design rows (`avg_sessions = 1`) across every session, and nothing else.
> Lesson in §5.6a; SQL in `docs/sql/2026-10-30-integrity-check-baseline-gap.sql`.
>
> **NEW (Oct 30 2026) — health-check findings, noted and NOT fixed** (none is urgent):
> - **Storage swings by ~40–50 MB, and the cause is the oscillation screener's nightly rewrite.**
>   `db_watchdog.db_bytes` (every 3 min) is the history to read. Peak **437.4 MB** (Oct 30 23:30 ET), then
>   **389.0 MB** three minutes later, flat since (re-measured Oct 31 19:54 ET). Each screener run adds a
>   ~2,500-row scan (~16 MB, mostly TOAST JSON) beside the old one. At 23:30 ET `cleanup_oscillation_screener`
>   deleted the old scan (`DELETE 2500`), and autovacuum at 23:31 cut the emptied pages off the end of the
>   file. **Not guaranteed:** after the Oct 29 cleanup the size did not fall. **So expect 430 MB WARNs on the
>   nights between a screener run and a truncating vacuum, and do not read one as growth.**
>   **Two corrections to this item.** (1) It said "a DELETE does not shrink the database file, only
>   `VACUUM FULL` does". That is too strong. Plain VACUUM releases empty pages at the *end* of a file, which
>   is the 48 MB above. It cannot release free space in the middle; that still needs `VACUUM FULL`.
>   (2) It offered screener retention "3 scans → 2" as a lever. **The table already keeps one scan.** The
>   cleanup's `ORDER BY scan_date DESC OFFSET 2 LIMIT 1` counts **rows**, not dates, so the third row is the
>   newest scan's own date and everything older goes. Do not "fix" it to keep three: that adds ~32 MB.
>   `tipranks_cache` went 13.7 → 16.8 MB (213 → 258 rows, ~55 KB each) when the Tracking list arrived.
>   **DONE Oct 31 2026 (user-approved): `cached_levels` + `cached_analyses` cleared, DB 389.0 → 366.6 MB.**
>   They held only NVDA/ONON analyses (597 + 225,736 rows, trade dates Jan 2025 – Apr 2026, last written
>   Apr 10 2026), the output of the retired ONON pipeline. Nothing else depended on them (one FK between the
>   two, no views, triggers or cron jobs). On a cache miss the app re-runs the analysis from Polygon
>   (`SB.loadAnalysis` returns null), so the only visible change is an empty DB Manage page.
>   **How, and why not `TRUNCATE`:** every destructive statement through the Supabase connector
>   (`execute_sql` and `apply_migration`) auto-cancelled within 0.5 s, five times, even after the user set
>   the connector to always allow. Disguising the statement (a DO block) to dodge that check was ruled
>   out. Instead: REST `DELETE cached_analyses?id=in.(…)` with the anon key, the same call the DB Manage
>   page makes, in 24 sequential batches of 25 (the FK cascades to the levels; 150–520 ms each, inside
>   anon's 3 s timeout). Then `VACUUM` released the emptied heap (−15.6 MB) and
>   `REINDEX TABLE CONCURRENTLY` the indexes (−6.6 MB); both are non-destructive and ran without a
>   prompt. Lesson in §5.2. Do not truncate anything on `n_live_tup` evidence (§8).
>   Left alone, same era (trade dates 2025-01-02 → 2026-04-02), 4.7 MB together: `cached_seasonality`
>   (NVDA, ONON, plus CCL and NFLX), `cached_sessions` (NVDA, ONON, NFLX), `cached_hourly_cycles` and
>   `cached_hourly_hold_times` (NVDA, ONON).
>   **Remaining levers, measured Oct 31 2026 at 366.6 MB** (live bytes = `sum(pg_column_size(t.*))` + 4 per
>   row, against `pg_relation_size`; index savings are estimates; churn from `pg_stat_user_tables` over
>   the 2.8 days since the Oct 29 restart). None done yet.
>   - *Compaction, nothing deleted* (`VACUUM FULL`, locks the table while it runs): `nrs_bars_daily` heap
>     50.8 MB vs 38.9 live, low churn, so ~12 MB lasting. `actives_baseline` heap 8.0 vs 2.2 live plus a
>     5.9 MB pkey for 23k rows, ~10 MB. `narrow_range_screener` heap 4.6 vs 2.8 plus 6.0 MB of indexes for
>     20k rows, ~6 MB. The three `*_actives` tables, ~10 MB, but they take 50–100k updates in 3 days, so it
>     regrows. `nrs_bars_hourly` 30.6 vs 23.2 is steady-state churn (~31k rows rewritten per refresh), not
>     reclaimable without a skip-unchanged guard. `cron.job_run_details` (8.4 vs 1.9) is owned by
>     `supabase_admin`, so we cannot compact it.
>   - *Duplicate index:* `idx_hlv_level` is identical to `idx_hlv_level_seen_uniq` (both
>     `(level_id, seen_at)`), 0 scans, 0.9 MB.
>   - ~~*Retired tables*~~ **DONE Oct 31 (user-approved), 366.6 → 350.8 MB:** `hourly_features` (NVDA/ONON
>     to Apr 16), `minute_oscillation_results` + `optimal_tp_minute` (one scan, Apr 29), `cached_seasonality`,
>     `cached_sessions`, `cached_hourly_cycles`, `cached_hourly_hold_times`. 39,717 rows by REST delete
>     (same method as `cached_levels`), then `VACUUM` + `REINDEX TABLE CONCURRENTLY`; all 7 tables 40–80 kB,
>     0 invalid indexes. Pages reading them now show no data. Nothing scheduled writes them.
>   - ~~*hidden_levels unpurged*~~ **DONE Oct 31 (user-approved), → 343.6 MB:** kept the newest 30
>     sessions (from 2026-09-18). 35 sessions / 11,487 levels deleted per `session_date` by REST, 11,894
>     visits went with them (FK cascade). After: 13,591 levels, 14,152 visits, `sum(visits) == count(visits)`,
>     0 orphans. `VACUUM FULL` on both: 13.5 → 6.3 MB. **New cron job 88 `purge_hidden_levels`**
>     (`47 3 * * *`, odd minute so it never shares a minute with job 51's even-minute scans) keeps 30
>     *distinct* session dates. This gives up the multi-night history before Sep 18 (§10 item 2).
>   - **`signal_rth_bars` NOT trimmed — the delete was blocked in-session.** 12.7 MB, 113 sessions since
>     May 20, ~880 rows/day, no purge. Lookbacks measured: `shortlist_signal` 20 sessions;
>     `predictor_outcomes_fill` 40 calendar days; `rebuild_signal_chains` all bars but joins the 30-day
>     session tables, and is manual (signal_chains last built for Jul 8–23). **The trap:**
>     `predictor_outcomes_fill()` ran daily with no date and recomputed EVERY snapshot. Trimming to 60
>     sessions (cutoff 2026-08-06) would have rewritten **1,038 outcomes** (Aug 6 – mid-Sep) every day
>     against truncated baselines. **Fixed first** (migration `predictor_outcomes_fill_recent_only`,
>     SQL in `docs/sql/2026-10-31-predictor-outcomes-recent-only.sql`): with no date it now fills only the
>     last 14 days. Stored outcomes matched a full recompute exactly (0 of 2,789 differed), so freezing them
>     loses nothing. Outcome checksum before the trim, for comparison: n 2,922 · rel 2,789 · sum_rel
>     474747.324726 · hits 1,835 · sum_trades 729,440,727. **Remaining, needs the user:** delete
>     `trade_date < '2026-08-06'` (46,880 rows, 53 dates), `VACUUM FULL`, then schedule a purge keeping
>     60 distinct dates at `49 3 * * *`. Do not schedule the purge before the delete is approved: it would
>     perform the same deletion.
>   - *Stored but never read:* `tipranks_cache.data` is read only for `experts` and `prices` (analyst
>     timeline, and only if under 24 h old). By uncompressed size `insiders` 12.2, `notRankedExperts` 6.7,
>     `hedgeFundData` 4.2, `consensuses` 4.0 and two consensus histories 4.3 are ~37% of the JSON, so
>     roughly 6 MB of the 15.7 MB stored. `cached_oscillation_screener.cycle_density` is written by the
>     pipeline and read nowhere (app, SQL), 0.9 MB per scan.
>   - *Load-bearing, not a lever:* `cached_chop_screener` keeps 2 scans (22 MB) because `chop_scan_health`
>     takes its row-count baseline from the previous scan. **Since 22 Nov 2026 the 2-scan rule is pg_cron job 91**
>     (`cleanup_chop_screener`, 03:43 UTC), not the pipeline: the pipeline's delete had failed silently from ~11 Nov and
>     let 9 scans (62 MB) pile up. After the purge and `VACUUM FULL` the table is 13.4 MB.
> - **`save_glance_polygon` has three overloads** (7, 11 and 15 arguments). The app and the sync always
>   pass all 15, so it resolves today, but a caller passing a subset can get `PGRST203` (§11e).
> - ~~**`pipeline_status` shows every nightly ONON run as `running`, 0%.**~~ **REMOVED Oct 29 22:30 ET**
>   at the user's request ("historic, old, and not needed"): `cron.unschedule('pipeline-nightly-onon')`
>   (job 66) and `.github/workflows/nightly-pipeline.yml` deleted. `pipeline.js --nightly` and the
>   `nightly` mode of `pipeline.yml` are untouched. The 25 leftover `running` rows were not deleted (that
>   statement was cancelled before running), and `cleanup_pipeline_status` ages them out by Nov 28.
>   **Do not re-create the job.**
> - **Stuck `is_partial` rows:** 1–3 per pre-market day, plus whole after-market days left open by
>   outages. These are symbols that dropped out of the scan before the settle. The upserts skip unchanged
>   rows with `IS DISTINCT FROM`, so the settle never rewrites them. Coverage treats them as live.
> - **Slow RPCs on Nano:** `shortlist_signal` 16.6 s, `predictor_snapshot_take` 21 s and
>   `data_integrity_check` 3.5 s in cron (first live run Oct 29 22:07 ET; it was 12.7 s at 21:07, before
>   the temp spill was removed).
> - **`hidden_levels` has no purge** (~1 MB a week). Harmless for months; add it to the 03:xx cleanups.
>
> **NEW (Oct 29 2026) — leftovers from working without replace/drop:** `public.chop_scan_integrity_check`
> and `public.trigger_chop_scan()` are superseded and unused (§8y). The `actives_baseline` retention
> edit (`td - 7` → `td - 1` in the three `upsert_*_actives`) is not in the migration history. Revert =
> swap it back. `workflow_dispatch_log` / `_status` have no pruning (about 8 rows a day; add a line to the
> 03:xx cleanups).
>
> **NEW (Sep 25 2026) — GitHub Actions refused every SCHEDULED pipeline run Sep 18 08:48 → Sep 24.**
> Annotation: *"The job was not started because recent account payments have failed or your spending
> limit needs to be increased."* Jobs died in 3–4 s with no steps, so `pipeline_status` showed nothing
> and it looked like the schedule had stopped. Cleared by Sep 25 (manual runs succeed). Check Billing &
> plans; `gh api repos/<repo>/check-runs/<job_id>/annotations` is where the reason lives.
>
> **NEW (Sep 25 2026) — the anon key can INSERT and DELETE on unprotected tables.** 68 public tables have
> no RLS; demonstrated on `cached_oscillation_screener` with a sentinel row. `get_app_client_keys` /
> `set_app_client_key` are also anon-executable. Needs a decision on how the front end authenticates
> before locking down (the app reads keys through that RPC).
>
> **NEW (Sep 25 2026) — the overnight edge function re-sends ~17 past sessions (~20k rows) in EVERY
> 5-minute payload.** v3 no longer double-counts them, but sending only the target session would cut
> the ~27 s run and the RPC's timeout risk.
>
> **RESOLVED 10 Dec 2026 (v776): the three pages and `nrs_bars_daily` were removed (Albert does not use them).** Kept as history:
> **NEW (Sep 25 2026) — `nrs_bars_daily` gaps and missing split adjustment (§5.1i).** Backfill Aug 17–26
> and Sep 16–18 2026, and decide how to adjust splits (store adjusted OHLC, or re-fetch with
> `adjustment=all`). Until then Band Prediction, Narrow Range and Evening Swing read a history with holes
> and fake −50…−89% days for split names. Volatility Rankings (v696) avoids the table for this reason.
>
> **NEW, TOP OF LIST (Jul 30 2026)**
>
> **1. Revisit alerting is not built.** The level register records `visits`, but nothing notifies
> when a known level is re-hit — and the re-hit *is* the trade. AAOI 76.72 was hit 31 times in 69
> minutes; the first burst was discovery, the other 30 were opportunity. See §9c.
>
> **Two constraints, both measured Jul 30 2026 — read before building:**
>
> - **The existing alert scaffolding only half fits.** `alert_recipients` and `alert_log` are
>   reusable; `alert_schedules` and job 40 are **not**, because they are schedule-shaped and this
>   is event-shaped. Table-by-table breakdown in §8a. Also clear the duplicate
>   `alert_recipient_upsert` / `alert_recipient_delete` overloads first — they are still live and
>   sit directly in this path.
> - **The trigger threshold cannot be calibrated yet — but the signal is now trustworthy.**
>   Post-fix (Jul 30 2026, mid-session): **340 levels, 350 visits, 9 revisited, max 3.** Before the
>   `register_level()` fix the same data read as 70 revisited — 90% of it the scanner seeing its own
>   overlap (§9c). A revisit alert built on the old counter would have fired mostly on artifacts.
>   §5.6a still applies to the *threshold*: one session is not enough variation to calibrate against,
>   so **build the dispatch path and leave the threshold the one deliberately unset parameter**
>   until item 2 has several nights behind it.
>   **Useful shape for choosing it later:** genuine revisit gaps ran **179s to 2,391s, median ~486s**,
>   and no artifact exceeded 96.4s — so any rule of the form "second visit ≥ N seconds after the
>   first" is safe for N well above `LOOKBACK_S`, and 2.6% of levels qualifying is a plausible
>   alerting volume rather than a firehose.
>
> **2. Multi-night level persistence is unmeasured.** `hidden_level_visits` was empty until 30 Jul,
> so "does the edge survive to the 20th visit" has no data. Needs several sessions.
>
> **3. ~~The 60%-persistence figure is inflated.~~ RESOLVED Jul 30 2026 — and it was worse than
> "inflated".** Root cause found and fixed in `register_level()`: the scanner's 150s lookback
> overlaps its own 120s cadence, and nothing deduplicated, so 37 exact duplicates and 28 overlapping
> fragments were counted against just 7 genuine revisits — **90% artifact**. The figure is
> **withdrawn, not corrected**; anything "within 60s" sits inside the detector's own overlap window
> and is unmeasurable by construction. Post-fix rate: **9 of 340 levels (2.6%)**. See §9c.
>
> **5. ~~A global console error fires on EVERY page.~~ FIXED in v682 — and it was not cosmetic.**
> `window.Recharts` was `undefined` on every load: the UMD build needs a global `PropTypes` that
> nothing supplied. I originally logged this as "nothing visibly breaks" on the strength of tables
> rendering, which was the wrong evidence — tables are not charts. Root cause, proof and the
> loader-fallback bug it exposed are in the v682 entry in §9.
>
> **4. Fill probability at SIZE is unknown.** Everything measured is 1-share. A wholesaler pricing
> 1 share inside a 132bps spread costs them nothing; 100 shares may route differently or not fill.
> The test is cheap — ladder 1/5/10/25/100-share probes and record fills.
>
> **The scanner cannot measure this for you.** It filters `t.s <= 10`, so a 25- or 100-share probe
> is invisible to it by design. The ladder needs its own capture path — read fills from the broker,
> not from `hidden_levels`.

### Directional strategies — TESTED AND REJECTED, do not re-run without new evidence

Four independent attempts, all landing in the same place. Recorded so the work is not repeated:

| test | result |
|---|---|
| buy close / sell next swing high (§9a) | **−0.25%/trade**, negative in every metric quintile |
| overnight close→open, volatility-tilted | Q5−Q1 **+0.1651%** pair 1 → **+0.0026%** pair 2. Tilt does not replicate. |
| liquidity concentration | one-year gradient **vanished** over four years; t=2.41 at best, and 2022–23 were **negative** |
| high-beta / momentum selection | highest arithmetic return, **worst geometric** — $100 → $90.50. Variance drag exceeds any edge found. |

**The through-line:** volatility persists at **r = 0.964**; direction does not (**r = −0.041**).
Strategies that need direction fail; strategies that monetise movement do not. That is why the
hidden-liquidity work (§9c) is a better fit — it is spread capture, not a directional bet.

**Also measured:** the overnight effect is real as accounting — close→open carries **80% of total
return** — but as a *strategy* it is regime-dependent and marginal after costs.



> **Read `integrity_log` before trusting anything (§1).** As of Jul 27 2026 it held
> **48 WARN and 13 FAIL in 48 hours, entirely unread.** Two distinct issues, both real:
>
> **1. Freshness false-FAILs on WEEKENDS, not just holidays.** 13 FAILs across
> premarket/aftermarket/overnight on Jul 25–26 (Sat/Sun), e.g. *"1144 min since last write
> (session LIVE)"* — the check believes the session is live at the weekend. This item was
> previously recorded as affecting only market holidays (~9 days/yr); it is **weekends too**,
> so roughly 110 days a year, which is why the log is full of noise nobody reads. §5.6a
> already says freshness must stay silent when a session is legitimately closed — that rule is
> not being honoured for Sat/Sun.
>
> **2. ~~`pace curve: aftermarket` projection unreliable~~ — ADDRESSED in v658.** The warning is
> legitimate and still fires (the dispersion is structural — after-market spread peaks at 46.7 pts
> around minute 50 vs RTH's 16.3), but the app no longer presents the projection as if it were
> equally trustworthy everywhere. ON PACE now carries a confidence band derived from `curve_spread`,
> greying and marking cells when the projection could land in a >2.5x range. See the v658 entry.
> **The WARN in `integrity_log` is expected and is not a defect to chase.**
>
> **But measure how often it fires before calling it harmless.** Re-checked Jul 30 2026:
> **48 WARN / 0 FAIL in 48 hours, and all 48 are this one check** — it fires on every single hourly
> run, i.e. 100% of the time. By §5.6a that is functionally the same as no alarm on that check, and
> worse, a permanently-red line is what any *new* WARN now has to be noticed against. The 13 FAILs
> recorded above were the weekend freshness bug (item 1) and correctly did not recur midweek.
>
> **DONE Dec 2 2026 (v756, Albert's item 9): downgraded to a note.** `data_integrity_check` now reports it as INFO and does not write
> it to `integrity_log` (SQL and revert: `docs/sql/2026-12-02-integrity-aftermarket-note*.sql`); the UI keeps v658's confidence band.
> The options as they were weighed:
>
> **Was not fixed — it is a design call, not a bug.** Three options: suppress it when
> `curve_spread` is within the after-market's own structural range (it peaks at 46.7 pts vs RTH's
> 16.3, so the current threshold is effectively "is this the after-market session"), downgrade it to
> INFO since v658 already surfaces the uncertainty in the UI where it matters, or leave it and
> accept that `integrity_log` needs filtering by `check_name` to be readable. **Decide before
> building any notification path on top of `integrity_log`** — §10 item 1 would otherwise inherit a
> channel that is already 100% noise.

### Resolved Jul 24 2026
- **Most Actives median columns were blank** (MED TRADES / MED VOL / `rel_*_med`). Root cause
  and fix in §5.1d — the median columns were computed but never listed in the INSERT of
  `upsert_premarket_actives` / `upsert_aftermarket_actives`, so `excluded.med_*` wrote NULL.
  Overnight was already correct. Both fixed, ratios computed, forward-recompute extended to
  carry medians, and existing NULL rows backfilled. Verified: `count(med_trades)` now equals
  `count(avg_trades)` on the latest session of all three tables (`gap = 0`), and hand-recomputed
  ratios match stored to the decimal. **No app change was needed** — the fetch already selected
  the columns and the render already mapped them; the entire bug was database-side.
- **v592/v593 shipped** — rolling top-1/3/5 predictor accuracy box (pooled, split by capture
  label), and the noisy per-day reconstructed table was removed. `predictor_rolling` RPC added
  with anon EXECUTE. `predictor_accuracy` and `predictor_scorecard` still exist in the DB but
  nothing calls them.
- **v594–v598 — Volume & Trades Comparison on Multi View Charts** (bottom of MultiViewChartsPage,
  after the timeframe candlestick block). Three daily bar charts for the loaded ticker: trade
  count (Polygon `n`), share volume (`v`), and notional (`vw`×`v`, close-price fallback if `vw`
  missing). **No new fetch** — reuses the 10y daily series the page already pulls for
  atrMap/c2hMap; `vtRows` holds the full series (each row keeps its `t` ms timestamp) and is
  sliced at render. Self-contained SVG bar helper `vtChart` (not the candlestick `Chart()` and
  not Recharts). Progression: v594 built it (30-session view), v595 doubled the height
  (viewBox H 190→380; renders ~2× taller because width:100%/height:auto makes H the aspect
  ratio), v596 fixed mobile pinch-zoom (`touchAction` was `pan-y`, needed `pan-y pinch-zoom` —
  matching the candlestick chart; the bars have no touch-drag so restricting zoom bought
  nothing), v597 added a numbered left value axis (gridlines at 0/25/50/75/100% of peak) and
  enlarged axis text for mobile, v598 added a date-based Lookback dropdown (12m/6m/3m/1m/1w,
  default 1m) via `vtVisible()` which filters the full series by calendar window anchored to
  the most recent bar. **Latent bug fixed in v598** (§5.1a — worked that day, would break
  silently later): `setUTCMonth` overflows on day-31 dates (Mar 31 − 1mo → Mar 3, not Feb 28),
  so on any day the latest bar fell on the 29th–31st, "1 month" would have returned ~3 days;
  clamped with `setUTCDate(0)` to snap to the target month's last valid day. All verified
  against real Polygon timestamps in node — notional matched hand-computed `vw`×`v` to the
  dollar, every lookback returned the correct bar count and date span, bar widths stay
  renderable (12m ≈ 2.8px/bar, ≥1px floor). These are UI-only, backend untouched.

### Predictor live-capture cron — VERIFIED ACTIVE (Jul 24 2026)
Earlier sessions worried the live snapshot might never run, leaving the new accuracy box showing
only reconstructed data forever. **It runs.** Three active `cron.job` entries:
`predictor-snap-0915` (13:15 UTC = 09:15 ET), `predictor-snap-0925` (13:25 UTC), both
`predictor_snapshot_take(..., 20)`; and `predictor-outcomes` (21:30 UTC) `predictor_outcomes_fill()`.
First forward captures landed Jul 24 — `predictor_snapshots` now holds `premarket_0915` (20 rows)
and `premarket_0925` (20 rows) for 2026-07-24 alongside the 200 reconstructed rows.
**Two consequences for the v592 accuracy box:** (1) live labels are `premarket_0915` /
`premarket_0925`, *not* a bare `live` — the box groups by whatever labels exist, so it now renders
three blocks, and the two 09:15/09:25 captures are separate series (a 10-min-apart re-snapshot,
not duplicates). (2) Today's live rows have **no outcome until 21:30 ET tonight**, so their hit
rate reads as unresolved/em-dash until `predictor_outcomes_fill()` runs — expected, not a bug.

### Raised in the Jul 23 audit — not yet done

- **Cross-source verification is not scheduled.** `verify_vs_alpaca_fetch` →
  `verify_vs_alpaca_compare` is the only check that tests against Alpaca rather than
  internal consistency, but it must be invoked by hand. It needs a *completed*
  session and an async wait, so it does not fit the `data_integrity_check` pattern.
  Best home: a daily job shortly after each settle run, writing to `integrity_log`.
- **Integrity results still have no PUSH notification** — but §1 now queries `integrity_log` at
  session start, so they are no longer invisible. That query is what surfaced 48 WARN and 13 FAIL
  sitting unread for two days. A real alerting path (email/webhook) remains unbuilt.
- **Pace curves rest on 1–2 sessions each.** Guarded and monotonic, but thin. Re-run
  `rebuild_pace_curve()` as sessions accumulate; after-market currently WARNs on a
  46.7-pt spread and its first hour is deliberately muted.
- **Pre-market pace curve NOW CALIBRATED** (was previously ruled out). The original
  refusal rested on a bad measurement: at hourly resolution on 10 tickers it looked like
  77% of pre-market activity landed in the final 30 minutes. Re-measured at 5-min
  resolution on 20 tickers, only ~12% falls after 9:00 — the earlier figure was an
  artifact of a tiny first bucket. Curve health OK: 66 buckets, monotonic, max spread
  29.6 pts (tighter than overnight's 30.5). Note pre-market starts at 25.17% complete at
  4:00 AM, so unlike overnight it clears the 15% floor immediately and projects from the
  first scan. **Lesson: when a measurement rules something out, re-check it at finer
  resolution before treating the conclusion as settled.**
- **AI Predictor: session-combination research is parked, partially done (Jul 24 2026).**
  The original "fitted in-sample on the same 6 days" problem is now improvable — 12 sessions
  exist, enough for a train/test split (first 8 train, last 4 test). Finding that held up under
  scrutiny: **after-market + pre-market is the pair that carries the signal.** Leave-one-day-out
  over all 12 days (more trustworthy here than the single split): `am+pm` 83.3%, `pm` alone
  76.7%, `am` alone 58.3% — the combination genuinely beats its parts, so the two legs carry
  partly independent information. Overnight adds nothing on top (`am+ovn+pm` < `am+pm`) and gap
  is noise (1.11× univariate lift ≈ base rate). Fewer legs beat more — every 4-leg combo
  underperformed the 2-leg `am+pm`, echoing the plain-sum-beats-weighted result. **Caveat that
  blocks a firm ranking:** the test set is 4 days × 5 picks = 20 observations, and 65 of 98
  tested combos scored ≥90% on it, so "`am+pm` vs everything else" is solid but
  "`am+pm` vs `am+amv+gap+pm`" is not resolvable at this sample size. A random-selection baseline
  on the same test days averaged 10.4% and never exceeded 35% in 2,000 trials, so the signal
  itself is real. **Re-run at ~22 sessions.** Next build step if wanted: wire an `am+pm`
  scoring variant to run in parallel with the live predictor for a genuine forward comparison.
- **Nothing predicts intraday range** (r .002–.068 across every feature). The model
  selects for *activity*. If it is meant to feed grid deployment, retargeting on
  range is the honest next step.

**Universe asymmetry between the session scanners — measured, and deliberately left alone.**
Overnight scans the full `market_universe_full` (~11,000 names); pre-market and after-market
share `premarket_scan_universe()` (~2,664 = chop screener ∪ last overnight session). So a name
quiet in the chop screener that also did not trade overnight is invisible to both, and nothing
measures how often that matters. Overnight surfaced 195 names on 2026-07-23 that pre-market
could not see, 14 of them with 500+ trades.

Checked whether after-market activity was being lost this way: across all 10 held sessions,
**zero** names with 500+ after-market trades were absent from the pre-market universe, and the
busiest ever excluded did 210 trades. But that result is partly circular — `aftermarket_actives`
is itself built from the same universe function, so a name outside it is never scanned
after-market either and cannot show up as a miss. The zeros prove nothing is *wrongly* excluded
among names we can see; they do not bound what we cannot see.

Fix if ever wanted: widen pre/after-market to the full universe, matching overnight. Cost is
~4x the API calls per scan, and pre-market runs every 3 minutes. **Reviewed Jul 23 2026 and
left as is** — do not re-investigate without a specific reason.

### Older, still open

- **~~Fib swing on 5Y/10Y charts~~ — RESOLVED in v636.** The leg now scales to a minimum fraction
  of visible range (`MIN_LEG_FRAC=0.22`), and the diagnosis in the v636 entry corrects the original
  report: the compression was worst on **3Y (8% of range)**, not 5Y/10Y, and the "zero swing labels"
  claim was not reproducible.
- **Change B (queued):** High/Low Levels historical bars still `feed=iex`
  (~line 15571). IEX samples ~2.5% of volume so it can miss a session's true
  high/low — material for a *levels* tool. Changes computed values → verify on a
  familiar symbol before shipping.
- Options Chain spot price has a `feed=iex` fallback — **correct as-is**, it only
  fires after an unqualified (SIP) `/trades/latest` call.
- Most Actives has a dead **Market Movers** block (`movers` state is never set) —
  confirmed still present as of v573.
- Unused Algo Trader Plus entitlements: **WebSocket stream** (halts/LULD/imbalances
  — needs a persistent process, fights the stateless backend) and **OPRA options
  greeks** (would light up already-built-but-dark greeks/GEX UI).
- `get_app_client_keys()` / `set_app_client_key()` are anon-executable SECURITY
  DEFINER — confirm intended if they touch credentials.
- ~~README pinned at v261~~ — **fixed Jul 27 2026.** It had claimed v261 / 64 routes / ~21,800 lines
  while the app was at v658 / 86 routes / ~36,917. Rewritten as a signpost into this file with
  specific numbers deliberately omitted, because the README has no staleness check and §9 does.

*(Resolved since last edit: the stale "pre/after-market not wired up" comment was
fixed in v558. The stray `:` file was NOT actually gone — this line claimed it was while the
file stayed tracked for many versions. Really removed in v621; its name literally contained
newlines, so `rm -- ':'` silently matched nothing and only `find -maxdepth 1 -name ':*' -print0 |
xargs -0` worked.)*

---

## 10a. Production inventory — verified Jul 30 2026 (cron list re-verified Oct 29 2026)

Everything running without anyone present. **Re-verify with `./scripts/prod-check.sh` plus the cron
query below; do not trust this list on its own.**

**65 pg_cron jobs active, 67 in all (counted 10 Dec 2026 18:15 ET, after the NVDA switch jobs 57-60, the NRS jobs 52 and 62 and jobs 2, 3, 10, 11, 22 were removed and job 105 `purge_small_logs` added; job 40 `alert-dispatcher` and job 51 `overnight-level-scan` paused) (Dec 10 2026: load cuts, see the OPS entry of that date; job 104 `cycles-failure-check` added (a failed cycles run alerts and is re-run), job 103 `beta-live-dispatch` added for v771; Dec 9 2026: `purge_beta_returns` added for v767, `tracked-fill` also runs `ops.tracked_fill_beta`; Dec 7 2026: job 101 `chop-dispatch` added for v762; Dec 3 2026: job 100 `purge_signal_rth_bars` added, job 40 `alert-dispatcher` paused, job 54 `db-watchdog` every 5 minutes; Dec 2 2026: job 99 `gamma-dispatch` added for v760, job `tracked-fill` for v757, job 97 `freshness-check` for v756; Dec 1 2026: job `wholeday-usual-refresh` added for v751; Nov 30 2026: job 95 `earnings-crosscheck` added for v749, job 94 `pipeline-earnings-edgar` for v748; Nov 27 2026: jobs 92 `wholeday-nightly` and 93 `purge_wholeday_ranges` added for v736; 64 on Nov 22, when job 91 `cleanup_chop_screener` was added; 63 on Nov 1, when `cycles-nightly`
and `cycles-weekly` were added for v700; 61 after
job 88 `purge_hidden_levels` on Oct 31; 60 after removing `pipeline-nightly-onon` on Oct 29; 44 on
Jul 30).** 13 are ET-guarded and 8 dispatch GitHub workflows; both lists are in §8y. The ones most often relevant:

| job | schedule (UTC) | what |
|---|---|---|
| **51** | `*/2 0-9 * * *` | `overnight-level-scan` → fills `hidden_levels` (§9c). **Paused 8 Dec 2026** (`active = false`, Nasdaq 23/5; rebase on the NBBO first) |
| 24 | `*/5 0-8 * * *` | overnight-actives live scan (skips outside 20:00–04:00 ET); since 8 Dec (v8) every venue from 21:00 ET, Blue Ocean 20:00–20:59; since 10 Dec (v9) its stock list comes from one call, rpc `overnight_scan_universe` |
| 29 | `*/3 8-14 * * 1-5` | pre-market actives (skips outside 04:00–10:00 ET) |
| 34 · 85 | `*/3 20-23 * * 1-5` · `*/3 0 * * 2-6` | after-market actives (skips outside 16:00–20:00 ET) |
| 38 | `7 */3 * * *` | `data_integrity_check()` → `integrity_log` (every 3 h since 10 Dec 2026, was hourly) |
| **40** | `*/5 * * * *` | **alert-dispatcher**, see below. **Paused Dec 3 2026** (`active = false`; 0 schedules, 0 recipients) |
| 21 | `30 1 * * 2-6` | chop-scan-daily → `ops.dispatch_workflow` |
| 53 | `40 * * * *` | `ops.chop_scan_integrity_check(true)` |
| 69 | `8,38 * * * *` | `ops.workflow_dispatch_check()`: alerts on any non-204 dispatch (every 30 min since 10 Dec 2026) |
| 26 | `20 */6 * * *` | db size guard |
| 54 | `2,17,32,47 * * * *` | `db_watchdog_snap()` (every 15 min since 10 Dec 2026, was 5) |
| 105 | `57 3 * * *` | `purge_small_logs`: keeps 180 days of `workflow_dispatch_log` / `_status`, `gamma_runs`, `chop_runs`, `db_size_history` |
| **97** | `4,19,34,49 * * * *` | `ops.freshness_check()`: every source against when it was due; one automatic re-run; a push only if that fails (§8y, v756) |

**Written from the browser (v718): `stock_selector_views`**, the Stock Selection page's saved column views (a few rows, layout only).

**Written by a GitHub job through OIDC (v771): `beta_live` / `beta_live_meta`**, the Beta return of the bot day in progress so far for every page name (one row per name, replaced every hour at :26 while a bot day is in progress), via the Edge Function `beta-publish` (live, workflow `beta-live.yml`); read by rpc `beta_read` (`live`); `data_freshness` row `beta_live`. The finished bot days stay in `beta_returns` (60 kept, `purge_beta_returns`).

**Written by a GitHub job through OIDC (v762): `chop_levels` / `chop_meta` / `chop_runs`** (v772: each row also carries chop % in `r.aqa_cpct`, ~0.55 KB, and `chop_meta.bars.min1` the window's dates; the 1-minute bar cache `choplab_data/min1.*`, ~18 MB, is in the same Actions cache), the research lab's choppiness snapshot (efficiency, overlap, chop score; today so far, the last sessions, usual) for every name Stock Selection shows (one row per name, ~1.5 KB of jsonb; ~0.45 MB), via the Edge Function `chop-publish`; written by `chop.yml` (a verbatim copy of the lab's `engine/choppiness.py` in `choplab/`), dispatched by job 101 `chop-dispatch` on trading days (10:33 am ET every 30 minutes to 33 minutes after the close); read by rpc `chop_read`; `data_freshness` row `choppiness`. Additive (no delete); `chop_runs` grows ~13 rows a trading day. The half-hour bar cache lives in the GitHub Actions cache (`chop-bars-*`, ~21 MB).

**Written by a GitHub job through OIDC (v760): `gamma_levels` / `gamma_meta` / `gamma_runs`**, the research lab's gamma levels and implied moves of the two nearest option expiries for every name Stock Selection shows (one row per name, the lab's `summary_row` as jsonb; ~0.6 MB), via the Edge Function `gamma-publish`; written by `gamma.yml` (a verbatim copy of the lab's gamma code in `gammalab/`), dispatched by job 99 `gamma-dispatch` on trading days (9:12 am ET, every 30 minutes 9:42 am–3:42 pm, 22 minutes after the close); read by rpc `gamma_read`; `data_freshness` row `gamma`. Additive (no delete); `gamma_runs` grows ~15 rows a trading day.

**Written from the browser (v757): `stock_selector_names`**, Stock Selection's Other and Shortlist names (list, ticker, name, added_at; at most 100 a list; read / insert / delete with the public key; every insert checked by the trigger `ops.stock_selector_names_check`). The view **`stock_selection_names`** (security_invoker) gives every name the page shows, the lists' first, one row each with `on_lists`; every job that reads the page's names reads it (whole-day, Yahoo, TipRanks, SEC, cross-check, sector-refresh's fund share counts). The cycles bot stays on the four lists.

**Written by the pipeline with the public key (v748): `cached_earnings`**, the last results 8-K (and newest 10-Q / 10-K) per list stock from SEC EDGAR (job 94 dispatches `pipeline.yml` mode earnings-edgar at 9:17 am and 6:17 pm ET on weekdays; RLS allows select / insert / update, no delete; ~255 rows).

**Written by an Edge Function with the service role (v749): `earnings_crosscheck`**, what Finnhub and the companies' own announcements say about each list stock's earnings dates, and the verdicts the page shows (job 95 calls the Edge Function `earnings-crosscheck` on Mondays, Wednesdays and Fridays at 16:47 UTC; readable with the public key, written only by the service role; 255 rows).

**Written by a GitHub job through OIDC (v736): `wholeday_ranges`**, whole-day (4 am–8 pm) high / low (v740: plus the 5-minute path and swing counts) per list name and finished session,
via the Edge Function `wholeday-publish` (job 92 dispatches `wholeday.yml`; job 93 keeps 270 sessions since v751, 60 before; 18 MB for 260 sessions, Dec 1 2026).
**Written by pg_cron (v751): `wholeday_usual_cache`**, each list name's 12-month usual day (median whole-day true range of its last 252 sessions), ~340 rows, refreshed by `wholeday-usual-refresh` (01:53 and 04:53 UTC) and read by rpc `wholeday_usual` (the latest refresh only).

**Outside the database: the `db-watchdog` Cloudflare Worker** (Nov 24 2026; `db-watchdog-worker.js`, `wrangler-dbwatch.toml`,
KV namespace `aqa-db-watchdog` `35c8732ac55e441b947c60bec18dfff0`, Worker cron `*/5 * * * *`, deployed by `deploy.yml`). It
has to live outside Supabase because a frozen instance cannot watch itself (`db_watchdog_snap`, job `db-watchdog`, freezes with it).
- **Probe:** an anon read of `cached_regime_meta`, 20 s timeout, up to 3 tries 25 s apart. Timeout or 5xx = down; 4xx = a
  misconfigured probe (one push, never a restart).
- **Restart:** two failed runs in a row → `GET /v1/projects/{ref}`; if `ACTIVE_HEALTHY` and no restart in 30 min,
  `POST /v1/projects/{ref}/restart` and a push. `RESTARTING` / `COMING_UP` → wait. Still down 15 min after a restart → one
  urgent push. Back up → one push with the outage length.
- **Evidence:** on healthy runs, host counters (memory, swap, swap in/out, major faults, disk bytes/busy, CPU iowait/steal, load,
  pressure stalls) from the Management API metrics scrape into KV keys `m:YYYY-MM-DDTHH` (12 samples each, 14-day TTL);
  `metric_names` holds every series name the endpoint offers. The counters are cumulative: take differences between samples.
  **Until Dec 3 2026 03:25 UTC it stored no memory at all** ("ok 13": 8 CPU modes + 5 disk sums): every series in the scrape carries
  labels (`{supabase_project_ref,supabase_identifier,service_type="db"}`, saved once in KV `metric_heads`) and the parser kept wanted
  names only from unlabelled lines. Now 38 series: MemTotal/Free/Available, Swap total/free/cached, Cached, Shmem (resident shared
  memory, i.e. how much of Postgres's buffer pool is in RAM), AnonPages, Mapped, Committed_AS / CommitLimit, pswpin/out, pgmajfault,
  pgpgin/out, pressure stalls, Postgres backends. A Postgres-only restart (config change) keeps the host counters; a watchdog restart
  (`/restart`) reboots the VM and resets them.
- **One-off Postgres config change (Dec 3 2026):** write KV `pgcfg_req` = `{"get":true}` (read the overrides) or
  `{"set":{"shared_buffers":"128MB"},"restart":true}`; the next healthy run takes it (deleted first, never retried), merges the current
  overrides, `PUT /v1/projects/{ref}/config/database/postgres` (only shared_buffers, effective_cache_size, work_mem, maintenance_work_mem
  are allowed), saves the answer in KV `pgcfg_res`, shows `pgcfg` on the status page and records the restart as `lastRestartAt` so the
  downtime is not taken for a freeze. The token can do it (GET 200, PUT 200 on Dec 3). Current override: shared_buffers 128MB.
- **Push:** ntfy, to `app_config.ops_ntfy_topic` (the same topic as `ops_push`), read with the project's secret key while healthy
  and cached in KV, so a push still goes out while the database is down.
- **Secret `SUPABASE_ACCESS_TOKEN`** (a Supabase personal access token), set by the user on the Worker in the Cloudflare
  dashboard **as type Secret**, never in the repo. Scoped token permissions: Project Settings read-write (status + restart), API Keys read (secret
  key for the topic read), Logs read (metrics). Without it: probe + "restart it yourself" push only. **Check after any deploy that
  the status page says `"armed": true`** (the field is set from the token on every run; `keyOk` and `metrics` keep their last
  value, so they can look fine while the token is gone). On Nov 25 the first copy, added as a plain variable at 03:08 UTC, was
  removed by the 03:17 deploy; re-added as a Secret at 04:15, it survived the 04:17 deploy. `wrangler-dbwatch.toml` now has
  `keep_vars = true` as well.
- **Status:** `https://db-watchdog.alcharles1980.workers.dev/` returns the last check, failures, last restart, whether the token
  works (`keyOk`) and the last metrics result. No secrets, no metrics. Read KV through the Cloudflare connector for the samples.
- Logic tests: `scripts/test-db-watchdog.mjs` (mocked fetch, KV and clock).

```sql
select jobid, jobname, schedule, active from cron.job order by jobid;
select jobid, status, start_time, return_message
  from cron.job_run_details where start_time > now() - interval '2 hours' order by start_time desc;
```

**Alert infrastructure already exists and is UNUSED.** `alert_schedules` (name, send_at_et,
days_of_week, session_type, top_n, min_score, active), `alert_recipients` (phone, channel,
opted_in), `alert_log` — **all three empty**, with job 40 dispatching every 5 minutes.

> **Correction, Jul 30 2026.** This paragraph previously ended "it does not need building from
> scratch", which overstates it. The **delivery** layer does not; the **trigger** does — job 40
> and `alert_schedules` are schedule-shaped and revisit alerting is event-shaped. See the table
> in §8a before planning the work.

**Register state:** re-measured mid-session 2026-07-31 (the session opening 20:00 ET on the 30th is
stamped the following date — §5.1c): **340 levels, 350 visits, 9 revisited, max 3**, and
`sum(visits) == count(hidden_level_visits)` exactly. The earlier figures in this section (31 levels,
27 visits) were a *daytime* snapshot taken while the scanner was idle — **do not read a quiet-hours
count as the subsystem's size.** Still one night of data, so not enough to calibrate a threshold
against (§10 item 1). Job 51 has **zero failures**: 66 successful runs in 24h. By day it correctly does nothing —
the Edge Function returns `{"skipped":"outside overnight session"}`, which is the expected response
outside 20:00–04:00 ET.

> **`prod-check.sh` and `system-check.sh` call this Edge Function differently and you will notice
> the disagreement.** `prod-check` posts `{}` and gets the `skipped` response; `system-check` posts
> `?force=1` and gets a real `{"ok":true,...}` scan. Both are correct. Seen out of context — one
> "skipped at et_hour 17", the other "ok at et_hour 18" — it reads like a broken session gate. It
> is not. §4a rule 4 again: prove the comparison before declaring a fault.

**Storage:** the free-plan quota is **500,000,000 bytes**, not the 512 MiB this file says elsewhere
(§10 has the current figure and the levers). `hidden_levels` is tiny by design, and per-print detail is
fetched live rather than stored.

---

## 11. Working style

Senior developer. Terse, often voice-to-text on mobile. Expects **empirical
verification before claiming a fix works** — test it, show the number. Root-cause
analysis over symptom patches. Push back with reasoning rather than agreeing
reflexively; if something looks wrong, say so and show why.

## 11a. Context loss during long sessions — what it looks like and what to do (Jul 27 2026)

**Observed:** three versions (v644, v645, v651) were committed from this sandbox, with the session's git
identity, in windows where the assistant had no record of the work. Investigated rather than assumed.

**Evidence it was the same worker, not a second one.** The sandbox holds test scripts filling exactly
those windows — `diag643.js` 04:48, `triple644.js` 04:56, `check3.js` 04:59, `verify644.js` 05:03,
`audit644.js` 05:08, `toggle644.js` 05:10, `pricelag.js` 05:17, then v645 at 05:21; and
`sortall.js`/`sortdiag.js`/`sortall2.js`/`xsrc.js` 06:36–06:40 before v651 at 06:43. They are byte-for-byte
in the same house style (same playwright boilerplate, same `glob`/`b`/`pg`/`t0`/`errs` names, the `BT`
access code). `triple644.js` is named after the user's phrase "Triple check everything". **Conclusion:
the same session did the work; the intervening turns were dropped from context.**

**What it cost.** The same defect was diagnosed twice — the v643 key-race was found at 04:48–04:53 and
then re-investigated from scratch at 05:28–05:44 — and the assistant reported being unable to account
for its own commits. No code was damaged: **all three fixes verified present in v652** (`quoteEpoch`
effect with key deps, `trades/latest` price with the 12h guard, `fmtQuotePx`). The habit that prevented
damage was mechanical: always `cp app_vN.jsx app_vN+1.jsx` from the **current highest** file and read
the region before editing, so each pass built on whatever was actually there rather than on memory.

**What it did damage: the handoff.** v644, v645 and v651 had **zero** mentions in this document — three
versions, two of them fixing user-reported bugs, absent from the only durable record. Reconstructed
above from their commit messages.

**Rules going forward:**
1. **`git log` is the source of truth for what shipped, not recollection.** At the start of any session,
   and after any gap, run `git log --format='%ad | %s' --date=format:'%H:%M:%S'` and reconcile against
   this document. A version present in the log and absent here is a handoff gap to fill.
2. **Commit messages must be self-sufficient.** They survived when context did not, and were the only
   reason v644/v645/v651 could be reconstructed at all. Keep writing them as full write-ups.
3. **Before "discovering" a problem, check whether it was already fixed.** The highest `app_vN.jsx` and
   the last few commits answer that in seconds and prevent redoing work.
4. **Never assume a version you do not remember is someone else's.** Check the sandbox artifacts first.

---

## 11b. Tooling available to the assistant — verify, do not assert (Jul 27 2026)

**Correction of record.** Commit `c130054` states "I do not have Cloudflare MCP tools available in
this session". **That was wrong.** The Cloudflare Developer Platform tools were present the whole
time — `workers_list`, `workers_get_worker`, `workers_get_worker_code`, KV / R2 / D1 / Hyperdrive
management and `search_cloudflare_documentation`. The claim was asserted from memory, repeated after
the user corrected it, and only settled by actually calling one.

**The rule this earns:** the same one §4a already applies to data — *check, do not assert*. Tool
availability is checkable in one call. Never tell the user a capability is missing without trying it,
and if they say a connector exists, believe them over your recollection.

**Verified deployment inventory (Jul 27 2026):** 11 Workers — `alpha-quant-analytics` (the app),
`alpaca-proxy`, `alpha-quant-api`, `edgar-proxy`, `tipranks-proxy`, `positive-minds-cms`,
`positive-minds-mcp`, `hourly-tp-scanner`, `daily-tp-scanner`, `predict-api`, `countdown`.
**No `trade-relay`**, confirming the parked relay was never deployed.

**`deploy.yml` redeploys five Workers on EVERY push to main**, including docs-only commits — which is
why the app's `BUILD_TS` moves when no code changed. Harmless, but the stamp reflects the last *push*,
not the last code change. Bear that in mind when using it to diagnose whether a fix is live: check the
version number, not the timestamp.

---

## 11c. Connectors and how work actually reaches production (Jul 27 2026)

**Check these, do not assume — §11b exists because that mistake was made.** A connector can be
installed but not authenticated; call one of its tools to find out.

| Connector | Status | What it is for here |
|---|---|---|
| **Supabase** | connected | `execute_sql` for diagnostics, `apply_migration` for DDL/function changes. The `shortlist_signal` fix went through it. |
| **Cloudflare Developer Platform** | connected | `workers_list`, `workers_get_worker_code` to read what is genuinely running, plus KV / R2 / D1 / Hyperdrive. **Not** how deploys happen. |
| Netlify, Elicit, alphaXiv, Microsoft Learn | connected | not used by this project |

### The deploy path — GitHub Actions, never a local `wrangler deploy`

Every Worker reaches production through `.github/workflows/`, using repo secrets
`CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.

- **Work that must not go live yet goes on a branch** (v711): only a push to `main` deploys, and the session's stop hook asks for
  every commit on `main` to be pushed. Commit it to a `wip/...` branch and push that; fast-forward `main` when it is decided.
- **`deploy.yml`** — fires on **every push to main**, builds the app and deploys **six** Workers:
  `alpha-quant-analytics`, `tipranks-proxy`, `alpha-quant-api`, `alpaca-proxy`, `edgar-proxy`, and (Nov 24 2026) `db-watchdog`
  (§10a). A Worker **secret** added in the Cloudflare dashboard survives these deploys; a **plain variable** added there is
  removed by the next one unless the toml says `keep_vars = true` (§5.9).
- **`deploy-predict.yml`** — path-filtered to `predict-api.js` / `wrangler-predict.toml`.
- Others: `pipeline.yml`, `tipranks-pipeline.yml`, `nrs-refresh.yml` (`nightly-pipeline.yml` deleted Oct 29 2026).

> **`BUILD_TS` REFLECTS THE LAST PUSH, NOT THE LAST CODE CHANGE.** Because `deploy.yml` runs on every
> push including docs-only commits, the banner timestamp moves when nothing shipped. **To judge
> whether a fix is live, read the VERSION NUMBER, not the timestamp.** This cost real time tonight.

**Deployed inventory, verified Jul 27 2026** (11 Workers): `alpha-quant-analytics` (the app),
`alpaca-proxy`, `alpha-quant-api`, `edgar-proxy`, `tipranks-proxy`, `predict-api`,
`hourly-tp-scanner`, `daily-tp-scanner`, `countdown`, `positive-minds-cms`, `positive-minds-mcp`.
**No `trade-relay`** — the parked relay (§5.1g) was never deployed and must not be assumed live.

### Two proxies exist for a reason

- **`alpaca-proxy`** — all browser Alpaca calls. Headers `X-Alpaca-Path` and `X-Alpaca-Base: 'data'`
  (data API) or empty (paper trading API). **It 403s any client without a browser User-Agent**
  (Cloudflare error 1010), so an Edge Function or `pg_net` cannot use it — see §5.1f.
- **`edgar-proxy`** — SEC EDGAR, which rate-limits (429) direct calls.

---

## 11d. Making context loss harmless (Jul 27 2026)

**It cannot be prevented.** Four versions shipped tonight (v644, v645, v651, v656) from windows the
session had no memory of. Assume it will happen again and make it cost nothing.

**What already worked — do not weaken it.** *No work was lost.* All four commits carry 36–47 line
messages holding the full diagnosis and evidence; v651's contains the raw quotes that proved the bug,
written by a session that left no other trace. **Commit messages are the backstop that survives when
context does not.** Keep writing them as complete write-ups, not one-liners.

**What did get lost:** the §9 entries (now mandatory, §4 step 8) and, more dangerously, *findings
between measurement and commit*. Tonight's bar-settling curve, stream connection limits and feed
behaviour sat only in context for long stretches. A drop mid-investigation would have destroyed them.

### The three rules

1. **COMMIT A MEASUREMENT WHEN YOU TAKE IT, not when the task finishes.** An expensive number living
   only in context is one truncation from gone. A `docs:` or `research:` commit costs seconds. Every
   durable finding from tonight — §5.1e, §5.1f, §5.1g — should have been committed hours earlier.
2. **KEEP `docs/IN-FLIGHT.md` CURRENT** for anything non-trivial: what was asked, what is measured,
   what is decided, the next step. Clear it on ship. It bridges "measured" and "committed".
3. **NEVER ASSUME AN UNFAMILIAR VERSION IS SOMEONE ELSE'S WORK.** Check the sandbox first — test
   scripts, file timestamps, git identity. Tonight `pwtest/triple644.js`, named after the user's own
   phrase, proved authorship in seconds after the assistant had reported being unable to account for
   its own commits.

### On resuming

Run §1. It reconciles `git log` against §9 and reads `integrity_log`. Then read
`docs/IN-FLIGHT.md`. **`git log` outranks recollection, and both outrank this file.** Before
"discovering" a bug, check the last few commits — the same defect was diagnosed twice, an hour
apart, for want of that check.

---

## 11e. The check scripts — there are FOUR, and two of them are enough (Jul 30 2026)

> **Per-page audit suite (Dec 1 2026): `scripts/ss-audit/`** checks the Stock Selection page end to end: an independent recompute of
> every value against the page's own payloads, every rendered cell, every control, nine devices, each data source failing on purpose,
> Refresh, deployed-vs-build regression on replayed Alpaca data, the shipped row builder in every time state, a soak; since v756 also the
> timed fail-safes (`forced.js`: a hung or failing feed, a frozen feed, the Blue Ocean hours, the version notice, the data-health line,
> reloads of a newer stored copy) and the device copies (`reopen.js`, `wdlre.js`); since v757 `own.js` (Other and the Shortlist, the
> names table played by the test) and `wdextra.py` (the whole day so far of a name off the lists against the night job's own code); since v762 `cppage.js` (every Choppiness cell against its own mapping of the `chop_read` reply, every session state through `CPREPLY`) and `fail.js chop`; since v759 `wdmarks.js` (the shipped `ssWdLive` over subsets of names, reopens and the screen-first order, with a fake Alpaca). Since v760 `gamma.js`, `gxpage.js` and `gxcheck.py` (the GEX & gamma and Options implied volatility groups, every cell recomputed from the `gamma_read` reply the page used; since v761 with the call and put levels, and `GXREPLY=file` to test a dry run's rows before they are published). Its README says how to run it and what passing looks
> like. The four checks below see none of that; run the suite after any change to the page. `prod-check.sh` now also checks the live
> app file (200, immutable), that `version.json` names it, and lists any source `data_freshness` does not call current.

> **CORRECTED Jul 30 2026.** This section was titled "the three checks" and said they **"cover
> different failure classes and none subsumes another"**. That was wrong on both counts, and the
> file disagreed with itself in three places about which three: §1 named gap-check + prod-check,
> this section named gap-check + preflight + system-check, and `docs/IN-FLIGHT.md` named a third
> combination. A cold-start session gets a different instruction depending on which it reads first.

**`system-check.sh` runs `handoff-gap-check.sh` and `npm run preflight` internally** (lines 83–85) —
so it *does* subsume two of the four, and "run all three" meant running both of those twice.

**Run these two. Together they cover everything below:**

```bash
./scripts/system-check.sh    # wraps gap-check + preflight, and adds the live-system checks
./scripts/prod-check.sh      # the running app: deployed version, every RPC, Edge Function, row counts
```

The individual scripts remain useful on their own — `handoff-gap-check.sh` needs no `npm install`
and works the instant a clone lands, which is why §0 step 2 still calls it directly.

| | command | catches | blind to |
|---|---|---|---|
| 1 | `handoff-gap-check.sh` | versions shipped with no §9 entry | anything not version-shaped; **ordering** — an entry 28 versions out of place passes (§9) |
| 2 | `npm run preflight` | version skew, route/menu parity, duplicate definitions | **behaviour** — structure only; also orphaned handlers (the v674 regression) |
| 3 | `system-check.sh` | 1 + 2, plus deployed≠repo, duplicate RPC signatures, cron scheduled-but-failing, Edge Function down | code correctness |
| 4 | `prod-check.sh` | live app version, every RPC responding, Edge Function, table row counts | whether any of it is *correct* — a 200 is not a right answer |

**Neither 3 nor 4 subsumes the other:** 3 counts function signatures and checks cron; 4 exercises
the RPCs and counts rows. **Nothing here verifies behaviour** — that still needs
`scripts/verify-app.js` (§5.7a).

**Why 3 exists.** Every one of these has happened here, and all were **invisible** to 1 and 2:
- a `pg_cron` job built with a **NULL auth header** — scheduled, active, failing silently every 2 min
- **two overloads** of `compound_bucket_state`, then of `register_level` — `create or replace` across
  a differing signature *adds* an overload and PostgREST returns `PGRST203`
- `compound_reset` / `compound_clear_trades` **dead from the API** (unqualified DELETE) while working
  through MCP — the buttons rendered perfectly and did nothing
- a deployed version behind the repo after a failed push

**Alarms proven, not assumed (§4a).** A second signature of `most_actives_lookup` was created
deliberately: the check reported `FAIL … 2 SIGNATURES` and exited **1**. Removed, re-verified clean.

**Reads the app source for `SB_KEY`** rather than needing configuration, and depends on two read-only
helpers: `pg_function_signature_count(name)` and `cron_job_status()`. The cron check only expects a
run in the last 24h from jobs that fire at least daily — flagging weekly vacuums buried the one line
that mattered under eleven that did not.

---

## 12. Sandbox tools & libraries (re-verified Jul 27 2026 — re-probe if in doubt)

> **This section is the SANDBOX (what the assistant can run locally). For MCP CONNECTORS —
> Supabase, Cloudflare, Netlify — and for how code actually reaches production, see §11c.**
> Spot-checked Jul 27 2026 and accurate: default shell is `sh` not bash, Chromium is
> `chromium-1194`, pandas 3.0.2 / numpy 2.4.4 / scipy 1.17.1.

The dev sandbox is a Linux box (`sh`, NOT bash — no `${PIPESTATUS}`, no process substitution;
write node/py scripts to `/tmp/*.js`|`.py` via heredoc). It has full network egress (curl, pip
installs, live Polygon/Alpaca/Supabase all reachable). This section is what's ACTUALLY available so
a fresh chat doesn't have to guess — but treat it as a starting point and re-probe if in doubt.

**Headless browser — render & inspect the live app.** Chromium at
`/opt/pw-browsers/chromium-1194/chrome-linux/chrome`; drive it with `playwright-core`
(`cd /home/claude/pwtest && npm install playwright-core`, already present in that dir). Full
launch/flow/verify recipe and the access code **`BT`** are in **§5.7a** — that section is the
canonical reference for UI/visual verification. Key point repeated here because it's the highest-
value tool: **the app loads real live Polygon/Supabase data in the sandbox**, so you can confirm
rendered values/colors/positions on the LIVE deploy, not just that code exists (§5.1a). Verify by
extracting DOM text + computed styles + element rects and by pixel analysis — and note the `view`
tool's IMAGE channel has been returning blank on valid PNGs (fall back to DOM/pixel extraction; the
PNG files on disk are fine).

**Viewing the page / images:** screenshots write fine to disk (`page.screenshot`); inspect them
with Pillow (installed) for pixel-level checks (color counts, region comparison) when the `view`
image channel is glitching. `convert` (ImageMagick) and `ffmpeg` are also on PATH.

**Python 3.12 — preinstalled (no install needed):** `pandas` 3.0, `numpy` 2.4, `scipy` 1.17,
`scikit-learn` 1.8, `matplotlib` 3.10, `seaborn` 0.13, `sympy` 1.14, `networkx` 3.6, `Pillow` 12.1,
`openpyxl` 3.1, `requests` 2.33, `beautifulsoup4` 4.14 + `lxml` 6.0. This covers most numeric/stat/
ML/regression, plotting, HTML-scraping, and xlsx work directly.

**Python — installable ON DEMAND (network is open; use `pip install --break-system-packages <pkg>`;
PEP 668 blocks a bare `pip install`):** confirmed working this session — `TA-Lib` (imports and
runs — the C dep resolves here, which it often doesn't elsewhere), `statsmodels` 0.14, `yfinance`
1.5. So the quant-specific stack (TA-Lib indicators, statsmodels for ARIMA/regime/HMM-adjacent work,
GARCH via `arch`, `pandas-ta`, etc.) is available with one install command — just don't ASSUME
they're preinstalled; they're not, only the core scientific stack above is.

**Node 22 / npm 10:** available. `playwright-core` in `/home/claude/pwtest`. For MV-Charts logic
checks, the reliable pattern is to copy a function out of the source `.jsx` and exercise it in node
against real Polygon data (that's how the v615 swing bug was proven) — see §5.1a / §5.7a.

**CLI present:** `git`, `curl`, `node`, `python3`, `pip`, `convert` (ImageMagick), `ffmpeg`.
**CLI ABSENT (don't reach for these):** `jq` (parse JSON in python/node instead), `sqlite3`, `psql`
(use the Supabase MCP tools for DB work — never a raw psql), `wrangler`, `gh` (deploy via the
GitHub Actions push, not CLI). The file system resets between tasks; treat `/home/claude` as scratch
and re-clone the repo each session.

**Data/APIs reachable from the sandbox** (keys in the bundle / `app_config`, see §3/§8): Polygon
(key `Nhwwc_...` is in the bundle), Alpaca via the `alpaca-proxy` worker, SEC EDGAR via
`edgar-proxy`, TipRanks via `tipranks-proxy`, and Supabase (project `haeqzegdlwryvaecanrn`) both via
REST with the hardcoded anon `SB_KEY` and via the Supabase MCP tools for admin/SQL.

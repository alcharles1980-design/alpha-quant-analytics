# Stock Selection audit suite

Scripts that check the **Stock Selection & Opportunities** page (`#stockselection`) end to end. The page as a whole (rebuild, change,
backend inventory) is described by the skill `.claude/skills/stock-selection-page/`; its `references/verify.md` says when to run what. Built for the v754 audit (1 Dec 2026,
CLAUDE.md §9 v754); kept so the next audit is a re-run, not a rewrite. Every check has a positive control: a check that has only
ever passed proves nothing (§4a, §5.6a).

## Running

- **Run from a scratch folder.** Every script writes its output (captures, `expect.json`, screenshots) into the current directory.
  ```bash
  mkdir -p /tmp/ssa && cd /tmp/ssa && R=/home/claude/alpha-quant-analytics/scripts/ss-audit
  node $R/cap.js 1280 cap.json && python3 $R/check.py cap.json && python3 $R/fmtcheck.py cap.json && ZBACK=1 python3 $R/wdlive.py cap.json
  ```
- **Live or a build.** The browser scripts load the live site; with the argument `dist` they serve the build at the live origin
  (real Supabase and Alpaca reads), so a build can be checked before it is pushed. Since v756 the build is three files, `dist/index.html`
  (~4 KB), `dist/assets/app.<hash>.js` and `dist/version.json`; `lib.serveDist(page)` serves all three (the live site does not have the
  new app file). Python scripts read the newest `app_vN.jsx` (`lib.py`), as `build.js` does.
- **`page.route` turns the browser's HTTP cache off**, so the one-year cache of the app file can only be checked on the deployed site.
  IndexedDB works under routing (`reopen.js`, `wdlre.js` keep a browser profile between opens).
- **Playwright** is pre-installed in Claude's cloud workspace. If `require('playwright')` fails, run with
  `NODE_PATH=/opt/npm-tools/node_modules` (`lib.js` also tries that path and `~/pwtest`).
- **Keys** are read at run time from the app's `get_app_client_keys` and kept in memory; nothing prints them. Alpaca: GET only.
- **No writes.** Every browser script blocks Supabase writes, except `ui.js`'s saved-view test, which writes to `stock_selector_views`
  and deletes its rows at the end (check the table is empty after). Allowed POSTs are the read-only RPCs: `get_app_client_keys`,
  `wholeday_recent2`, `wholeday_usual`, `data_freshness` (v756), `gamma_read` (v760), `chop_read` (v762). **Add a new source's read to
  every script's list** (grep for `data_freshness|gamma_read|chop_read`): a blocked read captures the page's failure state, which the
  format and mapping checks pass (a blank cell formats as a blank).
- **Load on the database:** each browser run is one page load. Run them one after another, not in parallel (§5.2a).

## The scripts

| script | what it checks | passing looks like | time |
|---|---|---|---|
| `cap.js <width> <out.json> [dist]` | Loads the page, waits for every source, then in one moment dumps every row value (`__ssRows`), the history, the whole day so far, the live payloads of the pull the rows came from, and every rendered cell (text, hover, colour, opacity), headers, summary, status lines, footer. v757: `OWN_OTHER=AFRM,RGTI OWN_SHORT=NVDA,BBW` play the names table with those names (GET only), `SS_LIST=6` / `7` opens Other / Shortlist, so the next three scripts cover names off the lists. | `errs 0`, `blocked 0`, `rows 336` (or the list size, plus the names off the lists), `sw == cw` | 1-2 min |
| `check.py cap.json [--control]` | Independent recompute of every column from its definition: Python's own reads of the tables and its own Alpaca daily bars; the live inputs are the page's own payloads. | `mismatches` = only `wcs` (the whole day so far, checked by `wdlive.py`); `--control` reports each planted error | 1-2 min |
| `wdextra.py cap.json` (v757) | For names off the lists (no stored rows, so the page works the whole day out from the tape): the page's value against the night job's own `compute_session` for the same session, once it has finished. | `mismatches 0`; the raw extremes flag some (control) | seconds |
| `own.js [width]` (v757) | Other and Shortlist with the names table played by the script (GET / POST / DELETE, the database's answers): every refusal (not a ticker, on the lists, unknown to Alpaca, over the counter, inverse, the database's own), two good names, rows worked out like list names, only the new names' daily bars read and the band rows kept meanwhile, the whole day so far from 4 am, the Shortlist tags, remove / Undo, a reopen, the table failing (this device's copy). | `all checks passed` | ~4 min |
| `fmtcheck.py cap.json [--control]` | Every rendered cell against an independent formatter of the page's own value, with JS rounding (§5.5); colours by sign, greying, dated cells, header dates, the Stock links. | `mismatches 0`, colour classes 0, links all `ok` | seconds |
| `wdlive.py cap.json [raw]` | Whole-day current session true range (the session in progress) against the night job's own code (`wholeday/wholeday.py`) at the page's moment. Set `ZBACK=1` so the window ends on the last completed minute. `raw` = control (the 3-trades-or-$100k rule left out). In regular hours it takes the regular range the page used (`wdl.rows[t].regH/regL`, the captured pull's daily bar, which `check.py` checks) and checks that range two ways: inside a snapshot fetched now (`page_outside_fresh` 0), and between the 1-minute regular bars completed before the page's pull and those up to its minute (`minute_bounds`). `REGSRC=fresh` uses a snapshot fetched now instead (wrong while the session trades: it is newer than the page's). Since v764 the minute bounds stop at the session's close (calendar; 1 pm on early closes): run after the close, they took in after-hours bars and flagged 54 names that were right (7 Dec, 18:43 ET). | `mismatches 0`; `raw` flags many; in regular hours `page_outside_fresh 0` and `minute_bounds` inside except Form T prints (§5.9) | ~1-2 min |
| `wdmarks.js [app.jsx]` (v759) | The shipped `ssWdLive` (the whole day so far) with a fake Alpaca and a fake clock: runs over different sets of names (a run over some names, then all; after 8 pm; a name added at noon; a reopen from the device copy; every 7 minutes through the after-hours), each against a run from scratch and hand-worked figures; the names on screen handed over first; a later run asking only from where the last stopped. Run it on v758 as the control (it fails the subset and reopen cases). | `all 26 checks passed` | seconds |
| `gamma.js [app.jsx]` (v760) | The shipped `ssRow`'s GEX & gamma and Options implied volatility block on rows shaped like the lab's `summary_row`: distances from Last (and from the stored price without one), "flip crossed" both ways, an earlier run kept with its error (greyed), no row, a failed and a loading read, a missing second expiry, the schema's formats (strikes, $m, ET time), and the catalogue (25 columns, fold groups, the 21 in Standard). On v759 it fails (the control). | `all 26 checks passed` | seconds |
| `gxpage.js [dist] [out.json]` (v760) | The two groups on the page (All tab; `W=390` for a phone): keeps the `gamma_read` reply the page used, reads every row's cells with its Last in one evaluate, and checks the Standard order, the expiry date lines, fold headings, plain-words boxes, footer, no sideways scroll. Writes the capture for `gxcheck.py`. | `all 29 checks passed` (9 on a phone) | ~1 min |
| `gxcheck.py capture.json` (v760) | Every cell of the two groups worked out again from the captured reply and each row's Last with this script's own formatting (the page's rounding): text, raw distances, greying, the state / flip / net gamma colours, "flip crossed", a cell's own expiry date. `CONTROL=1` moves every Last by 1% (must fail). | `0 mismatches` | seconds |
| `cppage.js [dist] [out.json]` (v762) | The Choppiness group on the page (All tab; `W=390` for a phone): keeps the `chop_read` reply the page used, reads every row's Choppiness cells (both lines, hover, the top line's colour, greying) in one evaluate and checks them against this script's own mapping of the reply (Last session = today once complete, else the snapshot's yesterday; Previous day the one before; Current session today so far, or the latest session on a day with no session); the 8 Standard columns between Relative close → high and Last, no Back and forth column, date lines, fold heading, plain words, footer, colours one per band. `CPREPLY=file` plays a reply (every session state); `CONTROL=swap` maps Last session and Previous day the wrong way round (must fail). | `all 15 checks passed` (10 on a phone) | ~1 min |
| `unit.js [app.jsx]` | The shipped `ssRow` (built with `new Function`) under a fake clock in every time state: regular hours, after the close, both sides of a 1 pm early close, after 8 pm, a weekend, pre-market, a trade but no snapshot. Since v756 also the market state (`ssMkt`: pre-market, regular, after-hours, overnight, closed, early close, holiday and the night before it), the Blue Ocean hours, the Live line's levels (`ssLiveView`) and the expected last session. Run it on an older app file as the control. | `fails 0` (v756: 55 checks; v755: 33, the new cases skipped) | seconds |
| `ui.js [dist]` | Every control at laptop size: tabs, sorting on every column (three clicks, values read with the order), fold groups and their memory, the chooser, saved views, filter, Refresh, definitions, hidden tab, live pull, Back. `ONLY=A,B,...` runs some sections. | `fails 0` | ~20 min (the sort section clicks every column three times: 114 on 7 Dec); run it in the background with a time limit of 45 min, and read the summary line, not the exit code |
| `dev.js [dist]` | Nine devices (320 to 1920 px, both orientations): no sideways scroll, fold defaults, Market cap first, sticky header rows, frozen columns while the table scrolls. `ONLY=se320,lap1280,...` | `fails 0` | ~1 min a device |
| `fail.js [dist] [scenario,...]` | Each data source failing on purpose (lists, bars, one bars request, snapshots after the first pull, Blue Ocean, all live, calendar, share counts, regime, Yahoo, TipRanks, earnings, cross-check, whole-day ranges, usual day, tape): status lines, the Live line, the data-health line, footer, cells, page errors. | each scenario names what failed, `page errors 0`; one failed bars request recovers | 0.5-1.5 min a scenario |
| `forced.js <scenario> [live]` (v756) | The timed fail-safes, with a fake clock where needed: `hang` (a request that never answers: failed at 10 s, retried 5 s / 15 s / 30 s, red after 2 min, green when it answers), `err500` (the same with HTTP 500), `stall` (the feed answers with the same prices: red 2 min after the newest trade), `bowin` (Blue Ocean asked only 8 pm to 4 am ET and on the first pull), `version` (the "Newer version" bar and its reload), `health` / `healthdown` (data-health colours; `data_freshness` failing), `newer` / `busy` (a newer stored copy read again once, not while its job writes), `retryload` (a failed load read again at the next check), `barsmissing` (the last session missing from the daily bars), `usualver` (v757: the usual day's version as date/count: the same version not read again, a moved count read once). | `fails 0` in each | 0.5-4 min a scenario |
| `reopen.js` (v756) | Three opens with one browser profile: empty, from the device copy of the daily bars, and with that copy tampered (a split): requests, bytes, history identical to a full read. | open 2: 7 bar requests, history identical; open 3: the tampered name read in full | ~1 min |
| `wdlre.js [YYYY-MM-DD]` (v756) | The whole day so far kept on the device: fake clock at that session's 23:00 UTC with its stored rows hidden; open 1 (empty), open 2 (same profile, 3 min later, restored), open 3 (new profile, from scratch). | open 2 = open 3 on every name with far fewer requests; open 1 vs 3 differ (control) | ~3 min |
| `refresh.js [dist]` | Requests per source in the 45 s after one click on Refresh. | every source read once, TipRanks read again | ~2 min |
| `reg.js <width>` | The deployed page against the new build on the **same** Alpaca data (every proxy reply recorded, then replayed), every cell compared. Run before pushing. | only the intended cells differ | ~3 min |
| `phone.js [dist]` | On 320 and 390 px phones: the view bar, the column chooser, the Save as new box and the definitions fit the screen, every control inside it and at least 24 px tall; screenshots. | known: chooser rename boxes 21 px, view-name box 23 px | ~2 min |
| `soak.js [minutes] [dist]` | The page left open: heap after GC, DOM nodes, requests per minute by kind, whole day so far runs, Last moving, page errors. | heap and DOM flat, requests per minute flat, 0 errors | the minutes given |
| `contrast.js [dist]` | Text contrast (WCAG ratio) per kind of element, dark and light theme, phone and laptop; screenshots. | known: light theme gold and green 3.3-3.75 : 1 | ~4 min |
| `snapobs.py [SYMS]` | What Alpaca's SIP snapshot holds now: daily bar and previous daily bar dates, latest trade, minute bar. | (an observation) | seconds |
| `wdsplit.py cap.json` | The page's whole-day true range on stored sessions against the definition on stored prices, worst first (Alpaca's cent rounding around splits, §5.9). | differences only around splits, at most ~0.1% | ~1 min |

## Things to know

- `check.py` reads the page's own live payloads, so its recompute and the page refer to the same moment. Take the capture ~1.5 s
  after a live pull (cap.js does), never compare against quotes fetched later (§5.7a).
- Sorting checks must read the values and the order in the same moment: a 30 s pull moves prices in between (§5.7a).
- Before 9:30 ET the snapshot's daily bar holds the previous session (observed to 05:33 ET on 1 Dec 2026), so Today / Daily return /
  Last session are that session's and are dated so.
- The data-health line folds to "All data current" when every source is green and opens by itself when one is not: a probe that reads
  its rows must open it first (`forced.js` `healthOpen`). The Live line's level is in `data-ss-live`, the line's in `data-ss-health`.
- A fake clock (`addInitScript` replacing `Date`, offset in `window.__fakeOff` so a test can move it) drives the Live line's market
  states, the Blue Ocean hours and the 10-minute checks (`forced.js`); the prices stay the real ones of now, so a fake time hours away
  reads as old prices.
- `fail.js gamma` fails rpc `gamma_read`: the status line, the footer, the health row "Options gamma" red and every gamma cell "–" with the reason.
- The suite assumes the v754 column keys and row fields; when a column is added, renamed or redefined, update `check.py` and
  `fmtcheck.py` (their `--control` runs show whether the new rules can fail).

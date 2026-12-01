# Stock Selection audit suite

Scripts that check the **Stock Selection & Opportunities** page (`#stockselection`) end to end. Built for the v754 audit (1 Dec 2026,
CLAUDE.md §9 v754); kept so the next audit is a re-run, not a rewrite. Every check has a positive control: a check that has only
ever passed proves nothing (§4a, §5.6a).

## Running

- **Run from a scratch folder.** Every script writes its output (captures, `expect.json`, screenshots) into the current directory.
  ```bash
  mkdir -p /tmp/ssa && cd /tmp/ssa && R=/home/claude/alpha-quant-analytics/scripts/ss-audit
  node $R/cap.js 1280 cap.json && python3 $R/check.py cap.json && python3 $R/fmtcheck.py cap.json && ZBACK=1 python3 $R/wdlive.py cap.json
  ```
- **Live or a build.** The browser scripts load the live site; with the argument `dist` they serve `dist/index.html` at the live origin
  (real Supabase and Alpaca reads), so a build can be checked before it is pushed. Python scripts read the newest `app_vN.jsx`
  (`lib.py`), as `build.js` does.
- **Playwright** is pre-installed in Claude's cloud workspace. If `require('playwright')` fails, run with
  `NODE_PATH=/opt/npm-tools/node_modules` (`lib.js` also tries that path and `~/pwtest`).
- **Keys** are read at run time from the app's `get_app_client_keys` and kept in memory; nothing prints them. Alpaca: GET only.
- **No writes.** Every browser script blocks Supabase writes, except `ui.js`'s saved-view test, which writes to `stock_selector_views`
  and deletes its rows at the end (check the table is empty after).
- **Load on the database:** each browser run is one page load. Run them one after another, not in parallel (§5.2a).

## The scripts

| script | what it checks | passing looks like | time |
|---|---|---|---|
| `cap.js <width> <out.json> [dist]` | Loads the page, waits for every source, then in one moment dumps every row value (`__ssRows`), the history, the whole day so far, the live payloads of the pull the rows came from, and every rendered cell (text, hover, colour, opacity), headers, summary, status lines, footer. | `errs 0`, `blocked 0`, `rows 336` (or the list size), `sw == cw` | 1-2 min |
| `check.py cap.json [--control]` | Independent recompute of every column from its definition: Python's own reads of the tables and its own Alpaca daily bars; the live inputs are the page's own payloads. | `mismatches` = only `wcs` (the whole day so far, checked by `wdlive.py`); `--control` reports each planted error | 1-2 min |
| `fmtcheck.py cap.json [--control]` | Every rendered cell against an independent formatter of the page's own value, with JS rounding (§5.5); colours by sign, greying, dated cells, header dates, the Stock links. | `mismatches 0`, colour classes 0, links all `ok` | seconds |
| `wdlive.py cap.json [raw]` | Whole-day current session true range (the session in progress) against the night job's own code (`wholeday/wholeday.py`) at the page's moment. Set `ZBACK=1` so the window ends on the last completed minute. `raw` = control (the 3-trades-or-$100k rule left out). In regular hours it takes the regular range the page used (`wdl.rows[t].regH/regL`, the captured pull's daily bar, which `check.py` checks) and checks that range two ways: inside a snapshot fetched now (`page_outside_fresh` 0), and between the 1-minute regular bars completed before the page's pull and those up to its minute (`minute_bounds`). `REGSRC=fresh` uses a snapshot fetched now instead (wrong while the session trades: it is newer than the page's). | `mismatches 0`; `raw` flags many; in regular hours `page_outside_fresh 0` and `minute_bounds` inside except Form T prints (§5.9) | ~1-2 min |
| `unit.js [app.jsx]` | The shipped `ssRow` (built with `new Function`) under a fake clock in every time state: regular hours, after the close, both sides of a 1 pm early close, after 8 pm, a weekend, pre-market, a trade but no snapshot. Run it on an older app file as the control. | `fails 0` | seconds |
| `ui.js [dist]` | Every control at laptop size: tabs, sorting on every column (three clicks, values read with the order), fold groups and their memory, the chooser, saved views, filter, Refresh, definitions, hidden tab, live pull, Back. `ONLY=A,B,...` runs some sections. | `fails 0` | ~8 min |
| `dev.js [dist]` | Nine devices (320 to 1920 px, both orientations): no sideways scroll, fold defaults, Market cap first, sticky header rows, frozen columns while the table scrolls. `ONLY=se320,lap1280,...` | `fails 0` | ~1 min a device |
| `fail.js [dist] [scenario,...]` | Each data source failing on purpose (lists, bars, one bars request, snapshots after the first pull, Blue Ocean, all live, calendar, share counts, regime, Yahoo, TipRanks, earnings, cross-check, whole-day ranges, usual day, tape): status line, footer, cells, page errors. | each scenario names what failed, `page errors 0`; one failed bars request recovers | 0.5-1.5 min a scenario |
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
- The suite assumes the v754 column keys and row fields; when a column is added, renamed or redefined, update `check.py` and
  `fmtcheck.py` (their `--control` runs show whether the new rules can fail).

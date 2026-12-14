# How the page works inside

All in `app_vN.jsx` between the header comment `// ===== Stock Selection & Opportunities` and the end of
`function StockSelectionPage` (block lines 15684-18570 of `app_v796.jsx`, 2,887 lines). `scripts/extract_page.mjs` prints the exact range and
every outside helper it needs (21 at v775: `C`, `F`, `THEMES`, `CURRENT_THEME`, `SB_URL`, `SB_KEY`, `etIso`, `getETOffset`,
`getETHourFromMs`, `_etFmt`, `cxEt`, `cxAddDays`, `cxCandleWhen`, `cxDm`, `CX_ETF`, `CX_HR`, `CX_MON`, `CX_WD`, `sbRpcRetry`, and since
the Nasdaq 23/5 change (v765) `aqaLiveFeed` with its start date `AQA_235_MS`), and with `--out file.jsx` writes the block plus those
helpers as one file.
The app is React 18 without a bundler: `build.js` compiles JSX with Babel, the page uses `React.useState/useEffect/useRef` globals.

## Layers

1. **Constants** (`SS_*`): `SS_LISTS` (tabs: 1-4 bands, 5 All, 6 Other, 7 Shortlist), `SS_OWN` (limits of Other / Shortlist: 100 each),
   `SS_COLS` (240 columns at v783: key `k`, header `h`, group `g`, format `f`, definition `d`, plus `dk` date key and format-specific keys),
   `SS_GROUPS` (21 chooser groups, in order), `SS_FOLD` (19 fold-up groups; v780: `im` Options implied moves (lead `imx`), formats `imv` / `imm` / `imr`, row fields `imx*` / `iw1*`-`iw4*` built in `ssRow` from `gamma_read` (`aqa_wk`: per week start, end, days, sessions, own vol, vol to its close, source, note; `aqa_term`) and Last; `ssWeekSpan` writes a week's dates ("Mon 14 – Fri 18 Dec"), `ssXpWeekTi` its hover; v779: `ssSegs` / `ssMoveSeg` treat each run of one group, or a column in no group, as a segment the chooser and the open table headings move whole, and `ssAddAt` puts an added column at the end of its own segment: id, heading, short heading, lead column, members, and an optional `note`: a line under the heading
   while the group is open; `bt` (v774) and `po` (v775) have one), `SS_STD`
   (the Standard view: 160 column keys in order; v781/v782: Market cap, then Beta return, Optimal profit taker, Options implied moves and Price range, then the rest), `SS_INV_T` / `SS_INV` (inverse funds, by ticker and by name), `SS_BOND_T` / `SS_BOND` / `ssBondFund` (bond funds, v773), `SS_FUND`
   (ETF, ETV, ETN, ETS), the `SS_*_EXPLAIN` plain-words texts, thresholds (`SS_STALE_S` 300 s, `SS_SHARES_DAYS` 10, `SS_WU_MIN` 60,
   `SS_CP_TICK` 8, `SS_STALL_MS` 2 min, `SS_BAND_H` 40 px), `SS_OE_SRC` (Overlap / Efficiency keys → the lab's fields) and `SS_CPP_RK`
   (the Chop % keys ranked across the page, v772), `SS_WD_NIGHT` (the first session whose whole day includes the night, 2026-12-07; v766).
2. **Formatters** (`ssPx`, `ssSp`, `ssPc`, `ssCap`, `ssBig`, `ssInt`, `ssRg`, `ssStrike`, `ssGxM`, `ssDay`, `ssDmy`, `ssEtHm`,
   `ssAgo`, ...). Rounding is JavaScript's (`toFixed` on the binary value, `toLocaleString` on the shortest decimal); the audit's
   formatter copies both (`CLAUDE.md` §5.5).
3. **Pure computations**, all testable without a browser (the audit's `unit.js` builds them with `new Function` from the source):
   - `ssHist(bars)`: a name's finished daily bars into arrays `d, o, h, l, c, v, n, vw, dv` (dv = v × vw).
   - `ssRow(base, H, L, Y, T, G, M, CAL, W, WL, EA, WU, GX, CP, BT)`: **one row object per name**, every column's value plus its hover
     (`k+'Note'`), date (`dk`) and blank-cell reason. Inputs: list row, history, live, Yahoo, TipRanks, regime, market universe,
     calendar, whole-day rows, whole day so far, earnings, usual day, gamma record, choppiness record, Beta return (v767). Each input is `false` when its
     read failed, `null` while loading, missing when the source has nothing for the name, so every blank cell can say which.
   - `ssWdLive(E, env)`: the whole day so far of the session in progress (the night job's rule, ported line by line from
     `wholeday/wholeday.py side()`): extended-hours 1-minute bars (new minutes only), the tape only for candidate minutes, per-name
     read marks (`E.up[tk]`, `E.dn[tk]`), names on screen first, partial results every 2.5 s. Since v766 a `night` window
     (21:00-03:59 ET, the session's night from 9 pm the evening before; `ssWdSession` moves "so far" to the next session at 9 pm) with
     the 21:00 minute's TRF prints (exchange D, the 8-9 pm report burst) skipped. It does not yet build the 00:00 ET minute when
     Alpaca's bar is late (the night job does, v769).
   - `ssEarn`, `ssEarnAnnOk`, `ssEarnCheck`: the last and next earnings dates and the cross-check marks. **Shared with the Edge
     Function `earnings-crosscheck`**: `scripts/build-ssearn.js` copies them into `supabase/functions/earnings-crosscheck/ssearn.js`;
     preflight fails on a stale copy. After changing them: rebuild the copy and redeploy the function.
   - `ssMkt` (market state from the calendar: pre-market, regular, after-hours, overnight, closed, early close), `ssBoWanted` (Blue
     Ocean hours, 8 pm-4 am ET), `ssEnd()` (the end of the finished history: today until 8 pm ET, then tomorrow), `ssSortVal`.
4. **Status components**: `SsLiveLine` (live prices: green / amber / red / grey) and `SsHealthLine` (every source's date and level).
   **The explainer** (v770): `SS_XP_INTRO` (seven page notes: times, which day, prices, live and stored, reading a cell, colours,
   what it is not), `SS_XP_G` (each chooser group's plain-words text; the long ones are the `SS_*_EXPLAIN` constants, keeping their
   `data-testid`s `ss-tr-explain` ... `ss-ret-explain`), `SS_XP` (per column `{m: what it means, u: how to use it}`, written with
   `ssXp('k1 k2', m, u)` for families), `ssXpHow(d)` (a definition without its "called ... until vNNN" notes) and the memoised
   component `SsXpBox` at the foot of the page: closed by default behind a + (`ss-defs-btn`), opened it lists "Reading this page" and
   the 19 groups, each behind its own +; Open all / Close all (`ss-xp-all`), "Only this view (N)" (`ss-xp-scr`), a search box
   (`ss-xp-q`) that filters and opens. Its own state (it re-renders on its own; the page passes only `onKeys`, the view's columns and
   renamed headers as one string, and the theme). Each entry: `data-ss-def=key`, header, an "in this view" tag (with the renamed header),
   How it's worked out (`ssXpHow(SS_COLS[].d)`), What it means, How to use it. It replaced v718's "What the columns on screen mean".
5. **`StockSelectionPage(p)`**: state, loaders (effects), the row table, rendering.

## State (useState, at v773)

`lists` (segmented_lists rows + meta), `names` (Other / Shortlist rows), `hist` (per-name history), `live` (per-name trade, quote,
snapshot), `regm`, `anl` (Yahoo + TipRanks), `mu` (market universe rows), `wdm` (whole-day rows), `wdu` (usual day), `wdl` (whole day so
far), `earn`, `gam` (gamma_read), `chp` (chop_read), `bt` (beta_read), `rowsSt` (the built rows, committed in a transition), `cal` /
`calS` (session closes, from Alpaca's calendar), `fresh` (data_freshness),
`poke` (per-source reload counters), `stat` (per-source status text), `liveSt` (the live pull's state), `endKey`, `listO` (tab), `q`
(filter), `views` / `work` (saved views and the one being edited), `foldSet` (device), `winW`. Refs keep the device caches, the
whole-day-so-far engine state and retry counters.

## Loaders (one effect each; every read has a time limit and retries)

| loader | reads | when | on failure |
|---|---|---|---|
| lists | `segmented_lists` (select list, list_order, rank_in_list, ticker, name, asset_type, adv20_notional, avg20_trades, last_close, snapshot_date, window_start, window_end) | open, Refresh, freshness | keeps what is on screen or the device copy (`ss_lists`), retries 15 s and 45 s; with nothing known, no name counts as off the lists |
| own names | `stock_selector_names` | open, every 10 min, page shown | the device copy (`ss_names`) with a status line |
| daily bars | Alpaca `/v2/stocks/bars` 1Day, SIP, `adjustment=split,spin-off`, ~14 months, 3 workers | open, `endKey` moves, names added | first failure stops the workers and keeps the line; transient errors retried 0.6 s / 1.5 s; device copy in IndexedDB `aqa_ss/ss_bars` (a reopen reads from 5 sessions back; a name whose overlap differs, i.e. a split, is read in full) |
| live | Alpaca `/v2/stocks/snapshots` (SIP), `/v2/stocks/trades/latest` and `/quotes/latest` with `feed=boats` (8 pm-4 am ET, and the first pull). Nasdaq 23/5 (v765): Last = the newer trade; Bid / Ask 9 pm-4 am = the best of the SIP NBBO and Blue Ocean's book (never added; ATS quotes are not on the SIP); the Live line names the venue (`aqaLiveFeed`: Blue Ocean 8-9 pm, the SIP otherwise) | every 30 s after the previous pull ends, while visible; at once when shown again | retried 5 s, 15 s, then every 30 s; a shown trade only moves forward (the newer of SIP, Blue Ocean and what is shown) |
| share counts | `market_universe_full` (ticker, name, type, market_cap, shares_outstanding, shares_as_of, updated_at) | open, freshness | status line, cells say "could not be loaded" |
| regime | `cached_regime_labels`, `cached_regime_meta` | open, `endKey`, freshness | status line |
| analysts | `yahoo_ratings`, `tipranks_cache` (20 tickers a request, split on a 5xx); device copy `ss_anl2` 6 h | open, Refresh (forced), freshness | per source; after 3 single-ticker TipRanks failures the rest are not asked |
| earnings | `cached_earnings`, `yahoo_ratings` dates, `earnings_crosscheck` (one after another) | open, freshness | per source |
| whole-day | rpc `wholeday_recent2` {p_n: 22}, rpc `wholeday_usual` {p_n: 252} (both 15 s server limit, retried 1.5 s / 4 s) | open, `endKey`, freshness | status line; the whole day so far still runs (it needs the stored rows only to skip names) |
| whole day so far | `ssWdLive`: Alpaca 1Min bars + `/v2/stocks/trades` (SIP) for candidate minutes | every 30 s while visible, one run at a time; device copy `ss_wdl` (v3) | per name: "could not be read (Alpaca NNN)", last value kept for the session |
| calendar | Alpaca `/v2/calendar` (trading API) | open, `endKey` | 4 pm assumed, status line |
| gamma | rpc `gamma_read` | open, freshness (newer `ver`) | status line, every gamma cell says so |
| choppiness and chop % (v772: `r.aqa_cpct`, `meta.bars.min1`) | rpc `chop_read` | open, freshness | status line |
| Beta return | rpc `beta_read` (one JSON value: meta, the two newest stored bot days, one array per name and day; v771 `hsessions` + `hist` for the windows and `live` {meta, rows} for the bot day in progress) | open, freshness (newer `ver` = `beta_meta.published_at`, or v771 `beta_live` = `beta_live_meta.published_at`, every hour) | status line; every Beta cell says "could not be loaded" v775: each row also carries [22] upto (null on stored rows) [23] opt_pt [24] opt_net [25] opt_cyc [26] opt_why [27] opt_exp, hist [4] status [5] profit takers [6] returns [7] cycles of the optimal profit taker (~0.45 MB). |
| data health | rpc `data_freshness` | open, every 10 min while visible, page shown | amber "could not be checked" |
| views | `stock_selector_views` | open | localStorage copy; failed saves / deletes queued (`ss_views_pend`, `ss_views_gone`) and replayed |

`reload` (Refresh) re-runs every loader once; `poke[src]` re-runs one source when `data_freshness` reports a newer stored copy (`ver`)
and its job has stopped writing (`busy` false), or when its last load failed. The ticker list is memoised on the names'
content (a new array with the same names must not restart the effects: `CLAUDE.md` §5.6).

## The rows and the table

Rows (v768): one effect builds every name’s row with `ssRow(...)` in **8 ms slices** (yielding through a `MessageChannel`), keeping a
per-name cache keyed on that name’s inputs plus the minute, so a live pull rebuilds only the names whose data changed; then
`ssOeRanks` ranks the Overlap / Efficiency and Chop % figures (`SS_OE_SRC`, `SS_CPP_RK`) across the page names,
(`row.oeBond` names are left out of the ranks, greyed and sorted last: a bond fund by `ssBondFund`, which v773 keeps off the page
anyway, or a name whose day spans a cent or two, `row.cpTick`: usual overlap ≥ `SS_CP_TICK`), `window.__ssRows` is set and the result is committed with
`React.startTransition` (`rowsSt`; "Working out the table…" until the first one). A failed build shows a status line. Then
`rows of the tab` → filter (`q`) → sort (`ssSortVal`, three clicks: desc / asc / list order; a text column, or one marked `asc`, asc first;
blanks last both ways; ties by list rank from the `rankOf` map, never by copying rows; the Beta return columns sort by the return %,
Relative by its ratio, never by the cycles under them, pinned in `ssSortVal`, v774) → render through the memoised row component
`SsTr` (re-renders a row only when its row object, position, columns, header dates, theme or frozen widths change; the live and
whole-day-so-far loaders keep the old objects when nothing changed so unchanged rows stay the same object). render. Columns come from the view (`work` or the selected saved view or `SS_STD`), filtered by
`SS_BYK` (a removed column in a saved view is dropped). Fold groups: a run of two or more adjacent columns of one `SS_FOLD` group gets a
heading cell with Fold / Expand; a tap anywhere on it folds or opens the group except on its buttons (open: the ◂ ▸ segment moves, v779, sit
beside Fold at the right end since v783, so the middle of the heading stays a fold target; they stop the tap from reaching the heading) (and, open, the group's `note` line under the heading: width 0 + min-width 100% so it never widens the
columns, ending in … if they are narrow; v774); folded leaves the lead column; the state is per device (`ss_fold`), default folded on a phone
(`ssPhoneScreen()`: the screen's shortest side under 600 px). Two sticky header rows (the heading row 40 px high, never wraps), `#` and
Stock frozen. Each header carries its definition as `title` and, for dated columns, the most common date among the tab's names
(`DK[dk]`); a cell whose own date differs shows it in gold.

`renderCell` switches on the column's format `f` (38 formats at v773; `references/columns.md` gives each column's): numbers (`int`, `big`,
`cap`, `px`, `usd`, `p0`, `p2`, `sp1`, `susd`, `x2`), prices (`last`, `lastt`, `quote`, `spread`, `hl`, `peak`, `prange`), two-line cells
(`hlp` high / low / range, `mav` distance over the average, `chp` / `chd` close → high, `oe` an overlap or efficiency figure coloured by its page rank (v768; was `cps` / `cpu`), `cpp` a chop % coloured by its page rank (v772),
 `gpx` distance over a gamma strike, `pm1` implied move over its $ range, `vote` count over share, `tgt` distance over
target, `btr` Beta return after fees over its cycles, `btw` a window's average daily Beta return over its cycles a day (v771), `por` an optimal profit taker over its return · cycles, gold at 0.5% / 3%, `pow` a window's average optimal profit taker over the average return · cycles a day (v775)), words (`txt`, `toplist`, `reg`, `shift`, `gst`, `rating`), and `gmu`, `ivp`, `edate`. After the switch, every blank cell (`–`) gets a hover: its group's miss text or the row's `k+'Note'` (v764: no blank cell
without a reason).

## Other and Shortlist (v757)

`stock_selector_names` (list 'other' | 'shortlist', ticker, name, added_at): read, insert and delete with the public key; every insert
checked by the trigger `ops.stock_selector_names_check` (format, Alpaca's form of the ticker, on the lists → refused for Other with the
band named, inverse funds, bond funds (v773: `adv_list_exclusions` reason 'bond fund…' or the fund name rule; message "Not added: X is
a bond fund, and bond funds are left out of every list."), 100 a list). The page checks first (format, already there, on the lists, inverse, bond fund), then Alpaca's asset check
(`/v2/assets/{sym}`: us_equity, active, not OTC), then the database. Rows of names off the lists come from the same `ssRow` (band "Other"
or "Not on a list"); only the new names' daily bars are read. `ops.tracked_fill` (every 15 min) starts the jobs that fill a new name's
stored figures within about an hour.

## Live line and data-health line (v756)

Since v787 both lines, with the red / grey failure lines (`statusLines`), sit in `ss-health-block` under the table and above the view box (`ss-views`); the list summary line (`ss-summary`) stays above the table. `how.js` checks the order.

- **Live line** (`data-testid="ss-live"`, `data-ss-live` = level): green "Live · time · updated N s ago"; amber after a failed pull
  (what failed, next try); red after 2 min of failures or no fresh trade (`SS_STALL_MS`); grey when the market is closed. Judged on the
  newest trade across all names.
- **Data-health line** (`ss-health`): one row per source from `data_freshness` plus the page's own sources (daily bars, calendar),
  folded to "All data current", opening itself when something needs a look.
- **New version bar**: `dist/version.json` names the live app file; "Newer version: tap to update" when it differs (every 10 min).

## Time rules

- Every time is ET through `Intl` (`cxEt`, `etIso`, `getETOffset`); never a fixed offset.
- A session is **finished at 8 pm ET**. `endKey = ssEnd()` is recomputed on every live pull and on `visibilitychange`; the history,
  regime and analyst loaders depend on it, so a page left open overnight reloads (v724).
- "Today" = the snapshot's daily bar's session; "Previous day" = the session before Today (not "the last finished session", which
  is today after 8 pm: v720). Before 9:30 am the snapshot's daily bar is still the previous session (`CLAUDE.md` §5.9).
- Early closes (1 pm) come from the calendar; the session ends at 5 pm on those days.
- Stored whole-day rows exist for finished sessions only; the session in progress comes from `ssWdLive` until the night job's row
  (about 8:23-8:30 pm ET) takes over. From the session of Mon 7 Dec 2026 a session's whole day starts at 9 pm ET the evening before
  (the exchanges' night session; v766); a night extreme is labelled "overnight" with its time (`ssWdWhere`).
- Beta return's bot day runs 8 pm ET the evening before to 8 pm ET; Last session = the newest stored bot day, Previous day = the one
  before it, the same two for every name (from `beta_read`'s `sessions`). v771: the window columns average the daily returns of the
  newest 20 / 10 / 5 / 3 stored bot days (`hist`; a window needs every day stored with bars, days under $250 in use left out of the return);
  Current day = the bot day in progress (`ssBotDay(now, CAL)`: the trading day whose bot day holds now) from `live`, or when none is in
  progress the last one (stored once the nightly run has it, else its last hourly row); Relative = Last session ÷ 20 days. One helper,
  `btSet`, fills the three day columns from a stored or live row.
- v775 Optimal profit taker: the same rows carry [23] `opt_pt`, [24] `opt_net`, [25] `opt_cyc`, [26] `opt_why`, [27] `opt_exp` ([22] is
  `upto` on live rows, null on stored ones); `poSet` fills Last session / Previous day / Current day from them (`row[k]` = the profit
  taker, `k+'R'` its return %, `k+'C'` cycles, `k+'E'` at the edge of the range); the current day reuses the row Current day beta
  return chose (`btCs`). The windows read hist [3] status ('-' no row, 'e' no bars, 'n' not worked out, 'u', 'z', 'r'), [4] profit
  takers, [5] returns, [6] cycles (the loader keeps `a.slice(1)`): every day stored with bars and worked out; days without a best left
  out, blank when more than half; Relative = last session ÷ 20-day profit taker. Every `po` header sorts by the profit taker.

## Device storage

localStorage (`ss_list`, `ss_fold`, `ss_lists`, `ss_names`, `ss_anl2`, `ss_views*`), IndexedDB `aqa_ss` (`ss_bars`, `ss_wdl`). Every
access in try/catch; the page works without them.

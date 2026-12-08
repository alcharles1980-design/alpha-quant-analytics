# Stock Selection: column catalogue

Generated from `app_v764.jsx` by `scripts/catalog.mjs` (189 columns, 113 in the Standard view, 14 fold groups). Do not edit by hand: change `SS_COLS` / `SS_STD` / `SS_FOLD` in the app and run the script again.

**Std** = position in the built-in Standard view (blank = chooser only). **Fold** = the fold-up group (`SS_FOLD` id; lead = the column left
when the group is folded). **f** = the cell format (`renderCell` switch in `StockSelectionPage`). **dk** = the row key holding the date shown
under the header. Extra keys: `hk`/`lk` high and low keys of a two-line price range, `mk`/`vk` moving average and distance keys, `pk` the price
key of a gamma level, `n` the window length, `hn` the hover name.

## Standard view, in order

`mcap` · `watr20` · `watr5` · `watr3` · `wtrprev` · `wtr` · `wcs` · `wrtr` · `adv20` · `adv5` · `adv3` · `dvprev` · `dvol` · `rvol` · `tr20` · `tc5` · `tc3` · `tcprev` · `ntr` · `rtc` · `wch20` · `wch5` · `wch3` · `wchprev` · `wch` · `wrch` · `cp20` · `cp10` · `cp5` · `cp3` · `cpprev` · `cpls` · `cpcs` · `cpu` · `last` · `frompeak` · `rg252` · `rg126` · `rg63` · `rg20` · `rg5` · `rg3` · `rgp` · `rgt` · `mv200` · `mv100` · `mv50` · `mv20` · `mv10` · `mv5` · `mv3` · `r252` · `r126` · `r63` · `r20` · `r10` · `r5` · `r3` · `rprev` · `rls` · `reg` · `regd` · `wrx1` · `wrxl` · `gxs` · `gxf` · `gx1` · `gx2` · `gx3` · `gxc1` · `gxc2` · `gxc3` · `gxp1` · `gxp2` · `gxp3` · `gxn` · `g2s` · `g2f` · `g21` · `g22` · `g23` · `g2c1` · `g2c2` · `g2c3` · `g2p1` · `g2p2` · `g2p3` · `ivn` · `ivsd` · `ivst` · `iv2` · `iv2sd` · `iv2st` · `enext` · `elast` · `yr` · `yan` · `yab` · `yah` · `yas` · `ytg` · `yup` · `yalo` · `yahi` · `trr` · `tpn` · `tpb` · `tph` · `tps` · `trt` · `trup` · `tplo` · `tphi`

## Fold groups

| id | heading | lead | members |
|---|---|---|---|
| vol | $ volume ($ vol) | adv20 | adv20, adv5, adv3, dvprev, rvol, dvol, adv20l |
| tc | Trades (Trades) | tr20 | tr20, tc5, tc3, tcprev, rtc, ntr, trades20l |
| wd | Whole-day ATR (WD ATR) | watr20 | watr20, watr14, watr5, watr3, wtrprev, wtr, wcs, wrtr, watr20d, watr14d, watr5d, watr3d, wtrprevd, wtrd, wcsd |
| ch | Close → next-day high (C→H) | wch20 | wch20, wch5, wch3, wchprev, wch, wrch, wch20d, wch5d, wch3d, wchprevd, wchd |
| cp | Choppiness (Chop) | cp20 | cp20, cp10, cp5, cp3, cpprev, cpls, cpcs, cpu, cpa20, cpa10, cpa5, cpa3 |
| px | Price range (Range) | last | last, frompeak, rg252, rg126, rg63, rg20, rg5, rg3, rgp, rgt, hi252, lo252, hi126, lo126, hi63, lo63, hi20, lo20, hi5, lo5, hi3, lo3, hip, lop, hi, lo |
| ma | Moving averages (MAs) | mv200 | mv200, mv100, mv50, mv20, mv10, mv5, mv3, vs200, vs100, vs50, vs20, ma200, ma100, ma50, ma20, above |
| ret | Returns (Returns) | r252 | r252, r126, r63, r20, r10, r5, r3, rprev, rls, r21, r84 |
| rg | Volatility regime (Regime) | reg | reg, regd, wrx1, wrxl, wusual, regs, rego |
| gx | GEX & gamma (GEX) | gxs | gxs, gxf, gx1, gx2, gx3, gxc1, gxc2, gxc3, gxp1, gxp2, gxp3, gxp, gxc, gxn, gxt, gxa, gxaf, gxW, g2s, g2f, g21, g22, g23, g2c1, g2c2, g2c3, g2p1, g2p2, g2p3, g2p, g2c |
| iv | Options implied volatility (Opt IV) | ivn | ivn, ivsd, ivst, iv2, iv2sd, iv2st |
| ed | Earnings dates (Earnings) | enext | enext, elast |
| ya | Yahoo analysts (Yahoo) | yr | yr, yan, yab, yah, yas, ytg, yup, yalo, yahi |
| tpa | TipRanks analysts (TipRanks) | trr | trr, tpn, tpb, tph, tps, trt, trup, tplo, tphi |

## List

| key | header | f | Std | Fold | extra | definition |
|---|---|---|---|---|---|---|
| `name` | Name | txt |  |  |  | Company or fund name. |
| `toplist` | Band | toplist |  |  |  | The name’s band: its 20-day average daily $ volume at the lists’ snapshot, $10bn+, $5bn–10bn, $1bn–5bn or $500m–1bn (the highest list it is on); Other, or Not on a list (a Shortlist name), for a name off the lists. Useful on the All and Shortlist tabs. |
| `typeL` | Type | txt |  |  |  | Security type from the lists: Stock, ADR, ETF or ETV (exchange-traded vehicle, e.g. a commodity trust); for a name off the lists, from the app’s market table (also ETN, FUND for a closed-end fund, and others). |
| `adv20l` | ADV20 (list snapshot) | big |  | vol |  | 20-day average daily $ volume at the lists’ snapshot (its date and window are in the line under the tabs): the figure the lists are built on. Blank for a name off the lists: Avg daily $ volume (20 days) is the same figure, current. |
| `trades20l` | Avg daily trades (list snapshot) | int |  | tc |  | 20-day average number of trades a day at the lists’ snapshot. Blank for a name off the lists. |

## Size and liquidity

| key | header | f | Std | Fold | extra | definition |
|---|---|---|---|---|---|---|
| `mcap` | Market cap | cap | 1 |  |  | Shares outstanding × Last, so it moves with the price. Companies: every share class (Polygon’s whole-company count, read each night). Funds: the fund’s shares × Last, i.e. the fund’s size (about its net assets). Greyed when the share count is more than 10 days old; a dash when Polygon has none (DRAM, MUU). |
| `adv20` | Avg daily $ volume (20 days) | big | 9 | vol (lead) |  | Average daily $ traded (shares × VWAP, 4 am–8 pm ET each day) over the last 20 finished sessions (a session is finished at 8 pm ET): the lists’ ADV20 rule, current rather than at the snapshot. |
| `adv5` | Avg daily $ volume (5 days) | big | 10 | vol |  | Average daily $ traded (shares × VWAP, 4 am–8 pm ET each day) over the last 5 finished sessions. |
| `adv3` | Avg daily $ volume (3 days) | big | 11 | vol |  | Average daily $ traded (shares × VWAP, 4 am–8 pm ET each day) over the last 3 finished sessions. |
| `dvprev` | Previous day $ volume | big | 12 | vol | dk=dvprevDate | $ traded (shares × VWAP, 4 am–8 pm ET) in the session before today’s (its day and date are under the header): the same day as Previous day trades and Previous day high / low. |
| `tr20` | Avg daily trades (20 days) | int | 15 | tc (lead) |  | Average number of trades a day (4 am–8 pm ET) over the last 20 finished sessions (the same sessions as Avg daily $ volume (20 days); a session is finished at 8 pm ET). Called 20-day avg trades until v730. |
| `tc5` | Avg daily trades (5 days) | int | 16 | tc |  | Average number of trades a day (4 am–8 pm ET) over the last 5 finished sessions. |
| `tc3` | Avg daily trades (3 days) | int | 17 | tc |  | Average number of trades a day (4 am–8 pm ET) over the last 3 finished sessions. |
| `tcprev` | Previous day trades | int | 18 | tc | dk=tcprevDate | Number of trades (4 am–8 pm ET) in the session before today’s (its day and date are under the header): the same day as Previous day $ volume. |
| `rtc` | Relative trades | x2 | 20 | tc | dk=rtcDate | Last session trades ÷ Avg daily trades (20 days), the two columns before it. While the session trades, the 20-day average is the 20 sessions before it; after 8 pm and on days the market is shut the last session is finished and is one of the 20 (its day and date are under the header). 1.00x = an ordinary day; gold from 1.50x. Not adjusted for the time of day: while the session trades it is the share done so far. |
| `vol` | Last session volume | int |  |  | dk=lsDate | Shares traded in the latest session (its day and date are under the header, so after 8 pm and on days the market is shut it is the last session that traded; called Volume (latest session) until v731), 4 am–8 pm ET: pre-market, regular hours and after-hours (so far, while it trades). The overnight session is not included. |
| `dvol` | Last session $ volume | big | 13 | vol | dk=lsDate | $ traded in the latest session (shares × VWAP, 4 am–8 pm ET; its day and date are under the header, so after 8 pm and on days the market is shut it is the last session that traded; called $ volume (latest session) until v731): the figure Relative $ volume divides by Avg daily $ volume (20 days). Live while the session trades. |
| `ntr` | Last session trades | int | 19 | tc | dk=lsDate | Number of trades in the latest session (4 am–8 pm ET; its day and date are under the header, so after 8 pm and on days the market is shut it is the last session that traded; called Trades (latest session) until v731): the figure Relative trades divides by Avg daily trades (20 days). Live while the session trades. |
| `rvol` | Relative $ volume | x2 | 14 | vol | dk=rvolDate | Last session $ volume ÷ Avg daily $ volume (20 days), the two columns before it. While the session trades, the 20-day average is the 20 sessions before it; after 8 pm and on days the market is shut the last session is finished and is one of the 20 (its day and date are under the header). 1.00x = an ordinary day; gold from 1.50x. Not adjusted for the time of day: while the session trades it is the share done so far. |

## Live price and day move

| key | header | f | Std | Fold | extra | definition |
|---|---|---|---|---|---|---|
| `last` | Last | last | 35 | px (lead) |  | The latest trade: the newer of the consolidated tape (4 am–8 pm ET) and Blue Ocean (overnight, 8 pm–4 am). Greyed when older than 5 minutes. Refreshed every 30 s. |
| `lastt` | Last trade time | lastt |  |  |  | When the latest trade printed (ET), with "overnight" for a Blue Ocean print. |
| `close` | Close | px |  |  |  | The latest official close before the last trade (4 pm, or 1 pm on an early-close day such as the day after Thanksgiving): today’s once the market has closed, otherwise the previous session’s. |
| `since` | Change since close | sp1 |  |  |  | Last vs Close, in %. During regular hours this is the day’s move; after the close it is the after-hours and overnight move. |
| `sinced` | Change since close $ | susd |  |  |  | Last minus Close, in dollars. |
| `dayret` | Daily return | sp1 |  |  |  | The latest regular session’s close (live while it trades) vs the session before. |
| `open` | Open | px |  |  |  | Opening price of the latest regular session. |
| `gap` | Gap | sp1 |  |  |  | The latest session’s open vs the previous close. |
| `drange` | Day’s range | p2 |  |  |  | (Today’s high − Today’s low) ÷ the previous close. Unlike true range it leaves out a gap from the previous close. |
| `bid` | Bid | quote |  |  |  | Best bid: the newer of the consolidated and Blue Ocean quotes. Greyed when older than 5 minutes. |
| `ask` | Ask | quote |  |  |  | Best ask, from the same quote as Bid. |
| `spread` | Spread | spread |  |  |  | (Ask − Bid) ÷ the midpoint, in %. |

## Price range

| key | header | f | Std | Fold | extra | definition |
|---|---|---|---|---|---|---|
| `frompeak` | From peak | sp1 | 36 | px |  | Last ÷ Peak − 1, in %: how far the latest trade is below the highest close of the last 252 finished sessions (the Peak (date) column; closes as traded, adjusted for splits and spin-offs only). A close, not the 52-week high, which is the highest price traded during a session, so this reads a little less than Last against the 52-week high. 0.0% when Last is at the peak, positive when it is above it. |
| `rg252` | 52-week high / low | hlp | 37 | px | hk=hi252 lk=lo252 nk=hl252N | In one cell: on top the highest regular-session high (9:30 am to the close) of the last 252 finished sessions (52 weeks), below it the lowest regular-session low, as traded (adjusted for splits and spin-offs only). A session is finished at 8 pm ET, so during the day today is not in it (Today’s high / low is its own column); after 8 pm it is. Pre-market, after-hours and overnight prices are not included. Greyed when the stock has fewer sessions of history (the prices then cover all it has; hover says how many). Hover for the date each was set. Under them, after ↕, the range: how far the high is above the low (high ÷ low − 1), the rule of Price range (closes) and of the ADR% indicator; 1 decimal under 100%, whole numbers above. Sorting this column sorts by the high; the high and the low are also in the chooser as separate columns (to sort by the low). |
| `rg126` | 6-month high / low | hlp | 38 | px | hk=hi126 lk=lo126 nk=hl126N | On top the highest regular-session high of the last 126 finished sessions (about 6 months), below it the lowest low, as traded. Hover for the date each was set. Under them, after ↕, the range: how far the high is above the low (high ÷ low − 1), the rule of Price range (closes) and of the ADR% indicator; 1 decimal under 100%, whole numbers above. Sorting this column sorts by the high; the high and the low are also in the chooser as separate columns (to sort by the low). |
| `rg63` | 3-month high / low | hlp | 39 | px | hk=hi63 lk=lo63 nk=hl63N | On top the highest regular-session high of the last 63 finished sessions (about 3 months), below it the lowest low, as traded. Hover for the date each was set. Under them, after ↕, the range: how far the high is above the low (high ÷ low − 1), the rule of Price range (closes) and of the ADR% indicator; 1 decimal under 100%, whole numbers above. Sorting this column sorts by the high; the high and the low are also in the chooser as separate columns (to sort by the low). |
| `rg20` | 20-day high / low | hlp | 40 | px | hk=hi20 lk=lo20 nk=hl20N | On top the highest regular-session high of the last 20 finished sessions, below it the lowest low, as traded. Hover for the date each was set. Under them, after ↕, the range: how far the high is above the low (high ÷ low − 1), the rule of Price range (closes) and of the ADR% indicator; 1 decimal under 100%, whole numbers above. Sorting this column sorts by the high; the high and the low are also in the chooser as separate columns (to sort by the low). |
| `rg5` | 5-day high / low | hlp | 41 | px | hk=hi5 lk=lo5 nk=hl5N | On top the highest regular-session high of the last 5 finished sessions (about a week), below it the lowest low, as traded. Hover for the date each was set. Under them, after ↕, the range: how far the high is above the low (high ÷ low − 1), the rule of Price range (closes) and of the ADR% indicator; 1 decimal under 100%, whole numbers above. Sorting this column sorts by the high; the high and the low are also in the chooser as separate columns (to sort by the low). |
| `rg3` | 3-day high / low | hlp | 42 | px | hk=hi3 lk=lo3 nk=hl3N | On top the highest regular-session high of the last 3 finished sessions, below it the lowest low, as traded. Hover for the date each was set. Under them, after ↕, the range: how far the high is above the low (high ÷ low − 1), the rule of Price range (closes) and of the ADR% indicator; 1 decimal under 100%, whole numbers above. Sorting this column sorts by the high; the high and the low are also in the chooser as separate columns (to sort by the low). |
| `rgp` | Previous day high / low | hlp | 43 | px | dk=hlpDate hk=hip lk=lop | On top the high, below it the low of the session before today’s (its day and date are under the header; the same day as Previous day $ volume), regular session, as traded. Under them, after ↕, the range: how far the high is above the low (high ÷ low − 1), the rule of Price range (closes) and of the ADR% indicator; 1 decimal under 100%, whole numbers above. Sorting this column sorts by the high; the high and the low are also in the chooser as separate columns (to sort by the low). |
| `rgt` | Today’s high / low | hlp | 44 | px | dk=hlDate hk=hi lk=lo | On top the high, below it the low of the latest regular session (9:30 am to the close), live while it trades. Its day and date are under the header, so after 8 pm and on days the market is shut it is the last session that traded. Under them, after ↕, the range: how far the high is above the low (high ÷ low − 1), the rule of Price range (closes) and of the ADR% indicator; 1 decimal under 100%, whole numbers above. Sorting this column sorts by the high; the high and the low are also in the chooser as separate columns (to sort by the low). |
| `hi252` | 52-week high | hl |  | px |  | Highest price of the last 252 finished sessions (52 weeks): the highest regular-session high (9:30 am to the close), as traded (adjusted for splits and spin-offs only). A session is finished at 8 pm ET, so during the day today is not in it (Today’s high is its own column); after 8 pm it is. Pre-market, after-hours and overnight prices are not included. Greyed when the stock has fewer sessions of history (the figure then covers all it has; hover says how many). Hover for the date it was set. |
| `lo252` | 52-week low | hl |  | px |  | Lowest price of the same 252 finished sessions: the lowest regular-session low. Greyed when the stock has less history. Hover for the date it was set. |
| `hi126` | 6-month high | hl |  | px |  | Highest regular-session high of the last 126 finished sessions (about 6 months), as traded. Hover for the date it was set. |
| `lo126` | 6-month low | hl |  | px |  | Lowest regular-session low of the last 126 finished sessions (about 6 months), as traded. Hover for the date it was set. |
| `hi63` | 3-month high | hl |  | px |  | Highest regular-session high of the last 63 finished sessions (about 3 months), as traded. Hover for the date it was set. |
| `lo63` | 3-month low | hl |  | px |  | Lowest regular-session low of the last 63 finished sessions (about 3 months), as traded. Hover for the date it was set. |
| `hi20` | 20-day high | hl |  | px |  | Highest regular-session high of the last 20 finished sessions, as traded. Hover for the date it was set. |
| `lo20` | 20-day low | hl |  | px |  | Lowest regular-session low of the last 20 finished sessions, as traded. Hover for the date it was set. |
| `hi5` | 5-day high | hl |  | px |  | Highest regular-session high of the last 5 finished sessions (about a week), as traded. Hover for the date it was set. |
| `lo5` | 5-day low | hl |  | px |  | Lowest regular-session low of the last 5 finished sessions (about a week), as traded. Hover for the date it was set. |
| `hi3` | 3-day high | hl |  | px |  | Highest regular-session high of the last 3 finished sessions, as traded. Hover for the date it was set. |
| `lo3` | 3-day low | hl |  | px |  | Lowest regular-session low of the last 3 finished sessions, as traded. Hover for the date it was set. |
| `hip` | Previous day high | px |  | px | dk=hlpDate | High of the session before today’s (its day and date are under the header; the same day as Previous day $ volume), regular session, as traded. |
| `lop` | Previous day low | px |  | px | dk=hlpDate | Low of the same session, regular session, as traded. |
| `hi` | Today’s high | px |  | px | dk=hlDate | High of the latest regular session (9:30 am to the close), live while it trades. Its day and date are under the header, so after 8 pm and on days the market is shut it is the last session that traded. |
| `lo` | Today’s low | px |  | px | dk=hlDate | Low of the latest regular session (9:30 am to the close), live while it trades; dated like Today’s high. |

## Moving averages

| key | header | f | Std | Fold | extra | definition |
|---|---|---|---|---|---|---|
| `mv200` | 200-day MA | mav | 45 | ma (lead) | mk=ma200 vk=vs200 n=200 | In one cell: on top how far Last is from the 200-day moving average (Last ÷ the average − 1), green with + when Last is above it, red with − when below; under it the average itself: the simple average of the closes of the last 200 finished sessions, as traded (adjusted for splits and spin-offs only). A session is finished at 8 pm ET, so during the day today’s price is not in the average; after 8 pm it is. Blank when the stock has fewer than 200 sessions of history (hover says how many). Sorting this column sorts by the distance. |
| `mv100` | 100-day MA | mav | 46 | ma | mk=ma100 vk=vs100 n=100 | The same against the 100-day moving average: on top Last ÷ the average − 1 (green + above, red − below), under it the simple average of the last 100 finished closes. Sorting sorts by the distance. |
| `mv50` | 50-day MA | mav | 47 | ma | mk=ma50 vk=vs50 n=50 | The same against the 50-day moving average: on top Last ÷ the average − 1 (green + above, red − below), under it the simple average of the last 50 finished closes. Sorting sorts by the distance. |
| `mv20` | 20-day MA | mav | 48 | ma | mk=ma20 vk=vs20 n=20 | The same against the 20-day moving average: on top Last ÷ the average − 1 (green + above, red − below), under it the simple average of the last 20 finished closes. Sorting sorts by the distance. |
| `mv10` | 10-day MA | mav | 49 | ma | mk=ma10 vk=vs10 n=10 | The same against the 10-day moving average: on top Last ÷ the average − 1 (green + above, red − below), under it the simple average of the last 10 finished closes. Sorting sorts by the distance. |
| `mv5` | 5-day MA | mav | 50 | ma | mk=ma5 vk=vs5 n=5 | The same against the 5-day moving average: on top Last ÷ the average − 1 (green + above, red − below), under it the simple average of the last 5 finished closes. Sorting sorts by the distance. |
| `mv3` | 3-day MA | mav | 51 | ma | mk=ma3 vk=vs3 n=3 | The same against the 3-day moving average: on top Last ÷ the average − 1 (green + above, red − below), under it the simple average of the last 3 finished closes. Sorting sorts by the distance. |
| `vs20` | Price difference vs 20-day moving average | sp1 |  | ma |  | Last ÷ the simple average of the last 20 finished closes − 1. |
| `vs50` | Price difference vs 50-day moving average | sp1 |  | ma |  | The same against the 50-day average. |
| `vs100` | Price difference vs 100-day moving average | sp1 |  | ma |  | The same against the 100-day average. |
| `vs200` | Price difference vs 200-day moving average | sp1 |  | ma |  | The same against the 200-day average. |
| `ma20` | 20-day moving average | px |  | ma |  | Simple average of the last 20 finished closes. |
| `ma50` | 50-day moving average | px |  | ma |  | Simple average of the last 50 finished closes. |
| `ma100` | 100-day moving average | px |  | ma |  | Simple average of the last 100 finished closes. |
| `ma200` | 200-day moving average | px |  | ma |  | Simple average of the last 200 finished closes. |
| `above` | Above moving averages (of 4) | int |  | ma |  | How many of the 20-, 50-, 100- and 200-day averages Last is above. |

## Returns

| key | header | f | Std | Fold | extra | definition |
|---|---|---|---|---|---|---|
| `r252` | 12-month return | sp1 | 52 | ret (lead) |  | How much the price changed over the last 252 sessions (about 12 months): the Last session’s close (live while it trades) ÷ the close 252 sessions before it − 1. Hover for the two closes and their dates. A price change: dividends are not added back; closes as traded (adjusted for splits and spin-offs). Called 1-year return, and measured from Last, until v739. |
| `r126` | 6-month return | sp1 | 53 | ret |  | How much the price changed over the last 126 sessions (about 6 months): the Last session’s close (live while it trades) ÷ the close 126 sessions before it − 1. Hover for the two closes and their dates. A price change: dividends are not added back; closes as traded (adjusted for splits and spin-offs). Measured from Last until v739. |
| `r63` | 3-month return | sp1 | 54 | ret |  | How much the price changed over the last 63 sessions (about 3 months): the Last session’s close (live while it trades) ÷ the close 63 sessions before it − 1. Hover for the two closes and their dates. A price change: dividends are not added back; closes as traded (adjusted for splits and spin-offs). Measured from Last until v739. |
| `r20` | 20-day return | sp1 | 55 | ret |  | How much the price changed over the last 20 sessions: the Last session’s close (live while it trades) ÷ the close 20 sessions before it − 1. Hover for the two closes and their dates. A price change: dividends are not added back; closes as traded (adjusted for splits and spin-offs). |
| `r10` | 10-day return | sp1 | 56 | ret |  | How much the price changed over the last 10 sessions: the Last session’s close (live while it trades) ÷ the close 10 sessions before it − 1. Hover for the two closes and their dates. A price change: dividends are not added back; closes as traded (adjusted for splits and spin-offs). |
| `r5` | 5-day return | sp1 | 57 | ret |  | How much the price changed over the last 5 sessions: the Last session’s close (live while it trades) ÷ the close 5 sessions before it − 1. Hover for the two closes and their dates. A price change: dividends are not added back; closes as traded (adjusted for splits and spin-offs). Called 1-week return, and measured from Last, until v739. |
| `r3` | 3-day return | sp1 | 58 | ret |  | How much the price changed over the last 3 sessions: the Last session’s close (live while it trades) ÷ the close 3 sessions before it − 1. Hover for the two closes and their dates. A price change: dividends are not added back; closes as traded (adjusted for splits and spin-offs). |
| `rprev` | Previous day return | sp1 | 59 | ret | dk=rprevDate | The session before the Last session (its day and date are under the header; the same session as Previous day $ volume): its close ÷ the close before it − 1. A price change: dividends are not added back; closes as traded (adjusted for splits and spin-offs). |
| `rls` | Last session return | sp1 | 60 | ret | dk=rlsDate | The Last session (its day and date are under the header): its close (live while it trades) ÷ the previous close − 1, the same as Daily return. The after-hours and overnight move since that close is not in it: Change since close shows it (add it under Columns). A price change: dividends are not added back; closes as traded (adjusted for splits and spin-offs). |
| `r21` | 1-month return | sp1 |  | ret |  | How much the price changed over the last 21 sessions (about 1 month): the Last session’s close (live while it trades) ÷ the close 21 sessions before it − 1. Hover for the two closes and their dates. A price change: dividends are not added back; closes as traded (adjusted for splits and spin-offs). Measured from Last until v739. |
| `r84` | 4-mo return | sp1 |  | ret |  | How much the price changed over the last 84 sessions (about 4 months; the lists’ momentum score): the Last session’s close (live while it trades) ÷ the close 84 sessions before it − 1. Hover for the two closes and their dates. A price change: dividends are not added back; closes as traded (adjusted for splits and spin-offs). Measured from Last until v739. |

## Whole-day ATR

| key | header | f | Std | Fold | extra | definition |
|---|---|---|---|---|---|---|
| `watr20` | Whole-day ATR20 | p2 | 2 | wd (lead) |  | Average true range over the last 20 finished sessions with each day’s high and low taken from the whole day, 4 am to 8 pm ET (pre-market, regular hours and after-hours) instead of the regular session only, as % of the close of the last of them. A pre-market or after-hours price counts only if at least 3 trades or $100,000 traded at or beyond it, so one small trade cannot stretch the day. The previous close is the official close, as in ATR20, so it is never below the regular ATR over the same sessions. Finished sessions only: a night job adds each one (about 8:30 pm ET, 9:30 pm in summer), so during the day these columns end on yesterday. |
| `watr14` | Whole-day ATR14 | p2 |  | wd |  | The same as Whole-day ATR20 over the last 14 finished sessions. |
| `watr5` | Whole-day ATR5 | p2 | 3 | wd |  | Whole-day average true range over the last 5 finished sessions (about a week): highs and lows from 4 am to 8 pm ET with the thin-trade rule, as % of the last of their closes. |
| `watr3` | Whole-day ATR3 | p2 | 4 | wd |  | Whole-day average true range over the last 3 finished sessions, as % of the last of their closes. |
| `wtrprev` | Whole-day previous day true range | p2 | 5 | wd | dk=wtrprevDate | The whole-day true range of the finished session before the last one (its day and date are under the header): from the lower of that day’s 4 am-8 pm low and the close before it to the higher of its 4 am-8 pm high and that close, as % of that close. A pre-market or after-hours price counts only if at least 3 trades or $100,000 traded at or beyond it, so one small trade cannot stretch the day. Hover for where the high and low traded. |
| `wtr` | Whole-day last session true range | p2 | 6 | wd | dk=wtrDate | The whole-day true range of the latest finished session (its day and date are under the header; during the trading day that is yesterday, because the whole day ends at 8 pm): from the lower of its 4 am-8 pm low and the previous close to the higher of its 4 am-8 pm high and that close, as % of the previous close. A pre-market or after-hours price counts only if at least 3 trades or $100,000 traded at or beyond it, so one small trade cannot stretch the day. Hover for where the high and low traded and for the regular-session true range of the same day. |
| `wcs` | Whole-day current session true range | p2 | 7 | wd | dk=wcsDate | The whole-day true range of the session in progress so far (its day and date are under the header, marked “so far” while it trades): from the lower of its low since 4 am and the previous close to the higher of its high since 4 am and that close, as % of the previous close. The same rule as the finished days: a pre-market or after-hours price counts only if at least 3 trades or $100,000 traded at or beyond it, so one small trade cannot stretch the day. Worked out on this page from the tape and updated every 30 seconds; the regular-session high and low come from the live daily bar. After 8 pm it is the finished session, and once the night job adds that session (about 8:30 pm ET, 9:30 pm in summer) the value is the stored one and equals Whole-day last session true range. When no session is trading (before 4 am, weekends, holidays) it is the latest session. Hover for where the high and low traded so far. |
| `wrtr` | Whole-day relative true range | x2 | 8 | wd | dk=wrtrDate | Whole-day last session true range ÷ Whole-day ATR20, the two % columns of this group (the last session is one of the 20). 1.00x = an ordinary day’s move; gold from 1.50x. |
| `watr20d` | Whole-day ATR20 $ | usd |  | wd |  | Whole-day average true range of the last 20 finished sessions, in dollars. |
| `watr14d` | Whole-day ATR14 $ | usd |  | wd |  | The same over 14 sessions, in dollars. |
| `watr5d` | Whole-day ATR5 $ | usd |  | wd |  | The same over 5 sessions, in dollars. |
| `watr3d` | Whole-day ATR3 $ | usd |  | wd |  | The same over 3 sessions, in dollars. |
| `wtrprevd` | Whole-day previous day true range $ | usd |  | wd | dk=wtrprevDate | Whole-day previous day true range, in dollars. |
| `wtrd` | Whole-day last session true range $ | usd |  | wd | dk=wtrDate | Whole-day last session true range, in dollars. |
| `wcsd` | Whole-day current session true range $ | usd |  | wd | dk=wcsDate | Whole-day current session true range, in dollars. |

## Close to next-day high

| key | header | f | Std | Fold | extra | definition |
|---|---|---|---|---|---|---|
| `wch20` | Close → high (20 days) | chp | 21 | ch (lead) |  | Average over the last 20 finished sessions of how far each day’s whole-day high (4 am to 8 pm ET: pre-market, regular hours and after-hours) rose above the previous day’s official close: (high − previous close) ÷ previous close, each day against its own close, then averaged. A pre-market or after-hours high counts only if at least 3 trades or $100,000 traded at or beyond it, so one small trade cannot set it. It is the highest price touched, not where the day closed; a day whose high never got back to the previous close counts as negative. Finished sessions only: a night job adds each one (about 8:30 pm ET, 9:30 pm in summer), so during the day these columns end on yesterday. |
| `wch5` | Close → high (5 days) | chp | 22 | ch |  | The same over the last 5 finished sessions (about a week). |
| `wch3` | Close → high (3 days) | chp | 23 | ch |  | The same over the last 3 finished sessions. |
| `wchprev` | Previous day close → high | chp | 24 | ch | dk=wtrprevDate | For the finished session before the last one (its day and date are under the header): how far its whole-day high (4 am to 8 pm ET) rose above the official close of the session before it, in %. A pre-market or after-hours high counts only if at least 3 trades or $100,000 traded at or beyond it, so one small trade cannot set it. Hover for where the high traded and the regular-session figure. |
| `wch` | Last session close → high | chp | 25 | ch | dk=wtrDate | For the latest finished session (its day and date are under the header; during the trading day that is yesterday, because the whole day ends at 8 pm): how far its whole-day high (4 am to 8 pm ET) rose above the previous official close, in %. A pre-market or after-hours high counts only if at least 3 trades or $100,000 traded at or beyond it, so one small trade cannot set it. Hover for where the high traded and the regular-session figure. |
| `wrch` | Relative close → high | x2 | 26 | ch | dk=wrchDate | Last session close → high ÷ Close → high (20 days), the two % columns of this group (the last session is one of the 20). 1.00x = an ordinary day’s reach; gold from 1.50x; negative when the last session’s high stayed under the previous close. |
| `wch20d` | Close → high (20 days) $ | chd |  | ch |  | Close → high (20 days), in dollars: the average of (whole-day high − previous close). |
| `wch5d` | Close → high (5 days) $ | chd |  | ch |  | The same over 5 sessions, in dollars. |
| `wch3d` | Close → high (3 days) $ | chd |  | ch |  | The same over 3 sessions, in dollars. |
| `wchprevd` | Previous day close → high $ | chd |  | ch | dk=wtrprevDate | Previous day close → high, in dollars. |
| `wchd` | Last session close → high $ | chd |  | ch | dk=wtrDate | Last session close → high, in dollars. |

## Choppiness

| key | header | f | Std | Fold | extra | definition |
|---|---|---|---|---|---|---|
| `cp20` | Choppiness (20 days) | cps | 27 | cp (lead) |  | How choppy the last 20 finished sessions were for this stock, inside each day. On top: the chop score, (overlap percentile + 100 − efficiency percentile) ÷ 2, each percentile against the stock’s own previous 250 sessions: 50 = usual for this stock, 65+ choppier, 80+ much choppier, 35 or less cleaner (more one-way), 20 or less much cleaner. Under it: efficiency · overlap over the 20 sessions (efficiency averaged, overlap as a geometric mean). Efficiency = \|close − open\| ÷ the half-hour moves added up (1 = a straight line, near 0 = moved a lot and ended near the open); overlap = the 13 half-hour ranges added up ÷ the day’s high − low (1 = every half hour reached new prices, higher = the same prices crossed again and again). Regular session only (9:30 am to 4 pm ET), half days left out. Greyed: figures from an earlier run, or a stock whose day spans only a cent or two (cash funds such as BIL and SGOV), where they measure one-cent ticks. During the day the windows end yesterday; after the close they include today. Hover for the percentiles and the sessions. A description, not a forecast. |
| `cp10` | Choppiness (10 days) | cps | 28 | cp |  | The same over the last 10 finished sessions (two weeks): chop score on top, efficiency · overlap under it. |
| `cp5` | Choppiness (5 days) | cps | 29 | cp |  | The same over the last 5 finished sessions (about a week). |
| `cp3` | Choppiness (3 days) | cps | 30 | cp |  | The same over the last 3 finished sessions. |
| `cpprev` | Previous day choppiness | cps | 31 | cp | dk=cpPrevDate | The finished session before the last one (its day and date are under the header): its chop score on top (its efficiency and overlap percentiles against the stock’s previous 250 sessions), its efficiency · overlap under it. |
| `cpls` | Last session choppiness | cps | 32 | cp | dk=cpLsDate | The last finished regular session (its day and date are under the header: during the trading day that is yesterday; from about 4:05 pm it is today): chop score on top, efficiency · overlap under it. The lab tested yesterday’s efficiency and overlap only as inputs to the next day’s range: a choppy day was followed by a wider range than its own range suggests (EXP-0291). |
| `cpcs` | Current session choppiness | cps | 33 | cp | dk=cpCsDate | The session in progress so far (its day and date are under the header, marked “so far” while it trades): efficiency and overlap of its completed half-hours, compared with the first as many half-hours of the stock’s previous 250 sessions, because overlap grows with the number of half-hours. The first figures (two completed half-hours, to 10:30) come about 10:35 am ET, then every 30 minutes; from about 4:05 pm the complete day (the same as Last session choppiness). Hover for the stock’s usual efficiency and overlap by this point of the day. Until the day’s first figures, and on a day with no session, it shows the latest finished session, marked “latest session”. |
| `cpu` | Usual choppiness | cpu | 34 | cp |  | This stock’s usual day: the median efficiency · median overlap of its last 250 full sessions (the yardstick the chop scores use; a chop score of 50 means a day like this). Under it: how many sessions. Liquid names usually sit near efficiency 0.3 and overlap 3.2 to 3.4. Sorting goes by the usual overlap, highest first (the stocks that most often cross the same prices again), as higher means choppier in the other columns. |
| `cpa20` | Choppiness across days (20 days) | cps |  | cp |  | Choppiness from day to day rather than inside the day, over the last 20 finished sessions: efficiency = \|close now − close 20 sessions ago\| ÷ the daily close changes added up (Kaufman’s efficiency ratio), overlap = the daily high − low ranges added up ÷ the whole stretch’s high − low (1 to 20; the idea behind the Choppiness Index). Chop score from their percentiles against the stock’s previous 250 sessions, as above. Shows whether the stock went back and forth across days, not just within them. |
| `cpa10` | Choppiness across days (10 days) | cps |  | cp |  | The same across the last 10 finished sessions. |
| `cpa5` | Choppiness across days (5 days) | cps |  | cp |  | The same across the last 5 finished sessions. |
| `cpa3` | Choppiness across days (3 days) | cps |  | cp |  | The same across the last 3 finished sessions. |

## Volatility regime

| key | header | f | Std | Fold | extra | definition |
|---|---|---|---|---|---|---|
| `reg` | Regime | reg | 61 | rg (lead) |  | The research lab’s volatility label: how wild the stock is moving compared with its own past, not which way. Each weeknight after the close the lab takes the day’s high–low range, how jumpy the day was in 15-minute steps and the gap from the previous close, compares each with all of the stock’s earlier days, and a four-state model turns them into the odds of compression (unusually quiet for this stock), normal, elevated or extreme (unusually wild). The label switches only when another state reaches 80%, so it is steady but confirms a change about 2–3 sessions late. Hover for the four odds. |
| `regd` | Days in regime | int | 62 | rg |  | Sessions in the current label, the session it changed on included (1 = it changed on the lab’s latest session). 21 or more = established: in the lab’s test on 518 names, established labels ended about half as often per day as newer ones (4.4% against 8.2%). |
| `wrx1` | Last session × usual | x2 | 63 | rg | dk=wrx1Date | Whole-day last session true range (the latest finished session, 4 am–8 pm, against the previous official close; its day and date are under the header) ÷ the stock’s usual day: the median whole-day true range of its last 12 months (252 finished sessions, the last one included). 1.00x = a typical day for this stock, 2.00x = twice as wide. Gold from 1.50x. Hover for both numbers. |
| `wrxl` | Current regime × usual | x2 | 64 | rg |  | The average whole-day true range of the sessions in the current regime label (Days in regime, up to the last 20; finished sessions only) ÷ the same usual day: how much wider than usual this stock’s days have been since its label last changed. Gold from 1.50x. Hover for the sessions and both numbers. |
| `wusual` | Usual whole-day true range (12 months) | p2 |  | rg |  | The stock’s usual day: the median whole-day true range (4 am–8 pm, each day against its own previous official close) of its last 252 finished sessions, the baseline of Last session × usual and Current regime × usual. Greyed (and the two × columns too) when it rests on fewer than 252 sessions. |
| `regs` | Shift | shift |  | rg |  | ↑ / ↓: the odds of a higher (↑) or lower (↓) label have passed 50% but not yet the 80% that switches it; steady otherwise. On 518 names the lab had not fitted, 61% of ↑ days moved up a label within 5 sessions and 67% of ↓ days moved down, against 12–13% of steady days. |
| `rego` | Odds lower in 5 sessions | p0 |  | rg |  | The lab’s odds that the label is lower within 5 sessions (from the label’s odds and age, the options market’s implied move and SPY’s shift). Published only for the lab’s first 34 names; on the other list names it added no confirmed skill. |

## GEX & gamma

| key | header | f | Std | Fold | extra | definition |
|---|---|---|---|---|---|---|
| `gxs` | Gamma state | gst | 65 | gx (lead) | dk=gxExp | Positive or negative: the sign of dealers’ net gamma at the price, nearest expiry (its date is under the header; 0DTE when an expiry falls today), assuming dealers are long calls and short puts. Positive (price above the gamma flip): dealers’ hedging works against moves, selling rallies and buying dips, which tends to damp moves, narrow the day’s range and hold the price near big strikes. Negative (price below the flip): their hedging goes with the move, which tends to add to moves and widen the range. It changes during the day whenever the price crosses the flip: "flip crossed" under the word means Last is now on the other side of the flip from the price the levels were computed at. Hover for net and total gamma, the all-expiry state and when the levels were computed. Description, not a tested signal. |
| `gxf` | Gamma flip | gpx | 66 | gx | dk=gxExp pk=gxfP | The price where net gamma (nearest expiry) changes sign (zero gamma). Above it positive, below it negative. On top: how far the flip is from Last (live), negative = below it; blue when Last is above the flip, red when below. Under it: the flip price. Sorting sorts by the distance. |
| `gx1` | Gamma level 1 | gpx | 67 | gx | dk=gxExp pk=gx1P | The strike near the price with the most option gamma (calls plus puts), nearest expiry. On top: how far it is from Last (live), negative = below; under it: the strike. Big gamma strikes are where hedging is heaviest: in positive gamma price tends to stick near them. |
| `gx2` | Gamma level 2 | gpx | 68 | gx | dk=gxExp pk=gx2P | Second-largest gamma strike near the price, nearest expiry (at least 0.15 of the day’s forecast range away from level 1). On top: distance from Last; under it: the strike. |
| `gx3` | Gamma level 3 | gpx | 69 | gx | dk=gxExp pk=gx3P | Third-largest gamma strike near the price, nearest expiry. On top: distance from Last; under it: the strike. |
| `gxp` | Put wall | gpx |  | gx | dk=gxExp pk=gxpP | The strike near the price with the most put gamma, nearest expiry; often read as support. The same strike as Put level 1. On top: distance from Last; under it: the strike. |
| `gxc` | Call wall | gpx |  | gx | dk=gxExp pk=gxcP | The strike near the price with the most call gamma, nearest expiry; often read as resistance. The same strike as Call level 1. On top: distance from Last; under it: the strike. |
| `gxc1` | Call level 1 | gpx | 70 | gx | dk=gxExp pk=gxc1P hn=Call level 1 · the call wall | The strike near the price with the most call gamma, nearest expiry (the call wall). Call levels 1–3 rank the strikes within 1.5 day-ranges of the price on call gamma alone, the same band and spacing as gamma levels 1–3, which add calls and puts together. Under the dealer assumption (dealers long calls) hedging at a call strike works against the move, so the price tends to slow or stick there. If dealers were positioned the other way the effect reverses. A description, not a tested signal (the lab’s EXP-0239). On top: distance from Last; under it: the strike. |
| `gxc2` | Call level 2 | gpx | 71 | gx | dk=gxExp pk=gxc2P hn=Call level 2 | The strike near the price with the second-most call gamma, nearest expiry (at least 0.15 of the day’s forecast range from call level 1). On top: distance from Last; under it: the strike. |
| `gxc3` | Call level 3 | gpx | 72 | gx | dk=gxExp pk=gxc3P hn=Call level 3 | The strike near the price with the third-most call gamma, nearest expiry (at least 0.15 of the day’s forecast range from call levels 1 and 2). On top: distance from Last; under it: the strike. |
| `gxp1` | Put level 1 | gpx | 73 | gx | dk=gxExp pk=gxp1P hn=Put level 1 · the put wall | The strike near the price with the most put gamma, nearest expiry (the put wall). Put levels 1–3 rank the strikes within 1.5 day-ranges of the price on put gamma alone, the same band and spacing as gamma levels 1–3, which add calls and puts together. Under the dealer assumption (dealers short puts) hedging at a put strike goes with the move, so breaking through can speed the move up. If dealers were positioned the other way the effect reverses. A description, not a tested signal (the lab’s EXP-0239). On top: distance from Last; under it: the strike. |
| `gxp2` | Put level 2 | gpx | 74 | gx | dk=gxExp pk=gxp2P hn=Put level 2 | The strike near the price with the second-most put gamma, nearest expiry (at least 0.15 of the day’s forecast range from put level 1). On top: distance from Last; under it: the strike. |
| `gxp3` | Put level 3 | gpx | 75 | gx | dk=gxExp pk=gxp3P hn=Put level 3 | The strike near the price with the third-most put gamma, nearest expiry (at least 0.15 of the day’s forecast range from put levels 1 and 2). On top: distance from Last; under it: the strike. |
| `gxn` | Net gamma | gmu | 76 | gx | dk=gxExp | Dealers’ call gamma minus put gamma at the price, nearest expiry: $m of stock to trade per 1% move (positive = they sell into rallies and buy dips). Under it: net gamma as a % of the stock’s 20-session average daily $ volume, how big the hedging is next to normal trading. |
| `gxt` | Total gamma | gmu |  | gx | dk=gxExp | Call plus put gamma at the price, nearest expiry, $m per 1% move: how much hedging there is either way. |
| `gxa` | All expiries | gst |  | gx |  | The same gamma state using every expiry out to 60 days, for reference. |
| `gxaf` | Flip, all expiries | gpx |  | gx | pk=gxafP | The gamma flip using every expiry out to 60 days. On top: distance from Last; under it: the flip price. |
| `gxW` | Day range used | p2 |  | gx |  | The day’s forecast range (the lab’s EXP-0235 forecast from the options’ implied move and recent ranges; the 20-session average range when it cannot be made) that sets the band and spacing of the levels: levels are looked for within 1.5 day ranges of the price. |
| `g2s` | Gamma state, second expiry | gst | 77 | gx | dk=g2Exp | Positive or negative: the sign of dealers’ net gamma at the price, second expiry only (the expiry after the nearest one; its date is under the header). "flip crossed": Last is now on the other side of this expiry’s flip from the price the levels were computed at. |
| `g2f` | Gamma flip, second expiry | gpx | 78 | gx | dk=g2Exp pk=g2fP | The price where the second expiry’s net gamma changes sign. On top: distance from Last (blue when Last is above it, red when below); under it: the flip price. |
| `g21` | Level 1, second expiry | gpx | 79 | gx | dk=g2Exp pk=g21P | The second expiry’s strike near the price with the most option gamma. On top: distance from Last; under it: the strike. |
| `g22` | Level 2, second expiry | gpx | 80 | gx | dk=g2Exp pk=g22P | The second expiry’s second-largest gamma strike near the price. On top: distance from Last; under it: the strike. |
| `g23` | Level 3, second expiry | gpx | 81 | gx | dk=g2Exp pk=g23P | The second expiry’s third-largest gamma strike near the price. On top: distance from Last; under it: the strike. |
| `g2p` | Put wall, second expiry | gpx |  | gx | dk=g2Exp pk=g2pP | The second expiry’s strike near the price with the most put gamma (the same strike as Put level 1, second expiry). On top: distance from Last; under it: the strike. |
| `g2c` | Call wall, second expiry | gpx |  | gx | dk=g2Exp pk=g2cP | The second expiry’s strike near the price with the most call gamma (the same strike as Call level 1, second expiry). On top: distance from Last; under it: the strike. |
| `g2c1` | Call level 1, second expiry | gpx | 82 | gx | dk=g2Exp pk=g2c1P hn=Call level 1 · the call wall | The second expiry’s strike near the price with the most call gamma (the call wall). Call levels 1–3 rank the strikes within 1.5 day-ranges of the price on call gamma alone, the same band and spacing as gamma levels 1–3, which add calls and puts together. Under the dealer assumption (dealers long calls) hedging at a call strike works against the move, so the price tends to slow or stick there. If dealers were positioned the other way the effect reverses. A description, not a tested signal (the lab’s EXP-0239). On top: distance from Last; under it: the strike. |
| `g2c2` | Call level 2, second expiry | gpx | 83 | gx | dk=g2Exp pk=g2c2P hn=Call level 2 | The second expiry’s strike near the price with the second-most call gamma (at least 0.15 of the day’s forecast range from call level 1). On top: distance from Last; under it: the strike. |
| `g2c3` | Call level 3, second expiry | gpx | 84 | gx | dk=g2Exp pk=g2c3P hn=Call level 3 | The second expiry’s strike near the price with the third-most call gamma (at least 0.15 of the day’s forecast range from call levels 1 and 2). On top: distance from Last; under it: the strike. |
| `g2p1` | Put level 1, second expiry | gpx | 85 | gx | dk=g2Exp pk=g2p1P hn=Put level 1 · the put wall | The second expiry’s strike near the price with the most put gamma (the put wall). Put levels 1–3 rank the strikes within 1.5 day-ranges of the price on put gamma alone, the same band and spacing as gamma levels 1–3, which add calls and puts together. Under the dealer assumption (dealers short puts) hedging at a put strike goes with the move, so breaking through can speed the move up. If dealers were positioned the other way the effect reverses. A description, not a tested signal (the lab’s EXP-0239). On top: distance from Last; under it: the strike. |
| `g2p2` | Put level 2, second expiry | gpx | 86 | gx | dk=g2Exp pk=g2p2P hn=Put level 2 | The second expiry’s strike near the price with the second-most put gamma (at least 0.15 of the day’s forecast range from put level 1). On top: distance from Last; under it: the strike. |
| `g2p3` | Put level 3, second expiry | gpx | 87 | gx | dk=g2Exp pk=g2p3P hn=Put level 3 | The second expiry’s strike near the price with the third-most put gamma (at least 0.15 of the day’s forecast range from put levels 1 and 2). On top: distance from Last; under it: the strike. |

## Options implied volatility

| key | header | f | Std | Fold | extra | definition |
|---|---|---|---|---|---|---|
| `ivn` | Implied vol | ivp | 88 | iv (lead) | dk=ivExp | The nearest expiry’s at-the-money implied volatility, a year’s worth (its date is under the header). |
| `ivsd` | 1 SD move | pm1 | 89 | iv | dk=ivExp | Price × implied vol × √(time to the nearest expiry): about 68% of outcomes fall inside if returns were normal. On top: ± the move in %; under it: the range to that expiry’s 4 pm close, the price when computed minus to plus the move. |
| `ivst` | Straddle move | pm1 | 90 | iv | dk=ivExp | The at-the-money call + put price, nearest expiry: the move the market charges for, about 0.8 × the 1 SD move. On top: ± the move in %; under it: the range, the price when computed minus to plus the straddle. |
| `iv2` | Implied vol, second expiry | ivp | 91 | iv | dk=iv2Exp | The second expiry’s at-the-money implied volatility, a year’s worth. |
| `iv2sd` | 1 SD move, second expiry | pm1 | 92 | iv | dk=iv2Exp | Price × implied vol × √(time to the second expiry): about 68% of outcomes inside if returns were normal. On top: ± the move in %; under it: the range to that expiry’s 4 pm close. |
| `iv2st` | Straddle move, second expiry | pm1 | 93 | iv | dk=iv2Exp | The at-the-money call + put price, second expiry, as a % of the price. Under it: the range, the price when computed minus to plus the straddle. |

## Trend and position

| key | header | f | Std | Fold | extra | definition |
|---|---|---|---|---|---|---|
| `peak` | Peak (date) | peak |  |  |  | Highest close of the last 252 finished sessions (52 weeks), and its date (day/month/year). Closes as traded, adjusted for splits and spin-offs only. |
| `prange` | Price range | prange |  |  |  | Lowest and highest close of the last 52 weeks, and the high as % above the low. |
| `rpos` | 52-week range position | p0 |  |  |  | Where Last sits between the 52-week low close (0%) and high close (100%). |
| `fromlow` | From 52-week low | sp1 |  |  |  | Last ÷ the lowest close of the last 52 weeks − 1. |

## Earnings dates

| key | header | f | Std | Fold | extra | definition |
|---|---|---|---|---|---|---|
| `enext` | Next earnings | edate | 94 | ed (lead) |  | The next report day, then before the open / after the close and how many days away; gold within a week. From Yahoo’s earnings calendar, marked "est." while it is Yahoo’s estimate (no marker once Yahoo marks it confirmed); when Yahoo has no date, the company’s own announcement of the day (found in the news by the cross-check on Mondays, Wednesdays and Fridays; the date then links to it). The mark after the day: ✓2 or ✓3 = that many sources give the same day (Yahoo, the company’s announcement, Finnhub; Finnhub’s far-off dates often fall a day early and count as the same), ≠ = the company or Finnhub gives another day (gold when the company does, or within three weeks). Hover for every source and the earnings-call time. A blank: no source has a date after the last report yet. Sorting sorts by date; the first click puts the soonest first. |
| `elast` | Last earnings | edate | 95 | ed |  | When the company last released its quarterly results: the day, then before the open / after the close (ET) and how long ago. US companies: the 8-K with Item 2.02 (Results of Operations and Financial Condition) that SEC received with the release, checked against Yahoo; the date links to the filing. A filing accepted after 5:30 pm ET counts for the next business day, before the open (EDGAR publishes it at 6 am that day). When Yahoo dates the release 1–4 days before the 8-K (filed the next morning, or a Saturday release such as Berkshire’s), Yahoo’s day is shown. Foreign companies that file 6-K reports (TSM, ASML, ARM …): Yahoo’s day. Hover for the times, the report before and the cross-check. The mark after the day: ✓2 or ✓3 = that many sources have the same report (SEC, Yahoo, Finnhub), ≠ = a source has a later report than this one. Sorting sorts by date. |

## Yahoo analysts

| key | header | f | Std | Fold | extra | definition |
|---|---|---|---|---|---|---|
| `yr` | Yahoo consensus | rating | 96 | ya (lead) |  | Yahoo’s consensus rating (Strong Buy, Buy, Hold, Underperform, Sell), from the app’s daily Yahoo snapshot; "fund" for funds. Hover for Yahoo’s mean score (1 = strong buy, 5 = strong sell). Called Analyst rating (#) until v738; the number of ratings is now its own column. |
| `yan` | Yahoo ratings | int | 97 | ya |  | Number of analyst ratings in Yahoo’s count for the current month: strong buy + buy + hold + sell + strong sell. Hover for the five counts and how many analysts give a price target (often a different number). |
| `yab` | Yahoo buy | vote | 98 | ya |  | Strong buy + buy ratings, with their share of Yahoo ratings under the number. |
| `yah` | Yahoo hold | vote | 99 | ya |  | Hold ratings, with their share of Yahoo ratings under the number. |
| `yas` | Yahoo sell | vote | 100 | ya |  | Sell + strong sell ratings, with their share of Yahoo ratings under the number. |
| `ytg` | Yahoo avg target | px | 101 | ya |  | Yahoo’s average analyst price target (analysts’ 12-month targets). Called Avg target until v738. |
| `yup` | Yahoo upside | sp1 | 102 | ya |  | Yahoo avg target ÷ Last − 1: how far the average target is above (+) or below (−) the current price. Called Upside, and measured from Close, until v738. |
| `yalo` | Yahoo lowest target | tgt | 103 | ya |  | How far the lowest Yahoo analyst price target is from Last (target ÷ Last − 1; green + above the current price, red − below), with the target itself under it. Sorting sorts by that distance. |
| `yahi` | Yahoo highest target | tgt | 104 | ya |  | How far the highest Yahoo analyst price target is from Last (target ÷ Last − 1), with the target itself under it. Sorting sorts by that distance. |

## TipRanks analysts

| key | header | f | Std | Fold | extra | definition |
|---|---|---|---|---|---|---|
| `trr` | TipRanks consensus | rating | 105 | tpa (lead) |  | TipRanks’ consensus rating over the last 3 months (Strong Buy, Moderate Buy, Hold, Moderate Sell, Strong Sell), from the app’s TipRanks cache; rows read more than 14 days ago are left out, as in the reports. Blank when TipRanks has no ratings for the name over the 3 months (it then sends a placeholder Hold). Called TipRanks (#) until v738. |
| `tpn` | TipRanks ratings | int | 106 | tpa |  | Number of analyst ratings behind the TipRanks consensus over the last 3 months: buy + hold + sell. Hover for the counts and the date of TipRanks’ consensus. |
| `tpb` | TipRanks buy | vote | 107 | tpa |  | Buy ratings over the last 3 months, with their share of TipRanks ratings under the number. |
| `tph` | TipRanks hold | vote | 108 | tpa |  | Hold ratings over the last 3 months, with their share of TipRanks ratings under the number. |
| `tps` | TipRanks sell | vote | 109 | tpa |  | Sell ratings over the last 3 months, with their share of TipRanks ratings under the number. |
| `trt` | TipRanks avg target | px | 110 | tpa |  | TipRanks’ average analyst price target over the last 3 months. Called TipRanks target until v738. |
| `trup` | TipRanks upside | sp1 | 111 | tpa |  | TipRanks avg target ÷ Last − 1: how far the average target is above (+) or below (−) the current price. Measured from Close until v738. |
| `tplo` | TipRanks lowest target | tgt | 112 | tpa |  | How far the lowest TipRanks analyst price target of the last 3 months is from Last (target ÷ Last − 1; green + above the current price, red − below), with the target itself under it. Sorting sorts by that distance. |
| `tphi` | TipRanks highest target | tgt | 113 | tpa |  | How far the highest TipRanks analyst price target of the last 3 months is from Last (target ÷ Last − 1), with the target itself under it. Sorting sorts by that distance. |


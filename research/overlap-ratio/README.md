# Overlap ratio: which "back and forth vs trending" measures carry forward (Nov 28 2026)

**Question (user, 28 Nov 04:20 ET):** an overlap ratio in the Stock Selection ladder format (20 / 10 / 5 / 3-day, previous day,
last session) showing whether price moves back and forth or trends. Options measured before discussing them.

**Outcome:** the user chose option 2 (path ÷ range, 4 am–8 pm, 5-minute closes, the thin-trade range) plus swing columns at 0.5 / 1 /
1.5 / 2%; built as AQA v740 (Stock Selection's Back-and-forth group; CLAUDE.md §9 v740). The live zigzag counts an exact-threshold move
(a tolerance of 1e-9 of the price); the research's `zigzag.py` did not settle such ties, which changes a handful of counts and none of
the conclusions.

**Data:** Alpaca SIP daily bars (`split,spin-off`) for the 350 ADV-list names, 1 Aug 2025 – 27 Nov 2026 (334 sessions); 5-minute
bars, regular session 9:30–16:00 ET, for the 60 names with the highest snapshot ADV (SNXX included), 20 May – 27 Nov 2026.
`fetch.py` then `measure.py` (keys read at run time from `get_app_client_keys`, kept in memory).

**Candidates** (per day, then averaged over the window, unless "window"):
- `ov` range overlap = share of the day's high–low inside the previous day's high–low (the Narrow Range Screener's overlap, v691)
- `body` = |close − open| ÷ (high − low)
- `chop` Choppiness Index (window) = log10(Σ true range ÷ (window high − window low)) ÷ log10(N)
- `stack` (window) = Σ (high − low) ÷ (window high − window low)
- `erc` trend efficiency on closes (window) = |C_end − C_start| ÷ Σ |daily change| (the oscillation-vs-trend score at day steps)
- `ier` intraday efficiency = |close − open| ÷ path of 5-minute closes; `ipr` intraday path ÷ (high − low) (times the range was walked)
- `atr` = mean true range ÷ previous close (the positive control)

**Persistence** = Spearman rank correlation across names between consecutive non-overlapping windows, averaged over the pairs in
the last 252 sessions; "ex ATR" = the same after removing each window's ATR% rank (is it only volatility?). Names with ATR% under
0.3% (cash funds) left out. 20-day: 12 pairs, 341 names; intraday: 5 pairs, 58 names.

| measure | 20-day | ex ATR | 5-day | 3-day | rank corr with ATR% |
|---|---|---|---|---|---|
| ATR% (control) | 0.94 | — | 0.88 | 0.84 | 1 |
| **range overlap** | **0.44** | **0.44** | 0.15 | 0.06 | −0.05 |
| **intraday path ÷ range** (58 names) | **0.37** | **0.34** | 0.15 | 0.12 | −0.26 |
| stack | 0.08 | 0.09 | 0.09 | 0.06 | −0.09 |
| trend efficiency, closes | 0.03 | 0.04 | 0.02 | 0.02 | 0.01 |
| Choppiness Index | 0.01 | 0.01 | 0.02 | 0.01 | −0.10 |
| intraday efficiency (58 names) | 0.01 | −0.01 | −0.01 | 0.02 | 0.23 |
| body share | 0.01 | 0.01 | −0.01 | 0.00 | 0.07 |

Day to day (yesterday's value vs today's): overlap −0.05, body 0.00, intraday efficiency 0.05, path ÷ range 0.08, ATR% 0.74.

**Reading:** the two measures of a stock's *habit* carry forward and are not volatility under another name: how much each day
overlaps the day before (20-day average), and how many times price walks its own range inside a day. The measures of whether a
*window trended* (efficiency, Choppiness Index, stacking, body share) do not carry forward at all, the same as direction (§9a,
and the 30-minute result in the lab's oscillation score). Single days and 3–5-day averages are mostly noise for every measure.

**Spread of 20-day range overlap** (latest window, 350 names): p10 0.34, median 0.46, p90 0.58. Per day (87,523 name-days):
median 0.52; 13% of days have no overlap (a gap or a clean break), 11% sit fully inside the day before.
Checked against raw bars: SPY 27 Nov 719.61–729.15 vs 25 Nov 695.45–718.43 = 0; NVDA 27 Nov 145.39–151.98 vs 141.17–150.37 = 0.756.

**Not measured yet:** whether a high 20-day overlap or path ÷ range goes with better cycles bot returns (the per-stock reports in
`cached_cycles_reports` could test it); path ÷ range on all 350 names and over more than 6 months; whole-day (4 am–8 pm) ranges
instead of regular-session ones.

## NVDA worked example (27 Nov 2026; `nvda_example.py`)

NVDA fell 30% over the 20 sessions (close 213.66 on 29 Oct → 150.49 on 27 Nov).

| | 20d | 10d | 5d | 3d | Wed 25 Nov | Fri 27 Nov |
|---|---|---|---|---|---|---|
| range overlap, regular session | 0.42 | 0.43 | 0.22 | 0.36 | 0.00 | 0.76 |
| range overlap, whole day (4 am–8 pm, `wholeday_ranges`) | 0.56 | 0.57 | 0.42 | 0.60 | 0.18 | 0.61 |
| path ÷ range, regular, 5-min | 3.75 | 3.62 | 3.89 | 4.08 | 4.10 | 3.97 |
| path ÷ range, whole day, 5-min | 5.02 | 5.03 | 4.52 | 5.00 | 4.94 | 3.94 |
| trend efficiency, closes | 0.36 | 0.16 | 0.06 | 0.86 | – | – |
| Choppiness Index | 38.5 | 51.0 | 48.6 | 35.7 | – | – |

Against the 350 names (20-day): regular overlap median 0.46 (NVDA 33rd percentile), whole-day median 0.55 (NVDA 60th);
zero-overlap days in 20: NVDA 7 regular / 1 whole day, list average 3.8 / 1.2. Path ÷ range among the 60 most traded: p10 3.70,
median 3.98, p90 4.30. Trend efficiency median 0.20 (p90 0.41); Choppiness Index median 48.3. The regular-session overlap from
Alpaca bars equals the one from the night job's stored highs / lows (0.419 both).

## Whole day, 4 am–8 pm (user, 28 Nov 04:41 ET: "I want whole day data ... included in these calculations"; `wholeday.py`)

Ranges = `wholeday_ranges` (the 3-trades-or-$100k rule); path = 5-minute closes 4:00–20:00 (17:00 on the 27 Nov early close);
trend efficiency on the last 5-minute close by 8 pm; Choppiness Index on whole-day true ranges (vs the previous official close,
as Whole-day ATR). NVDA, Prev = Wed 25 Nov, Last = Fri 27 Nov:

| | 20d | 10d | 5d | 3d | Prev | Last | 20d context |
|---|---|---|---|---|---|---|---|
| overlap | 0.56 | 0.57 | 0.42 | 0.60 | 0.18 | 0.61 | 350 names p10 0.47 / median 0.55 / p90 0.63 |
| path ÷ range | 5.14 | 5.18 | 4.80 | 5.48 | 6.37 | 3.95 | 60 names p10 5.40 / median 5.85 / p90 6.57 |
| trend efficiency (8 pm) | 0.33 | 0.17 | 0.08 | 1.00 | 0.02* | 0.14* | 60 names p10 0.03 / median 0.23 / p90 0.37 |
| Choppiness Index | 43.1 | 55.4 | 51.6 | 47.7 | – | – | 350 names p10 40.3 / median 50.6 / p90 60.3 |

\* single day: 4 am price to 8 pm price ÷ that day's 5-minute travel. Wed 25 Nov: the raw 5-minute high was $155.77, left out by
the rule (high $152.50 at 04:01 ET), so path ÷ range reads 6.37 on the rule's range and 4.94 on the raw one.

**Persistence, whole day vs regular hours** (60 names, 5-minute bars 20 May – 27 Nov 2026, raw bar highs / lows, not the rule;
5 pairs of 20-session windows, 22 of 5-session): overlap 0.28 vs 0.43 (5-day 0.09 vs 0.17); path ÷ range 0.46 vs 0.42 (0.23 vs
0.22); trend efficiency 0.09 vs 0.06; Choppiness Index −0.04 vs 0.02; ATR% 0.96 vs 0.96. Small sample: the rule-based whole-day
overlap has only 25 stored sessions and was not tested for persistence.

## Re-test on 350 names, 146 sessions, 4 am–8 pm (user, 28 Nov 05:37 ET: "Yes" to backfill and re-test)

**Data, local only (nothing written to the database):** `backfill_wd.py` ran the night job's own `compute_session` (3 trades or $100k)
for every session 1 May – 27 Nov 2026: 51,014 name-sessions, 69,560 Alpaca requests, 15.7M tape trades read, 0 tape-check misses.
`fetch5.py`: 5-minute SIP bars (raw), 4:00–20:00, reduced per name-day (50,985). `zigzag.py`: the same bars, path counting only
reversals of at least 0.1% / 0.25% / 0.5%. Analysis `retest.py` (output `retest_output.txt`) and `zig_test.py` (`zigzag_output.txt`).
Prices put on one basis across splits with adjusted ÷ raw close.

**Checks:** (1) the backfill equals the stored `wholeday_ranges` on all 8,750 rows of the 25 stored sessions, 0 differences in any of
the 7 fields. (2) 5-minute 4 am–8 pm high / low = the backfill's raw extremes on 50,882 of 50,985 name-days; the 103 others, and the
1% of regular-session highs / lows that differ from the daily bar, are the known daily-vs-minute-bar prints at the open and close
(CLAUDE.md §5.9). (3) The zigzag at threshold 0 equals the 5-minute path on every name-day (max difference 1e-13).

**Persistence** (Spearman between consecutive non-overlapping windows; 20-day = 6 pairs, 10-day 13, 5-day 27, 3-day 47; ~344 names):

| measure | 20d | 10d | 5d | 3d | day to day | 20d ex ATR | 20d range over pairs |
|---|---|---|---|---|---|---|---|
| 1 overlap, 4 am–8 pm (rule) | 0.30 | 0.14 | 0.05 | −0.02 | −0.11 | 0.28 | 0.22–0.33 |
| 1 overlap, regular hours | 0.46 | 0.27 | 0.15 | 0.06 | −0.04 | 0.46 | 0.41–0.52 |
| **2 path ÷ range, 4 am–8 pm (rule)** | **0.75** | **0.62** | **0.46** | **0.34** | 0.16 | **0.73** | 0.71–0.78 |
| 2 path ÷ range, regular hours | 0.26 | 0.17 | 0.10 | 0.08 | 0.05 | 0.24 | 0.18–0.38 |
| 3 trend efficiency, 8 pm prices | 0.05 | 0.04 | 0.01 | 0.01 | – | 0.05 | −0.07–0.14 |
| 3 Choppiness Index, 4 am–8 pm | −0.03 | −0.04 | 0.00 | −0.01 | – | −0.03 | −0.15–0.07 |
| control: 4 am–8 pm ATR% | 0.94 | 0.91 | 0.89 | 0.86 | 0.77 | – | 0.91–0.95 |

Option 2 holds in both halves of the period (0.73 recent, 0.76 earlier) and in both liquidity halves (0.58 more traded, 0.79 less).
It rises with the share of a name's trades made outside regular hours (rank 0.56) and with $ ADV (0.38); with that share and ATR%
both removed it is still 0.57 at 20 days (0.29 at 5). Options 1 and 2 measure different things (rank −0.08).

**Is option 2 bid-ask bounce?** No, on this test. Counting only reversals of at least 0.1% leaves its independent part unchanged
(0.57 → 0.57 at 20 days after removing extended share and ATR%); at 0.25% it is 0.46, at 0.5% 0.35. With a fixed % threshold the
measure leans towards volatility (rank with ATR% 0.83 at 0.25%, 0.90 at 0.5%), and the number of 0.5% swings a day is almost ATR%
itself (0.97). Persistence raw: 0.81 / 0.88 / 0.91 at 0.1 / 0.25 / 0.5%.

**Spread (latest 20 days, 350 names):** overlap 0.47 / 0.55 / 0.63 (p10 / median / p90); path ÷ range 4.59 / 5.64 / 6.45;
0.5% swings a day 3.7 / 8.7 / 27.1. **NVDA:** overlap 0.56 (59th percentile), path ÷ range 5.14 (25th), at 0.5% 3.52 (62nd),
20.4 swings of 0.5%+ a day (80th); Wed 25 Nov 24, Fri 27 Nov (half day) 12. Trend efficiency 0.33 (83rd), Choppiness 43.1 (16th).

**Not tested:** whether any of these goes with better cycles bot returns. **Tested since (28 Nov 2026):** options 1 and 3 add nothing
beyond ATR and the 0.5% swing count to the bot's next-day or next-5-session return; they describe a finished window well
(`research/cycles-vs-swings/README.md`).

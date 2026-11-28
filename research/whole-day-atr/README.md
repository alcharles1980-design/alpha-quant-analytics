# Whole-day (4 am – 8 pm) true range and ATR, and thin extended-hours trades (Nov 27 2026)

**Asked by the user (27 Nov):** measure ATR on the whole day, 4 am to 8 pm (highest and lowest price of pre-market + regular +
after-hours), see the difference on NVDA, then how to handle thin trades, tested on ~30 names of the $1bn and $500m lists.

## Definitions
- **Regular** (what Stock Selection shows today): true range = max(regular high, previous official close) − min(regular low, previous
  official close), Alpaca SIP daily bars `split,spin-off`; ATR = simple mean of the last N finished sessions; % = ATR $ ÷ last close.
  Daily bars' high / low are the regular session only (CLAUDE.md §5.9, re-measured on 350 names).
- **Whole day:** the same with the high / low of every 1-minute SIP bar from 04:00 to 19:59 ET. Previous close unchanged (the official
  close), so a whole-day true range is never below the regular one (104 of 104 NVDA sessions). A first draft used the previous
  session's 8 pm price as the previous close; that moves after-hours moves onto the day before and made ATR5 / ATR3 *lower*. Not used.
- **Thin-trade rules:** an extended-hours price beyond the regular band counts only if the rule confirms it, from the raw SIP tape with
  odd lots and any print outside its own minute bar dropped (that reproduces the bars' extremes exactly: 0 mismatches on 600 sessions).
  "N trades" = the furthest price with at least N trades at or beyond it; "$X" = the furthest with at least $X traded at or beyond it;
  "3t or $100k" = whichever of the two reaches further.

## Results
- **NVDA** (29 Oct – 25 Nov): ATR20 $13.94 → $16.03 (+15.0%), ATR14 +13.3%, ATR5 +1.8%, ATR3 +0.5%. Thin-trade rules change it by
  under 0.3% (NVDA's extended moves had $0.2–8.8bn behind them).
- **30 names** (15 evenly spaced by ADV in each band, lists of 24 Nov; 600 sessions, 881,770 tape trades read): whole-day ATR20 a median
  **+11.2%** (+14.4% $1bn–5bn, +8.8% $500m–1bn), from +4.4% (IYR) to +45.6% (VTEB).
- **Thin prints matter in quiet names.** Share of the extra 20-day range that "3t or $100k" removes: median 6% in $1bn–5bn, 46% in
  $500m–1bn. Extensions resting on a single trade: 17 of 300 sessions ($1bn–5bn), 39 of 300 ($500m–1bn). Bond ETFs and defensives
  carry most of it: AGG +28% → +3%, VTEB +46% → +14%, DUK +25% → +8%, ORLY +28% → +14%. Active names barely move: BE +15% → +15%,
  IREN +11% → +11%, APP +19% → +18%.
- **Worst single print:** ROST 11 Nov, one after-hours trade of $24,679 took the true range from $4.03 to $9.49.
- **Rules compared** (all 30, median ATR20 uplift): raw +11.2%, 2 trades +10.1%, 3 trades +8.3%, $100k +8.2%, **3t or $100k +8.8%**,
  3t or $250k +8.6%, 3t or 0.01% of ADV +8.8%. Cutting the pre-market to 7 or 8 am removes real moves (NVDA 10 Nov: $717m traded above
  the regular range, mostly before 7 am), and minute VWAPs trim every extended day; both rejected.
- **Checks:** every regular ATR20 equals the page's value (30 of 30, ss_rows735.json); NVDA whole-day highs / lows agree across Alpaca
  1-minute bars, Alpaca hourly bars and Polygon minute aggregates on all 103 finished sessions; every NVDA whole-day extreme of the last
  20 sessions is a real trade on the tape.

## For a page version
Raw whole-day highs / lows are cheap from **hourly** bars (identical to minute bars on 103 of 103 sessions). The thin-trade rule needs
the tape around each extension (881,770 trades for these 30 names over 20 days), so it belongs in a nightly job that stores each
session's confirmed whole-day high and low per name (two numbers a name a day), not in the browser.

## Files
`nvda_ext_atr.py` (first NVDA pass, 8 pm previous close), `hourly_vs_min.py`, `nvda_wholeday.py` (the definition above + Polygon and
tape checks), `nvda_thin.py`, `thin30b.py` (the 30-name test; output in `thin30b_out.txt`, JSON in the scratchpad), `withkeys.py` /
`withpoly.py` (load AQA's keys into the environment only). They expect `ss_rows735.json` (the page's own rows) beside them.

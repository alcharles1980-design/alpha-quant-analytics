# Options, IV and HV: an NVDA example (Nov 28 2026)

**Question (user, 28 Nov 18:51 ET):** show an options / IV / HV section with real numbers for NVDA before anything is built.
Nothing is stored or added to the app. Scripts: `hist2.py` (a year of IV30 from Alpaca's daily option bars), `today.py` (the
chain at Friday's close from the OPRA snapshot), `metrics.py` (HV, comparisons, forecast checks). Keys from `get_app_client_keys`.

**Data found:** the OPRA snapshot gives IV and greeks for near-the-money contracts; daily option bars go back at least to Jan 2024;
the option contract list (trading API, `status=inactive`) names expired contracts. The existing `iv_history` table is 19 names,
nearest weekly expiry (~3 days), indicative feed, since 22 Jun 2026: not usable for this.

**Method.** IV per contract by Black-Scholes (r 4%, no dividend), ATM = mean of call and put IV at the nearest traded strikes
either side of the close, interpolated to the close; IV30 = total-variance interpolation between the nearest Friday expiries with
an ATM IV either side of 30 days. HV = st. dev. of daily log close-to-close returns × √252. 296 sessions, 3,150 contracts, 36 bar
requests. **Cross-check, Fri 27 Nov:** IV30 65.6% from closing trades, 65.3% from closing quotes (13:15 ET, half day), Alpaca's
own per-contract IV 66.6%.

**NVDA at the Fri 27 Nov close (150.49):** IV30 65.3%, IV7 84.6%, IV90 56.8%; HV10 172.4%, HV20 127.5%, HV60 76.8%; IV ÷ HV20
0.51; implied daily move ±4.1% (±$6.22); IV rank 72 / percentile 98% (252 sessions, low 28.7% on 6 Oct, high 79.3% on 20 Nov);
25-delta skew put 69.4% − call 64.6% = +4.9 pts; volume calls 1.15M / puts 0.58M (P/C 0.50); open interest (25 Nov, expiries to
Feb 2027, strikes within the year's range) calls 4.92M / puts 3.23M (0.66); ATM spread 0.3% (18 Dec monthly) to ~2% (weeklies).
ATR20 9.37%; ATR20 ÷ daily HV20 over the year median 1.40 (p10 1.17, p90 1.67), so IV30 implies a daily true range of ~5.8%.

**Forecast checks (232 days, 26 Nov 2025 – 29 Oct 2026, next 20 sessions' realised volatility):** IV30 above the realised on 57%
of days, median ratio 1.03; mean absolute error IV30 7.4 pts, HV20 10.1, HV60 8.1; correlation IV30 0.24, HV20 −0.24. Without
the last 6 weeks: IV 5.7 vs HV20 7.9. Latest: IV30 40.3% on 29 Oct against 127.5% realised (20 Nov −14.0%, 23 Nov +31.5%).
One name, one year, overlapping windows.

## Last 30 days and next 30 days (user, 28 Nov 19:04 ET; `window.py`, `window2.py`)

**Last 22 sessions (28 Oct – 27 Nov):** the move priced the evening before (IV30 ÷ √252) held on 11 of 22 days (a normal day: 68%).
Realised volatility 121.4% against IV30 56–57% on average (40.5% at the 27 Oct close); without 20 Nov (−14.0%, priced 3.4%) and
23 Nov (+31.5%, priced 5.0%) realised 50.4%. On 18 Nov the whole curve fell ~15 points (27 Nov expiry 87.1% → 55.4%, 18 Dec
65.6% → 51.3%), real in every expiry, before the 20 Nov fall.

**Next 30 days, Friday close (150.49), 1 s.d. to each expiry close:** 4 Dec ±11.7% ($132.86–168.12), 11 Dec ±14.9%, 18 Dec ±16.8%,
24 Dec ±18.1% ($123.21–177.77), 31 Dec ±19.5%; HV20 would say ±35.0% to 24 Dec, HV60 ±21.1%. Priced daily move by stretch
(forward variance, Alpaca calendar sessions): to 4 Dec 5.24% ($7.89), to 11 Dec 4.11%, to 18 Dec 3.49%, to 24 Dec 3.40%, to 31 Dec
3.54%. Nov 20 and 23 leave ATR20 on 21 and 22 Dec.

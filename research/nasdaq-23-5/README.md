# Nasdaq 23/5: what the feeds return now (measured Tue 8 Dec 2026, 02:13-02:40 ET)

Albert, 8 Dec 2026 02:11 ET: check everything that captures overnight and extended-hours data now that the exchanges trade 23 hours.
Probes in this folder (GET only, AQA's Algo Trader Plus key read from `get_app_client_keys` into memory; `python3 pN.py`).

## The new session (Alpaca docs, Nasdaq, Databento; links at the bottom)
- Exchanges (Nasdaq, NYSE Arca, Cboe EDGX, MEMX; 24X later) trade **21:00-04:00 ET**, Sunday 21:00 to Friday 20:00. 20:00-21:00 is a
  pause: SIP and exchanges dark, the overnight ATSs (Blue Ocean, Bruce, Moon) keep trading. Started Sun 6 Dec 2026.
- SIP carries exchange quotes and **every trade** overnight (ATS trades go to the FINRA TRF in real time); ATS quotes stay off the SIP.
- Alpaca sends overnight orders to market makers, which "may fill principally or route to an eligible ATS or NMS destination". Blue
  Ocean is no longer the only place an overnight order fills.
- Overnight trades add to consolidated volume but not to the consolidated high / low / last sale. Trades after 20:00 (TRF) / 21:00
  (SIP) take the next day's trade date.

## Measured
| | result | probe |
|---|---|---|
| Latest trade / quote at 02:13 ET | `sip` live (trades 2-240 s old, quotes from Q / P / K / U, two-sided); `boats` live; `overnight` trades ~15 min old (quotes current); `iex` stopped at 16:59-17:00; `delayed_sip` 15 min | p1, p7 |
| SIP vs BOATS tape, NVDA, Sun 21:00-Mon 04:00 | SIP 174,678 trades / 6.34M shares (D 4.87M, Q 0.72M, P 0.57M, K 0.17M); BOATS 18,542 / 0.73M (11%) | p2 |
| Every BOATS print is on the SIP | 1,368 of 1,368 NVDA (36 / 36 AAPL, 12 / 12 AMZN) BOATS prints found on SIP as TRF (`D`) prints, median 0.39 s later | p3 |
| 20:00-21:00 | SIP 0 trades; BOATS trades (NVDA 4,508 Mon, 19,246 Sun); all of them appear on SIP in the **21:00 minute** (reported at 21:00, conditions `@ T [I]`), so SIP's 21:00 bar holds the whole 20-21 hour's range | p4, p8 |
| SIP 1-minute bars overnight | exist; bar `n` = tape count on 29 of 29 minutes (odd lots included) | p4, p11 |
| Finished daily bar of Mon 7 Dec | `v` and `n` now include the night session (NVDA v 331.16M = night 6.34M + 4am-8pm 325.31M; SOXL 233.3M = 19.0M + 213.2M); `h` / `l` still the regular session | p5 |
| Snapshot `dailyBar` at 02:15 ET Tue | still Mon 7 Dec (unchanged behaviour) | p5 |
| Overnight $ on the 306 Stock Selection names | Sun night: SIP $7.19bn in 251 names, BOATS $0.99bn (13.8%) in 185; Mon night to 02:00: SIP $4.18bn, BOATS $0.55bn (13.1%). Old regime, Thu night 20:00-04:00: BOATS $5.57bn in 224 names | p6 |
| Names with no BOATS trading at all | Sun night 33 of the page's names with >$100k on SIP had 0 on BOATS (AXP, GS, MA ...); SOXL's last BOATS trade is Fri 4 Dec 03:59 ET while SIP shows 19.0M shares Sun night | p2, p6 |
| Pre-market 04:00-04:01 | used to hold the overnight TRF batch: 5-21% of a session's pre-market trades (NVDA 10-16%, SOXL 14-21%); on Mon 7 Dec 0-6% | p8, p9 |
| Hidden levels since 7 Dec | BOATS spread wider ($0.59-0.64 average vs $0.36-0.43 before); against the SIP NBBO most bursts sit near the mid (NVDA 134.07 = mid of 134.04 / 134.10), two below the NBBO bid (SMCI, RKLB) | p10, SQL |

## Database view (8 Dec 02:30 ET)
- `overnight_actives` (BOATS): $ traded Mon 30 Nov-Fri 4 Dec $3.3-7.0bn a night; Mon 7 Dec session $1.9bn, Tue 8 Dec so far $0.9bn.
- `session_pace_curve`: pre-market 25.2% complete at minute 0 (the old 04:00 batch); overnight curve built on BOATS 20:00-04:00.
- `integrity_log`: no overnight alarms yet.

Sources: [Alpaca 23/5 FAQ](https://docs.alpaca.markets/us/docs/nms-exchanges-235-overnight-dec-6-2026-faq),
[Alpaca 23/5 page](https://docs.alpaca.markets/us/docs/nms-exchanges-235-overnight-dec-6-2026),
[Alpaca blog](https://alpaca.markets/blog/alpaca-enables-23-5-trading/),
[Databento](https://databento.com/blog/us-equities-overnight-trading), [Nasdaq 23/5](https://www.nasdaq.com/23-5-trading).

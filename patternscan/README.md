# patternscan: the scanner behind Chart Pattern Scan (v794, 13 Dec 2026; seven time frames since v795; intraday trend windows calibrated v796)

Albert, 13 Dec 2026: a page where he types a ticker and taps Scan, running the research lab's pattern scan (trendlines, the lab
scanner, the outside pattern libraries, trend states on daily / weekly / monthly bars); used now and then; results kept only for the
day. Plan agreed 19:16-20:18 ET; "Yes, go ahead, build it" 20:53 ET.

**v795 (13 Dec 2026, 23:29 ET):** "the most important thing is having multi-time frame analysis. The charts should be at the very top
... a 30-minute chart with its respective analysis. 1 hour, 4 hours, 1 day, 1 week, 1 month, and 1 year charts." The container now runs
`mtf.py SYM OUT`: the same lab chart tools on seven bar sizes, a chart and its reading for each.

```
app page (#patternscan) --> Worker aqa-pattern-scan (worker.js) --> container Scanner (container/, Python 3.13, standard-3)
                               KV aqa-pattern-scan: results + charts            mtf.py SYM (7 time frames, ~1 min at 2 vCPU)
                               until 4 am ET; daily limit                       Alpaca SIP 30-minute and daily bars (AQA's key, GET only)
```

## Pieces

| file | what |
|---|---|
| `worker.js` | `GET/POST /api/scan`, `GET /api/img/DAY/SYM/KIND`, `GET /api/usage`. Results in KV until the next 04:00 ET (a "day" runs 4 am-4 am ET). `DAILY_LIMIT` (50) scans started a day; a cached result costs nothing. The container is woken only when a scan is started or one is in progress. Before it sleeps (90 s without a request) `Scanner.onActivityExpired` stores any finished result or error in KV and stays awake while a scan still runs, so a phone that locks mid-scan loses nothing (13 Dec 2026). A scan started before 4 am ET and finished after it is kept under the new day. The Alpaca key is AQA's own, read per scan with rpc `get_app_client_keys` (the app's public key, as the app does) and passed to the container in the request; never stored. |
| `wrangler.jsonc` | Worker + container (`standard-3`: 2 vCPU, 8 GiB since v795, was `standard-2`; at most 2 instances; one named instance `scanner` is used) + KV binding. |
| `container/server.py` | HTTP on 8080: `POST /run`, `GET /status`, `GET /jobs`, `POST /ack`, `GET /ping`. Runs `mtf.py` as a subprocess (7-minute limit, 2 at once) and returns `result.mtf` (one entry per time frame) and the charts as WebP (1800 px wide), keyed `30m_lab`, `30m_libs` ... `1M_libs`, `1Y_lab`. Exits on SIGTERM (it is PID 1). |
| `container/mtf.py` | **AQA's file.** Bars: Alpaca SIP 30-minute regular-session bars (clipped to each session's close from Alpaca's calendar, so early closes count), built into 1-hour (pairs from 09:30) and 4-hour (09:30-13:30, 13:30-close) bars; daily bars (adjustment all) built into weeks ending Friday, months and years. Per frame it runs the lab's `pattern_chart.py` and `pattern_libs_chart.py` with `--csv`, giving the engines one stand-in calendar date per bar (from 1901-01-01) and putting the real times back afterwards (`PS_DATEMAP`), then the lab's `price_map`, `confluence`, `agreement` and last bars (from `stock_run.py`). Trend states use the lab's `trend_states._one` on split-adjusted closes (the lab's own rule), completed bars only: D / W / M at the lab's windows (EXP-0268); 30m 13 (a session), 1h 35 (a week), 4h 20 (two weeks) from the lab's EXP-0322 (D-398, v796), with random paths that keep each bar's time of day for 30m and 1h (`one_slot`) and split-adjusted 30m closes; 1Y window 4 not calibrated (too few years). Years: only ~11 candles (history from 2016), too few for the engines (60), so a plain candle chart, each year's change and the range. Frames run 2 at a time (`PS_WORKERS`). |
| `container/lab/tools/_ps_axis.py` | **AQA's file**: real dates on the chart axes and titles when `PS_DATEMAP` is set. |
| `container/lab/` | **The lab's code, copied verbatim** (below). |
| `container/warm.py` | build-time import of everything and one stumpy call, so numba is compiled into the image. |
| `.github/workflows/deploy-patternscan.yml` | deploys on a push touching `patternscan/**` (Wrangler builds the image with the runner's Docker). |

## What is copied from the lab, verbatim

From `alcharles1980-design/quant-research-lab` at commit **`602e9cf2`** (branch `hindsight-oracle`; D-332, D-336, D-339):
`tools/stock_run.py`, `tools/trendline_chart.py`, `tools/pattern_chart.py`, `tools/pattern_libs_chart.py`, `engine/trend_states.py`,
`engine/trend_states_cal.json`, `engine/patterns.py`, `engine/pattern_libs.py`, `engine/trendlines.py`, `engine/__init__.py`,
`vendor/__init__.py`, and `vendor/patterns/` **without `stock_pattern`**.

**`stock_pattern` (stock-pattern, GPL-3.0) is left out**: the lab keeps it in its private repository only and AQA's repository is public.
The server runs the scan with `--libs` naming the other ten libraries (smc, harmonic_dj, taew, neurotrader, trendln, pytrendline,
candlekit, wave_alpha, stumpy, trendlib), so nothing calls it. `vendor/patterns/MANIFEST.json` still lists it (the lab's file, unchanged).
Each library keeps its own licence (MIT; stumpy BSD-3-Clause; trendlib Apache-2.0 with its NOTICE); see `vendor/patterns/README.md`.

**AQA's only changes to the copied files (v795):** `tools/pattern_chart.py` and `tools/pattern_libs_chart.py` import `_ps_axis` and, only
when `PS_DATEMAP` is set, draw the axis ticks and the title date from it; with it unset they are the lab's files (checked: identical output).
Re-apply these two small blocks after copying the lab's files again.

**Do not otherwise edit the copied files here.** When the lab changes them, copy them again at the new commit, update the commit above, and check
`python3 lab/tools/stock_run.py SYM OUT --libs <the ten>` here against the lab's own run on the same day (identical .md).

## Cost (Cloudflare Workers Paid, $5 a month)

Since v795 a scan keeps one `standard-3` instance (2 vCPU, 8 GiB) up ~2-3 minutes (the scan, then 90 s idle). Included each month:
375 vCPU-minutes, 25 GiB-hours of memory, 200 GB-hours of disk, so roughly 60-90 scans a month cost nothing; beyond that about $0.005-0.008 a
scan (memory is billed on the 8 GiB provisioned). At the daily limit every day (1,500 scans) it would be ~$10 a month. Looking at a result again costs nothing.

## Description only

Every pattern, from the lab and from each library, appears about as often in random prices as in real ones (the lab's
`reports/patterns/rates.csv`, `lib_rates.csv`); none is a tested forecast. The page says so.

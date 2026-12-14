# patternscan: the scanner behind Chart Pattern Scan (v794, 13 Dec 2026)

Albert, 13 Dec 2026: a page where he types a ticker and taps Scan, running the research lab's pattern scan (trendlines, the lab
scanner, the outside pattern libraries, trend states on daily / weekly / monthly bars); used now and then; results kept only for the
day. Plan agreed 19:16-20:18 ET; "Yes, go ahead, build it" 20:53 ET.

```
app page (#patternscan) --> Worker aqa-pattern-scan (worker.js) --> container Scanner (container/, Python 3.13, standard-2)
                               KV aqa-pattern-scan: results + charts            lab/tools/stock_run.py SYM  (~50 s at 1 vCPU)
                               until 4 am ET; daily limit                       Alpaca SIP daily bars (AQA's key, GET only)
```

## Pieces

| file | what |
|---|---|
| `worker.js` | `GET/POST /api/scan`, `GET /api/img/DAY/SYM/KIND`, `GET /api/usage`. Results in KV until the next 04:00 ET (a "day" runs 4 am-4 am ET). `DAILY_LIMIT` (50) scans started a day; a cached result costs nothing. The container is woken only when a scan is started or one is in progress. Before it sleeps (90 s without a request) `Scanner.onActivityExpired` stores any finished result or error in KV and stays awake while a scan still runs, so a phone that locks mid-scan loses nothing (13 Dec 2026). A scan started before 4 am ET and finished after it is kept under the new day. The Alpaca key is AQA's own, read per scan with rpc `get_app_client_keys` (the app's public key, as the app does) and passed to the container in the request; never stored. |
| `wrangler.jsonc` | Worker + container (`standard-2`: 1 vCPU, 6 GiB; at most 2 instances; one named instance `scanner` is used) + KV binding. |
| `container/server.py` | HTTP on 8080: `POST /run`, `GET /status`, `GET /ping`. Runs the scan as a subprocess (5-minute limit, 2 at once), returns the run JSON, the combined reading (.md) and the five charts as WebP (1800 px wide). |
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

**Do not edit the copied files here.** When the lab changes them, copy them again at the new commit, update the commit above, and check
`python3 lab/tools/stock_run.py SYM OUT --libs <the ten>` here against the lab's own run on the same day (identical .md).

## Cost (Cloudflare Workers Paid, $5 a month)

A scan keeps one `standard-2` instance up ~1-2 minutes (the scan, then 90 s idle). Included each month: 375 vCPU-minutes, 25 GiB-hours of
memory, 200 GB-hours of disk, so roughly 100-150 scans a month cost nothing; beyond that about $0.003 a scan (memory is billed on the
6 GiB provisioned). At the daily limit every day (1,500 scans) it would be ~$4 a month. Looking at a result again costs nothing.

## Description only

Every pattern, from the lab and from each library, appears about as often in random prices as in real ones (the lab's
`reports/patterns/rates.csv`, `lib_rates.csv`); none is a tested forecast. The page says so.

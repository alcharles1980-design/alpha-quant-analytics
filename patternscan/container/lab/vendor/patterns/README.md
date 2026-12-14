# Outside chart-pattern libraries (pinned copies; D-328)

Albert, 5 Dec 2026 22:25 ET: "we need to find several libraries from multiple sources, download, save, and update our skills or
create our skills with them." These are open-source libraries from GitHub and PyPI, saved at a pinned commit or version with
their own licence. Each folder's `SOURCE.md` gives the source, the sha256 of every original file and every change the lab made
(only what was needed to run on this workspace: pandas 3, packages the lab does not install, relative imports). The lab's own
scanner stays `engine/patterns.py` (docs/PATTERNS.md); these are second opinions and fill its gaps.

| Folder | Library | Source | Licence | What it adds |
|---|---|---|---|---|
| `smc` | smart-money-concepts | GitHub joshyattridge/smart-money-concepts @1b62fd6 (Apr 2026) | MIT | order blocks, liquidity pools, BOS / CHoCH, fair value gaps, retracements |
| `harmonic_dj` | HarmonicPatterns | GitHub djoffrey/HarmonicPatterns @1e0cd81 (Jun 2026) | MIT | Shark, 5-0, Alt Bat (+ Gartley, Bat, Butterfly, Crab, Deep Crab, Cypher, AB=CD), forming harmonics with projected D |
| `taew` | python-taew | GitHub DrEdwardPCB/python-taew @e94d044 (2021) | MIT | Elliott wave 5-wave counts |
| `stock_pattern` | stock-pattern | GitHub BennyThadikaran/stock-pattern @85c710d (Dec 2025) | GPL-3.0 | VCP; its own flags, double tops / bottoms, triangles, H&S, trend lines, harmonics |
| `neurotrader` | TechnicalAnalysisAutomation | GitHub neurotrader888/TechnicalAnalysisAutomation @da99c20 (2023) | MIT | H&S (R2 fit), flags / pennants, harmonics by directional change, market-profile levels |
| `trendln` | trendln | PyPI 0.1.18 | MIT | trend lines through 3+ extrema (several line-search methods) |
| `pytrendline` | pytrendline | GitHub ednunezg/pytrendline @d575f95 (2024) | MIT | scored trend lines with breakouts |
| `candlekit` | py-candlekit | PyPI 1.0.1 | MIT | a second candlestick engine (Nison) beside TA-Lib |
| `wave_alpha` | wave-alpha | PyPI 0.14.3 (only its pivots, Elliott templates, data types) | MIT | Elliott counts with the rules enforced: impulse, diagonals, zigzag, flats, triangle, WXY, multi-degree (D-339) |
| `stumpy` | STUMPY | PyPI 1.14.1 | BSD-3-Clause | matrix profile / MASS: past windows shaped like the latest bars (analogs) (D-339) |
| `trendlib` | trendlib | PyPI 0.1.0a4 source, Rust core built here | Apache-2.0 | 63 chart patterns, 12 harmonics incl. Wolfe waves (D-339) |

**Licences.** MIT except stock-pattern (GPL-3.0: kept inside this private repo, must not be redistributed), stumpy (BSD-3-Clause)
and trendlib (Apache-2.0; its NOTICE is kept beside its LICENSE).

**Not taken** (5 Dec 2026): PatternPy and TradingPatternScanner (CC BY-NC-SA 4.0: no commercial use); zeta-zetra/chart_patterns
(no licence); the Hugging Face model foduucom/stockmarket-pattern-detection-yolov8 (no licence stated, reads chart screenshots, six
shapes the lab already finds, self-reported mAP 0.61, needs ultralytics (AGPL) and torch); pyharmonics (overlaps HarmonicPatterns and
pulls in Binance, Alpaca-trade-api and yfinance clients); pandas-ta-classic candlesticks (a wrapper around TA-Lib, which the lab has).
No Python library was found for Wolfe waves or diamonds.

**Checked before saving:** the kept files were read; no network calls, subprocess, eval / exec or installers (trendln imports
yfinance only inside two plotting / demo functions). Dependencies needed beyond the lab's: mplfinance (BSD) and findiff (MIT).

**Commands:** `python tools/vendor_patterns.py fetch [NAME]` (download again at the pinned source and re-apply the changes),
`check` (hashes against MANIFEST.json), `list`.

**Status (D-331, 6 Dec 2026):** running. Albert approved running them here (5 Dec 2026 22:42 ET: "1"). `engine/pattern_libs.py`
feeds all eight the same bars beside engine/patterns.py and lists where they agree; `tools/pattern_libs_chart.py` draws them;
`tests/test_pattern_libs.py`; how often each fires on real and random prices: `reports/patterns/lib_rates.csv`; reference
docs/PATTERNS.md, section "Outside libraries"; skill `.claude/skills/pattern-scan`. One more change was needed once they ran on
real stocks: neurotrader's harmonic error took the log of 0 when D sat exactly at X's price (see neurotrader/SOURCE.md).

**Review (D-336, 6 Dec 2026):** no vendored file changed. The adapters in `engine/pattern_libs.py` changed: taew's counts are kept
only when they pass Elliott's rules (`ew_valid`), neurotrader's head & shoulders level is the neckline today, trendln gives its best
line still on its side of the close, candlekit records carry the lab's 10-bar trend. Libraries reviewed but not added (not run):
`docs/research/2026-12-06_pattern_toolkit_review.md`.

**Added (D-339, 6 Dec 2026):** Albert, 02:25 ET: "go ahead, add all of them" (the three candidates of the D-336 review; m-patternpy
has no licence and was not taken; pypnf (GPL-2.0, no signals) and findpeaks (heavy dependencies, adds little) were left out).
- `wave_alpha`: only `domain.py`, `pivots/` and `elliott/` (its data download, LLM, web, backtest and CLI parts are not kept). Its
  absolute imports are pointed at this copy. One change: its overlap rule counted only an end inside the earlier wave's range, so a
  wave 4 that ran past wave 1's start passed "no overlap" (AMZN, 6 Dec 2026); an end past the start now counts as overlap. Its rule
  evaluator walks a whitelisted syntax tree (no eval); templates are read with yaml.safe_load. Needs pydantic and PyYAML.
- `stumpy`: the whole package (43 modules). It reads its own files at import to collect numba settings and evals the fastmath text
  it finds in its own decorators. One change: that scan skipped only `__init__`, so the SOURCE.md and LICENSE kept beside the code
  broke it; it now reads `.py` files only. Needs numba and scipy; the first call in a process compiles (about 3-5 s).
- `trendlib`: version 0.1.0a4 is an alpha published only as source. The Rust core (`#![forbid(unsafe_code)]`, no runtime
  dependency, no file / network / process / environment access in its crates) is built here with maturin from the pinned source
  (sha256 in SOURCE.md) and the compiled `_core.abi3.so` is committed; `check` verifies it, `fetch trendlib` rebuilds it (needs
  cargo and maturin; a rebuild is not byte-identical, so the manifest then changes).
- Running beside the others (`engine/pattern_libs.py`; tests in `tests/test_pattern_libs.py`; rates in `reports/patterns/lib_rates.csv`:
  wave-alpha's counts and trendlib's patterns appear about as often in random prices as in real ones; stumpy is not counted).
  docs/PATTERNS.md, section "Outside libraries"; skill `.claude/skills/pattern-scan`.

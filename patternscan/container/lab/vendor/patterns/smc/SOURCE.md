# smart-money-concepts (smartmoneyconcepts)

- Source: https://github.com/joshyattridge/smart-money-concepts at commit 1b62fd6c41e1f508e7ed76831a039fa4c82d42f6 (2026-04-03)
- Licence: MIT (LICENSE here, the library's own)
- Fetched: 2026-12-05 by tools/vendor_patterns.py (D-328)
- What it finds: order blocks, liquidity pools, break of structure / change of character, fair value gaps, swing highs / lows, retracements
- Files kept (sha256 of the original file before any change):
  - `__init__.py` 24fc505a96ce88f6696b97f1d8344ffa06e4a246f13cb740fb62e68f67646ffe
  - `smc.py` 6dd994e65322233be420ae750075cbe11a6ca55531521f2afe26b14adf036793
- Changes made by the lab (exact replacements, each applied once):
  - `__init__.py`: replaced
    ```
    from smartmoneyconcepts.smc import smc
    ```
    with
    ```
    from .smc import smc  # AQA lab: relative import (vendored)
    ```

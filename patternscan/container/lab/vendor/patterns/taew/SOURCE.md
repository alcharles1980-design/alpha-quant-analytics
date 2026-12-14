# python-taew (Elliott wave labelling)

- Source: https://github.com/DrEdwardPCB/python-taew at commit e94d044684d8c628cd9b0dd246e162ead1ca025d (2021-05-08)
- Licence: MIT (LICENSE here, the library's own)
- Fetched: 2026-12-05 by tools/vendor_patterns.py (D-328)
- What it finds: Elliott wave 1-2-3-4-5 counts (traditional, alternative, practical 3 / 4 / 5-wave rules) with Fibonacci checks
- Files kept (sha256 of the original file before any change):
  - `__init__.py` b5db894004228ed2394971b2b323a3cba5594460c2bea6c4bc0d5d625db53f8d
  - `ew.py` 69c391589e02eb9ccb79a527430e5ae2e3f636ed82dae627be89b4c664ffea6c
- Changes made by the lab (exact replacements, each applied once):
  - `__init__.py`: replaced
    ```
    from taew.ew import *
    ```
    with
    ```
    from .ew import *  # AQA lab: relative import (vendored)
    ```

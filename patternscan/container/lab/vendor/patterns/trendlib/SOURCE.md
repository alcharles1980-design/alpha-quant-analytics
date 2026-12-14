# trendlib (GAIIN Technologies): Rust-core indicators and patterns

- Source: https://pypi.org/project/trendlib/ version 0.1.0a4 (source sha256 ef6d6ce3f0cac502d9c711abb786ac7e8beef999f48351eb4c71bc39b2a13ba8; Rust core built here with maturin)
- Licence: Apache-2.0 (LICENSE here, the library's own)
- Fetched: 2026-12-06 by tools/vendor_patterns.py (D-328)
- What it finds: 63 chart patterns (head and shoulders, double / triple tops, wedges, channels, triangles, flags, cup with handle, busted patterns, Adam & Eve ...), 12 harmonics including Wolfe waves, 19 bar patterns, 61 candlesticks and 170+ indicators; built here from its pinned source (Rust core, forbid(unsafe_code), no runtime dependencies)
- Files kept (sha256 of the original file before any change):
  - `__init__.py` d881646d745ff86cf07d90959a38c2e16ac082ebaa36c6d98c1019a2e6e0c344
  - `_convert.py` 34a2c7cd5e9081e8af6736ea9bbbf6bf7fddcf9f059f8f3fcd88b7225e460c81
  - `_core.pyi` 2715f5ccf92d5a2b032a8c879b346906e9cc56224aff8bab7d2c1bcfa75c3903
  - `_functions.py` 91c27fc4738d97c37a050a9a75fe33d45a872fa610d5b9b595cddeb9fc9f9a93
  - `_stream_base.py` c41c25b9f562699b8ca732c219f656ab2d4caee11855dd47eca5a7c43aeba055
  - `errors.py` e6aae1b5d6ac47de890048ab95121545fbb422e57753837b7ec89aac8f1f66a4
  - `stream.py` 01e8d67c4beb7a62f9e8a7c61467076b1fc36554a65d357422b5e67be8097144
  - `_core.abi3.so` 30023c5f1ba5d56fc65e3adc34ff2cefd4f6e0604d69e3f1c4967496e9ca3723
- Imports pointed at the vendored copy: `from trendlib import` -> `from vendor.patterns.trendlib import` (6 places)
- Imports pointed at the vendored copy: `from trendlib.` -> `from vendor.patterns.trendlib.` (4 places)
- The compiled extension (`_core*.so`) was built here from the pinned source; a build is not byte-identical, so `check` verifies the committed file. Rebuild: `python tools/vendor_patterns.py fetch trendlib`
- Changes made by the lab: none

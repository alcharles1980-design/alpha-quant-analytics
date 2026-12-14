# wave-alpha (Alex Chen): Elliott wave engine

- Source: https://pypi.org/project/wave-alpha/ version 0.14.3 (wheel sha256 6a679bb389486eb736ab7625c3b2d59ffc76e4cd58522947a4b3472f025923e1)
- Licence: MIT (LICENSE here, the library's own)
- Fetched: 2026-12-06 by tools/vendor_patterns.py (D-328)
- What it finds: Elliott wave counts that enforce the rules (impulse, leading / ending diagonal, zigzag, flat, expanded flat, contracting triangle, WXY) on multi-degree ATR zigzag pivots, scored by fit, Fibonacci confluence and recency; only its pivots, Elliott templates and data types are kept (its data download, LLM, web and backtest parts are not)
- Files kept (sha256 of the original file before any change):
  - `__init__.py` 1268d0659894e6d21ca1141ec731cbfefdaf7bd2d303d8242f86033cee89d08d
  - `domain.py` 0b03bb7dbba63e88642c940652593b161e5b78da2949dac5fb18440a2f6efb66
  - `elliott/__init__.py` e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
  - `elliott/dsl.py` 13d107805c8a0680537a352a9265dc7d566ba58145b2ae4bb3eeba2cf7db8187
  - `elliott/enumerator.py` 964105f413f385dbb96d84289a88d3ff0b2acfb5aa4865a1a951e1d5941adeee
  - `elliott/fib.py` 3abbc2b912198890253d0f9f87db7f554bd4666013d883fe9c86b20d4da59d15
  - `elliott/fib_bands.py` 0f70bc21846feb90e36f26144193ff9e5accc61dbad0212655c2b6ecccd36236
  - `elliott/fib_features.py` 4214de6fbc009885cdee20446f7be2fd21a32367d17eaa16910779f9c288b371
  - `elliott/models.py` 921dc242017e468716529588e6b8904c060f5b705fd572c38797944db66c157a
  - `elliott/templates.py` 7221fc5cee2724f93c5287041015e979c7b6fbed54f497f1dc34ece9c297516b
  - `elliott/validator.py` 65887d7c762b22f277ab511be5ea5e4f4049a1e8169f83682b8579ae3a9e8211
  - `elliott/templates_data/contracting_triangle.yaml` 4861502585c5823d983a977f91b851abdaf1cff4914b880d54b80bab3f5eb556
  - `elliott/templates_data/ending_diagonal.yaml` fd404c28f8a1ab4e892f1021d058a6d44514fd4f4fd79407ef2faa6711edab7c
  - `elliott/templates_data/expanded_flat.yaml` 6abd7cfc89d25798afadedebdb0306b10f975351124f02cd71fb16d4178d4f32
  - `elliott/templates_data/flat.yaml` b9a66034f23c61fccc188ee538a596bea41f8c76ff74c7ba23de7ee2363aa922
  - `elliott/templates_data/impulse.yaml` 6606f8cee059fbb1aea66da2c7f73b5b7d5041ed9cb675e36abfa181f52a9dec
  - `elliott/templates_data/leading_diagonal.yaml` 0c79684cdc61686d945437a140f6daa25a50d0f8b39645718c5db441eeed6994
  - `elliott/templates_data/wxy.yaml` 03d237e0aa40498e7dee85a45d8e7862be5117835d2253eeb7745bc7b8ec22f8
  - `elliott/templates_data/zigzag.yaml` 543ec15a825ae7423849675726205ebe6a8e7cb637de2b22ff5da801ef5adc68
  - `pivots/__init__.py` e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
  - `pivots/atr.py` c8f67cbf9843912beeae94a4e61408ad919e23c0fdeca8f9c67485051ef24e73
  - `pivots/models.py` 006e623fce5ba87a3a0ea9b0fdd67718f92c8c12419dbdd5751296f6e721d307
  - `pivots/multi_degree.py` d6c39d34052f80431274551538e72ab25f24eaffd7c3f86f483f2aa95e4519b1
  - `pivots/zigzag.py` 47990d0949778cb52375dae165ce3c12013e3abb1a3e49095fc125d0ea7beadf
- Imports pointed at the vendored copy: `from wave_alpha.` -> `from vendor.patterns.wave_alpha.` (23 places)
- Changes made by the lab (exact replacements, each applied once):
  - `elliott/dsl.py`: replaced
    ```
        e_lo = min(earlier.start.price, earlier.end.price)
        e_hi = max(earlier.start.price, earlier.end.price)
        return e_lo <= later.end.price <= e_hi
    ```
    with
    ```
        # AQA lab: an end beyond earlier's START is an overlap too. The original checked only 'inside earlier's range', so a
        # wave 4 that ran past wave 1's start passed 'not overlaps(W4, W1)' (AMZN 6 Dec 2026: a down 'impulse' whose wave 4
        # ended at 277.80, above wave 1's start at 258.60). Crossing back to or past earlier's end, toward its start, is overlap.
        if earlier.end.price >= earlier.start.price:
            return later.end.price <= earlier.end.price
        return later.end.price >= earlier.end.price
    ```

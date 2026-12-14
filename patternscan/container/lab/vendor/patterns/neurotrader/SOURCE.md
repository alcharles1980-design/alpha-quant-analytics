# TechnicalAnalysisAutomation (neurotrader888)

- Source: https://github.com/neurotrader888/TechnicalAnalysisAutomation at commit da99c20bf3d977b639451258cd6cfca9baa1dcc3 (2023-04-25)
- Licence: MIT (LICENSE here, the library's own)
- Fetched: 2026-12-06 by tools/vendor_patterns.py (D-328)
- What it finds: head & shoulders (+ inverse, rolling-window extremes), flags and pennants (trendline and perceptually-important-point versions), harmonics by directional change (Gartley, Bat, Butterfly, Crab, Deep Crab, Cypher, Shark), market-profile support / resistance
- Files kept (sha256 of the original file before any change):
  - `head_shoulders.py` 8dbcde6cc51b7dc7e8cd56d0491fc28cada901e98894cb74ad27d4b835f9a0bd
  - `flags_pennants.py` bebda2a2d91201febf9ddf41a77560a0c1668c0a0d61be305dbece6768d39b63
  - `harmonic_patterns.py` c39983d1f4f3f2c24682d8a2b01991f6654ad9ea045f5659b3f430e113b13733
  - `directional_change.py` f178f032299ea21df60ba24158bb8f1833894853600a0fafbfbdb0529fe41f9f
  - `perceptually_important.py` c721858287634f57da2bbcba95a543ed725c8d4d9f5b15f72593cf61b1f2b2bf
  - `rolling_window.py` 58ea065d44bf1136fb6d31791e8398f4c4a4417b8d03120aeeea5cfdfcf8d480
  - `trendline_automation.py` 24e019e7d4730b5f6b1f35fa31d0c27061d0a84914357c1d4a7a2b65f03ca3b8
  - `mp_support_resist.py` c22b2497c31f9ec70d3f6fb4b6649af8aef768b598b2d4941761b3ae85ba04fd
- Files added by the lab (package entry points): `__init__.py`
- Changes made by the lab (exact replacements, each applied once):
  - `flags_pennants.py`: replaced
    ```
    from perceptually_important import find_pips
    ```
    with
    ```
    from .perceptually_important import find_pips  # AQA lab: relative import
    ```
  - `flags_pennants.py`: replaced
    ```
    from rolling_window import rw_top, rw_bottom
    ```
    with
    ```
    from .rolling_window import rw_top, rw_bottom  # AQA lab: relative import
    ```
  - `flags_pennants.py`: replaced
    ```
    from trendline_automation import fit_trendlines_single
    ```
    with
    ```
    from .trendline_automation import fit_trendlines_single  # AQA lab: relative import
    ```
  - `head_shoulders.py`: replaced
    ```
    from rolling_window import rw_top, rw_bottom
    ```
    with
    ```
    from .rolling_window import rw_top, rw_bottom  # AQA lab: relative import
    ```
  - `harmonic_patterns.py`: replaced
    ```
    from directional_change import directional_change, get_extremes
    ```
    with
    ```
    from .directional_change import directional_change, get_extremes  # AQA lab: relative import
    ```
  - `harmonic_patterns.py`: replaced
    ```
        log_actual = log(actual_ratio)
    ```
    with
    ```
        if not actual_ratio > 0:  # AQA lab: D exactly at X (or C) gives a ratio of 0 and log(0) raised; such a leg matches no pattern
            return 1e30
        log_actual = log(actual_ratio)
    ```
  - `directional_change.py`: replaced
    ```
        tops, bottoms = directional_change(ohlc['close'], ohlc['high'], ohlc['low'], sigma)
    ```
    with
    ```
        tops, bottoms = directional_change(ohlc['close'].to_numpy(), ohlc['high'].to_numpy(), ohlc['low'].to_numpy(), sigma)  # AQA lab: arrays (pandas >= 2 has no positional Series[i])
    ```
  - `mp_support_resist.py`: replaced
    ```
    import pandas_ta as ta
    ```
    with
    ```
    import talib  # AQA lab: pandas_ta is not installed; Wilder ATR from TA-Lib instead
    ```
  - `mp_support_resist.py`: replaced
    ```
        atr = ta.atr(np.log(data['high']), np.log(data['low']), np.log(data['close']), lookback)
    ```
    with
    ```
        atr = pd.Series(talib.ATR(np.log(data['high']).to_numpy(float), np.log(data['low']).to_numpy(float), np.log(data['close']).to_numpy(float), lookback), index=data.index)  # AQA lab: was pandas_ta.atr
    ```

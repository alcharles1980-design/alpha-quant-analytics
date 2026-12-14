# HarmonicPatterns (djoffrey)

- Source: https://github.com/djoffrey/HarmonicPatterns at commit 1e0cd81a96132a1c3337dbbfce39f13d4606758b (2026-06-26)
- Licence: MIT (LICENSE here, the library's own)
- Fetched: 2026-12-05 by tools/vendor_patterns.py (D-328)
- What it finds: harmonics on a multi-window zigzag: ABCD, Gartley, Bat, Alt Bat, Butterfly, Crab, Deep Crab, Shark, 5-0, Cypher; forming patterns with the projected D
- Files kept (sha256 of the original file before any change):
  - `harmonic_patterns.py` 4a33437efd9be2651f24cf3ca57e672f7c3c4cf02ae9d13969cae8385e052cfb
- Files added by the lab (package entry points): `__init__.py`
- Changes made by the lab (exact replacements, each applied once):
  - `harmonic_patterns.py`: replaced
    ```
    from IPython.core.debugger import set_trace
    ```
    with
    ```
    # from IPython.core.debugger import set_trace  # AQA lab: debugger import not used; IPython not installed
    ```

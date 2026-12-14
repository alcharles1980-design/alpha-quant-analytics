# pytrendline (ednunezg)

- Source: https://github.com/ednunezg/pytrendline at commit d575f958818089a41e669262ae843e287251d072 (2024-11-12)
- Licence: MIT (LICENSE here, the library's own)
- Fetched: 2026-12-05 by tools/vendor_patterns.py (D-328)
- What it finds: support and resistance trend lines scored by points, length and closeness, duplicates grouped, breakouts marked
- Files kept (sha256 of the original file before any change):
  - `__init__.py` b524fde8b9f2b593051bc1c57ff826548b46c4d0df04b7196e57d5069953bcf4
  - `detect.py` 73d0dc59548a23b3b95a21aefadbb01bbfe683efc6b145e837faefeb9b511287
  - `plot.py` 0b8f28182e113bca01a39c85e56287c149e829490d4bcc2dcaba3ec6fb13bb77
  - `structs.py` 28079c03ce717b04f75ec0600d5f656951ca183e259a5311d5704a0c571f99d4
  - `util.py` 709061d451e22d98bfc7dc80d8611f57cf1363d02483e073d5b76d232583e7a5
- Changes made by the lab (exact replacements, each applied once):
  - `__init__.py`: replaced
    ```
    from .plot import plot
    ```
    with
    ```
    def plot(*a, **k):  # AQA lab: bokeh is imported only when plotting
        from .plot import plot as _plot
        return _plot(*a, **k)
    ```
  - `structs.py`: replaced
    ```
        if datetime_col == None:
          self.df.set_index(datetime_col)
          self.df = self.df.rename(columns = {'index':'Date'})
        else:
          self.df.rename(columns={datetime_col: "Date"})
        
        self.df.reset_index()
    ```
    with
    ```
        # AQA lab: the original called set_index(None) and reset_index() without assigning (fails on pandas >= 2);
        # this does what its comment says: an int index from 0 and the datetimes in a 'Date' column
        if datetime_col == None:
          self.df = self.df.rename_axis('Date').reset_index()
        else:
          self.df = self.df.rename(columns={datetime_col: "Date"}).reset_index(drop=True)
    ```

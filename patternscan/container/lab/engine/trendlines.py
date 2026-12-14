"""Automatic trendlines and Finviz-style pattern labels (D-260). Description only; no orders, no edge claimed.

Albert, 24 Nov 2026 01:34 ET: "set this up, and then let's see if you can replicate the screenshot I sent you for Amazon
to see if we also draw the same trend lines" (his Finviz 'Candle - TA' daily chart of AMZN, 23 Nov 2026).

What Finviz's AMZN lines showed when measured off the screenshot (tools/finviz_lines.py): both automatic lines sit on
candle BODIES (the higher / lower of open and close), not on the wicks. The pink resistance runs through the body tops
of 3 Aug, 11 Nov and 19 Nov; the blue support through the body bottoms of 25/26 Jun and 30 Oct, with 29 Jul's body
$1.8 under it. So the default basis here is 'body', and a bar may sit a little beyond a line (tol) without breaking it.

How the lines are chosen as of bar t (only bars <= t are read, so a backtest can call it day by day without look-ahead):
1. basis: 'body' (top = max(open, close), bottom = min(open, close)); 'wick' uses high / low; 'close' the close.
2. pivots: a swing high (low) is a bar whose top (bottom) is the highest (lowest) of the k bars on either side. It is
   only known k bars later, so a pivot at bar i is usable from bar i + k.
3. candidates: every pair of usable pivots inside the last `window` bars; the line runs from the first anchor to t.
4. tol = tol_atr x ATR(14) at t. A candidate is dropped if any bar from its first anchor to t sits beyond it by more
   than tol (a top above a resistance line, a bottom below a support line). That includes bar t, so a broken line is
   not drawn - like Finviz, only lines still holding are shown.
5. touches: separate places (runs of bars at least `gap` bars apart) where the top / bottom comes within tol of the line
   and is the highest top (lowest bottom) of the `touch_k` bars either side that exist by t (a bar hugging a falling
   leg is not a touch).
6. relevance: the line's value at t must be within `max_dist_atr` ATR of the close (a line price has left far behind is
   not drawn).
7. pick: the longest line (first anchor to t) with at least `min_touches` touches (if none, the longest with 2), then
   the most touches, then the smallest mean distance of the touches in ATR. Finviz's AMZN lines are the longest valid
   3-touch lines on the chart; a shorter line with more touches (AMZN: a rising line from 19 Aug through 5 touches) is
   kept in the candidate list but not drawn.

The pattern label follows Finviz's published definitions (finviz.com/help/technical-analysis/charts-patterns):
converging lines = wedge (both up: Wedge Up; both down: Wedge Down; support up and resistance down: Wedge), one line
flat = triangle (Ascending / Descending), parallel = channel (Up / Down / flat). Thresholds are ours (FLAT_60,
PARALLEL); Finviz does not publish its own.
"""
from __future__ import annotations

from dataclasses import dataclass, asdict
import numpy as np
import pandas as pd

FLAT_60 = 1.0       # a line is flat if it moves less than 1% of price per 60 bars
PARALLEL = (0.8, 1.25)   # gap at t / gap at the pattern start inside this range = parallel (a channel)


@dataclass
class Line:
    kind: str            # 'support' or 'resistance'
    i0: int              # first anchor (row number in the frame)
    i1: int              # second anchor
    p0: float            # line value at i0
    slope: float         # $ per bar
    touches: int
    touch_bars: list
    mean_dist_atr: float
    end: int             # the as-of bar t
    basis: str

    def at(self, i):
        return self.p0 + self.slope * (np.asarray(i) - self.i0)

    def value_at_end(self):
        return float(self.at(self.end))

    def as_dict(self, dates=None):
        d = asdict(self)
        d['value_at_end'] = self.value_at_end()
        if dates is not None:
            d['date0'], d['date1'], d['date_end'] = str(dates[self.i0]), str(dates[self.i1]), str(dates[self.end])
            d['touch_dates'] = [str(dates[j]) for j in self.touch_bars]
        return d


def basis_series(df: pd.DataFrame, basis: str = 'body'):
    o, h, l, c = (df[k].to_numpy(float) for k in ('o', 'h', 'l', 'c'))
    if basis == 'body':
        return np.maximum(o, c), np.minimum(o, c)
    if basis == 'wick':
        return h, l
    if basis == 'close':
        return c, c
    raise ValueError(basis)


def atr(df: pd.DataFrame, n: int = 14) -> np.ndarray:
    h, l, c = (df[k].to_numpy(float) for k in ('h', 'l', 'c'))
    pc = np.r_[np.nan, c[:-1]]
    tr = np.nanmax(np.vstack([h - l, np.abs(h - pc), np.abs(l - pc)]), axis=0)
    return pd.Series(tr).ewm(alpha=1 / n, adjust=False).mean().to_numpy()   # Wilder's ATR; matches Finviz's 10.38 for AMZN


def pivots(x: np.ndarray, k: int, kind: str, t: int) -> list[int]:
    """Swing highs ('high') or lows ('low') of x usable at bar t (needs k bars after, all <= t)."""
    out = []
    for i in range(k, t - k + 1):
        w = x[i - k:i + k + 1]
        if (kind == 'high' and x[i] == w.max()) or (kind == 'low' and x[i] == w.min()):
            out.append(i)
    return out


def _touches(near: np.ndarray, idx: np.ndarray, gap: int) -> list[int]:
    """One touch per run of near bars; runs closer than `gap` bars merge. Returns the bar of each run nearest the line."""
    bars = idx[near]
    if len(bars) == 0:
        return []
    runs, cur = [], [bars[0]]
    for b in bars[1:]:
        if b - cur[-1] < gap:
            cur.append(b)
        else:
            runs.append(cur); cur = [b]
    runs.append(cur)
    return runs


def _is_extreme(x, j, t, touch_k, kind):
    w = x[max(0, j - touch_k):min(t, j + touch_k) + 1]
    return x[j] >= w.max() - 1e-9 if kind == 'resistance' else x[j] <= w.min() + 1e-9


def best_line(df: pd.DataFrame, t: int, kind: str, *, basis='body', k=3, window=160, tol_atr=0.2, gap=3, touch_k=2,
              max_dist_atr=3.0, min_touches=3, all_candidates=False):
    top, bot = basis_series(df, basis)
    x = top if kind == 'resistance' else bot
    a = atr(df)[t]
    tol = tol_atr * a
    close = float(df.c.iloc[t])
    lo = max(0, t - window + 1)
    piv = [i for i in pivots(x, k, 'high' if kind == 'resistance' else 'low', t) if i >= lo]
    cands = []
    for ii, i in enumerate(piv):
        for j in piv[ii + 1:]:
            slope = (x[j] - x[i]) / (j - i)
            idx = np.arange(i, t + 1)
            ln = x[i] + slope * (idx - i)
            beyond = (x[idx] - ln) if kind == 'resistance' else (ln - x[idx])   # > 0 = on the wrong side
            if beyond.max() > tol + 1e-9:
                continue
            if abs(ln[-1] - close) > max_dist_atr * a:
                continue
            near = (np.abs(x[idx] - ln) <= tol + 1e-9) & np.array([_is_extreme(x, j_, t, touch_k, kind) for j_ in idx])
            runs = _touches(near, idx, gap)
            if len(runs) < 2:
                continue
            tb = [int(r[int(np.argmin(np.abs(x[r] - (x[i] + slope * (np.array(r) - i)))))]) for r in runs]
            dist = float(np.mean([abs(x[b] - (x[i] + slope * (b - i))) for b in tb]) / a)
            cands.append(Line(kind, i, j, float(x[i]), float(slope), len(tb), tb, dist, t, basis))
    cands.sort(key=lambda L: (L.i0, -L.touches, L.mean_dist_atr))          # longest first (earliest first anchor)
    if all_candidates:
        return cands
    full = [L for L in cands if L.touches >= min_touches]
    pool = full or cands
    return pool[0] if pool else None


def classify(sup: Line | None, res: Line | None, price: float) -> str:
    """Finviz's names for the pair of lines (their definitions; our thresholds). One line only: Finviz's 'TL Support' /
    'TL Resistance' (D-261)."""
    if sup is None and res is None:
        return 'none'
    if res is None:
        return 'TL Support'
    if sup is None:
        return 'TL Resistance'
    s_up = sup.slope * 60 / price * 100
    r_up = res.slope * 60 / price * 100
    flat = lambda s: abs(s) < FLAT_60
    start = min(sup.i0, res.i0)
    g0 = res.at(start) - sup.at(start)
    g1 = res.value_at_end() - sup.value_at_end()
    ratio = g1 / g0 if g0 > 0 else np.nan
    if PARALLEL[0] <= ratio <= PARALLEL[1]:
        if flat(s_up) and flat(r_up):
            return 'Channel'
        return 'Channel Up' if s_up + r_up > 0 else 'Channel Down'
    if ratio < PARALLEL[0]:                       # converging
        if flat(r_up) and not flat(s_up):
            return 'Triangle Ascending'
        if flat(s_up) and not flat(r_up):
            return 'Triangle Descending'
        if s_up > 0 and r_up > 0:
            return 'Wedge Up'
        if s_up < 0 and r_up < 0:
            return 'Wedge Down'
        return 'Wedge'
    return 'Broadening'                           # widening lines; Finviz has no name for these


def lines_asof(df: pd.DataFrame, t: int | None = None, **kw) -> dict:
    """Best support and resistance as of bar t (default: the last bar) and the pattern name."""
    t = len(df) - 1 if t is None else t
    sup = best_line(df, t, 'support', **kw)
    res = best_line(df, t, 'resistance', **kw)
    price = float(df.c.iloc[t])
    dates = df['date'].astype(str).to_numpy() if 'date' in df else None
    return {'asof': None if dates is None else dates[t], 'close': price, 'atr14': float(atr(df)[t]),
            'support': None if sup is None else sup.as_dict(dates),
            'resistance': None if res is None else res.as_dict(dates),
            'pattern': classify(sup, res, price), 'params': kw}

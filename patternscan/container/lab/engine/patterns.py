"""Chart-pattern scanner: trendlines, support / resistance levels, classic patterns and candlesticks (D-261).

Albert, 24 Nov 2026 01:59 ET: "let's continue to add every possible pattern and trend lines. Support resistant levels,
double, multiple bottoms, head and shoulders, and all sorts of candlestick patterns, everything you can find."

Everything is computed as of bar t from bars <= t only, so `scan(df, t)` can be run day by day in a backtest without
look-ahead. Description only: a detected pattern is not a tested signal.

What it finds (definitions in docs/PATTERNS.md):
- trendlines: one support and one resistance line and their pattern (engine/trendlines.py: Wedge, Wedge Up / Down,
  Triangle Ascending / Descending, Channel, Channel Up / Down, Broadening, TL Support, TL Resistance).
- levels: horizontal support / resistance, from swing points that cluster at one price (2+ touches).
- Double Top / Bottom, Multiple Top / Bottom (3+ equal tops or bottoms), Head & Shoulders and Inverse.
- Bull / Bear Flag, Bull / Bear Pennant, Cup & Handle and Inverse Cup & Handle (no handle yet: 'Cup' / 'Inverse Cup').
- harmonics: Gartley, Bat, Butterfly, Crab, AB=CD (bullish and bearish).
- candlesticks: all 61 TA-Lib candlestick functions on the last few bars (needs `pip install TA-Lib`).

Swings: a causal zigzag on candle bodies (the basis Finviz's lines use, D-260): a high is confirmed once the body bottom
falls `zz` x ATR(14) below it (and a low once the body top rises that far above it), so every swing carries the bar it
became known. Status of a pattern at t: 'forming' (no break yet), 'confirmed' (a close beyond its neckline / breakout
level); a pattern is dropped once price goes beyond its extreme the wrong way (the tops of a double top, the higher
shoulder of a head & shoulders), before or after the break. Targets are the classic measured moves.
"""
from __future__ import annotations

import json
import sys
import numpy as np
import pandas as pd

from engine import trendlines as T

ZZ = 1.5            # zigzag reversal, ATR(14)
WINDOW = 160        # bars searched (Finviz's phone chart)
RECENT = 60         # a pattern's last point must be this recent (bars)


# ------------------------------------------------------------------ swings
def zigzag(top, bot, atr_, t, thr=ZZ, start=0):
    """Confirmed swings up to bar t: list of dicts (i, kind 'H'/'L', price, known = bar it was confirmed).
    Also returns the pending (unconfirmed) extreme of the current leg."""
    a = np.where(np.isfinite(atr_), atr_, np.nanmean(atr_[start:t + 1]) if np.isfinite(atr_[start:t + 1]).any() else 1.0)
    piv, d = [], 0
    hi_i = lo_i = start
    hi, lo = top[start], bot[start]
    for i in range(start + 1, t + 1):
        th = thr * a[i]
        if d == 0:
            if top[i] > hi: hi, hi_i = top[i], i
            if bot[i] < lo: lo, lo_i = bot[i], i
            if hi - bot[i] >= th and hi_i < i:
                piv.append(dict(i=hi_i, kind='H', price=float(hi), known=i)); d = -1
                seg = bot[hi_i + 1:i + 1]; lo_i = hi_i + 1 + int(np.argmin(seg)); lo = bot[lo_i]
            elif top[i] - lo >= th and lo_i < i:
                piv.append(dict(i=lo_i, kind='L', price=float(lo), known=i)); d = 1
                seg = top[lo_i + 1:i + 1]; hi_i = lo_i + 1 + int(np.argmax(seg)); hi = top[hi_i]
        elif d == 1:
            if top[i] > hi:
                hi, hi_i = top[i], i
            elif hi - bot[i] >= th:
                piv.append(dict(i=hi_i, kind='H', price=float(hi), known=i)); d = -1
                seg = bot[hi_i + 1:i + 1]; lo_i = hi_i + 1 + int(np.argmin(seg)); lo = bot[lo_i]
        else:
            if bot[i] < lo:
                lo, lo_i = bot[i], i
            elif top[i] - lo >= th:
                piv.append(dict(i=lo_i, kind='L', price=float(lo), known=i)); d = 1
                seg = top[lo_i + 1:i + 1]; hi_i = lo_i + 1 + int(np.argmax(seg)); hi = top[hi_i]
    pending = None if d == 0 else (dict(i=hi_i, kind='H', price=float(hi)) if d == 1 else dict(i=lo_i, kind='L', price=float(lo)))
    return piv, pending


class Ctx:
    """Series and swings as of bar t."""

    def __init__(self, df, t=None, basis='body', zz=ZZ, window=WINDOW):
        self.df = df.reset_index(drop=True)
        self.t = len(self.df) - 1 if t is None else int(t)
        self.top, self.bot = T.basis_series(self.df, basis)
        self.c = self.df.c.to_numpy(float)
        self.atr_s = T.atr(self.df)
        self.atr = float(self.atr_s[self.t])
        self.lo = max(0, self.t - window + 1)
        start = max(0, self.t - window - 250)
        self.swings, self.pending = zigzag(self.top, self.bot, self.atr_s, self.t, zz, start)
        self.win = [s for s in self.swings if s['i'] >= self.lo]
        self.dates = self.df['date'].astype(str).to_numpy() if 'date' in self.df else np.arange(len(self.df)).astype(str)

    def d(self, i):
        return str(self.dates[int(i)])


def _pt(ctx, s, label):
    return dict(date=ctx.d(s['i']), i=int(s['i']), price=round(float(s['price']), 4), label=label)


# ------------------------------------------------------------------ horizontal levels
def levels(ctx, tol_atr=0.3, min_touches=2):
    pts = sorted(ctx.win, key=lambda s: s['price'])
    tol = tol_atr * ctx.atr
    groups, cur = [], []
    for s in pts:
        if cur and s['price'] - np.mean([q['price'] for q in cur]) > tol:
            groups.append(cur); cur = []
        cur.append(s)
    if cur: groups.append(cur)
    close = ctx.c[ctx.t]
    out = []
    for g in groups:
        if len(g) < min_touches:
            continue
        p = float(np.mean([q['price'] for q in g]))
        g = sorted(g, key=lambda q: q['i'])
        out.append(dict(name='Horizontal ' + ('Support' if p < close else 'Resistance'), price=round(p, 4),
                        touches=len(g), kinds=''.join(q['kind'] for q in g),
                        dates=[ctx.d(q['i']) for q in g], first=ctx.d(g[0]['i']), last=ctx.d(g[-1]['i']),
                        dist_atr=round((p - close) / ctx.atr, 2)))
    out.sort(key=lambda L: abs(L['dist_atr']))
    return out


# ------------------------------------------------------------------ helpers
def _status_level(ctx, after, level_fn, bullish, extreme, tol, target=None):
    """Status after bar `after`: 'confirmed' once a close crosses the level the pattern's way; 'failed' if a body goes
    beyond `extreme` the other way at any time (before or after the break). Returns (status, break bar, target hit)."""
    st, jb, hit = 'forming', None, False
    for j in range(after + 1, ctx.t + 1):
        if bullish:
            if ctx.bot[j] < extreme - tol: return 'failed', jb, hit
            if jb is None and ctx.c[j] > level_fn(j) + tol: st, jb = 'confirmed', j
            if jb is not None and target is not None and ctx.top[j] >= target: hit = True
        else:
            if ctx.top[j] > extreme + tol: return 'failed', jb, hit
            if jb is None and ctx.c[j] < level_fn(j) - tol: st, jb = 'confirmed', j
            if jb is not None and target is not None and ctx.bot[j] <= target: hit = True
    return st, jb, hit


def _prior_trend(ctx, i, up, level, margin=0.0, look=40):
    """Approach into the pattern: for a top, price came up from at least `margin` below `level` within `look` bars
    before bar i (for a bottom, down from at least `margin` above it)."""
    a = max(0, i - look)
    if i - a < 5:
        return False
    return ctx.bot[a:i].min() < level - margin if up else ctx.top[a:i].max() > level + margin


def _recent(ctx, i, n=RECENT):
    return ctx.t - i <= n


# ------------------------------------------------------------------ double / multiple tops and bottoms
def tops_bottoms(ctx, eq_atr=0.5, min_sep=5, depth_atr=1.5, tol_atr=0.1):
    out = []
    for kind, top_side in (('H', True), ('L', False)):
        ext = [s for s in ctx.win if s['kind'] == kind]
        best = None
        for jj in range(len(ext) - 1, 0, -1):                     # latest last-extreme first
            last = ext[jj]
            if not _recent(ctx, last['i']):
                break
            chain = [last]
            eq = max(eq_atr * ctx.atr_s[last['i']], 0.01 * last['price'])
            for s in reversed(ext[:jj]):
                ps = [q['price'] for q in chain] + [s['price']]
                between = [q for q in ctx.win if chain[-1]['i'] > q['i'] > s['i'] and q['kind'] == kind]
                if any((q['price'] > max(ps) + tol_atr * ctx.atr) if top_side else (q['price'] < min(ps) - tol_atr * ctx.atr)
                       for q in between):
                    break
                if max(ps) - min(ps) <= eq and chain[-1]['i'] - s['i'] >= min_sep:
                    chain.append(s)
            if len(chain) < 2:
                continue
            chain = sorted(chain, key=lambda q: q['i'])
            a, b = chain[0]['i'], chain[-1]['i']
            mids = [q for q in ctx.win if a < q['i'] < b and q['kind'] != kind]
            if not mids:
                continue
            neck = min(mids, key=lambda q: q['price']) if top_side else max(mids, key=lambda q: q['price'])
            ext_p = np.mean([q['price'] for q in chain])
            height = (ext_p - neck['price']) if top_side else (neck['price'] - ext_p)
            if height < depth_atr * ctx.atr_s[b]:                       # the ATR when the pattern formed, not today's
                continue
            if not _prior_trend(ctx, a, top_side, neck['price'], 0.3 * height):
                continue
            extreme = max(q['price'] for q in chain) if top_side else min(q['price'] for q in chain)
            tgt = neck['price'] - height if top_side else neck['price'] + height
            st, j, hit = _status_level(ctx, b, lambda _j: neck['price'], not top_side, extreme, tol_atr * ctx.atr, tgt)
            if st == 'failed':
                continue
            if st == 'confirmed' and ctx.t - j > 20:
                continue
            if st == 'forming' and ctx.t - b > max(15, b - a):          # stale: no break long after the last top
                continue
            if tgt <= 0:
                tgt = None
            n = len(chain)
            name = ('Double ' if n == 2 else 'Multiple ') + ('Top' if top_side else 'Bottom')
            best = dict(name=name, family='tops/bottoms', direction='bearish' if top_side else 'bullish', status=st,
                        breakout_date=None if j is None else ctx.d(j),
                        points=[_pt(ctx, q, ('T' if top_side else 'B') + str(k + 1)) for k, q in enumerate(chain)] +
                               [_pt(ctx, neck, 'neck')],
                        level=round(neck['price'], 4), level_label='neckline', height=round(height, 4),
                        target=None if tgt is None else round(tgt, 4), target_hit=hit, start=ctx.d(a), end=ctx.d(b), touches=n)
            break
        if best:
            out.append(best)
    return out


# ------------------------------------------------------------------ head and shoulders
def head_shoulders(ctx, head_atr=0.5, shoulder_ratio=0.35, tol_atr=0.1):
    out = []
    sw = ctx.win
    for inverse in (False, True):
        seq = 'LHLHL' if inverse else 'HLHLH'
        found = None
        for k in range(len(sw) - 5, -1, -1):
            five = sw[k:k + 5]
            if ''.join(s['kind'] for s in five) != seq or not _recent(ctx, five[-1]['i']):
                continue
            s1, n1, hd, n2, s2 = five
            sgn = -1 if inverse else 1
            P = lambda s: sgn * s['price']                       # flip prices for the inverse
            neck_mid = (P(n1) + P(n2)) / 2
            hh = P(hd) - neck_mid
            if hh <= 0:
                continue
            if P(hd) - max(P(s1), P(s2)) < head_atr * ctx.atr_s[hd['i']]:   # ATR when the head formed
                continue
            if abs(P(s1) - P(s2)) > shoulder_ratio * hh:
                continue
            if min(P(s1), P(s2)) <= max(P(n1), P(n2)):
                continue
            if abs(P(n1) - P(n2)) > 0.5 * hh:
                continue
            l1, l2 = hd['i'] - s1['i'], s2['i'] - hd['i']
            if not (1 / 3 <= l1 / l2 <= 3):
                continue
            if not _prior_trend(ctx, s1['i'], not inverse, n1['price'], 0.3 * hh):
                continue
            slope = (n2['price'] - n1['price']) / (n2['i'] - n1['i'])
            neck = lambda j, n1=n1, slope=slope: n1['price'] + slope * (j - n1['i'])
            height = abs(hd['price'] - neck(hd['i']))
            shoulder = min(s1['price'], s2['price']) if inverse else max(s1['price'], s2['price'])
            st, j, _ = _status_level(ctx, s2['i'], neck, inverse, shoulder, tol_atr * ctx.atr)   # beyond a shoulder = void
            if st == 'failed' or (st == 'confirmed' and ctx.t - j > 20):
                continue
            if st == 'forming' and ctx.t - s2['i'] > max(10, (s2['i'] - s1['i']) // 2):   # stale
                continue
            brk = neck(ctx.t if j is None else j)
            if brk <= 0:
                continue
            tgt = brk + height if inverse else brk - height
            hit = j is not None and (ctx.top[j:ctx.t + 1].max() >= tgt if inverse else ctx.bot[j:ctx.t + 1].min() <= tgt)
            found = dict(name='Head & Shoulders Inverse' if inverse else 'Head & Shoulders', family='head & shoulders',
                         direction='bullish' if inverse else 'bearish', status=st,
                         breakout_date=None if j is None else ctx.d(j),
                         points=[_pt(ctx, s1, 'LS'), _pt(ctx, n1, 'N1'), _pt(ctx, hd, 'H'), _pt(ctx, n2, 'N2'),
                                 _pt(ctx, s2, 'RS')],
                         level=round(float(neck(ctx.t)), 4), level_label='neckline today',
                         neck_slope=round(float(slope), 5), height=round(float(height), 4),
                         target=round(float(tgt), 4) if tgt > 0 else None, target_hit=bool(hit),
                         start=ctx.d(s1['i']), end=ctx.d(s2['i']))
            break
        if found:
            out.append(found)
    return out


# ------------------------------------------------------------------ flags and pennants
def flags(ctx, pole_atr=4.0, pole_max=15, cons_min=5, cons_max=25, retrace_max=0.5, speed_atr=0.5):
    out = []
    t = ctx.t
    for bull in (True, False):
        best = None
        for p in range(t - cons_min, max(ctx.lo, t - cons_max) - 1, -1):     # pole end, latest first
            seg = slice(max(0, p - pole_max), p)
            if bull:
                if ctx.top[p] < ctx.top[max(0, p - pole_max):t].max():       # pole end = highest top since pole start (today may break out)
                    continue
                s = max(0, p - pole_max) + int(np.argmin(ctx.bot[seg]))
                pole = ctx.top[p] - ctx.bot[s]
            else:
                if ctx.bot[p] > ctx.bot[max(0, p - pole_max):t].min():
                    continue
                s = max(0, p - pole_max) + int(np.argmax(ctx.top[seg]))
                pole = ctx.top[s] - ctx.bot[p]
            if p - s < 2 or pole < pole_atr * ctx.atr_s[p] or pole / (p - s) < speed_atr * ctx.atr_s[p]:
                continue
            cs = np.arange(p + 1, t + 1)
            if len(cs) - 1 < cons_min:                                  # a pause of cons_min bars before today
                continue
            if bull:
                retr = (ctx.top[p] - ctx.bot[cs].min()) / pole
            else:
                retr = (ctx.top[cs].max() - ctx.bot[p]) / pole
            if retr > retrace_max:
                continue
            fit = cs[:-1]                                               # lines fitted on the pause, before today's bar
            st_, it_ = np.polyfit(fit, ctx.top[fit], 1)
            sb_, ib_ = np.polyfit(fit, ctx.bot[fit], 1)
            up_t, lo_t = st_ * t + it_, sb_ * t + ib_
            width0 = (st_ * fit[0] + it_) - (sb_ * fit[0] + ib_)
            width1 = (st_ * fit[-1] + it_) - (sb_ * fit[-1] + ib_)
            conv = width1 < 0.6 * width0 and st_ < 0 < sb_
            against = (st_ <= 0.05 * ctx.atr and sb_ <= 0.05 * ctx.atr) if bull else (st_ >= -0.05 * ctx.atr and sb_ >= -0.05 * ctx.atr)
            if not (conv or against):
                continue
            kind = 'Pennant' if conv else 'Flag'
            if bull:
                st = 'confirmed' if ctx.c[t] > up_t + 0.1 * ctx.atr else 'forming'
                target = up_t + pole
            else:
                st = 'confirmed' if ctx.c[t] < lo_t - 0.1 * ctx.atr else 'forming'
                target = lo_t - pole
            best = dict(name=('Bull ' if bull else 'Bear ') + kind, family='flags', direction='bullish' if bull else 'bearish',
                        status=st, breakout_date=ctx.d(t) if st == 'confirmed' else None,
                        points=[dict(date=ctx.d(s), i=int(s), price=round(float(ctx.bot[s] if bull else ctx.top[s]), 4), label='pole'),
                                dict(date=ctx.d(p), i=int(p), price=round(float(ctx.top[p] if bull else ctx.bot[p]), 4), label='top' if bull else 'low')],
                        lines=dict(upper=[float(st_), float(it_)], lower=[float(sb_), float(ib_)], from_i=int(cs[0])),
                        level=round(float(up_t if bull else lo_t), 4), level_label='breakout line today',
                        height=round(float(pole), 4), target=round(float(target), 4),
                        start=ctx.d(s), end=ctx.d(t), retrace=round(float(retr), 2),
                        pause_extreme=round(float(ctx.bot[cs].min() if bull else ctx.top[cs].max()), 4))
            break
        if best:
            out.append(best)
    return out


# ------------------------------------------------------------------ cup and handle
def cups(ctx, min_len=20, max_len=130, rim_atr=1.0, depth=(0.08, 0.5), handle_max=25, tol_atr=0.1):
    out = []
    t = ctx.t
    highs = [s for s in ctx.win if s['kind'] == 'H']
    lows = [s for s in ctx.win if s['kind'] == 'L']
    for inverse in (False, True):
        rims = lows if inverse else highs
        found = None
        for jj in range(len(rims) - 1, 0, -1):                   # right rim, latest first
            R = rims[jj]
            if t - R['i'] > handle_max:
                break
            for L in reversed(rims[:jj]):
                n = R['i'] - L['i']
                if n < min_len:
                    continue
                if n > max_len:
                    break
                if abs(L['price'] - R['price']) > rim_atr * ctx.atr_s[R['i']]:
                    continue
                seg = np.arange(L['i'], R['i'] + 1)
                if inverse:
                    bi = seg[int(np.argmax(ctx.top[seg]))]; B = ctx.top[bi]
                    dep = (B - L['price']) / L['price']
                    inside_ok = ctx.bot[seg].min() >= min(L['price'], R['price']) - tol_atr * ctx.atr
                else:
                    bi = seg[int(np.argmin(ctx.bot[seg]))]; B = ctx.bot[bi]
                    dep = (L['price'] - B) / L['price']
                    inside_ok = ctx.top[seg].max() <= max(L['price'], R['price']) + tol_atr * ctx.atr
                if not (depth[0] <= dep <= depth[1]) or not inside_ok:
                    continue
                if not (0.2 <= (bi - L['i']) / n <= 0.8):
                    continue
                x = (seg - seg.mean()) / n
                y = ctx.c[seg]
                cf = np.polyfit(x, y, 2)
                r2 = 1 - np.sum((np.polyval(cf, x) - y) ** 2) / np.sum((y - y.mean()) ** 2)
                if (cf[0] <= 0 if not inverse else cf[0] >= 0) or r2 < 0.5:
                    continue
                rim = max(L['price'], R['price']) if not inverse else min(L['price'], R['price'])
                hd = np.arange(R['i'] + 1, t + 1)
                cup_h = abs(rim - B)
                if len(hd):
                    h_ext = ctx.bot[hd].min() if not inverse else ctx.top[hd].max()
                    if (not inverse and h_ext < rim - 0.5 * cup_h) or (inverse and h_ext > rim + 0.5 * cup_h):
                        continue
                st = 'forming'
                if len(hd) >= 3:
                    if (not inverse and ctx.c[t] > rim + tol_atr * ctx.atr) or (inverse and ctx.c[t] < rim - tol_atr * ctx.atr):
                        st = 'confirmed'
                name = ('Inverse ' if inverse else '') + ('Cup & Handle' if len(hd) >= 3 else 'Cup')
                found = dict(name=name, family='cups', direction='bearish' if inverse else 'bullish', status=st,
                             breakout_date=ctx.d(t) if st == 'confirmed' else None,
                             points=[_pt(ctx, L, 'rim'), dict(date=ctx.d(bi), i=int(bi), price=round(float(B), 4), label='bottom' if not inverse else 'top'),
                                     _pt(ctx, R, 'rim')],
                             level=round(float(rim), 4), level_label='rim', height=round(float(cup_h), 4),
                             target=round(float(rim - cup_h if inverse else rim + cup_h), 4), depth=round(float(dep), 3),
                             roundness_r2=round(float(r2), 2), handle_bars=int(len(hd)), start=ctx.d(L['i']), end=ctx.d(t))
                break
            if found:
                break
        if found:
            out.append(found)
    return out


# ------------------------------------------------------------------ harmonics
HARMONICS = {   # name: (AB/XA, BC/AB, CD/BC, AD/XA) ranges (Carney's ratios, about +-5% around the points)
    'Gartley': ((0.57, 0.67), (0.382, 0.886), (1.13, 1.618), (0.75, 0.82)),
    'Bat': ((0.382, 0.5), (0.382, 0.886), (1.618, 2.618), (0.85, 0.92)),
    'Butterfly': ((0.75, 0.82), (0.382, 0.886), (1.618, 2.618), (1.27, 1.618)),
    'Crab': ((0.382, 0.618), (0.382, 0.886), (2.24, 3.618), (1.55, 1.70)),
    'Deep Crab': ((0.85, 0.92), (0.382, 0.886), (2.0, 3.618), (1.55, 1.70)),
}


def harmonics(ctx, recent=15):
    out = []
    sw = ctx.win
    if len(sw) < 4:
        return out
    # AB=CD on the last four swings
    A, B, C, D = sw[-4:]
    if _recent(ctx, D['i'], recent):
        ab, bc, cd = abs(B['price'] - A['price']), abs(C['price'] - B['price']), abs(D['price'] - C['price'])
        if ab > 0 and bc > 0 and 0.382 <= bc / ab <= 0.886 and 0.9 <= cd / ab <= 1.1 and 0.5 <= (D['i'] - C['i']) / max(1, B['i'] - A['i']) <= 2:
            bull = D['kind'] == 'L'
            out.append(dict(name=('Bullish' if bull else 'Bearish') + ' AB=CD', family='harmonics',
                            direction='bullish' if bull else 'bearish', status='completed',
                            points=[_pt(ctx, A, 'A'), _pt(ctx, B, 'B'), _pt(ctx, C, 'C'), _pt(ctx, D, 'D')],
                            level=round(D['price'], 4), level_label='D', ratios=dict(BC_AB=round(bc / ab, 3), CD_AB=round(cd / ab, 3)),
                            start=ctx.d(A['i']), end=ctx.d(D['i'])))
    if len(sw) < 5:
        return out
    X, A, B, C, D = sw[-5:]
    if not _recent(ctx, D['i'], recent):
        return out
    xa, ab, bc, cd = (abs(A['price'] - X['price']), abs(B['price'] - A['price']), abs(C['price'] - B['price']),
                      abs(D['price'] - C['price']))
    if min(xa, ab, bc) <= 0:
        return out
    r = (ab / xa, bc / ab, cd / bc, abs(A['price'] - D['price']) / xa)
    bull = D['kind'] == 'L'
    # Cypher: B retraces 0.382-0.618 of XA, C goes beyond A to 1.272-1.414 of XA, D retraces 0.786 of XC
    xc = abs(C['price'] - X['price'])
    beyond_a = (C['price'] > A['price']) if A['kind'] == 'H' else (C['price'] < A['price'])
    if beyond_a and 0.382 <= r[0] <= 0.618 and 1.272 <= xc / xa <= 1.414 and 0.75 <= cd / xc <= 0.82:
        out.append(dict(name=('Bullish ' if bull else 'Bearish ') + 'Cypher', family='harmonics',
                        direction='bullish' if bull else 'bearish', status='completed',
                        points=[_pt(ctx, X, 'X'), _pt(ctx, A, 'A'), _pt(ctx, B, 'B'), _pt(ctx, C, 'C'), _pt(ctx, D, 'D')],
                        level=round(D['price'], 4), level_label='D',
                        ratios=dict(AB_XA=round(r[0], 3), XC_XA=round(xc / xa, 3), CD_XC=round(cd / xc, 3)),
                        start=ctx.d(X['i']), end=ctx.d(D['i'])))
    for name, rng in HARMONICS.items():
        if all(lo <= v <= hi for v, (lo, hi) in zip(r, rng)):
            out.append(dict(name=('Bullish ' if bull else 'Bearish ') + name, family='harmonics',
                            direction='bullish' if bull else 'bearish', status='completed',
                            points=[_pt(ctx, X, 'X'), _pt(ctx, A, 'A'), _pt(ctx, B, 'B'), _pt(ctx, C, 'C'), _pt(ctx, D, 'D')],
                            level=round(D['price'], 4), level_label='D',
                            ratios=dict(AB_XA=round(r[0], 3), BC_AB=round(r[1], 3), CD_BC=round(r[2], 3), AD_XA=round(r[3], 3)),
                            start=ctx.d(X['i']), end=ctx.d(D['i'])))
    return out


# ------------------------------------------------------------------ candlesticks
SHAPES = {'CDLLONGLINE', 'CDLSHORTLINE', 'CDLMARUBOZU', 'CDLCLOSINGMARUBOZU', 'CDLSPINNINGTOP', 'CDLHIGHWAVE', 'CDLDOJI',
          'CDLLONGLEGGEDDOJI', 'CDLRICKSHAWMAN', 'CDLTAKURI'}          # one-candle shapes, not reversal / continuation setups
NEUTRAL = {'CDLDOJI', 'CDLLONGLEGGEDDOJI', 'CDLRICKSHAWMAN'}           # TA-Lib returns +100 whatever the colour
CONTINUATION = {'CDLRISEFALL3METHODS', 'CDLMATHOLD', 'CDLTASUKIGAP', 'CDLSEPARATINGLINES', 'CDLGAPSIDESIDEWHITE',
                'CDLINNECK', 'CDLONNECK', 'CDLTHRUSTING', 'CDLXSIDEGAP3METHODS'}   # signal in the direction of the trend
DIRECTION = {'CDLGRAVESTONEDOJI': 'bearish'}   # TA-Lib returns +100 for a gravestone doji; it is a bearish reversal shape
                                                # (Nison), so its sign must not be read as bullish (review of 6 Dec 2026, D-336)


def _trend10(c, k):
    """prior trend into bar k: sign of the 10-bar change of the close up to the bar before"""
    if k < 11:
        return 0
    ch = c[k - 1] / c[k - 11] - 1
    return 1 if ch > 0.01 else (-1 if ch < -0.01 else 0)


def candlesticks(df, t=None, last=5):
    """All 61 TA-Lib candlestick functions plus Long Upper / Lower Shadow, Tweezer Top / Bottom and the bar patterns
    Inside Bar, Outside Bar, NR4, NR7, on the last `last` bars up to t. Each hit: direction, kind (pattern / shape / bar) and, for
    setups, whether the prior 10-bar trend fits it (`in_context`: a bullish reversal after a fall, a bearish one after a
    rise, a continuation in the trend's direction)."""
    t = len(df) - 1 if t is None else t
    d = df.iloc[:t + 1]
    lo = max(0, t - 300)
    o, h, l, c = (d[k].to_numpy(float)[lo:] for k in ('o', 'h', 'l', 'c'))
    dates = d['date'].astype(str).to_numpy()[lo:] if 'date' in d else np.arange(lo, t + 1).astype(str)
    n = len(c)
    hits = []

    def add(k, code, name, value, kind, direction):
        tr = _trend10(c, k)
        if kind == 'pattern' and direction != 'neutral':
            want = (1 if direction == 'bullish' else -1) * (1 if code in CONTINUATION else -1)
            ctx_ok = tr == want
        else:
            ctx_ok = None
        hits.append(dict(date=str(dates[k]), code=code, name=name, value=int(value), kind=kind, direction=direction,
                         confirmed=abs(int(value)) == 200, bars_ago=n - 1 - k, prior_trend=tr, in_context=ctx_ok))
    try:
        import talib
        from talib import abstract
        for fn in talib.get_function_groups()['Pattern Recognition']:
            v = getattr(talib, fn)(o, h, l, c)
            name = abstract.Function(fn).info['display_name']
            for k in range(max(0, n - last), n):
                if v[k] != 0:
                    add(k, fn, name, v[k], 'shape' if fn in SHAPES else 'pattern',
                        DIRECTION.get(fn) or ('neutral' if fn in NEUTRAL else ('bullish' if v[k] > 0 else 'bearish')))
    except ImportError:
        hits.append(dict(error='TA-Lib not installed (pip install TA-Lib): the 61 TA-Lib functions are skipped'))
    rng = h - l
    body = np.abs(c - o)
    for k in range(max(1, n - last), n):
        if rng[k] <= 0:
            continue
        up_sh, lo_sh = h[k] - max(o[k], c[k]), min(o[k], c[k]) - l[k]
        if up_sh >= 2 * body[k] and up_sh >= 0.6 * rng[k]:
            add(k, 'X_LONGUPPERSHADOW', 'Long Upper Shadow', -100, 'pattern', 'bearish')
        if lo_sh >= 2 * body[k] and lo_sh >= 0.6 * rng[k]:
            add(k, 'X_LONGLOWERSHADOW', 'Long Lower Shadow', 100, 'pattern', 'bullish')
        eq = 0.001 * c[k]                                              # tweezers: equal highs / lows, 0.1% apart at most
        if abs(h[k] - h[k - 1]) <= eq and c[k - 1] > o[k - 1] and c[k] < o[k]:
            add(k, 'X_TWEEZERTOP', 'Tweezer Top', -100, 'pattern', 'bearish')
        if abs(l[k] - l[k - 1]) <= eq and c[k - 1] < o[k - 1] and c[k] > o[k]:
            add(k, 'X_TWEEZERBOTTOM', 'Tweezer Bottom', 100, 'pattern', 'bullish')
        if h[k] < h[k - 1] and l[k] > l[k - 1]:
            add(k, 'X_INSIDEBAR', 'Inside Bar', 100, 'bar', 'neutral')
        if h[k] > h[k - 1] and l[k] < l[k - 1]:
            add(k, 'X_OUTSIDEBAR', 'Outside Bar', 100 if c[k] > o[k] else -100, 'bar', 'bullish' if c[k] > o[k] else 'bearish')
        for m in (7, 4):
            if k >= m - 1 and rng[k] <= rng[k - m + 1:k + 1].min():
                add(k, f'X_NR{m}', f'NR{m} (narrowest range of {m} bars)', 100, 'bar', 'neutral')
                break
    hits = [q for q in hits if 'error' not in q] + [q for q in hits if 'error' in q]
    hits.sort(key=lambda q: (q.get('bars_ago', 99), {'pattern': 0, 'bar': 1, 'shape': 2}.get(q.get('kind'), 3), q.get('name', '')))
    return hits


# ------------------------------------------------------------------ price levels: pivots, Fibonacci, gaps, fair value gaps
def pivot_points(df, t):
    """Classic floor pivots for the next session from bar t."""
    H, L, C = (float(df[k].iloc[t]) for k in ('h', 'l', 'c'))
    P_ = (H + L + C) / 3
    lv = dict(P=P_, R1=2 * P_ - L, S1=2 * P_ - H, R2=P_ + (H - L), S2=P_ - (H - L), R3=H + 2 * (P_ - L), S3=L - 2 * (H - P_))
    return {k: round(v, 4) for k, v in lv.items()}


def fibonacci(ctx):
    """Retracements and extensions of the last swing leg (large swings), and the level nearest the close."""
    sw = ctx.win
    if len(sw) < 2:
        return None
    a, b = sw[-2], sw[-1]
    rng_ = b['price'] - a['price']
    lv = {f'{r:g}': round(b['price'] - r * rng_, 4) for r in (0, 0.236, 0.382, 0.5, 0.618, 0.786, 1)}
    lv.update({f'ext {r:g}': round(a['price'] + r * rng_, 4) for r in (1.272, 1.618)})
    c = ctx.c[ctx.t]
    near = min(lv.items(), key=lambda kv: abs(kv[1] - c))
    pos = (b['price'] - c) / rng_ if rng_ else np.nan                 # 0 = at the leg's end, 1 = back at its start
    return dict(leg_from=_pt(ctx, a, a['kind']), leg_to=_pt(ctx, b, b['kind']), direction='up' if rng_ > 0 else 'down',
                levels=lv, retraced=round(float(pos), 3),
                nearest=dict(ratio=near[0], price=near[1], dist_atr=round((near[1] - c) / ctx.atr, 2)))


def gaps(df, t, window=WINDOW, islands_recent=10):
    """Open price gaps (wick to wick) not yet filled by bar t, and island reversals in the last `islands_recent` bars."""
    d = df.iloc[:t + 1]
    h, l, c = d.h.to_numpy(float), d.l.to_numpy(float), d.c.to_numpy(float)
    dates = d['date'].astype(str).to_numpy()
    lo = max(1, t - window + 1)
    out, ev = [], []
    for i in range(lo, t + 1):
        if l[i] > h[i - 1]:
            ev.append((i, 'up', h[i - 1], l[i]))
        elif h[i] < l[i - 1]:
            ev.append((i, 'down', h[i], l[i - 1]))
    for i, kind, g0, g1 in ev:
        after = slice(i + 1, t + 1)
        filled = (l[after].min() <= g0) if kind == 'up' and i < t else ((h[after].max() >= g1) if kind == 'down' and i < t else False)
        if not filled:
            out.append(dict(name='Gap ' + kind.capitalize(), date=str(dates[i]), low=round(float(g0), 4), high=round(float(g1), 4),
                            role='support' if g1 < c[t] else 'resistance'))
    islands = []
    for (i1, k1, a1, b1), (i2, k2, a2, b2) in zip(ev[:-1], ev[1:]):
        if k1 != k2 and i2 - i1 <= 15 and t - i2 < islands_recent:
            if k1 == 'up' and l[i1:i2].min() > max(a1, a2):      # gap up, every island bar above both gaps, gap down
                islands.append(dict(name='Island Reversal (bearish)', direction='bearish', start=str(dates[i1]), end=str(dates[i2 - 1])))
            if k1 == 'down' and h[i1:i2].max() < min(b1, b2):
                islands.append(dict(name='Island Reversal (bullish)', direction='bullish', start=str(dates[i1]), end=str(dates[i2 - 1])))
    out.sort(key=lambda g: abs((g['low'] + g['high']) / 2 - c[t]))
    return dict(open_gaps=out[:8], islands=islands)


def fair_value_gaps(df, t, window=60, keep=3):
    """Three-bar fair value gaps (bar i-2's high below bar i's low, or the reverse) still unfilled at t."""
    d = df.iloc[:t + 1]
    h, l, c = d.h.to_numpy(float), d.l.to_numpy(float), d.c.to_numpy(float)
    dates = d['date'].astype(str).to_numpy()
    res = []
    for i in range(max(2, t - window + 1), t + 1):
        if l[i] > h[i - 2]:
            lo_, hi_, kind = h[i - 2], l[i], 'bullish'
            filled = i < t and l[i + 1:t + 1].min() <= lo_
        elif h[i] < l[i - 2]:
            lo_, hi_, kind = h[i], l[i - 2], 'bearish'
            filled = i < t and h[i + 1:t + 1].max() >= hi_
        else:
            continue
        if not filled:
            res.append(dict(name='Fair Value Gap', direction=kind, date=str(dates[i - 1]), low=round(float(lo_), 4), high=round(float(hi_), 4)))
    res.sort(key=lambda g: abs((g['low'] + g['high']) / 2 - c[t]))
    return res[:2 * keep]


# ------------------------------------------------------------------ divergences and market structure
def rsi(c, n=14):
    d = np.diff(c, prepend=c[0])
    up = pd.Series(np.clip(d, 0, None)).ewm(alpha=1 / n, adjust=False).mean().to_numpy()
    dn = pd.Series(np.clip(-d, 0, None)).ewm(alpha=1 / n, adjust=False).mean().to_numpy()
    with np.errstate(divide='ignore', invalid='ignore'):
        r = 100 - 100 / (1 + up / dn)
    return np.where(dn == 0, np.where(up > 0, 100.0, 50.0), r)       # no down moves: 100 (or 50 when flat)


def divergences(ctx, recent=20, min_rsi=3.0, min_macd_atr=0.1):
    """RSI(14) and MACD (12, 26) against price at the last two swing highs and lows (medium swings): regular (price
    makes a new extreme, the indicator does not) and hidden (the reverse). The later swing must be within `recent` bars;
    the indicator must differ by at least 3 RSI points or 0.1 ATR of MACD."""
    c = ctx.c[:ctx.t + 1]
    ind = {'RSI': rsi(c)}
    e12, e26 = pd.Series(c).ewm(span=12, adjust=False).mean(), pd.Series(c).ewm(span=26, adjust=False).mean()
    m = (e12 - e26).to_numpy(); ind['MACD'] = m
    out = []
    for kind in ('H', 'L'):
        pts = [s for s in ctx.win if s['kind'] == kind]
        if len(pts) < 2:
            continue
        a, b = pts[-2], pts[-1]
        if ctx.t - b['i'] > recent:
            continue
        for nm, x in ind.items():
            pa, pb, xa_, xb_ = a['price'], b['price'], x[a['i']], x[b['i']]
            if not (np.isfinite(xa_) and np.isfinite(xb_)):
                continue
            if abs(xb_ - xa_) < (min_rsi if nm == 'RSI' else min_macd_atr * ctx.atr):
                continue
            lab = None
            if kind == 'H' and pb > pa and xb_ < xa_: lab, dr = 'Bearish Divergence', 'bearish'
            if kind == 'H' and pb < pa and xb_ > xa_: lab, dr = 'Hidden Bearish Divergence', 'bearish'
            if kind == 'L' and pb < pa and xb_ > xa_: lab, dr = 'Bullish Divergence', 'bullish'
            if kind == 'L' and pb > pa and xb_ < xa_: lab, dr = 'Hidden Bullish Divergence', 'bullish'
            if lab:
                out.append(dict(name=f'{lab} ({nm})', family='divergences', direction=dr, status='completed',
                                points=[_pt(ctx, a, 'P1'), _pt(ctx, b, 'P2')],
                                indicator=nm, values=[round(float(xa_), 3), round(float(xb_), 3)], level=round(b['price'], 4),
                                level_label='swing', start=ctx.d(a['i']), end=ctx.d(b['i'])))
    return out


def structure(ctx, recent=10):
    """Market structure from the swings: last four labelled HH / HL / LH / LL, the trend they make, and a break of
    structure (a close beyond the last swing high / low in the trend's direction) or a change of character (against it)
    in the last `recent` bars."""
    sw = ctx.win
    labs = []
    last = {'H': None, 'L': None}
    for s in sw:
        prev = last[s['kind']]
        if prev is not None:
            labs.append((s, ('H' if s['price'] > prev['price'] else 'L') + s['kind']))
        last[s['kind']] = s
    seq = [lb for _, lb in labs[-4:]]
    up = sum(x in ('HH', 'HL') for x in seq); dn = sum(x in ('LH', 'LL') for x in seq)
    trend = 'up' if up >= 3 else ('down' if dn >= 3 else 'sideways')
    event = None
    hi, lo_ = last['H'], last['L']
    for j in range(max(ctx.t - recent + 1, 0), ctx.t + 1):
        if hi is not None and j > hi['known'] and ctx.c[j] > hi['price'] and (j == 0 or ctx.c[j - 1] <= hi['price']):
            event = dict(name='Break of Structure (up)' if trend == 'up' else 'Change of Character (up)', date=ctx.d(j),
                         level=round(hi['price'], 4), direction='bullish')
        if lo_ is not None and j > lo_['known'] and ctx.c[j] < lo_['price'] and (j == 0 or ctx.c[j - 1] >= lo_['price']):
            event = dict(name='Break of Structure (down)' if trend == 'down' else 'Change of Character (down)', date=ctx.d(j),
                         level=round(lo_['price'], 4), direction='bearish')
    return dict(trend=trend, last_swings=[dict(date=ctx.d(s['i']), label=lb, price=round(s['price'], 4)) for s, lb in labs[-4:]],
                event=event)


# ------------------------------------------------------------------ breakouts
def vol_ratio(df, j, n=50):
    v = df.v.to_numpy(float)
    if j < 5:
        return None
    base = v[max(0, j - n):j].mean()
    return round(float(v[j] / base), 2) if base > 0 else None


def trendline_breaks(df, t, basis='body', window=WINDOW, lookback=5, tol_atr=0.2):
    """Trendlines that held as of an earlier bar (t-1 ... t-lookback) and were then broken by a close beyond them."""
    out, seen = [], set()
    c = df.c.to_numpy(float)
    atr_ = T.atr(df)
    dates = df['date'].astype(str).to_numpy()
    for k in range(1, lookback + 1):
        t0 = t - k
        if t0 < 30:
            break
        for kind in ('support', 'resistance'):
            L = T.best_line(df.iloc[:t0 + 1], t0, kind, basis=basis, window=window)
            if L is None:
                continue
            for j in range(t0 + 1, t + 1):
                tol = tol_atr * atr_[j]
                lv = L.at(j)
                if (kind == 'resistance' and c[j] > lv + tol) or (kind == 'support' and c[j] < lv - tol):
                    if (kind, j) in seen:                            # one break per side and day (the latest line)
                        break
                    seen.add((kind, j))
                    # did the break hold? first close back on the line's side after the break, if any (bars <= t only)
                    back = next((m for m in range(j + 1, t + 1)
                                 if (c[m] <= L.at(m) if kind == 'resistance' else c[m] >= L.at(m))), None)
                    out.append(dict(name=f'Trendline {kind} broken', direction='bullish' if kind == 'resistance' else 'bearish',
                                    date=str(dates[j]), line_value=round(float(lv), 4), close=round(float(c[j]), 4),
                                    line_from=str(dates[L.i0]), touches=L.touches, volume_x50d=vol_ratio(df, j),
                                    line_today=round(float(L.at(t)), 4), held=back is None,
                                    back_inside=None if back is None else str(dates[back])))
                    break
    out.sort(key=lambda b: b['date'], reverse=True)
    return out


def recent_flags(df, t, basis, zz, window, lookback=5):
    """Flags / pennants that broke out on one of the last `lookback` bars and have not fallen back through the pause."""
    out = []
    for k in range(1, lookback + 1):
        t0 = t - k
        if t0 < 60:
            break
        cx = Ctx(df.iloc[:t0 + 1], t0, basis=basis, zz=zz, window=window)
        for p in flags(cx):
            if p['status'] != 'confirmed':
                continue
            bull = p['direction'] == 'bullish'
            top, bot = T.basis_series(df, basis)
            seg = slice(t0 + 1, t + 1)
            if (bull and bot[seg].min() < p['pause_extreme']) or ((not bull) and top[seg].max() > p['pause_extreme']):
                continue
            out.append(p)
    return out


def finviz_labels(tl, lv, close, atr_):
    """Finviz-style labels: the trendline pattern with '(Strong)' when both lines (or the one line) have 3+ touches
    (our threshold; Finviz does not publish its own), and 'Horizontal S/R' when a level with 2+ touches lies within
    1 ATR of the close ('(Strong)' at 3+ touches)."""
    labs = []
    pat = tl['pattern']
    if pat != 'none':
        lines = [tl[k] for k in ('support', 'resistance') if tl[k]]
        strong = all(L['touches'] >= 3 for L in lines)
        labs.append(pat + (' (Strong)' if strong else ''))
    near = [L for L in lv if abs(L['price'] - close) <= atr_]
    if near:
        labs.append('Horizontal S/R' + (' (Strong)' if max(L['touches'] for L in near) >= 3 else ''))
    return labs


def to_weekly(df):
    """Weekly bars (weeks ending Friday) from daily bars; the last week may be partial (as of its last day)."""
    d = df.copy()
    d['wk'] = pd.to_datetime(d['date']).dt.to_period('W-FRI')
    g = d.groupby('wk', sort=True)
    w = pd.DataFrame({'date': g['date'].last(), 'o': g.o.first(), 'h': g.h.max(), 'l': g.l.min(), 'c': g.c.last(), 'v': g.v.sum()})
    return w.reset_index(drop=True)


# ------------------------------------------------------------------ everything
SCALES = {'small': 1.0, 'medium': ZZ, 'large': 2.5}      # zigzag reversal sizes, ATR


def scan(df, t=None, *, basis='body', window=WINDOW, candles_last=5, scales=SCALES):
    """Everything as of bar t (bars <= t only). Classic patterns are searched at three swing sizes (small 1.0, medium 1.5,
    large 2.5 ATR); a pattern found at more than one size is kept once, at the largest."""
    df = df.reset_index(drop=True)
    t = len(df) - 1 if t is None else int(t)
    ctxs = {nm: Ctx(df, t, basis=basis, zz=z, window=window) for nm, z in scales.items()}
    mid = ctxs.get('medium') or list(ctxs.values())[0]
    big = ctxs.get('large') or mid
    tl = T.lines_asof(df, t, basis=basis, window=window)
    pats, keys = [], set()
    live = np.isfinite(mid.atr) and mid.atr > 0          # constant prices (a halt, a bad feed): ATR 0 makes every bar a swing
    for nm in (sorted(ctxs, key=lambda k: -scales[k]) if live else []):
        cx = ctxs[nm]
        for p in tops_bottoms(cx) + head_shoulders(cx) + cups(cx) + harmonics(cx):
            key = (p['name'], p['points'][-1]['date'] if p['points'] else p['end'])
            span = (p['start'], p['end'])
            if key in keys or any(q['name'] == p['name'] and q['start'] <= span[1] and span[0] <= q['end'] for q in pats):
                continue
            if p['family'] == 'tops/bottoms':                   # Double vs Multiple over the same stretch: keep more touches
                rival = [q for q in pats if q['family'] == 'tops/bottoms' and q['direction'] == p['direction']
                         and q['start'] <= span[1] and span[0] <= q['end']]
                if rival:
                    if p['touches'] > max(q['touches'] for q in rival):
                        pats = [q for q in pats if q not in rival]
                    else:
                        continue
            keys.add(key); p['swing_size'] = nm; pats.append(p)
    for p in (flags(mid) + recent_flags(df, t, basis, scales.get('medium', ZZ), window) if live else []):
        if not any(q['name'] == p['name'] and q['start'] == p['start'] for q in pats):
            p['swing_size'] = '-'; pats.append(p)
    pats += divergences(mid) if live else []
    dmap = {str(d_): i for i, d_ in enumerate(df['date'].astype(str))} if 'date' in df else {}
    for p in pats:
        p['dist_atr'] = round((p['level'] - mid.c[t]) / mid.atr, 2) if p.get('level') is not None else None
        if p.get('breakout_date') in dmap:
            p['volume_x50d'] = vol_ratio(df, dmap[p['breakout_date']])
    lv = levels(mid) if live else []
    return dict(asof=mid.d(t), close=float(mid.c[t]), atr14=round(mid.atr, 4), basis=basis,
                finviz=finviz_labels(tl, lv, float(mid.c[t]), mid.atr),
                trendlines=tl, trendline_breaks=trendline_breaks(df, t, basis, window), levels=lv,
                patterns=pats, structure=structure(mid), pivots_next_session=pivot_points(df, t), fibonacci=fibonacci(big) if live else None,
                gaps=gaps(df, t, window), fair_value_gaps=fair_value_gaps(df, t),
                candlesticks=candlesticks(df, t, candles_last),
                swings=[dict(date=mid.d(s['i']), kind=s['kind'], price=round(s['price'], 4), known=mid.d(s['known'])) for s in mid.win])


def summary_line(sym, r):
    pats = ', '.join(f"{p['name']} ({p['status']})" for p in r['patterns']) or '-'
    cs = [q for q in r['candlesticks'] if 'error' not in q]
    cs = ', '.join(f"{q['name']} ({q['direction']}{'' if q['in_context'] else ', no trend context'})"
                   for q in cs if q['bars_ago'] == 0 and q['kind'] == 'pattern') or '-'
    lv = r['levels'][:2]
    lvs = ', '.join(f"{L['price']:.2f}x{L['touches']}" for L in lv) or '-'
    brk = '; '.join(f"{b['name']} {b['date']}" for b in r['trendline_breaks'][:2])
    ev = r['structure']['event']
    return (f"{sym:6s} {r['asof']}  close {r['close']:.2f}  Finviz: {', '.join(r['finviz']) or '-'}  levels: {lvs}  "
            f"patterns: {pats}" + (f"  breaks: {brk}" if brk else '') + (f"  structure: {ev['name']} {ev['date']}" if ev else '') +
            f"  candles: {cs}")


# ------------------------------------------------------------------ command line
def _load(sym, csv=None):
    if csv:
        return pd.read_csv(csv)
    import os
    import requests
    from pathlib import Path
    env = Path.home() / '.config/alpaca/paper.env'
    if 'APCA_DATA_KEY_ID' not in os.environ and env.exists():
        for line in env.read_text().splitlines():
            if '=' in line:
                k, v = line.strip().split('=', 1); os.environ.setdefault(k, v.strip().strip('"'))
    H = {'APCA-API-KEY-ID': os.environ['APCA_DATA_KEY_ID'], 'APCA-API-SECRET-KEY': os.environ['APCA_DATA_SECRET_KEY']}
    start = (pd.Timestamp.now(tz='America/New_York') - pd.Timedelta(days=700)).strftime('%Y-%m-%d')
    rows, tok = [], None
    while True:
        p = dict(timeframe='1Day', start=start, adjustment='all', feed='sip', limit=10000)
        if tok: p['page_token'] = tok
        r = requests.get(f'https://data.alpaca.markets/v2/stocks/{sym}/bars', headers=H, params=p, timeout=60)
        r.raise_for_status(); j = r.json(); rows += j.get('bars') or []; tok = j.get('next_page_token')
        if not tok: break
    b = pd.DataFrame(rows)
    b['date'] = pd.to_datetime(b.t).dt.tz_convert('America/New_York').dt.date.astype(str)
    return b[['date', 'o', 'h', 'l', 'c', 'v']]


def _saved(sym):
    import os
    f = f'data/validated/alpaca/bars/regime_1Day_all/{sym}.parquet'
    if not os.path.exists(f):
        return None
    d = pd.read_parquet(f)
    d['date'] = pd.to_datetime(d.t).dt.tz_convert('America/New_York').dt.date.astype(str)
    return d[['date', 'o', 'h', 'l', 'c', 'v']]


def _row(sym, r, band=None):
    return dict(sym=sym, list=band, asof=r['asof'], close=r['close'], finviz='; '.join(r['finviz']),
                lines=r['trendlines']['pattern'],
                patterns='; '.join(f"{p['name']} ({p['status']})" for p in r['patterns']),
                breaks='; '.join(f"{b['name']} {b['date']}" for b in r['trendline_breaks']),
                structure=r['structure']['trend'] + (f" / {r['structure']['event']['name']}" if r['structure']['event'] else ''),
                nearest_support=next((L['price'] for L in r['levels'] if L['dist_atr'] <= 0), None),
                nearest_resistance=next((L['price'] for L in r['levels'] if L['dist_atr'] > 0), None),
                candles_today='; '.join(q['name'] for q in r['candlesticks'] if q.get('bars_ago') == 0 and q.get('kind') == 'pattern'))


if __name__ == '__main__':
    # python -m engine.patterns scan SYM [SYM ...] [--csv FILE] [--json OUT] [--tf weekly]
    # python -m engine.patterns saved [OUT.csv]          every name with saved bars (data/validated/alpaca/bars/regime_1Day_all)
    # python -m engine.patterns lists [OUT.csv] [--tf weekly] [--saved]
    #     the ADV lists in force (engine.adv_lists.current()), SNXX first, then $10bn ... $250m; inverse ETFs left out.
    #     Bars from Alpaca (AQA's key); --saved uses only the lab's saved bars (names without them are skipped).
    args = sys.argv[1:]
    cmd = args.pop(0)
    opt = lambda k: args[args.index(k) + 1] if k in args else None
    tf = opt('--tf') or 'daily'
    prep = (lambda d: to_weekly(d)) if tf == 'weekly' else (lambda d: d)
    if cmd == 'scan':
        csv, jout = opt('--csv'), opt('--json')
        syms = [a for a in args if not a.startswith('--') and a not in (csv, jout, tf)]
        res = {}
        for s_ in syms:
            r = scan(prep(_load(s_.upper(), csv))); res[s_.upper()] = r
            print(summary_line(s_.upper(), r))
        if jout:
            json.dump(res, open(jout, 'w'), indent=1, default=str)
    elif cmd == 'saved':
        import glob, os
        rows = []
        for f in sorted(glob.glob('data/validated/alpaca/bars/regime_1Day_all/*.parquet')):
            s_ = os.path.basename(f)[:-8]
            rows.append(_row(s_, scan(prep(_saved(s_)))))
        g = pd.DataFrame(rows)
        out = next((a for a in args if a.endswith('.csv')), None)
        if out: g.to_csv(out, index=False)
        print(g.to_string(index=False))
    elif cmd == 'lists':
        from engine import adv_lists as AL
        J = AL.current()
        inv = set(J.get('inverse', []))
        order = ['SNXX'] + [x for k in ('10bn', '5bn', '1bn', '500m', '250m') for x in sorted(J['lists'].get(k, []))]
        seen, rows = set(), []
        for s_ in order:
            if s_ in seen or s_ in inv or s_ not in J['band']:
                continue
            seen.add(s_)
            try:
                d = _saved(s_) if '--saved' in args else _load(s_)
                if d is None or len(d) < 60:
                    continue
                rows.append(_row(s_, scan(prep(d)), J['band'][s_]))
            except Exception as e:                                # one bad name must not stop the list
                rows.append(dict(sym=s_, list=J['band'].get(s_), patterns=f'error: {e!r}'[:120]))
        g = pd.DataFrame(rows)
        out = next((a for a in args if a.endswith('.csv')), None)
        if out: g.to_csv(out, index=False)
        print(f"lists of {J['day']}; {len(g)} names scanned" + (' (saved bars only)' if '--saved' in args else ''))
        print(g.head(40).to_string(index=False))

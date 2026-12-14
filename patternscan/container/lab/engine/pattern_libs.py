"""Outside chart-pattern libraries run on the lab's daily (or weekly) bars, beside engine/patterns.py (D-328).

Albert, 5 Dec 2026 22:25 ET: "we need to find several libraries from multiple sources, download, save, and update our skills or
create our skills with them." Eleven open-source libraries (eight from D-328, three added by D-339) are pinned in vendor/patterns/ (tools/vendor_patterns.py: source,
commit or version, licence and every change in each SOURCE.md). This module feeds every library the same bars, up to the date
asked only (a library cannot see later bars), turns each result into one common record, and lists which libraries (and the
lab's own scanner) see the same kind of pattern now.

Record: lib, family, name, direction (bullish / bearish / neutral), status (formed / forming / setup / level / zone / event),
start, end (dates), price fields where they exist (level, low, high, target), points [(label, date, price)], detail.
'Recent' = the pattern's last point within the last `recent` bars (default 20; candlesticks: last 5 bars).

Adapter choices (documented, not the libraries' own defaults where they had none for daily stocks):
  smc           swing length 10 bars; unmitigated order blocks, unswept liquidity, the last break of structure / change of
                character, unfilled fair value gaps near the price
  harmonic_dj   its own zigzag windows 8 / 13 / 21 / 34 / 55, error 5% (its tolerances are one-sided and narrow: few hits)
  taew          fed the lab's medium swings (1.5 ATR zigzag on candle bodies) plus the first and last close, because on raw
                closes it treats every wiggle as a wave; its wave-1 search does not keep time order, so counts whose points
                are not in time order are dropped here; and since it checks none of Elliott's rules, only counts passing them
                are kept (ew_valid: each wave ends at the extreme of its swings, wave 2 above wave 1's start, wave 3 beyond
                wave 1, wave 4 out of wave 1's range, wave 5 beyond wave 3, wave 3 not the shortest; D-336)
  stock_pattern pivots 6 bars each side (its default), every finder run on the last bar
  neurotrader   log closes; head & shoulders order 6; flags / pennants order 10; harmonics on directional-change extremes
                of 1.5 ATR (as a share of price), error 0.2; market-profile levels from the last 365 bars. Head & shoulders
                'level' = the neckline at the last bar (the library's break_p is its trigger bar's close; D-336)
  trendln       last 160 bars of highs / lows, the best-fitting line still on its side of the close (D-336)
  pytrendline   last 160 bars, 3+ points, best-ranked line of each kind (it skips lines price has broken)
  candlekit     all its patterns on the last 5 bars, with the lab's 10-bar prior trend added (in_context; D-336)
  wave_alpha    (D-339) its own multi-degree ATR zigzag on closes (0.5 / 1 / 2 / 4 / 8 ATR), its templates on degrees 1-3,
                top 2 per degree, after the lab's textbook checks (wa_rules_ok) and one repaired rule (wave 4 may not run past
                wave 1's start); 'up' / 'down' for motive waves, 'first leg up / down' for corrections; direction neutral
  stumpy        (D-339) analogs: the 5 non-overlapping past 20-bar windows of the same stock closest in shape to the last 20
                bars (z-normalised distance on log closes; correlation reported), each ending 20+ bars before the date asked,
                with what the next 10 bars did; status 'analog', never recent, never in the agreement
  trendlib      (D-339) its 63 chart patterns and 12 harmonics (Wolfe waves) with its defaults; each pattern's last +100 / -100
                signal in the last 60 bars, with how many bars carried one (no prices); candlesticks and bar patterns left out
Eight libraries until D-339; eleven since (wave-alpha, stumpy, trendlib; Albert, 6 Dec 2026 02:25 ET: "go ahead, add all of them").
Agreement: families of patterns agree when 2+ sources see them recently in the same direction; zones and levels (fair value
gaps, order blocks, support / resistance, liquidity) only when their prices overlap within 0.25 ATR (D-336).

    python -m engine.pattern_libs scan SYM [SYM ...] [--asof YYYY-MM-DD] [--tf weekly] [--libs smc,taew] [--recent 20] [--json OUT] [--csv BARS]
    python -m engine.pattern_libs lists [OUT.csv] [--saved] [--tf weekly] [--limit N]   the ADV lists in force, SNXX first, inverse ETFs out
    python -m engine.pattern_libs saved [OUT.csv]                                    every name with saved bars in the lab
    python -m engine.pattern_libs list                                               the libraries, sources and licences
Description only: none of these libraries' patterns has been tested as a forecast in the lab (see docs/PATTERNS.md, 'Outside
libraries', for how often each fires on random prices). Research only; no orders; Alpaca GET only."""
from __future__ import annotations

import argparse, contextlib, io, json, sys, time
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from engine import patterns as P                     # noqa: E402
from engine import trendlines as TL                  # noqa: E402

LIBS = ('smc', 'harmonic_dj', 'taew', 'stock_pattern', 'neurotrader', 'trendln', 'pytrendline', 'candlekit', 'wave_alpha', 'stumpy', 'trendlib')
RECENT = 20
CANDLES_LAST = 5
WINDOW = 500                                          # bars handed to each library (ending at the date asked)


# ------------------------------------------------------------------ helpers
class _Printed:
    """Keeps what a library prints (progress counts, banners) so it is reported with its results, not mixed into the report."""

    def __init__(self):
        self.buf = io.StringIO()

    def __enter__(self):
        self._cm = contextlib.redirect_stdout(self.buf); self._cm.__enter__(); return self

    def __exit__(self, *a):
        return self._cm.__exit__(*a)

    def lines(self):
        return [x for x in self.buf.getvalue().splitlines() if x.strip()]


class Bars:
    """The bars handed to the libraries (up to the date asked) in the shapes they expect."""

    def __init__(self, df, t):
        df = df.reset_index(drop=True)
        lo = max(0, t - WINDOW + 1)
        self.d = df.iloc[lo:t + 1].reset_index(drop=True)
        self.n = len(self.d)
        self.dates = self.d['date'].astype(str).to_numpy()
        idx = pd.to_datetime(self.d['date'])
        self.lower = pd.DataFrame({'open': self.d.o.to_numpy(float), 'high': self.d.h.to_numpy(float), 'low': self.d.l.to_numpy(float),
                                   'close': self.d.c.to_numpy(float), 'volume': self.d.v.to_numpy(float)}, index=idx)
        self.upper = self.lower.rename(columns=str.capitalize)
        self.close = float(self.d.c.iloc[-1])
        self.atr = float(TL.atr(self.d)[-1])

    def date(self, i):
        return str(self.dates[int(i)])

    def date_of(self, ts):
        return str(pd.Timestamp(ts).date())

    def recent(self, i, k=RECENT):
        return int(i) >= self.n - k


def _rec(lib, family, name, direction, status, start=None, end=None, points=None, **kw):
    r = dict(lib=lib, family=family, name=name, direction=direction, status=status, start=start, end=end,
             points=[(a, b, round(float(c), 4)) for a, b, c in (points or [])])
    for k, v in kw.items():
        r[k] = round(float(v), 4) if isinstance(v, (float, np.floating)) else v
    return r


def _f(x):
    try:
        return float(x)
    except Exception:
        return float('nan')


# ------------------------------------------------------------------ adapters
def run_smc(b, recent):
    from vendor.patterns.smc import smc
    o = b.lower
    sh = smc.swing_highs_lows(o, swing_length=10)
    out = []
    ob = smc.ob(o, sh, close_mitigation=False)
    live = ob[(ob.OB.notna()) & (ob.MitigatedIndex.fillna(0) == 0)]
    for side, sub, key in ((1, live[live.OB > 0], lambda r: -r.Top), (-1, live[live.OB < 0], lambda r: r.Bottom)):
        sub = sub[(sub.Top <= b.close * 1.0001)] if side > 0 else sub[(sub.Bottom >= b.close * 0.9999)]
        for i, r in sorted(sub.iterrows(), key=lambda kv: abs((kv[1].Top + kv[1].Bottom) / 2 - b.close))[:2]:
            out.append(_rec('smc', 'order block', 'Order Block (bullish)' if side > 0 else 'Order Block (bearish)',
                            'bullish' if side > 0 else 'bearish', 'zone', b.date(i), b.date(b.n - 1), low=r.Bottom, high=r.Top,
                            detail=f'unmitigated; volume {r.OBVolume:,.0f}; strength {r.Percentage:.0f}%'))
    lq = smc.liquidity(o, sh, range_percent=0.01)
    lq = lq[lq.Liquidity.notna() & (lq.Swept.fillna(0) == 0)]
    for i, r in sorted(lq.iterrows(), key=lambda kv: abs(kv[1].Level - b.close))[:3]:
        out.append(_rec('smc', 'liquidity', 'Liquidity above (equal highs)' if r.Liquidity > 0 else 'Liquidity below (equal lows)',
                        'neutral', 'level', b.date(i), b.date(int(r.End)) if r.End == r.End else None, level=r.Level,
                        detail='unswept cluster of swing points within 1%'))
    bc = smc.bos_choch(o, sh, close_break=True)
    ev = bc[bc.BOS.notna() | bc.CHOCH.notna()]
    if len(ev):
        i = ev.index[-1]; r = ev.iloc[-1]; kind = 'Break of Structure' if r.BOS == r.BOS else 'Change of Character'
        v = r.BOS if r.BOS == r.BOS else r.CHOCH
        bi = int(r.BrokenIndex) if r.BrokenIndex == r.BrokenIndex else i
        out.append(_rec('smc', 'structure', f"{kind} ({'up' if v > 0 else 'down'})", 'bullish' if v > 0 else 'bearish', 'event',
                        b.date(i), b.date(bi), level=r.Level, recent=b.recent(bi, recent)))
    fv = smc.fvg(o)
    fv = fv[fv.FVG.notna() & (fv.MitigatedIndex.fillna(0) == 0)]
    above = sorted([kv for kv in fv.iterrows() if kv[1].Bottom >= b.close], key=lambda kv: kv[1].Bottom)[:1]
    below = sorted([kv for kv in fv.iterrows() if kv[1].Top <= b.close], key=lambda kv: -kv[1].Top)[:1]
    for i, r in above + below:                                   # the nearest unfilled gap above and below the close
        out.append(_rec('smc', 'fair value gap', 'Fair Value Gap (bullish)' if r.FVG > 0 else 'Fair Value Gap (bearish)',
                        'bullish' if r.FVG > 0 else 'bearish', 'zone', b.date(i), None, low=r.Bottom, high=r.Top, detail='unfilled'))
    return out


def run_harmonic_dj(b, recent):
    from vendor.patterns.harmonic_dj import HarmonicDetector
    pats, pred = HarmonicDetector(error_allowed=0.05).search_patterns(b.lower, predict=True)
    out = []
    for pts, dts, label, info in pats:
        end = b.date_of(dts[-1]); j = int(np.searchsorted(b.dates, end))
        if not b.recent(j, recent):
            continue
        bull = label.startswith('bullish'); nm = label.split(' ', 1)[1].title().replace('Abcd', 'AB=CD').replace('5O', '5-0').replace('Altbat', 'Alt Bat').replace('Deepcrab', 'Deep Crab')
        out.append(_rec('harmonic_dj', 'harmonic', f"{'Bullish' if bull else 'Bearish'} {nm}", 'bullish' if bull else 'bearish', 'formed',
                        b.date_of(dts[0]), end, [(lab, b.date_of(d), p[1]) for lab, d, p in zip('XABCD', dts, pts)]))
    for pts, dts, label, info in pred:
        bull = label.startswith('bullish'); nm = label.split(' ')[1].title().replace('5O', '5-0').replace('Altbat', 'Alt Bat').replace('Deepcrab', 'Deep Crab')
        known = [d for d in dts if not (isinstance(d, (int, np.integer)) and d == -1)]
        out.append(_rec('harmonic_dj', 'harmonic', f"{'Bullish' if bull else 'Bearish'} {nm} (forming)", 'bullish' if bull else 'bearish',
                        'forming', b.date_of(known[0]) if known else None, None, target=float(info.get('predict_D', np.nan)),
                        detail=f"projected D {info.get('predict_D', float('nan')):.2f}"))
    return out


def _swings(b, zz=P.ZZ):
    top, bot = TL.basis_series(b.d, 'body')
    piv, pend = P.zigzag(top, bot, TL.atr(b.d), b.n - 1, zz, 0)
    return piv, pend


def ew_valid(px, z, up):
    """Elliott's rules for a 5-wave impulse on swing points px[z[0]] .. px[z[5]] (z = indices into the swing list px):
    each wave ends at the extreme of every swing inside it (no swing beyond its end, none behind its start); wave 2 stays
    above wave 1's start, wave 3 goes beyond wave 1's end, wave 4 stays out of wave 1's range, wave 5 goes beyond wave 3's end
    (truncated fifths are not accepted), and wave 3 is never the shortest of 1, 3 and 5. Down-counts are checked mirrored.
    taew itself checks none of these (on 78 saved names 62 of its 63 counts broke at least one; review 6 Dec 2026)."""
    s = 1.0 if up else -1.0
    q = [s * px[i] for i in z]
    for w in range(5):
        seg = [s * px[i] for i in range(z[w] + 1, z[w + 1])]
        lo_end, hi_end = (q[w], q[w + 1]) if w % 2 == 0 else (q[w + 1], q[w])     # impulse waves rise, corrections fall
        if hi_end <= lo_end or (seg and (max(seg) > hi_end or min(seg) < lo_end)):
            return False
    if not (q[2] > q[0] and q[3] > q[1] and q[4] > q[1] and q[5] > q[3]):
        return False
    w1, w3, w5 = q[1] - q[0], q[3] - q[2], q[5] - q[4]
    return w3 >= min(w1, w5)


def run_taew(b, recent):
    from vendor.patterns import taew
    piv, pend = _swings(b)
    if len(piv) < 6:
        return []
    idx = [0] + [s['i'] for s in piv] + [b.n - 1]
    px = [float(b.d.c.iloc[0])] + [s['price'] for s in piv] + [b.close]
    out = []
    for up in (True, False):
        fn = taew.Traditional_ElliottWave_label_upward if up else taew.Traditional_ElliottWave_label_downward
        raw = [w for w in fn(px) if list(w['z']) == sorted(set(w['z']))]             # points in time order only
        cands = [w for w in raw if ew_valid(px, list(w['z']), up)]                       # Elliott's rules (taew checks none)
        if not cands:
            continue
        last = max(w['z'][-1] for w in cands)
        best = [w for w in cands if w['z'][-1] == last]
        best = max(best, key=lambda w: w['z'][-1] - w['z'][0])                         # the widest count ending last
        bars = [idx[z] for z in best['z']]
        out.append(_rec('taew', 'elliott wave', f"Elliott 5-wave count ({'up' if up else 'down'})", 'neutral', 'formed',
                        b.date(bars[0]), b.date(bars[-1]), [(str(k), b.date(i), p) for k, i, p in zip(range(6), bars, best['x'])],
                        recent=b.recent(bars[-1], recent),
                        detail=f'{len(cands)} of {len(raw)} candidate counts pass Elliott\'s rules; widest ending last shown'))
    return out


SP_NAMES = {'FLAGU': ('Bull Flag', 'flag/pennant', 'bullish'), 'FLAGD': ('Bear Flag', 'flag/pennant', 'bearish'),
            'VCPU': ('VCP (bullish)', 'vcp', 'bullish'), 'VCPD': ('VCP (bearish)', 'vcp', 'bearish'),
            'DBOT': ('Double Bottom', 'double top/bottom', 'bullish'), 'DTOP': ('Double Top', 'double top/bottom', 'bearish'),
            'HNSU': ('Head & Shoulders Inverse', 'head & shoulders', 'bullish'), 'HNSD': ('Head & Shoulders', 'head & shoulders', 'bearish'),
            'TRNG': ('Triangle', 'triangle', 'neutral'), 'UPTL': ('Uptrend line', 'trendline', 'bullish'), 'DNTL': ('Downtrend line', 'trendline', 'bearish'),
            'ABCDU': ('Bullish AB=CD', 'harmonic', 'bullish'), 'ABCDD': ('Bearish AB=CD', 'harmonic', 'bearish'),
            'BATU': ('Bullish Bat', 'harmonic', 'bullish'), 'BATD': ('Bearish Bat', 'harmonic', 'bearish'),
            'GARTU': ('Bullish Gartley', 'harmonic', 'bullish'), 'GARTD': ('Bearish Gartley', 'harmonic', 'bearish'),
            'CRABU': ('Bullish Crab', 'harmonic', 'bullish'), 'CRABD': ('Bearish Crab', 'harmonic', 'bearish'),
            'BFLYU': ('Bullish Butterfly', 'harmonic', 'bullish'), 'BFLYD': ('Bearish Butterfly', 'harmonic', 'bearish')}


def run_stock_pattern(b, recent):
    from vendor.patterns.stock_pattern import utils as SPU
    S = b.upper
    fns = [('both', SPU.find_bullish_vcp), ('both', SPU.find_bearish_vcp), ('both', SPU.find_double_bottom), ('both', SPU.find_double_top),
           ('both', SPU.find_reverse_hns), ('both', SPU.find_hns), ('both', SPU.find_triangles), ('low', SPU.find_bullish_flag),
           ('high', SPU.find_bearish_flag), ('low', SPU.find_uptrend_line), ('high', SPU.find_downtrend_line),
           ('both', SPU.find_bullish_abcd), ('both', SPU.find_bearish_abcd), ('both', SPU.find_bullish_bat), ('both', SPU.find_bearish_bat),
           ('both', SPU.find_bullish_gartley), ('both', SPU.find_bearish_gartley), ('both', SPU.find_bullish_crab), ('both', SPU.find_bearish_crab),
           ('both', SPU.find_bullish_butterfly), ('both', SPU.find_bearish_butterfly)]
    piv = {k: SPU.get_max_min(S, 6, 6, k) for k in ('both', 'low', 'high')}
    out = []
    for kind, fn in fns:
        if not len(piv[kind]):
            continue
        r = fn('SYM', S, piv[kind], {})
        if not r:
            continue
        nm, fam, dirn = SP_NAMES[r['pattern']]
        if r['pattern'] == 'TRNG' and r.get('alt_name'):
            nm = f"Triangle ({r['alt_name']})"
        sub = next((w for w in ('Perfect', 'Alternate') if w in (r.get('alt_name') or '')), None)
        if sub and fam == 'harmonic':                       # its alt_name repeats the pattern unless it is a Perfect / Alternate variant
            nm = f"{nm} ({sub})"
        pts = [(k, b.date_of(v[0]), v[1]) for k, v in (r.get('points') or {}).items()]
        if fam == 'harmonic':
            # X-A-B-C are formed; 'D' is today's bar. The library's projected reversal (D) zone is in extra_points
            zone = {k: float(v[1]) for k, v in (r.get('extra_points') or {}).items() if k != 'direction' and isinstance(v, tuple)}
            lo_z, hi_z = (min(zone.values()), max(zone.values())) if zone else (None, None)
            out.append(_rec('stock_pattern', fam, nm, dirn, 'forming', b.date_of(r['start']), b.date_of(r['end']), pts[:-1],
                            low=lo_z, high=hi_z, detail='X-A-B-C formed; projected D zone ' +
                            ', '.join(f'{k} {v:.2f}' for k, v in zone.items()) if zone else 'X-A-B-C formed'))
            continue
        out.append(_rec('stock_pattern', fam, nm, dirn, 'setup', b.date_of(r['start']), b.date_of(r['end']), pts,
                        detail='found on the last bar (the library scans for setups now)'))
    return out


def run_neurotrader(b, recent):
    from vendor.patterns.neurotrader import head_shoulders as HS, flags_pennants as FP, harmonic_patterns as HP
    from vendor.patterns.neurotrader import directional_change as DC, mp_support_resist as MP
    lc = np.log(b.d.c.to_numpy(float))
    out = []
    for early in (False, True):
        hs, ihs = HS.find_hs_patterns(lc, 6, early_find=early)
        for p in hs + ihs:
            end = p.break_i if p.break_i >= 0 else p.r_shoulder
            if not b.recent(end, recent):
                continue
            status = 'formed' if (p.break_i >= 0 and not early) else 'forming'
            nm = 'Head & Shoulders Inverse' if p.inverted else 'Head & Shoulders'
            pts = [('LS', b.date(p.l_shoulder), np.exp(p.l_shoulder_p)), ('H', b.date(p.head), np.exp(p.head_p)), ('RS', b.date(p.r_shoulder), np.exp(p.r_shoulder_p))]
            # The library's break_p is the CLOSE on its trigger bar, not the neckline. Without early_find the trigger is the close
            # through the neckline; with early_find it is price getting halfway back from the right shoulder, the neckline not
            # yet crossed. The neckline (through the two armpits, log prices) is reported at the last bar (review 6 Dec 2026).
            neck = float(np.exp(p.neck_end + (b.n - 1 - p.break_i) * p.neck_slope))
            trig = 'neckline crossed' if status == 'formed' else 'price halfway back from the right shoulder (neckline not crossed)'
            out.append(_rec('neurotrader', 'head & shoulders', nm, 'bullish' if p.inverted else 'bearish', status, b.date(p.start_i), b.date(end), pts,
                            level=neck, level_label='neckline today',
                            detail=f'fit R2 {p.pattern_r2:.2f}; {trig} {b.date(p.break_i)} (close {np.exp(p.break_p):.2f}, '
                                   f'neckline then {np.exp(p.neck_end):.2f})'))
    out = [r for k, r in enumerate(out) if (r['name'], r['end']) not in {(x['name'], x['end']) for x in out[:k]}]   # once each
    bf, brf, bp, brp = FP.find_flags_pennants_trendline(lc, 10)
    for lst, nm, dirn in ((bf, 'Bull Flag', 'bullish'), (brf, 'Bear Flag', 'bearish'), (bp, 'Bull Pennant', 'bullish'), (brp, 'Bear Pennant', 'bearish')):
        for p in lst:
            if b.recent(p.conf_x, recent):
                out.append(_rec('neurotrader', 'flag/pennant', nm, dirn, 'formed', b.date(p.base_x), b.date(p.conf_x),
                                [('base', b.date(p.base_x), np.exp(p.base_y)), ('tip', b.date(p.tip_x), np.exp(p.tip_y)), ('break', b.date(p.conf_x), np.exp(p.conf_y))]))
    sigma = 1.5 * b.atr / b.close
    ext = DC.get_extremes(b.lower, sigma)
    found = HP.find_xabcd(b.lower, ext, 0.2) if len(ext) >= 5 else {}
    for name, dd in found.items():
        for key, bull in (('bull_patterns', True), ('bear_patterns', False)):
            for p in dd[key]:
                if b.recent(p.D, recent):
                    pts = [(lab, b.date(i), b.lower.close.iloc[i]) for lab, i in zip('XABCD', (p.X, p.A, p.B, p.C, p.D))]
                    out.append(_rec('neurotrader', 'harmonic', f"{'Bullish' if bull else 'Bearish'} {name}", 'bullish' if bull else 'bearish', 'formed',
                                    b.date(p.X), b.date(p.D), pts, detail=f'error {p.error:.2f}'))
    look = min(365, b.n - 1)
    if look >= 60:
        import talib
        la = talib.ATR(np.log(b.lower.high.to_numpy()), np.log(b.lower.low.to_numpy()), np.log(b.lower.close.to_numpy()), look)[-1]
        vals = lc[-look:]
        lv = MP.find_levels(vals, la, 0.01, 3.0, 0.25)[0]
        for L in sorted(lv, key=lambda x: abs(x - b.close))[:4]:
            out.append(_rec('neurotrader', 'support/resistance', 'Market-profile level ' + ('above' if L > b.close else 'below'),
                            'neutral', 'level', b.date(b.n - look), b.date(b.n - 1), level=float(L), detail=f'last {look} bars'))
    return out


def run_trendln(b, recent):
    from vendor.patterns import trendln
    k = min(160, b.n)
    lo, hi = b.d.l.to_numpy(float)[-k:], b.d.h.to_numpy(float)[-k:]
    (mi, pmin, mint, _), (ma, pmax, maxt, _) = trendln.calc_support_resistance((lo, hi), sortError=True)
    out, off = [], b.n - k
    for lines, nm, dirn, sup in ((mint, 'Support trend line', 'bullish', True), (maxt, 'Resistance trend line', 'bearish', False)):
        # trendln ranks lines by fit error only, so its best line is often one price has already crossed (39% of lines on 78 saved
        # names: a 'support' above the close or a 'resistance' below it). Keep the best line still on its side of the close.
        ok = [(r, L) for r, L in enumerate(lines or []) if (L[1][0] * (k - 1) + L[1][1] <= b.close) == sup]
        if not ok:
            continue
        rank, (pts_i, (m, c, *_rest)) = ok[0]
        val = m * (k - 1) + c
        out.append(_rec('trendln', 'trendline', nm, dirn, 'level', b.date(off + pts_i[0]), b.date(off + pts_i[-1]),
                        [(f'p{j + 1}', b.date(off + i), m * i + c) for j, i in enumerate(pts_i)], level=float(val),
                        detail=f'{len(pts_i)} points; slope {m:+.3f} $/bar; value at the last bar' +
                               (f'; {rank} better-fitting line(s) already crossed by price left out' if rank else '')))
    return out


def run_pytrendline(b, recent):
    from vendor.patterns import pytrendline as PT
    k = min(160, b.n)
    X = b.upper.iloc[-k:][['Open', 'High', 'Low', 'Close']].astype(float)
    cd = PT.CandlestickData(df=X, time_interval='1d', open_col='Open', high_col='High', low_col='Low', close_col='Close')
    if True:
        r = PT.detect(candlestick_data=cd, trend_type=PT.TrendlineTypes.BOTH, first_pt_must_be_pivot=False, last_pt_must_be_pivot=False,
                      all_pts_must_be_pivots=False, trendline_must_include_global_maxmin_pt=False, min_points_required=3,
                      scan_from_date=None, ignore_breakouts=True)
    out, off = [], b.n - k
    for key, nm, dirn in (('support_trendlines', 'Support trend line', 'bullish'), ('resistance_trendlines', 'Resistance trend line', 'bearish')):
        t = r.get(key)
        if t is None or not len(t):
            continue
        t = t[t.is_best_from_duplicate_group] if 'is_best_from_duplicate_group' in t else t
        row = t.sort_values('overall_rank').iloc[0]
        pts = [(f'p{j + 1}', b.date(off + int(i)), row.m * int(i) + row.b) for j, i in enumerate(row.pointset_indeces)]
        out.append(_rec('pytrendline', 'trendline', nm, dirn, 'level', pts[0][1], pts[-1][1], pts, level=float(row.price_at_last_date),
                        detail=f'{int(row.num_points)} points; score {row.score:.0f}; value at the last bar'))
    return out


def run_candlekit(b, recent):
    from vendor.patterns import candlekit as CK
    df = b.lower.reset_index(drop=True)
    if True:
        r = CK.scan_symbol_df(df.iloc[-(CANDLES_LAST + 4):].reset_index(drop=True))
    off = b.n - min(b.n, CANDLES_LAST + 4)
    c = b.d.c.to_numpy(float)
    out = []
    for _, x in r.iterrows():
        i = off + int(x['index'])
        if i >= b.n - CANDLES_LAST:
            # candlekit judges the candles only, never the trend before them (its Hammer is also a hanging man, its Shooting Star
            # also an inverted hammer), so the lab's 10-bar prior trend is added the same way as for TA-Lib's patterns
            tr = P._trend10(c, i - int(x.candles) + 1)
            if x.signal_type == 'neutral' or x.pattern_name in CK_NO_CONTEXT:
                ctx = None
            else:
                ctx = tr == (1 if x.signal_type == 'bullish' else -1) * (1 if x.pattern_name in CK_CONTINUATION else -1)
            out.append(_rec('candlekit', 'candlestick', x.pattern_name, x.signal_type, 'formed', b.date(i - int(x.candles) + 1), b.date(i),
                            detail=f'{int(x.candles)} candle(s)', prior_trend=tr, in_context=ctx))
    return out


CK_CONTINUATION = {'Rising Three Methods', 'Falling Three Methods', 'Mat Hold'}
CK_NO_CONTEXT = {'Bullish Marubozu', 'Bearish Marubozu'}


# ---- added 6 Dec 2026 (Albert, 02:25 ET: "go ahead, add all of them"; D-339) ----
WA_ATR = ('0.5', '1', '2', '4', '8')               # wave-alpha's own zigzag sizes (ATR multiples), degree 0..4
WA_DEGREES = (1, 2, 3)                             # its analyse pipeline's degrees (1 = 1 ATR swings, 2 = 2 ATR, 3 = 4 ATR)
WA_TOP = 2                                         # its top-K per degree
WA_LABELS = {'impulse': ('impulse', '012345'), 'leading_diagonal': ('leading diagonal', '012345'),
             'ending_diagonal': ('ending diagonal', '012345'), 'zigzag': ('zigzag', '0ABC'), 'flat': ('flat', '0ABC'),
             'expanded_flat': ('expanded flat', '0ABC'), 'contracting_triangle': ('contracting triangle', '0ABCDE'),
             'wxy': ('double three', '0WXY')}


def wa_rules_ok(pattern, prices):
    """Textbook checks the lab adds to wave-alpha's templates (Frost & Prechter), on the count's pivot prices p0..pn, mirrored for
    down-counts. Impulse: wave 2 stays beyond wave 1's start, wave 3 goes beyond wave 1's end, wave 4 stays out of wave 1's range,
    wave 5 goes beyond wave 3's end. Diagonals: the same, except wave 4 ends inside wave 1's range (it overlaps) but not past wave
    1's start, and beyond wave 2's end (the lines converge). Zigzag: C goes beyond A's end. Contracting triangle: every leg is shorter
    than the leg two before it (C < A, D < B, E < C). wave-alpha's own templates leave these out (AMZN 6 Dec 2026: a 'diagonal'
    whose wave 4 ran past wave 1's start, a 'triangle' whose D leg was twice its B leg). Flats and WXY are left as wave-alpha has them."""
    s_ = 1.0 if prices[1] > prices[0] else -1.0
    q = [s_ * float(x) for x in prices]
    if pattern == 'impulse':
        return q[2] > q[0] and q[3] > q[1] and q[4] > q[1] and q[5] > q[3]
    if pattern in ('leading_diagonal', 'ending_diagonal'):
        return q[2] > q[0] and q[3] > q[1] and q[0] < q[4] < q[1] and q[4] > q[2] and q[5] > q[3]
    if pattern == 'zigzag':
        return q[3] > q[1]
    if pattern == 'contracting_triangle':
        L = [abs(q[k + 1] - q[k]) for k in range(5)]
        return L[2] < L[0] and L[3] < L[1] and L[4] < L[2]
    return True


def run_wave_alpha(b, recent):
    """wave-alpha's Elliott counts: its multi-degree ATR zigzag on closes, then every template (impulse, diagonals, zigzag, flats,
    triangle, WXY) tried on each window of pivots with Elliott's hard rules enforced (one rule repaired here, see SOURCE.md:
    wave 4 may not run past wave 1's start), ranked by fit, Fibonacci confluence and recency; its top 2 per degree."""
    from decimal import Decimal
    from vendor.patterns.wave_alpha.domain import Bar as WBar, Interval
    from vendor.patterns.wave_alpha.pivots.multi_degree import detect_multi_degree
    from vendor.patterns.wave_alpha.elliott.enumerator import enumerate_counts
    D = b.d
    bars = [WBar(timestamp=pd.Timestamp(d_).date(), open=Decimal(repr(float(o))), high=Decimal(repr(float(h))), low=Decimal(repr(float(lo_))),
                 close=Decimal(repr(float(c_))), volume=int(v)) for d_, o, h, lo_, c_, v in zip(D['date'], D.o, D.h, D.l, D.c, D.v)]
    by = detect_multi_degree(bars, Interval.DAILY, atr_multiples=[Decimal(x) for x in WA_ATR])
    pos = {str(d_): i for i, d_ in enumerate(b.dates)}
    out, seen_, dropped = [], set(), 0
    for deg in WA_DEGREES:
        kept = 0
        for c in enumerate_counts(by.get(deg, []), degree=deg, top_k=20, sub_pivots=by.get(deg - 1)):   # its ranking, then the lab's checks
            if kept == WA_TOP:
                break
            key = (c.pattern, tuple(str(p.timestamp) for p in c.pivots))
            if key in seen_:
                continue
            seen_.add(key)
            if not wa_rules_ok(c.pattern, [p.price for p in c.pivots]):
                dropped += 1; continue
            kept += 1
            name, labs = WA_LABELS.get(c.pattern, (c.pattern.replace('_', ' '), '0' + 'X' * (len(c.pivots) - 1)))
            up = c.pivots[1].price > c.pivots[0].price
            pts = [(labs[j] if j < len(labs) else str(j), str(p.timestamp), float(p.price)) for j, p in enumerate(c.pivots)]
            last = c.pivots[-1]
            i_last = pos.get(str(last.timestamp), b.n - 1)
            way = ('up' if up else 'down') if labs.startswith('012345') else ('first leg up' if up else 'first leg down')
            out.append(_rec('wave_alpha', 'elliott wave', f"Elliott {name} ({way}), degree {deg}", 'neutral',
                            'forming' if last.state.value == 'tentative' else 'formed', pts[0][1], pts[-1][1], pts,
                            recent=b.recent(i_last, recent), score=float(c.score),
                            detail=(f"score {c.score:.2f} (rule fit {c.template_fit_component or 0:.2f}, Fibonacci {c.fib_component or 0:.2f}, "
                                    f"recency {c.recency_component or 0:.2f}); soft rules missed: {', '.join(c.soft_violations) or 'none'}; "
                                    f"swings of {WA_ATR[deg]} ATR; last point {last.state.value}")))
    for it in out:
        it['detail'] += f'; {dropped} higher-ranked count(s) failed the textbook checks (wa_rules_ok) and were left out' if dropped else ''
    return out


TL_FAMILY = (('busted_', 'busted pattern'), ('inverse_head_shoulders', 'head & shoulders'), ('head_shoulders', 'head & shoulders'),
             ('double_top', 'double top/bottom'), ('double_bottom', 'double top/bottom'), ('triple_', 'double top/bottom'),
             ('three_peaks', 'double top/bottom'), ('three_valleys', 'double top/bottom'), ('big_m', 'double top/bottom'),
             ('big_w', 'double top/bottom'), ('flag', 'flag/pennant'), ('pennant', 'flag/pennant'), ('cup_with_handle', 'cups'),
             ('rounding_', 'cups'), ('wedge', 'wedge'), ('triangle', 'triangle'), ('channel', 'channel'), ('island_', 'island reversal'),
             ('diamond', 'diamond'), ('broadening', 'broadening'), ('rectangle', 'rectangle'), ('scallop', 'scallop'),
             ('bump_and_run', 'bump and run'), ('measured_move', 'measured move'), ('v_', 'v reversal'))
TL_SHOW = 60                                       # a pattern whose last signal is older than this many bars is not listed


def _tl_family(fn):
    if fn.startswith('harmonic_'):
        return 'harmonic'
    body = fn[len('chart_'):]
    for key, fam in TL_FAMILY:
        if body.startswith(key) or key in body:
            return fam
    return 'other'


def _tl_name(fn):
    if fn.startswith('harmonic_'):
        parts = fn[len('harmonic_'):].split('_')
        side = parts.pop().title()                                     # bullish / bearish
        return f"{side} {' '.join(p.upper() if p == 'abcd' else p.title() for p in parts).replace('Abcd', 'AB=CD').replace('ABCD', 'AB=CD')}"
    nm = fn[len('chart_'):].replace('_', ' ').replace('head shoulders', 'head & shoulders')
    for a_, b_ in (('adam adam', '(Adam & Adam)'), ('adam eve', '(Adam & Eve)'), ('eve adam', '(Eve & Adam)'), ('eve eve', '(Eve & Eve)')):
        nm = nm.replace(a_, b_)
    return nm[0].upper() + nm[1:]


def run_trendlib(b, recent):
    """trendlib's 63 chart patterns and 12 harmonics (Wolfe waves included), each with its own defaults. Every function returns, per
    bar, +100 (the shape is there and points up), -100 (points down) or 0, computed bar by bar (its stream kernels), so a signal never
    uses a later bar. For each pattern the last signal in the last 60 bars is listed, with how many bars of the window carried one
    (several patterns stay 'on' for many bars: a count far above 1 means a state, not an event). It gives no prices. Candlesticks and
    bar patterns are left out (TA-Lib and candlekit already read candles; the lab reads inside / outside bars and NR4 / NR7)."""
    from vendor.patterns import trendlib as TLB
    L = b.lower.reset_index(drop=True)
    out = []
    for fn in sorted(n for n in dir(TLB) if n.startswith(('chart_', 'harmonic_'))):
        a = np.asarray(getattr(TLB, fn)(L))
        nz = np.flatnonzero(a)
        if not len(nz) or nz[-1] < b.n - TL_SHOW:
            continue
        i = int(nz[-1]); sig = int(a[i])
        out.append(_rec('trendlib', _tl_family(fn), _tl_name(fn), 'bullish' if sig > 0 else 'bearish', 'formed', None, b.date(i),
                        recent=b.recent(i, recent), signals=int(len(nz)),
                        detail=f'{fn}: {sig:+d} on {b.date(i)}; it signalled on {len(nz)} of the last {b.n} bars'))
    return out


AN_M, AN_H, AN_K = 20, 10, 5                       # analog search: last 20 bars, outcome over the next 10, the 5 closest


def run_stumpy(b, recent):
    """Past windows whose shape is closest to the last 20 bars (STUMPY's MASS: z-normalised distance on log closes, so level and
    size do not matter, only the shape). Only windows that end at least 20 bars before the date asked are used (no overlap with
    the query, and the 10 bars after each are known by then); the 5 closest that do not overlap each other are listed with what
    the next 10 bars did. A description of past shapes, not a forecast: nothing here has been tested as one."""
    from vendor.patterns import stumpy
    x = np.log(b.d.c.to_numpy(float))
    if b.n < 4 * AN_M or not np.all(np.isfinite(x)):
        return []
    q = x[-AN_M:]
    if np.std(q) == 0:
        return []
    dist = np.asarray(stumpy.mass(q, x), float)                     # dist[j] = window starting at bar j
    last_start = b.n - 2 * AN_M                                       # window end <= t - 20
    cand = [(dist[j], j) for j in range(0, last_start + 1) if np.isfinite(dist[j])]
    cand.sort()
    picked = []
    for dj, j in cand:
        if all(abs(j - k) >= AN_M for _, k in picked):
            picked.append((dj, j))
        if len(picked) == AN_K:
            break
    out, nxt = [], []
    c = b.d.c.to_numpy(float)
    for r, (dj, j) in enumerate(picked, 1):
        e = j + AN_M - 1; f = e + AN_H
        corr = 1 - dj ** 2 / (2 * AN_M)                               # z-normalised distance -> Pearson correlation
        chg = c[f] / c[e] - 1
        nxt.append(chg)
        out.append(_rec('stumpy', 'analog', f'Past 20-bar shape like now #{r}', 'neutral', 'analog', b.date(j), b.date(e),
                        [('start', b.date(j), c[j]), ('end', b.date(e), c[e]), (f'+{AN_H}', b.date(f), c[f])], recent=False,
                        corr=round(float(corr), 3), next_pct=round(100 * float(chg), 2),
                        detail=f'correlation {corr:.2f} with the last 20 bars; the {AN_H} bars after it: {100 * chg:+.1f}%'))
    if nxt:
        a = np.array(nxt); cs = [o['corr'] for o in out]
        out.insert(0, _rec('stumpy', 'analog', f'What followed the {len(a)} closest past shapes', 'neutral', 'analog', None, None, recent=False,
                           n=len(a), up=int((a > 0).sum()), median_pct=round(100 * float(np.median(a)), 2),
                           detail=(f'correlation {min(cs):.2f}-{max(cs):.2f}; the next {AN_H} bars rose {int((a > 0).sum())} of {len(a)} times, '
                                   f'median {100 * np.median(a):+.1f}% (range {100 * a.min():+.1f}% to {100 * a.max():+.1f}%); '
                                   f'same stock, last {b.n} bars; a description, not a forecast')))
    return out


RUNNERS = {k: globals()[f'run_{k}'] for k in LIBS}

LAB_FAMILY = {'Double Top': 'double top/bottom', 'Double Bottom': 'double top/bottom', 'Multiple Top': 'double top/bottom',
              'Multiple Bottom': 'double top/bottom', 'Head & Shoulders': 'head & shoulders', 'Head & Shoulders Inverse': 'head & shoulders',
              'Bull Flag': 'flag/pennant', 'Bear Flag': 'flag/pennant', 'Bull Pennant': 'flag/pennant', 'Bear Pennant': 'flag/pennant'}


def _lab_items(df, t, recent):
    r = P.scan(df, t)
    out = []
    for p in r['patterns']:
        fam = LAB_FAMILY.get(p['name']) or ('harmonic' if p.get('family') == 'harmonics' else p.get('family', 'other'))
        end = p.get('breakout_date') if p.get('status') == 'confirmed' and p.get('breakout_date') else p.get('end')   # a break is the recent event
        out.append(dict(lib='lab', family=fam, name=p['name'], direction=p['direction'], status=p['status'], end=end))
    tl = r['trendlines']
    for k in ('support', 'resistance'):
        if tl.get(k):
            out.append(dict(lib='lab', family='trendline', name=f"{k.title()} trend line", direction='bullish' if k == 'support' else 'bearish',
                            status='level', level=round(tl[k]['value_at_end'], 4)))
    for c in r['candlesticks']:
        if c.get('name') and c.get('kind') == 'pattern':
            out.append(dict(lib='lab', family='candlestick', name=c['name'], direction=c['direction'], status='formed', end=c['date']))
    lv = r['levels']
    for L in [x for x in lv if x['dist_atr'] > 0][:1] + [x for x in lv if x['dist_atr'] <= 0][:1]:
        out.append(dict(lib='lab', family='support/resistance', name=L['name'], direction='neutral', status='level', level=L['price']))
    for g in r['fair_value_gaps'][:2]:
        out.append(dict(lib='lab', family='fair value gap', name=f"Fair Value Gap ({g['direction']})", direction=g['direction'], status='zone',
                        low=g['low'], high=g['high'], end=g['date']))
    for g in (r.get('gaps') or {}).get('islands', []):                    # the lab's island reversals, beside trendlib's (D-339)
        out.append(dict(lib='lab', family='island reversal', name=g['name'], direction=g['direction'], status='formed', end=g['end']))
    if r['structure'].get('event'):
        e = r['structure']['event']; out.append(dict(lib='lab', family='structure', name=e['name'], direction=e['direction'], status='event', end=e['date']))
    return out, r


def scan(df, t=None, libs=LIBS, recent=RECENT, with_lab=True):
    """Every library on the bars up to row t (default: the last). Returns asof, close, atr, per-library items / errors / seconds,
    the lab scanner's items, and agreement: for each family, which libraries see something recent (bullish / bearish)."""
    df = df.reset_index(drop=True)
    t = len(df) - 1 if t is None else int(t)
    b = Bars(df, t)
    res = dict(asof=b.date(b.n - 1), close=b.close, atr=round(b.atr, 4), recent_bars=recent, libs={})
    for k in libs:
        t0 = time.time()
        pr = _Printed()
        try:
            with pr:
                items = RUNNERS[k](b, recent)
            res['libs'][k] = dict(items=items, error=None)
        except Exception as e:                                     # a library failing must not stop the others
            res['libs'][k] = dict(items=[], error=f'{type(e).__name__}: {e}'[:200])
        res['libs'][k]['printed'] = pr.lines()                     # what the library printed, kept and reported
        res['libs'][k]['seconds'] = round(time.time() - t0, 2)
    if with_lab:
        lab, _ = _lab_items(df, t, recent)
        res['lab'] = lab
    pos = {d: i for i, d in enumerate(b.dates)}
    for v in list(res['libs'].values()) + [dict(items=res.get('lab', []))]:
        for it in v['items']:
            e = it.get('end'); j = pos.get(str(e)) if e else None
            it['bars_ago'] = (b.n - 1 - j) if j is not None else None
            if 'recent' not in it:                       # levels and zones are current by definition; patterns must end recently
                it['recent'] = it.get('status') in ('level', 'zone') or (it['bars_ago'] is not None and it['bars_ago'] < recent) \
                    or it.get('status') == 'forming'
    seen, zones = {}, {}
    for k, v in list(res['libs'].items()) + ([('lab', dict(items=res.get('lab', [])))] if with_lab else []):
        for it in v['items']:
            if not it.get('recent'):
                continue
            seen.setdefault(it['family'], {}).setdefault(it['direction'], set()).add(k)
            iv = _interval(it)
            if it['family'] in PRICED and iv:
                zones.setdefault((it['family'], it['direction']), []).append((k, iv))
    tol = ZONE_TOL_ATR * b.atr
    agree, where = {}, {}
    for fam, dd in seen.items():
        for d, srcs in dd.items():
            if fam not in PRICED:
                agree.setdefault(fam, {})[d] = srcs; continue
            # zones and levels agree only where they overlap (within 0.25 ATR): two sources both seeing 'a bullish fair value
            # gap' at prices far apart do not agree (29% of lab + smc gap 'agreements' on 78 saved names; review 6 Dec 2026)
            Z = zones.get((fam, d), [])
            ok = {a for a, (lo1, hi1) in Z for c, (lo2, hi2) in Z if a != c and lo1 - tol <= hi2 and lo2 - tol <= hi1}
            if ok:
                agree.setdefault(fam, {})[d] = ok
                ivs = [iv for s, iv in Z if s in ok]
                where.setdefault(fam, {})[d] = [round(min(i[0] for i in ivs), 4), round(max(i[1] for i in ivs), 4)]
            else:
                agree.setdefault(fam, {})[d] = {sorted(srcs)[0]} if len(srcs) == 1 else set()
    res['agreement'] = {f: {d: sorted(s) for d, s in v.items() if s} for f, v in sorted(agree.items()) if any(v.values())}
    res['agreement_zones'] = where                                  # price span of each priced agreement
    res['seen'] = {f: {d: sorted(s) for d, s in v.items()} for f, v in sorted(seen.items())}   # who sees each kind, overlapping or not
    return res


PRICED = ('fair value gap', 'order block', 'support/resistance', 'liquidity')
ZONE_TOL_ATR = 0.25


def _interval(it):
    """(low, high) of an item with prices: a zone's low / high, else its level."""
    lo, hi, lv = it.get('low'), it.get('high'), it.get('level')
    if lo is not None and hi is not None and lo == lo and hi == hi:
        return (float(min(lo, hi)), float(max(lo, hi)))
    if lv is not None and lv == lv:
        return (float(lv), float(lv))
    return None


def _fmt_item(it):
    s = f"  - {it['name']}"
    if it.get('status'):
        s += f" [{it['status']}]"
    if it.get('start') or it.get('end'):
        s += f" {it.get('start') or ''} -> {it.get('end') or ''}"
    for k in ('level', 'low', 'high', 'target'):
        if it.get(k) is not None and it.get(k) == it.get(k):
            s += f" {k} {it[k]:.2f}"
    if it.get('points'):
        s += ' | ' + ', '.join(f'{a} {b} {c:.2f}' for a, b, c in it['points'][:6])
    if it.get('detail'):
        s += f" ({it['detail']})"
    if it.get('bars_ago') is not None and it.get('status') not in ('level', 'zone'):
        s += f" [{it['bars_ago']} bars ago" + ('' if it.get('recent') else ', not recent: left out of the agreement') + ']'
    return s


def report(sym, res):
    L = [f"{sym}: outside pattern libraries as of {res['asof']} (close {res['close']:.2f}, ATR {res['atr']:.2f}; recent = last {res['recent_bars']} bars)"]
    for k, v in res['libs'].items():
        head = f"{k} ({v['seconds']}s)"
        if v['error']:
            L.append(f"{head}: error {v['error']}"); continue
        L.append(f"{head}: {len(v['items'])} item(s)" if v['items'] else f"{head}: nothing recent")
        if v.get('printed'):
            L.append(f"    (the library printed {len(v['printed'])} line(s); first: {v['printed'][0][:100]!r}; all kept in the JSON)")
        L += [_fmt_item(it) for it in v['items']]
    L.append('Agreement (which libraries see each kind of pattern now; lab = engine/patterns.py; zones and levels only where they overlap):')
    for fam, dd in res['agreement'].items():
        L.append(f"  - {fam}: " + '; '.join(f"{d} {', '.join(s)}" + (f" ({res['agreement_zones'][fam][d][0]:.2f}-{res['agreement_zones'][fam][d][1]:.2f})"
                                                                        if d in res.get('agreement_zones', {}).get(fam, {}) else '')
                                            for d, s in dd.items()))
    apart = [f"{fam} {d}: {', '.join(s)}" for fam, dd in res.get('seen', {}).items() for d, s in dd.items()
             if len(s) >= 2 and len(res['agreement'].get(fam, {}).get(d, [])) < 2]
    if apart:
        L.append('  Seen by several sources but at prices that do not overlap (not agreement): ' + '; '.join(apart))
    L.append('Description only: none of these has been tested as a forecast in the lab.')
    return '\n'.join(L)


def summary_row(sym, res, band=None):
    """One line per name for list scans: what each library sees now and where two or more sources agree."""
    row = dict(sym=sym, list=band, asof=res['asof'], close=res['close'])
    for k, v in res['libs'].items():
        cur = [it for it in v['items'] if it.get('recent')]
        row[k] = ('error' if v['error'] else '; '.join(dict.fromkeys(it['name'] for it in cur)))[:160]
    row['agree_2plus'] = '; '.join(f"{fam} {d}: {', '.join(srcs)}" for fam, dd in res['agreement'].items() for d, srcs in dd.items()
                                   if len(srcs) >= 2 and fam not in ('trendline',))
    return row


def _names_lists():
    from engine import adv_lists as AL
    J = AL.current(); inv = set(J.get('inverse', []))
    order = ['SNXX'] + [x for k in ('10bn', '5bn', '1bn', '500m', '250m') for x in sorted(J['lists'].get(k, []))]
    out, seen = [], set()
    for s_ in order:
        if s_ in seen or s_ in inv or s_ not in J['band']:
            continue
        seen.add(s_); out.append((s_, J['band'][s_]))
    return out, J['day']


def main():
    ap = argparse.ArgumentParser(); sub = ap.add_subparsers(dest='cmd', required=True)
    a = sub.add_parser('scan'); a.add_argument('syms', nargs='+'); a.add_argument('--asof'); a.add_argument('--tf', choices=['daily', 'weekly'], default='daily')
    a.add_argument('--libs'); a.add_argument('--recent', type=int, default=RECENT); a.add_argument('--json'); a.add_argument('--csv')
    l = sub.add_parser('lists'); l.add_argument('out', nargs='?'); l.add_argument('--saved', action='store_true'); l.add_argument('--tf', default='daily')
    l.add_argument('--libs'); l.add_argument('--limit', type=int)
    sv = sub.add_parser('saved'); sv.add_argument('out', nargs='?'); sv.add_argument('--libs')
    sub.add_parser('list')
    x = ap.parse_args()
    libs = tuple(x.libs.split(',')) if getattr(x, 'libs', None) else LIBS
    if x.cmd == 'list':
        man = json.loads((ROOT / 'vendor' / 'patterns' / 'MANIFEST.json').read_text())
        for k, m in man.items():
            print(f"{k:14} {m['licence'][:12]:12} {m['source']}\n               {m['what']}")
        return
    if x.cmd == 'scan':
        allres = {}
        for sym in x.syms:
            df = P._load(sym.upper(), x.csv)
            if x.tf == 'weekly':
                df = P.to_weekly(df)
            t = None
            if x.asof:
                t = int(np.searchsorted(df['date'].astype(str).to_numpy(), x.asof, side='right')) - 1
            res = scan(df, t, libs, x.recent); allres[sym.upper()] = res
            print(report(sym.upper() + (' weekly' if x.tf == 'weekly' else ''), res)); print()
        if x.json:
            Path(x.json).write_text(json.dumps(allres if len(allres) > 1 else next(iter(allres.values())), indent=1, default=str))
        return
    rows = []
    if x.cmd == 'lists':
        names, day = _names_lists()
        names = names[:x.limit] if x.limit else names
        for sym, band in names:
            try:
                d = P._saved(sym) if x.saved else P._load(sym)
                if d is None or len(d) < 60:
                    continue
                d = P.to_weekly(d) if x.tf == 'weekly' else d
                rows.append(summary_row(sym, scan(d, None, libs), band))
            except Exception as e:                            # one bad name must not stop the list
                rows.append(dict(sym=sym, list=band, agree_2plus=f'error: {e!r}'[:120]))
        head = f"lists of {day}; {len(rows)} names scanned" + (' (saved bars only)' if x.saved else '')
    else:
        import glob
        for f in sorted(glob.glob(str(ROOT / 'data/validated/alpaca/bars/regime_1Day_all/*.parquet'))):
            sym = Path(f).stem
            try:
                rows.append(summary_row(sym, scan(P._saved(sym), None, libs)))
            except Exception as e:
                rows.append(dict(sym=sym, agree_2plus=f'error: {e!r}'[:120]))
        head = f'{len(rows)} saved names scanned'
    g = pd.DataFrame(rows)
    if x.out:
        g.to_csv(x.out, index=False)
    print(head); print(g.head(40).to_string(index=False))


if __name__ == '__main__':
    main()

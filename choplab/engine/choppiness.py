"""
Choppiness for any stock (Albert, 7 Dec 2026 00:21 ET; D-360; skill .claude/skills/choppiness; reference docs/CHOPPINESS.md).

Two independent measures per regular session (09:30-16:00 ET) from its 13 half-hour bars (EXP-0291's definitions, D-357):
  efficiency  EFF = |close - open| / sum of the half-hour moves             1 = a straight line; near 0 = went nowhere
              (first move = first bar's close - open, then each bar's close - the previous bar's close, all absolute)
  overlap     OVL = sum of the 13 half-hour bar ranges / the day's high - low  1 = every bar new ground; up to 13
Tracked over the current session so far, yesterday and the last 3 / 5 / 10 / 20 completed sessions:
  inside the day  eff_W = mean of the daily EFF; ovl_W = geometric mean of the daily OVL
  across days     seff_W = |close_t - close_t-W| / sum of |daily close changes| (Kaufman's efficiency ratio, closes)
                  sovl_W = sum of the daily high-low ranges / (highest high - lowest low over W); 1 to W (the idea
                  behind the Choppiness Index)
Against the stock's own past: <col>_pct = percentile (0-100) among the same quantity's previous 250 sessions; <col>_rel =
ratio to their median. chop_W = (ovl_W_pct + 100 - eff_W_pct) / 2: 50 = a usual stretch for this stock, higher = choppier
(schop_W the same across days). The session so far (k bars) is compared with the first k bars of the previous 250 sessions.
Half days are left out (as in EXP-0291); days missing more than one half-hour bar get no measures.

Evidence: yesterday's EFF and OVL were tested only as inputs to the next day's range (EXP-0291, class C: a choppy day is
followed by a wider range). Windows, percentiles and scores are descriptions, not tested forecasts; earlier tests found a
stock's chop barely carries over (EXP-0272, EXP-0273). Definitions change only when Albert asks (version below).

  python -m engine.choppiness SNXX AMZN [--asof YYYY-MM-DD | --at "YYYY-MM-DD HH:MM"]   -> reports/choppiness/<date>/ (json, md)
  python -m engine.choppiness panel SYM ... --start D --end D [--source auto|alpaca|store] --out FILE.parquet
  python -m engine.choppiness check                           -> reproduces EXP-0291's daily values and the AMZN example
Python:  from engine.choppiness import daily, features, add_features, snapshot, bars_for, fetch, load_store
"""
import json
import math
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
ET = 'America/New_York'
VERSION = 'v1'
WINDOWS = (3, 5, 10, 20)
HIST = 250
STORE = ROOT / 'data' / 'direction' / 'bars' / '30Min'
OUT = ROOT / 'reports' / 'choppiness'


# ------------------------------------------------------------------ bars
def _sessions():
    from direction import calendar as C
    S = C.sessions().copy(); S['d'] = pd.to_datetime(S.d)
    return S


def regular(B):
    """regular-session half-hour bars (starts 09:30-15:30 ET) of full sessions; adds ticker, date, k (slot 0-12)"""
    B = B.rename(columns={'sym': 'ticker'}) if 'ticker' not in B.columns else B.copy()
    t = pd.to_datetime(B.t, utc=True).dt.tz_convert(ET)
    m = (t.dt.hour * 60 + t.dt.minute).to_numpy()
    keep = (m >= 570) & (m <= 930) & ((m - 570) % 30 == 0)
    B = B[keep].copy()
    B['date'] = pd.DatetimeIndex(t[keep].dt.date)
    B['k'] = ((m[keep] - 570) // 30).astype(int)
    S = _sessions()
    B = B[~B.date.isin(set(S[S.early].d))]
    return B.sort_values(['ticker', 'date', 'k']).reset_index(drop=True)


def fetch(syms, start, end=None):
    """30-minute split-adjusted SIP bars from Alpaca (AQA's Algo Trader Plus key, GET only)"""
    from lab.data import alpaca as A
    end = end or datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace('+00:00', 'Z')
    p = dict(symbols=','.join(syms), timeframe='30Min', start=str(start), end=str(end), adjustment='split', feed='sip',
             limit=10000, sort='asc')
    rows = []
    for _, items, _, _ in A.paged('/v2/stocks/bars', p, 'bars'):
        for s, bars in (items or {}).items():
            for b in bars:
                rows.append((s, b['t'], b['o'], b['h'], b['l'], b['c']))
    B = pd.DataFrame(rows, columns=['sym', 't', 'o', 'h', 'l', 'c'])
    B['t'] = pd.to_datetime(B.t, utc=True)
    return B.drop_duplicates(['sym', 't']).reset_index(drop=True)


def load_store(syms, start, end):
    """the same bars from the lab's 30-minute store (point-in-time top 2,500, 2016 - 4 Dec 2026; Hugging Face
    direction/bars/30Min, version 1dbcaa2b040a) - for history without API calls"""
    import pyarrow.dataset as ds
    start, end = pd.Timestamp(start), pd.Timestamp(end)
    parts = []
    for y in range(start.year, end.year + 1):
        p = STORE / f'year={y}'
        if p.exists():
            tb = ds.dataset(str(p), format='parquet').to_table(filter=ds.field('sym').isin(list(syms)),
                                                                columns=['sym', 't', 'o', 'h', 'l', 'c'])
            parts.append(tb.to_pandas())
    if not parts:
        raise FileNotFoundError(f'no 30-minute store at {STORE}: restore direction/bars/* from Hugging Face or use --source alpaca')
    B = pd.concat(parts, ignore_index=True); B['t'] = pd.to_datetime(B.t, utc=True)
    d = B.t.dt.tz_convert(ET).dt.tz_localize(None).dt.normalize()
    return B[(d >= start) & (d <= end)].reset_index(drop=True)


def bars_for(syms, start, end, source='auto'):
    """source 'auto': the store where it has the name (it holds the point-in-time top 2,500 to 4 Dec 2026; some funds,
    e.g. SNXX, are not in it), Alpaca for the rest and for later dates; 'store' or 'alpaca' for one source only"""
    syms = list(syms); end_x = (pd.Timestamp(end) + timedelta(days=1)).strftime('%Y-%m-%d')
    if source == 'alpaca' or (source == 'auto' and not STORE.exists()):
        return fetch(syms, start, end_x)
    B = load_store(syms, start, end)
    if source == 'store':
        return B
    parts = [B]
    last = B.groupby('sym').t.max().dt.tz_convert(ET).dt.tz_localize(None).dt.normalize()
    missing = [s for s in syms if s not in last.index]
    if missing:
        parts.append(fetch(missing, start, end_x))
    for s, d in last.items():
        if d < pd.Timestamp(end):
            parts.append(fetch([s], (d + timedelta(days=1)).strftime('%Y-%m-%d'), end_x))
    return pd.concat(parts, ignore_index=True).drop_duplicates(['sym', 't']).sort_values(['sym', 't']).reset_index(drop=True)


# ------------------------------------------------------------------ the two measures
def daily(B, upto=13, min_bars=None):
    """one row per (ticker, date): n bars, the regular session's open / high / low / close, EFF, OVL, lOVL.
    upto=k: only the first k half-hour bars (the session so far after k bars). Measures need at least k-1 bars."""
    if 'k' not in B.columns:
        B = regular(B)
    B = B[B.k < upto]
    g = B.groupby(['ticker', 'date'], sort=True)
    first = B.k.to_numpy() == g.k.transform('min').to_numpy()
    prevc = g.c.shift(1).to_numpy()
    mv = np.where(first, np.abs(B.c.to_numpy() - B.o.to_numpy()), np.abs(B.c.to_numpy() - prevc))
    B = B.assign(mv=mv, rb=(B.h - B.l).to_numpy())
    g = B.groupby(['ticker', 'date'], sort=True)
    D = pd.DataFrame(dict(n=g.size(), open=g.o.first(), high=g.h.max(), low=g.l.min(), close=g.c.last(),
                          moves=g.mv.sum(), sumr=g.rb.sum()))
    with np.errstate(all='ignore'):
        D['EFF'] = (D.close - D.open).abs() / D.moves
        D['OVL'] = D.sumr / (D.high - D.low)
    D.loc[D.n < (upto - 1 if min_bars is None else min_bars), ['EFF', 'OVL']] = np.nan
    D.loc[~np.isfinite(D.OVL), ['EFF', 'OVL']] = np.nan
    D['lOVL'] = np.log(D.OVL)
    return D.reset_index()


def _pct(s, hist=HIST):
    """percentile 0-100 of each value among the previous `hist` values (needs 20; ties count half)"""
    from numpy.lib.stride_tricks import sliding_window_view
    a = s.to_numpy(float)
    P = sliding_window_view(np.concatenate([np.full(hist, np.nan), a])[:-1], hist)     # row i = a[i-hist:i]
    cnt = np.isfinite(P).sum(1)
    with np.errstate(all='ignore'):
        v = 100.0 * ((P < a[:, None]).sum(1) + 0.5 * (P == a[:, None]).sum(1)) / cnt
    v[(cnt < 20) | ~np.isfinite(a)] = np.nan
    return pd.Series(v, index=s.index)


def features(D, windows=WINDOWS, hist=HIST):
    """per (ticker, date), as of that session's close (nothing later is used): eff_1 / ovl_1 (that day), eff_W, ovl_W,
    seff_W, sovl_W, each with _pct and _rel, and chop_1, chop_W, schop_W. To forecast session t+1 join on t."""
    out = []
    for tk, d in D.sort_values(['ticker', 'date']).groupby('ticker', sort=False):
        d = d.reset_index(drop=True)
        F = pd.DataFrame({'ticker': tk, 'date': d.date, 'eff_1': d.EFF, 'ovl_1': d.OVL})
        dc = d.close.diff().abs(); rng = d.high - d.low
        for w in windows:
            mp = w // 2 + 1
            F[f'eff_{w}'] = d.EFF.rolling(w, min_periods=mp).mean()
            F[f'ovl_{w}'] = np.exp(d.lOVL.rolling(w, min_periods=mp).mean())
            with np.errstate(all='ignore'):
                F[f'seff_{w}'] = (d.close - d.close.shift(w)).abs() / dc.rolling(w, min_periods=w).sum()
                F[f'sovl_{w}'] = rng.rolling(w, min_periods=w).sum() / (d.high.rolling(w, min_periods=w).max()
                                                                        - d.low.rolling(w, min_periods=w).min())
        for c in [c for c in F.columns if c[:3] in ('eff', 'ovl', 'sef', 'sov')]:
            F[c + '_pct'] = _pct(F[c], hist)
            F[c + '_rel'] = F[c] / F[c].shift(1).rolling(hist, min_periods=20).median()
        for w in (1,) + tuple(windows):
            F[f'chop_{w}'] = (F[f'ovl_{w}_pct'] + 100 - F[f'eff_{w}_pct']) / 2
        for w in windows:
            F[f'schop_{w}'] = (F[f'sovl_{w}_pct'] + 100 - F[f'seff_{w}_pct']) / 2
        out.append(F)
    return pd.concat(out, ignore_index=True)


def add_features(frame, bars, prefix='ch_', lag=1, on=('ticker', 'date')):
    """merge the choppiness features onto any (ticker, date) frame. lag=1: the row for session t gets the values as of
    the close of the previous session (safe for forecasting session t); lag=0: as of t's own close."""
    F = features(daily(bars))
    if lag:
        F = F.copy(); cols = [c for c in F.columns if c not in ('ticker', 'date')]
        F[cols] = F.groupby('ticker')[cols].shift(lag)
    F = F.rename(columns={c: prefix + c for c in F.columns if c not in ('ticker', 'date')})
    fr = frame.copy(); fr[on[1]] = pd.to_datetime(fr[on[1]])
    return fr.merge(F.rename(columns={'ticker': on[0], 'date': on[1]}), on=list(on), how='left')


# ------------------------------------------------------------------ snapshot for one stock
def _r(x, n=2):
    return None if x is None or not np.isfinite(x) else round(float(x), n)


def snapshot(sym, asof=None, bars=None, hist=HIST, at=None):
    """the current session so far (or as of a past date's close, or `at` = a past moment 'YYYY-MM-DD HH:MM' ET),
    yesterday and the last 3 / 5 / 10 / 20 completed sessions"""
    S = _sessions()
    now = pd.Timestamp(at).tz_localize(ET) if at is not None else pd.Timestamp.now(tz=ET)
    if asof is not None:
        today = pd.Timestamp(asof).normalize()
        if today not in set(S.d):
            raise ValueError(f'{asof} is not a session date')
        cut = S[S.d == today].close.iloc[0]
    else:
        today, cut = now.tz_localize(None).normalize(), now
    if bars is None:
        bars = fetch([sym], (today - timedelta(days=int((hist + 40) * 1.5))).strftime('%Y-%m-%d'),
                     cut.tz_convert('UTC').isoformat())
    B = regular(bars[bars.sym == sym] if 'sym' in bars.columns else bars)
    B = B[B.t + pd.Timedelta(minutes=30) <= cut.tz_convert('UTC')]      # completed half-hour bars only
    if B.empty:
        raise RuntimeError(f'{sym}: no 30-minute bars')
    srow = S[S.d == today]
    k_today = int(B[B.date == today].k.max() + 1) if (B.date == today).any() else 0
    full = (not srow.empty) and (not bool(srow.early.iloc[0])) and k_today == 13
    if srow.empty or bool(srow.early.iloc[0]) and k_today == 0:
        status = 'no session today' if srow.empty else 'half day: left out'
    elif k_today == 0:
        status = 'not started'
    else:
        status = 'complete' if full else f'in progress: {k_today} of 13 half-hours'
    hist_B = B[B.date < today] if not full else B
    D = daily(hist_B); F = features(D, hist=hist)
    F = F[F.eff_1.notna() | F.ovl_1.notna()].reset_index(drop=True)
    last = F.iloc[-1]
    out = dict(symbol=sym, version=VERSION, as_of=str(cut.tz_convert(ET))[:16], today=dict(date=str(today.date()), status=status))
    typ = D[D.date < (today if not full else today + pd.Timedelta(days=1))].tail(hist)
    out['usual'] = dict(eff=_r(typ.EFF.median()), ovl=_r(typ.OVL.median()), sessions=int(typ.EFF.notna().sum()))
    if full:
        out['today'].update(eff=_r(last.eff_1), ovl=_r(last.ovl_1), eff_pct=_r(last.eff_1_pct, 0), ovl_pct=_r(last.ovl_1_pct, 0),
                            chop=_r(last.chop_1, 0))
        yrow = F.iloc[-2]
    else:
        yrow = last
        if k_today >= 2:
            Dk = daily(B[B.date <= today], upto=k_today)
            h = Dk[Dk.date < today].tail(hist); t = Dk[Dk.date == today].iloc[0]
            def pc(col, v):
                p = h[col].dropna().to_numpy()
                return None if len(p) < 20 or not np.isfinite(v) else 100.0 * ((p < v).sum() + 0.5 * (p == v).sum()) / len(p)
            ep, op = pc('EFF', t.EFF), pc('OVL', t.OVL)
            out['today'].update(eff=_r(t.EFF), ovl=_r(t.OVL), eff_pct=_r(ep, 0), ovl_pct=_r(op, 0),
                                chop=_r((op + 100 - ep) / 2 if ep is not None and op is not None else np.nan, 0),
                                usual_eff_at_this_point=_r(h.EFF.median()), usual_ovl_at_this_point=_r(h.OVL.median()))
    out['yesterday'] = dict(date=str(pd.Timestamp(yrow.date).date()), eff=_r(yrow.eff_1), ovl=_r(yrow.ovl_1),
                            eff_pct=_r(yrow.eff_1_pct, 0), ovl_pct=_r(yrow.ovl_1_pct, 0), chop=_r(yrow.chop_1, 0))
    W = {}
    for w in WINDOWS:
        i = len(F) - 1; dates = F.date.iloc[max(0, i - w + 1):i + 1]
        W[str(w)] = dict(sessions=f'{dates.iloc[0].date()} to {dates.iloc[-1].date()}', eff=_r(last[f'eff_{w}']), ovl=_r(last[f'ovl_{w}']),
                         eff_pct=_r(last[f'eff_{w}_pct'], 0), ovl_pct=_r(last[f'ovl_{w}_pct'], 0), chop=_r(last[f'chop_{w}'], 0),
                         across_days=dict(eff=_r(last[f'seff_{w}']), ovl=_r(last[f'sovl_{w}']), eff_pct=_r(last[f'seff_{w}_pct'], 0),
                                          ovl_pct=_r(last[f'sovl_{w}_pct'], 0), chop=_r(last[f'schop_{w}'], 0)))
    out['last'] = W
    out['reading'] = _reading(out)
    return out


def _word(c):
    if c is None:
        return 'n/a'
    return 'much choppier than usual' if c >= 80 else 'choppier than usual' if c >= 65 else \
        'much cleaner (more one-way) than usual' if c <= 20 else 'cleaner (more one-way) than usual' if c <= 35 else 'about usual'


def _reading(o):
    parts = []
    t = o['today']
    if t.get('chop') is not None:
        parts.append(f"today so far {_word(t['chop'])} ({t['chop']:.0f})" if t['status'] != 'complete' else f"today {_word(t['chop'])} ({t['chop']:.0f})")
    parts.append(f"yesterday {_word(o['yesterday']['chop'])} ({o['yesterday']['chop']:.0f})" if o['yesterday']['chop'] is not None else 'yesterday n/a')
    for w in ('5', '20'):
        c = o['last'][w]['chop']; a = o['last'][w]['across_days']['chop']
        parts.append(f"last {w} sessions inside the day {_word(c)} ({c:.0f})" + (f", across days {_word(a)} ({a:.0f})" if a is not None else '')
                     if c is not None else f'last {w}: n/a')
    return '; '.join(parts) + '.'


def _md(o):
    f = lambda x, n=2: '-' if x is None else (f'{x:.{n}f}' if n else f'{x:.0f}')
    t = o['today']; y = o['yesterday']
    L = [f"### {o['symbol']}: choppiness (as of {o['as_of']} ET; {VERSION})", '',
         '| | Efficiency | Overlap | Chop score |', '|---|---|---|---|']
    L.append(f"| Today ({t['status']}) | {f(t.get('eff'))} | {f(t.get('ovl'))} | {f(t.get('chop'), 0)} |")
    if t.get('usual_eff_at_this_point') is not None:
        L.append(f"| Usual by this point of the day | {f(t['usual_eff_at_this_point'])} | {f(t['usual_ovl_at_this_point'])} | 50 |")
    L.append(f"| Yesterday ({y['date']}) | {f(y['eff'])} | {f(y['ovl'])} | {f(y['chop'], 0)} |")
    for w, v in o['last'].items():
        L.append(f"| Last {w} | {f(v['eff'])} | {f(v['ovl'])} | {f(v['chop'], 0)} |")
    L.append(f"| Usual (median, {o['usual']['sessions']} sessions) | {f(o['usual']['eff'])} | {f(o['usual']['ovl'])} | 50 |")
    L += ['', 'Across days (daily bars):', '', '| | Efficiency | Overlap | Chop score |', '|---|---|---|---|']
    for w, v in o['last'].items():
        a = v['across_days']; L.append(f"| Last {w} | {f(a['eff'])} | {f(a['ovl'])} | {f(a['chop'], 0)} |")
    L += ['', f"Reading: {o['reading']}", '',
          '_Efficiency: 1 = straight line, near 0 = went nowhere. Overlap: 1 = every half hour new ground, higher = the same prices '
          'crossed again and again. Chop score: 50 = usual for this stock, higher = choppier (percentiles against its own last 250 '
          'sessions). Description only._', '']
    return '\n'.join(L)


# ------------------------------------------------------------------ check against the research numbers
def check():
    ok = True
    sys.path.insert(0, str(ROOT / 'experiments' / 'exp0235'))
    from experiments.exp0291 import run as R291
    bars = pd.read_parquet(ROOT / 'data' / 'validated' / 'exp0291' / 'bars30.parquet')
    a = daily(bars)[['ticker', 'date', 'EFF', 'lOVL']]
    b = R291.path_features()[['ticker', 'date', 'EFF', 'lOVL']]
    m = a.merge(b, on=['ticker', 'date'], suffixes=('', '_r'))
    d1 = np.nanmax(np.abs(m.EFF - m.EFF_r)); d2 = np.nanmax(np.abs(m.lOVL - m.lOVL_r))
    same_nan = bool(((m.EFF.isna() == m.EFF_r.isna()) & (m.lOVL.isna() == m.lOVL_r.isna())).all())
    print(f'1. EXP-0291 daily values: {len(m):,} of {len(b):,} rows matched; max |diff| EFF {d1:.2e}, lOVL {d2:.2e}; same gaps {same_nan}')
    ok &= len(m) == len(b) and d1 < 1e-12 and d2 < 1e-12 and same_nan
    live = daily(fetch(['AMZN'], '2026-11-02', '2026-12-05'))
    r = live[live.date == '2026-12-04'].iloc[0]
    print(f'2. AMZN 4 Dec 2026 from Alpaca: efficiency {r.EFF:.2f} (0.14), overlap {r.OVL:.2f} (3.42)')
    ok &= round(r.EFF, 2) == 0.14 and round(r.OVL, 2) == 3.42
    mm = live.merge(a[a.ticker == 'AMZN'], on=['ticker', 'date'], suffixes=('', '_r'))
    print(f'3. Alpaca now vs EXP-0291 bars (AMZN Nov 2026): {len(mm)} days, max |diff| EFF {np.nanmax(np.abs(mm.EFF - mm.EFF_r)):.2e}')
    ok &= len(mm) >= 15 and np.nanmax(np.abs(mm.EFF - mm.EFF_r)) < 1e-9
    if STORE.exists():
        st = daily(load_store(['AMZN'], '2026-11-02', '2026-12-04'))
        ms = st.merge(live, on=['ticker', 'date'], suffixes=('', '_a'))
        e = max(np.nanmax(np.abs(ms.EFF - ms.EFF_a)), np.nanmax(np.abs(ms.OVL - ms.OVL_a)))
        print(f'4. 30-minute store vs Alpaca (AMZN Nov - 4 Dec 2026): {len(ms)} days, max |diff| {e:.2e}')
        ok &= len(ms) >= 20 and e < 1e-6
    print('CHECK PASSED' if ok else 'CHECK FAILED')
    return 0 if ok else 1


def main(argv):
    if not argv:
        print(__doc__); return 0
    if argv[0] == 'check':
        return check()
    if argv[0] == 'panel':
        a = [x for x in argv[1:] if not x.startswith('--')]
        opt = {argv[i][2:]: argv[i + 1] for i in range(1, len(argv) - 1) if argv[i].startswith('--')}
        syms = [s.upper() for s in a if s not in opt.values()]
        start = pd.Timestamp(opt['start']); fetch_start = (start - timedelta(days=int((HIST + 40) * 1.5))).strftime('%Y-%m-%d')
        B = bars_for(syms, fetch_start, opt['end'], opt.get('source', 'auto'))
        F = features(daily(B)); F = F[(F.date >= start) & (F.date <= pd.Timestamp(opt['end']))]
        F.to_parquet(opt['out'], index=False); print(f"{len(F):,} rows, {F.ticker.nunique()} names -> {opt['out']}")
        return 0
    asof = at = None
    if '--asof' in argv:
        asof = argv[argv.index('--asof') + 1]; argv = [x for x in argv if x not in ('--asof', asof)]
    if '--at' in argv:
        at = argv[argv.index('--at') + 1]; argv = [x for x in argv if x not in ('--at', at)]
    syms = [s.upper() for s in argv]
    od = OUT / (asof or (at or '')[:10] or pd.Timestamp.now(tz=ET).strftime('%Y-%m-%d')); od.mkdir(parents=True, exist_ok=True)
    res, md = [], []
    for s in syms:
        try:
            o = snapshot(s, asof, at=at); res.append(o); md.append(_md(o))
        except Exception as ex:  # one bad name does not stop the rest
            res.append(dict(symbol=s, error=str(ex))); md.append(f'### {s}: {ex}\n')
    tag = '_'.join(syms) if len(syms) <= 5 else f'{len(syms)}_names'
    (od / f'{tag}.json').write_text(json.dumps(res, indent=1)); (od / f'{tag}.md').write_text('\n'.join(md))
    print('\n'.join(md)); print(f'-> {od}/{tag}.md')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))

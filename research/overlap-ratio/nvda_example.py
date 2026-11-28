import pickle, numpy as np, pandas as pd, datetime as dt, json
from zoneinfo import ZoneInfo
ET = ZoneInfo('America/New_York')
P = pickle.load(open('./bars.pkl', 'rb'))
END = '2026-11-27'
def daily(t):
    b = sorted(P['D'][t], key=lambda x: x['t'])
    df = pd.DataFrame(b); df['d'] = [dt.datetime.fromisoformat(x.replace('Z','+00:00')).astimezone(ET).date().isoformat() for x in df.t]
    return df[df.d <= END].set_index('d')[['o','h','l','c']]
def ovl(h, l, ph, pl):
    r = h - l
    return max(0.0, min(h, ph) - max(l, pl)) / r if r > 0 else np.nan
def intraday(t, whole=False):
    df = pd.DataFrame(P['M'][t]); ts = pd.to_datetime(df.t, utc=True).dt.tz_convert(ET)
    df['d'] = ts.dt.date.astype(str); m = ts.dt.hour*60 + ts.dt.minute
    lo, hi = (240, 1200) if whole else (570, 960)
    df = df[(m >= lo) & (m < hi) & (df.d <= END)]
    out = {}
    for d, g in df.groupby('d'):
        o0 = g.o.values[0]; cl = g.c.values
        path = abs(cl[0]-o0) + np.abs(np.diff(cl)).sum(); rng = g.h.max() - g.l.min()
        out[d] = dict(path=path, rng=rng, pr=path/rng if rng > 0 else np.nan, eff=abs(cl[-1]-o0)/path if path > 0 else np.nan,
                      o=o0, c=cl[-1], n=len(g), hh=g.h.max(), ll=g.l.min())
    return out
def chop(df, n):
    s = df.iloc[-n:]; pc = df.c.iloc[-n-1:-1].values
    tr = np.maximum(s.h.values, pc) - np.minimum(s.l.values, pc)
    hh = max(s.h.max(), df.c.iloc[-n-1]); ll = min(s.l.min(), df.c.iloc[-n-1])
    return np.log10(tr.sum()/(hh-ll))/np.log10(n), tr.sum(), hh, ll
def eff(df, n):
    c = df.c.iloc[-n-1:].values; path = np.abs(np.diff(c)).sum(); return abs(c[-1]-c[0])/path, c[0], c[-1], path
t = 'NVDA'; df = daily(t)
print('NVDA regular-session overlap, last 21 sessions')
rows = []
for i in range(len(df)-21, len(df)):
    d, p = df.index[i], df.index[i-1]
    rows.append(dict(d=d, l=df.l.iloc[i], h=df.h.iloc[i], prev=p, pl=df.l.iloc[i-1], ph=df.h.iloc[i-1],
                     ov=ovl(df.h.iloc[i], df.l.iloc[i], df.h.iloc[i-1], df.l.iloc[i-1]), c=df.c.iloc[i]))
R = pd.DataFrame(rows); print(R.round(3).to_string(index=False))
ov = R.ov.values
for n in (20, 10, 5, 3): print(f'overlap {n}-day avg', round(np.mean(ov[-n:]), 3))
print('prev day', round(ov[-2], 3), 'last session', round(ov[-1], 3))
# whole-day ranges from the table (pasted from SQL)
WD = json.load(open('./nvda_wd.json'))
WD = sorted(WD, key=lambda x: x['d'])
wov = []
for a, b in zip(WD[:-1], WD[1:]):
    wov.append((b['d'], a['d'], float(b['wd_l']), float(b['wd_h']), ovl(float(b['wd_h']), float(b['wd_l']), float(a['wd_h']), float(a['wd_l']))))
print('whole-day overlap last 21:'); [print(x[0], 'vs', x[1], x[2], x[3], round(x[4], 3)) for x in wov[-21:]]
w = np.array([x[4] for x in wov])
for n in (20, 10, 5, 3): print(f'whole-day overlap {n}-day', round(w[-n:].mean(), 3))
print('wd prev', round(w[-2], 3), 'wd last', round(w[-1], 3))
# option 2
for whole in (False, True):
    I = intraday(t, whole)
    ds = [d for d in df.index[-21:] if d in I]
    print('--- path/range', 'whole day 4-20' if whole else 'regular session', 'days', len(ds))
    for d in ds[-6:]: x = I[d]; print(d, 'range', round(x['rng'], 2), f"({x['ll']:.2f}-{x['hh']:.2f})", 'path', round(x['path'], 2), 'path/range', round(x['pr'], 2), 'eff', round(x['eff'], 3), 'bars', x['n'])
    pr = np.array([I[d]['pr'] for d in ds]); ef = np.array([I[d]['eff'] for d in ds])
    for n in (20, 10, 5, 3): print(f'path/range {n}-day', round(pr[-n:].mean(), 2), f'  intraday eff {n}-day', round(ef[-n:].mean(), 3))
    print('prev', round(pr[-2], 2), 'last', round(pr[-1], 2), '| eff prev', round(ef[-2], 3), 'last', round(ef[-1], 3))
# option 3
for n in (20, 10, 5, 3):
    e, c0, c1, path = eff(df, n); ch, trs, hh, ll = chop(df, n)
    print(f'{n}-day: close {c0:.2f} -> {c1:.2f}, net {c1-c0:+.2f}, path {path:.2f}, efficiency {e:.3f} | CHOP {100*ch:.1f} (sum TR {trs:.2f}, range {ll:.2f}-{hh:.2f})')
# list context: medians across 350 names of the latest 20-day values
med = {}
vals = {'ov20': [], 'eff20': [], 'chop20': []}
for tk in P['D']:
    try: d2 = daily(tk)
    except Exception: continue
    if len(d2) < 30: continue
    o = [ovl(d2.h.iloc[i], d2.l.iloc[i], d2.h.iloc[i-1], d2.l.iloc[i-1]) for i in range(len(d2)-20, len(d2))]
    if np.isfinite(o).all(): vals['ov20'].append(np.mean(o))
    try:
        vals['eff20'].append(eff(d2, 20)[0]); vals['chop20'].append(100*chop(d2, 20)[0])
    except Exception: pass
for k, v in vals.items(): print(k, 'p10/p50/p90', np.round(np.percentile(v, [10, 50, 90]), 3), 'n', len(v), 'NVDA rank pct', None)
prs = []
for tk in P['M']:
    I = intraday(tk); ds = sorted(I)[-20:]
    prs.append(np.nanmean([I[d]['pr'] for d in ds]))
print('path/range 20-day across 60 names p10/p50/p90', np.round(np.percentile(prs, [10, 50, 90]), 2))

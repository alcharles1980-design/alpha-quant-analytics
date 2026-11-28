import pickle, numpy as np, pandas as pd, datetime as dt
from zoneinfo import ZoneInfo
from scipy.stats import spearmanr, rankdata
ET = ZoneInfo('America/New_York')
P = pickle.load(open('./bars.pkl', 'rb'))
D, M, lists = P['D'], P['M'], P['lists']
END = '2026-11-27'
def daily(t):
    b = sorted(D.get(t, []), key=lambda x: x['t'])
    if not b: return None
    vs = sorted(x['v'] for x in b); med = vs[len(vs)//2]; k = 0
    while k < len(b) and b[k]['v'] < 0.05*med: k += 1
    b = b[k:]
    df = pd.DataFrame(b); df['d'] = [dt.datetime.fromisoformat(x.replace('Z','+00:00')).astimezone(ET).date().isoformat() for x in df.t]
    df = df[df.d <= END].set_index('d')[['o','h','l','c','v']]
    return df
cal = None
Dd = {}
for t in lists:
    df = daily(t)
    if df is not None and len(df) > 60: Dd[t] = df
# common calendar = SPY's sessions
cal = list(Dd['SPY'].index)
print('names with daily', len(Dd), 'sessions', len(cal), cal[0], cal[-1])
# per-day measures from daily bars
per = {}
for t, df in Dd.items():
    df = df.reindex(cal)
    h, l, o, c = df.h.values, df.l.values, df.o.values, df.c.values
    pc = np.r_[np.nan, c[:-1]]; ph = np.r_[np.nan, h[:-1]]; pl = np.r_[np.nan, l[:-1]]
    rng = h - l
    ov = np.clip(np.minimum(h, ph) - np.maximum(l, pl), 0, None) / np.where(rng > 0, rng, np.nan)
    body = np.abs(c - o) / np.where(rng > 0, rng, np.nan)
    tr = np.maximum(h, pc) - np.minimum(l, pc)
    atrp = tr / pc
    per[t] = dict(h=h, l=l, c=c, ov=ov, body=body, tr=tr, atrp=atrp)
# intraday (5-min, regular session 9:30-16:00): efficiency |C-O|/path and path/range
intra = {}
for t, b in M.items():
    df = pd.DataFrame(b)
    ts = pd.to_datetime(df.t, utc=True).dt.tz_convert(ET)
    df['d'] = ts.dt.date.astype(str); m = ts.dt.hour*60 + ts.dt.minute
    df = df[(m >= 570) & (m < 960) & (df.d <= END)]
    er = {}; pr = {}
    for d, g in df.groupby('d'):
        if len(g) < 40: continue
        o0 = g.o.values[0]; cl = g.c.values
        path = abs(cl[0]-o0) + np.abs(np.diff(cl)).sum()
        hi, lo = g.h.max(), g.l.min()
        if path <= 0 or hi <= lo: continue
        er[d] = abs(cl[-1]-o0)/path; pr[d] = path/(hi-lo)
    intra[t] = (pd.Series(er).reindex(cal).values, pd.Series(pr).reindex(cal).values)
def win(t, e, n, kind):
    p = per[t]; s = slice(e-n+1, e+1)
    if kind == 'ov': x = p['ov'][s]; return np.nanmean(x) if np.isfinite(x).sum() == n else np.nan
    if kind == 'body': x = p['body'][s]; return np.nanmean(x) if np.isfinite(x).sum() == n else np.nan
    if kind == 'atr': x = p['atrp'][s]; return np.mean(x) if np.isfinite(x).all() else np.nan
    if kind == 'chop':
        tr = p['tr'][s]; hh = np.max(p['h'][s]); ll = np.min(np.minimum(p['l'][s], np.r_[p['c'][e-n], p['c'][e-n+1:e]]))
        # true high/low incl. the close before the window, as CHOP's true range does
        hh = max(hh, p['c'][e-n])
        if not np.isfinite(tr).all() or hh <= ll: return np.nan
        return np.log10(tr.sum()/(hh-ll))/np.log10(n)
    if kind == 'stack':
        r = p['h'][s]-p['l'][s]; hh = np.max(p['h'][s]); ll = np.min(p['l'][s])
        if not np.isfinite(r).all() or hh <= ll: return np.nan
        return r.sum()/(hh-ll)
    if kind == 'erc':
        c = p['c'][e-n:e+1]
        if not np.isfinite(c).all(): return np.nan
        path = np.abs(np.diff(c)).sum(); return abs(c[-1]-c[0])/path if path > 0 else np.nan
    if kind in ('ier', 'ipr'):
        if t not in intra: return np.nan
        x = intra[t][0 if kind == 'ier' else 1][s]
        return np.nanmean(x) if np.isfinite(x).sum() >= max(1, int(0.8*n)) else np.nan
KINDS = ['atr', 'ov', 'body', 'chop', 'stack', 'erc', 'ier', 'ipr']
E = len(cal) - 1
def pers(n, kind, start_back=252):
    """Spearman between consecutive non-overlapping n-session windows across names, averaged over pairs in the last start_back sessions;
    raw and with the window's own ATR% partialled out (ranks)."""
    raws, parts, ns = [], [], []
    ends = list(range(E, E - start_back, -n))
    for e2, e1 in zip(ends[:-1], ends[1:]):
        rows = []
        for t in per:
            a1, a2 = win(t, e1, n, kind), win(t, e2, n, kind)
            v1, v2 = win(t, e1, n, 'atr'), win(t, e2, n, 'atr')
            if np.isfinite([a1, a2, v1, v2]).all() and v1 > 0.003: rows.append((a1, a2, v1, v2))
        if len(rows) < 20: continue
        A = np.array(rows); ns.append(len(rows))
        raws.append(spearmanr(A[:, 0], A[:, 1])[0])
        r = [rankdata(A[:, j]) for j in range(4)]
        res = []
        for x, v in ((r[0], r[2]), (r[1], r[3])):
            b = np.polyfit(v, x, 1); res.append(x - np.polyval(b, v))
        parts.append(np.corrcoef(res[0], res[1])[0, 1])
    return np.mean(raws), np.mean(parts), len(raws), int(np.median(ns))
def vs_atr(n, kind):
    out = []
    for e in range(E, E-252, -n):
        a = [(win(t, e, n, kind), win(t, e, n, 'atr')) for t in per]
        a = np.array([x for x in a if np.isfinite(x).all() and x[1] > 0.003])
        if len(a) > 20: out.append(spearmanr(a[:, 0], a[:, 1])[0])
    return np.mean(out)
res = []
for n in (20, 5, 3):
    for k in KINDS:
        if k == 'erc' and n < 3: continue
        rw, pt, npairs, nn = pers(n, k)
        res.append(dict(n=n, metric=k, persist=round(rw, 3), persist_ex_atr=round(pt, 3), vs_atr=round(vs_atr(n, k), 3), pairs=npairs, names=nn))
R = pd.DataFrame(res); print(R.to_string(index=False))
# single-day persistence (yesterday -> today) for the per-day measures
for k in ('ov', 'body', 'atr'):
    rs = []
    for e in range(E, E-252, -1):
        a = np.array([(per[t][k if k != 'atr' else 'atrp'][e-1], per[t][k if k != 'atr' else 'atrp'][e]) for t in per])
        a = a[np.isfinite(a).all(1)]
        rs.append(spearmanr(a[:, 0], a[:, 1])[0])
    print('day-to-day', k, round(np.mean(rs), 3))
for k in ('ier', 'ipr'):
    rs = []
    for e in range(E, E-120, -1):
        a = np.array([(intra[t][0 if k == 'ier' else 1][e-1], intra[t][0 if k == 'ier' else 1][e]) for t in intra])
        a = a[np.isfinite(a).all(1)]
        if len(a) > 20: rs.append(spearmanr(a[:, 0], a[:, 1])[0])
    print('day-to-day', k, round(np.mean(rs), 3))
# cross-correlations among 20-day measures (latest window)
X = pd.DataFrame({k: {t: win(t, E, 20, k) for t in per} for k in KINDS}).dropna()
print('20-day cross-rank corr (latest window, names with intraday):'); print(X.rank().corr().round(2).to_string())
X2 = pd.DataFrame({k: {t: win(t, E, 20, k) for t in per} for k in ['atr', 'ov', 'body', 'chop', 'stack', 'erc']}).dropna()
print('20-day cross-rank corr (all names):', len(X2)); print(X2.rank().corr().round(2).to_string())
# examples
ex = ['SNXX', 'NVDA', 'SPY', 'SOXL', 'MU', 'KO', 'TSLA', 'AAPL']
rows = []
for t in ex:
    if t not in per: continue
    r = dict(t=t)
    for n in (20, 5, 3): r[f'ov{n}'] = win(t, E, n, 'ov'); r[f'chop{n}'] = win(t, E, n, 'chop'); r[f'erc{n}'] = win(t, E, n, 'erc')
    r['ov_prev'] = per[t]['ov'][E-1]; r['ov_last'] = per[t]['ov'][E]; r['ier20'] = win(t, E, 20, 'ier'); r['ier_last'] = intra[t][0][E] if t in intra else np.nan
    r['atr20'] = win(t, E, 20, 'atr')*100
    rows.append(r)
print(pd.DataFrame(rows).round(2).to_string(index=False))
# distribution of 20-day values (all names, latest)
for k in ('ov', 'chop', 'erc', 'body'):
    v = pd.Series({t: win(t, E, 20, k) for t in per}).dropna()
    print(k, 'p10/p50/p90', np.round(np.percentile(v, [10, 50, 90]), 2), 'n', len(v))

import json, pickle, sys, numpy as np, pandas as pd
from scipy.stats import spearmanr, rankdata
S = sys.argv[1]
BF = [json.loads(l) for l in open(S + 'wd_backfill.jsonl')]
B = pd.DataFrame([r for s in BF for r in s['rows']])
for k in ('wd_h', 'wd_l', 'reg_h', 'reg_l', 'c'): B[k] = B[k].astype(float)
cal = sorted(B.session_date.unique()); E = len(cal) - 1
Z = json.load(open(S + 'zig_daily.json')); M5 = json.load(open(S + 'm5_daily.json'))
P = pickle.load(open(S + 'bars.pkl', 'rb'))
THR = ['0.0', '0.001', '0.0025', '0.005']
names = sorted(B.ticker.unique())
# positive control: threshold 0 == the earlier 5-min path
dif = [abs(Z[t][d]['0.0'][0] - M5[t][d]['wd']['path']) for t in Z for d in Z[t] if t in M5 and d in M5[t]]
print('CHECK threshold-0 swing path == earlier 5-min path: max abs diff', max(dif), 'over', len(dif), 'name-days')
SER = {}
for t in names:
    b = B[B.ticker == t].set_index('session_date').reindex(cal)
    rng = (b.wd_h - b.wd_l).values; c = b.c.values; pc = np.r_[np.nan, c[:-1]]
    trw = np.maximum(b.wd_h.values, pc) - np.minimum(b.wd_l.values, pc)   # raw basis, same-day ratio: fine except across splits (atr only)
    s = dict(atr=trw / pc)
    z = Z.get(t, {}); m = M5.get(t, {})
    for th in THR:
        s['pr' + th] = np.array([(z[d][th][0] / rng[i]) if d in z and rng[i] > 0 else np.nan for i, d in enumerate(cal)])
        if th != '0.0': s['legs' + th] = np.array([z[d][th][1] if d in z else np.nan for i, d in enumerate(cal)], dtype=float)
    s['ext'] = np.array([((m[d]['wd']['tr'] - m[d]['reg']['tr']) / m[d]['wd']['tr']) if d in m and m[d].get('reg') and m[d]['wd']['tr'] else np.nan for d in cal])
    SER[t] = s
def wv(t, e, n, k):
    x = SER[t][k][e - n + 1:e + 1]; return x.mean() if np.isfinite(x).all() else np.nan
def pers(n, k, ctrls=()):
    raw, part = [], []
    ends = list(range(E, 1, -n))
    for e2, e1 in zip(ends[:-1], ends[1:]):
        if e1 - n < 1: break
        A = []
        for t in names:
            v = [wv(t, e1, n, k), wv(t, e2, n, k)] + [wv(t, e, n, c) for c in ctrls for e in (e1, e2)]
            if np.isfinite(v).all() and wv(t, e1, n, 'atr') > 0.003: A.append(v)
        if len(A) < 50: continue
        A = np.array(A); raw.append(spearmanr(A[:, 0], A[:, 1])[0])
        if ctrls:
            r = [rankdata(A[:, j]) for j in range(A.shape[1])]; res = []
            for j in (0, 1):
                X = np.column_stack([np.ones(len(A))] + [r[2 + 2 * c + j] for c in range(len(ctrls))])
                res.append(r[j] - X @ np.linalg.lstsq(X, r[j], rcond=None)[0])
            part.append(np.corrcoef(res[0], res[1])[0, 1])
    return np.mean(raw), (np.mean(part) if part else np.nan)
rows = []
for k in ['pr' + t for t in THR] + ['legs' + t for t in THR[1:]] + ['atr']:
    r = dict(measure=k)
    for n in (20, 10, 5, 3):
        p, q = pers(n, k, ('ext', 'atr'))
        r[f'{n}d'] = round(p, 3); r[f'{n}d ex ext+ATR'] = round(q, 3)
    rows.append(r)
print(pd.DataFrame(rows).to_string(index=False))
L = pd.DataFrame({k: {t: wv(t, E, 20, k) for t in names} for k in ['pr' + t for t in THR] + ['legs0.005', 'legs0.0025', 'atr', 'ext']}).dropna()
L = L[L.atr > 0.003]
L['adv'] = pd.Series({t: (P['lists'].get(t) or {}).get('adv20_notional') for t in L.index}).astype(float)
print('latest 20-day rank corr:'); print(L.rank().corr().round(2).to_string())
for k in ['pr' + t for t in THR] + ['legs0.0025', 'legs0.005']:
    print('20-day spread', k, 'p10/p50/p90', np.round(np.percentile(L[k], [10, 50, 90]), 2), '| NVDA', round(L.loc['NVDA', k], 2), 'pct', round((L[k] < L.loc['NVDA', k]).mean() * 100))
t = 'NVDA'
for k in ['pr0.0025', 'pr0.005', 'legs0.0025', 'legs0.005']:
    print('NVDA', k, [round(wv(t, E, n, k), 2) for n in (20, 10, 5, 3)], 'prev', round(SER[t][k][E - 1], 2), 'last', round(SER[t][k][E], 2))
for d in cal[-2:]:
    z = Z['NVDA'][d]; b = B[(B.ticker == 'NVDA') & (B.session_date == d)].iloc[0]
    print('NVDA', d, 'range', round(b.wd_h - b.wd_l, 2), {th: (round(z[th][0], 2), z[th][1]) for th in THR})

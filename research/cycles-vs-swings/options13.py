"""Options 1 (range overlap) and 3 (trend efficiency, Choppiness Index) of research/overlap-ratio against the cycles bot's results.
Prior 10 sessions predict the next bot day (14 bot days, 6-27 Nov); same rule as fwd.py. Windows holding a day that moved over 35%
close to close (a split in these raw prices) are left out."""
import numpy as np, pandas as pd
from scipy.stats import spearmanr
exec(open('xsec.py').read().split("print('name-days'")[0])
W = W.sort_values(['ticker', 'session_date']).copy()
g = W.groupby('ticker')
W['ph'], W['pl'], W['prh'], W['prl'] = g.wd_h.shift(1), g.wd_l.shift(1), g.reg_h.shift(1), g.reg_l.shift(1)
ov = lambda h, l, ph, pl: np.maximum(0, np.minimum(h, ph) - np.maximum(l, pl)) / (h - l)
W['ovwd'] = ov(W.wd_h, W.wd_l, W.ph, W.pl).where(W.wd_h > W.wd_l)
W['ovreg'] = ov(W.reg_h, W.reg_l, W.prh, W.prl).where(W.reg_h > W.reg_l)
W['chg'] = W.c / W.pc - 1
W['wdtrabs'] = np.maximum(W.wd_h, W.pc) - np.minimum(W.wd_l, W.pc)
sess = sorted(W.session_date.unique()); bdays = sorted(B.day.unique())
def feats(prior):
    X = W[W.session_date.isin(prior)]
    bad = set(X[X.chg.abs() > 0.35].ticker)
    X = X[~X.ticker.isin(bad)]
    a = X.groupby('ticker').agg(ovwd=('ovwd', 'mean'), ovreg=('ovreg', 'mean'), bf=('bf', 'mean'), sw05=('sw05', 'mean'), atr=('wdtr', 'mean'), n=('c', 'size'))
    first = X.groupby('ticker').pc.first(); last = X.groupby('ticker').c.last()
    a['eff'] = (last / first - 1).abs() / X.assign(ab=X.chg.abs()).groupby('ticker').ab.sum()
    a['move'] = last / first - 1
    hi = X.groupby('ticker').wd_h.max(); lo = X.groupby('ticker').wd_l.min()
    a['chop'] = 100 * np.log10(X.groupby('ticker').wdtrabs.sum() / (hi - lo)) / np.log10(len(prior))
    return a[a.n == len(prior)]
res, r2 = [], {k: [] for k in ['atr', 'atr+sw05', 'atr+sw05+ovwd', 'atr+sw05+ovreg', 'atr+sw05+eff', 'atr+sw05+bf']}
for d in bdays:
    i = sess.index(d)
    if i < 11: continue
    P = feats(sess[i - 10:i]); Y = B[B.day == d].set_index('t')[['cyc', 'ret']]
    X = P.join(Y, how='inner').dropna()
    for y in ['cyc', 'ret']:
        for v in ['atr', 'sw05', 'bf', 'ovwd', 'ovreg', 'eff', 'chop', 'move']:
            res.append(dict(day=d, y=y, v=v, rho=spearmanr(X[y], X[v])[0]))
    R = X.rank()
    for k in r2:
        cols = {'atr': ['atr'], 'atr+sw05': ['atr', 'sw05']}.get(k, ['atr', 'sw05', k.split('+')[-1]])
        A = np.c_[np.ones(len(R)), R[cols]]; b = np.linalg.lstsq(A, R.ret.values, rcond=None)[0]; e = R.ret.values - A @ b
        r2[k].append(1 - (e ** 2).sum() / ((R.ret - R.ret.mean()) ** 2).sum())
T = pd.DataFrame(res); print('bot days:', T.day.nunique(), '| names per day ~', len(X))
print(T.pivot_table(index='v', columns='y', values='rho', aggfunc='median').round(3))
print('share of days with the same sign (ret):', T[T.y == 'ret'].groupby('v').rho.apply(lambda s: round(max((s > 0).mean(), (s < 0).mean()), 2)).to_dict())
print('tomorrow\'s bot return, rank R2 from the prior 10 sessions (median):', {k: round(np.median(v), 3) for k, v in r2.items()})
# same day: does the day's own overlap with the day before go with the bot's result that day?
D['ovwd'] = W.set_index(['ticker', 'session_date']).ovwd.reindex(pd.MultiIndex.from_arrays([D.t, D.day])).values
D['dret'] = D.c / D.pc - 1
print('same day rho(ret, overlap wd):', round(np.median([spearmanr(x.ret, x.ovwd, nan_policy='omit')[0] for _, x in D.groupby('day')]), 3),
      '| rho(cyc, overlap wd):', round(np.median([spearmanr(x.cyc, x.ovwd, nan_policy='omit')[0] for _, x in D.groupby('day')]), 3))
# consistency of what each adds: correlation with the part of tomorrow's return rank that ATR + 0.5% swings do not explain
pc = {v: [] for v in ['ovwd', 'ovreg', 'eff', 'chop', 'bf', 'move']}
for d in bdays:
    i = sess.index(d)
    if i < 11: continue
    X = feats(sess[i - 10:i]).join(B[B.day == d].set_index('t')[['ret']], how='inner').dropna().rank()
    A = np.c_[np.ones(len(X)), X[['atr', 'sw05']]]
    res_y = X.ret.values - A @ np.linalg.lstsq(A, X.ret.values, rcond=None)[0]
    for v in pc:
        res_v = X[v].values - A @ np.linalg.lstsq(A, X[v].values, rcond=None)[0]
        pc[v].append(np.corrcoef(res_y, res_v)[0, 1])
print('beyond ATR + 0.5% swings: mean partial corr, t over days, days positive')
for v, s in pc.items():
    s = np.array(s); print(f'  {v:6s} {s.mean():+.3f}  t {s.mean() / s.std(ddof=1) * np.sqrt(len(s)):+.1f}  {int((s > 0).sum())}/{len(s)}')

import numpy as np, pandas as pd
from scipy.stats import spearmanr
exec(open('xsec.py').read().split("print('name-days'")[0])
D['dret'] = (D.c / D.pc - 1) * 100
print('same day: rho(ret, close-to-close move) median', round(np.median([spearmanr(g.ret, g.dret)[0] for _, g in D.groupby('day')]), 3),
      '| rho(cyc, move)', round(np.median([spearmanr(g.cyc, g.dret)[0] for _, g in D.groupby('day')]), 3))
# return per unit of size: profit per cycle is fixed, so ret/cyc ~ 1/capital
D['eff'] = D.ret / D.cyc
print('rho(ret per cycle, move)', round(np.median([spearmanr(g.eff, g.dret, nan_policy='omit')[0] for _, g in D.groupby('day')]), 3),
      '| rho(ret per cycle, back-and-forth)', round(np.median([spearmanr(g.eff, g.bf, nan_policy='omit')[0] for _, g in D.groupby('day')]), 3))
W2 = W[(W.wd_h > W.wd_l) & W.pc.notna()].copy(); sess = sorted(W2.session_date.unique())
r2 = {k: [] for k in ['atr', 'atr+bf', 'atr+sw05', 'sw05']}
for d in sorted(B.day.unique()):
    i = sess.index(d); prior = sess[i - 10:i]
    if i < 10: continue
    P = W2[W2.session_date.isin(prior)].groupby('ticker').agg(sw05=('sw05', 'mean'), wdatr=('wdtr', 'mean'), bf=('bf', 'mean'))
    X = P.join(B[B.day == d].set_index('t')[['ret']], how='inner').dropna().rank()
    def fit(cols):
        A = np.c_[np.ones(len(X)), X[cols]]; b = np.linalg.lstsq(A, X.ret.values, rcond=None)[0]; e = X.ret.values - A @ b
        return 1 - (e ** 2).sum() / ((X.ret - X.ret.mean()) ** 2).sum()
    r2['atr'].append(fit(['wdatr'])); r2['atr+bf'].append(fit(['wdatr', 'bf'])); r2['atr+sw05'].append(fit(['wdatr', 'sw05'])); r2['sw05'].append(fit(['sw05']))
print('tomorrow\'s bot return, rank R2 from the prior 10 sessions (median of', len(r2['atr']), 'days):', {k: round(np.median(v), 3) for k, v in r2.items()})

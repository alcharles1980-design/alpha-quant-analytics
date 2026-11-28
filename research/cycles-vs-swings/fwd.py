"""Does a name's recent history predict TOMORROW's cycles-bot result?  Predictors use only sessions before the bot day."""
import numpy as np, pandas as pd
from scipy.stats import spearmanr
exec(open('xsec.py').read().split("print('name-days'")[0])   # B, W, D as built there
W = W[(W.wd_h > W.wd_l) & W.pc.notna()].copy()
sess = sorted(W.session_date.unique()); bdays = sorted(B.day.unique())
res = []
for d in bdays:
    i = sess.index(d); prior = sess[max(0, i - 10):i]
    if len(prior) < 10: continue
    P = W[W.session_date.isin(prior)].groupby('ticker').agg(sw05=('sw05', 'mean'), sw10=('sw10', 'mean'), path=('pathpct', 'mean'), wdatr=('wdtr', 'mean'), bf=('bf', 'mean'))
    j = bdays.index(d); pb = bdays[max(0, j - 5):j]
    Q = B[B.day.isin(pb)].groupby('t').agg(botret=('ret', 'mean'), botcyc=('cyc', 'mean')) if len(pb) == 5 else None
    Y = B[B.day == d].set_index('t')[['cyc', 'ret']]
    X = P.join(Y, how='inner')
    if Q is not None: X = X.join(Q, how='left')
    for y in ['cyc', 'ret']:
        for v in ['sw05', 'sw10', 'path', 'wdatr', 'bf', 'botcyc', 'botret']:
            if v in X: res.append(dict(day=d, y=y, v=v, rho=spearmanr(X[y], X[v], nan_policy='omit')[0], n=int(X[[y, v]].dropna().shape[0])))
R = pd.DataFrame(res)
both = sorted(set(R[R.v == 'botret'].day))
print('bot days with 5 prior bot days and 10 prior sessions:', len(both), both[0], '-', both[-1])
print(R[R.day.isin(both)].pivot_table(index='v', columns='y', values='rho', aggfunc='median').round(3))
print('\nall', R.day.nunique(), 'days (no bot-history predictors):')
print(R.pivot_table(index='v', columns='y', values='rho', aggfunc='median').round(3))

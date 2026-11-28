"""Options 1 and 3 against the cycles bot's 5-session runs (lots carried across the 5 days, the case overlap is about).
Forecast: the 10 sessions before the window. Description: the window's own sessions."""
import json, numpy as np, pandas as pd
from scipy.stats import spearmanr
exec(open('options13.py').read().split('res, r2 =')[0])
num2 = lambda s: float(re.sub(r'[^0-9.\-−]', '', s.split('(')[0]).replace('−', '-')) if s and s.strip() not in ('–', '-', '') else np.nan
rows = []
for x in json.load(open('reports_roll5.json')):
    hdr = None
    for line in x['md'].split('\n'):
        c = [v.strip() for v in line.strip().strip('|').split('|')]
        if c[0] == '#': hdr = c; continue
        if hdr and len(c) == len(hdr) and c[0].isdigit():
            gg = dict(zip(hdr, c)); k = lambda p: next(v for h, v in gg.items() if h.endswith(p))
            rows.append(dict(ps=x['period_start'], pe=x['period_end'], t=gg['Stock'], ret=num2(k('return at 0.5% (cycles) (rank)')), cyc=num2(k('cycles at 0.5%'))))
R5 = pd.DataFrame(rows).drop_duplicates(['pe', 't'])
fc, ds, inc = [], [], {v: [] for v in ['ovwd', 'ovreg', 'eff', 'chop', 'move']}
for (ps, pe), Y in R5.groupby(['ps', 'pe']):
    i = sess.index(ps); j = sess.index(pe)
    if i >= 10:
        X = feats(sess[i - 10:i]).join(Y.set_index('t')[['ret', 'cyc']], how='inner').dropna()
        for v in ['atr', 'sw05', 'bf', 'ovwd', 'ovreg', 'eff', 'chop', 'move']: fc.append(dict(pe=pe, v=v, rho=spearmanr(X.ret, X[v])[0]))
        Rk = X.rank(); A = np.c_[np.ones(len(Rk)), Rk[['atr', 'sw05']]]
        ry = Rk.ret.values - A @ np.linalg.lstsq(A, Rk.ret.values, rcond=None)[0]
        for v in inc:
            rv = Rk[v].values - A @ np.linalg.lstsq(A, Rk[v].values, rcond=None)[0]; inc[v].append(np.corrcoef(ry, rv)[0, 1])
    Z = feats(sess[i:j + 1]).join(Y.set_index('t')[['ret', 'cyc']], how='inner').dropna()   # the window itself
    for v in ['atr', 'sw05', 'ovwd', 'eff', 'chop', 'move']: ds.append(dict(pe=pe, v=v, rho=spearmanr(Z.ret, Z[v])[0]))
    if pe == '2026-11-27': Zl = Z
F = pd.DataFrame(fc); S = pd.DataFrame(ds)
print('forecast windows:', F.pe.nunique(), F.pe.min(), '-', F.pe.max())
print('prior 10 sessions -> next 5-session return (median rho, share same sign):')
print(F.groupby('v').rho.agg(['median', lambda s: round(max((s > 0).mean(), (s < 0).mean()), 2)]).round(3))
print('beyond ATR + 0.5% swings (mean partial corr, days positive):', {v: (round(np.mean(s), 3), f'{sum(np.array(s) > 0)}/{len(s)}') for v, s in inc.items()})
print('\nsame window (description), median rho with the 5-session return over', S.pe.nunique(), 'windows:')
print(S.groupby('v').rho.median().round(3))
# return by trend efficiency and direction within the window, same size third (latest 3 windows pooled)
pool = []
for (ps, pe), Y in R5.groupby(['ps', 'pe']):
    i = sess.index(ps); j = sess.index(pe)
    Z = feats(sess[i:j + 1]).join(Y.set_index('t')[['ret']], how='inner').dropna()
    Z['seff'] = np.sign(Z.move) * Z.eff
    Z['size'] = pd.qcut(Z.atr.rank(method='first'), 3, labels=['small', 'mid', 'big'])
    Z['trend'] = pd.qcut(Z.seff.rank(method='first'), 3, labels=['trended down', 'went sideways', 'trended up'])
    Z['chop3'] = pd.qcut(Z.chop.rank(method='first'), 3, labels=['low chop', 'mid chop', 'high chop'])
    pool.append(Z)
P = pd.concat(pool)
print('\n5-session return at 0.5%, median, pooled over', R5.pe.nunique(), 'windows (same window):')
print(P.pivot_table(index='size', columns='trend', values='ret', aggfunc='median', observed=True).round(1))
print(P.pivot_table(index='size', columns='chop3', values='ret', aggfunc='median', observed=True).round(1))
print('rho(signed efficiency, return) median:', round(np.median([spearmanr(z.ret, np.sign(z.move) * z.eff)[0] for z in pool]), 3))

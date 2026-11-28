"""Cross-section: the cycles bot's day reports (cycles at 0.5%, return at 0.5%) against the stored whole-day measures (v736/v740)
for every list name and the 15 bot days 6-27 Nov 2026. Spearman across names each day, median over days."""
import json, re, numpy as np, pandas as pd
from scipy.stats import spearmanr
num = lambda s: float(re.sub(r'[^0-9.\-−]', '', s.split('(')[0]).replace('−', '-')) if s and s.strip() not in ('–', '-', '') else np.nan
rows = []
for x in json.load(open('reports.json')):
    if x['kind'] != 'day': continue
    hdr = None
    for line in x['md'].split('\n'):
        c = [v.strip() for v in line.strip().strip('|').split('|')]
        if c[0] == '#': hdr = c; continue
        if hdr and len(c) == len(hdr) and c[0].isdigit():
            g = dict(zip(hdr, c)); k = lambda p: next(v for h, v in g.items() if h.endswith(p))
            rows.append(dict(day=x['period_end'], t=g['Stock'], cyc=num(k('cycles at 0.5%')), ret=num(k('return at 0.5% (cycles) (rank)')),
                             retbest=num(k('return at best (cycles)')), bestpt=num(k('best profit taker')), rng=num(k("day's range")), tr=num(k('true range'))))
B = pd.DataFrame(rows).drop_duplicates(['day', 't'])
W = pd.DataFrame(json.load(open('wholeday.json'))).sort_values(['ticker', 'session_date'])
W['pc'] = W.groupby('ticker').c.shift(1)
W['wdtr'] = (np.maximum(W.wd_h, W.pc) - np.minimum(W.wd_l, W.pc)) / W.pc * 100
W['wdrg'] = (W.wd_h - W.wd_l) / W.pc * 100
W['bf'] = W.path5 / (W.wd_h - W.wd_l)
W['pathpct'] = W.path5 / W.pc * 100
W['step'] = np.maximum(0.01, np.round(0.001 * W.pc, 2)); W['ptpct'] = 5 * W.step / W.pc * 100
D = B.merge(W.rename(columns={'ticker': 't', 'session_date': 'day'}), on=['day', 't'], how='inner')
D = D[(D.wd_h > D.wd_l) & D.pc.notna()]
print('name-days', len(D), 'names', D.t.nunique(), 'days', D.day.nunique(), '| report rows', len(B))
print(f'PT used: median {D.ptpct.median():.3f}% p05 {D.ptpct.quantile(.05):.3f}% p95 {D.ptpct.quantile(.95):.3f}%  share outside 0.45-0.55%: {100*((D.ptpct<.45)|(D.ptpct>.55)).mean():.1f}%  names under $10: {D[D.pc<10].t.nunique()}')
V = ['pathpct', 'sw05', 'sw10', 'sw15', 'sw20', 'wdtr', 'wdrg', 'bf']
out = {}
for y in ['cyc', 'ret']:
    for v in V:
        rs = [spearmanr(g[y], g[v], nan_policy='omit')[0] for _, g in D.groupby('day')]
        out[(y, v)] = np.median(rs)
T = pd.DataFrame({y: [out[(y, v)] for v in V] for y in ['cyc', 'ret']}, index=V).round(3); print(T)
# normal PT names only (0.45-0.55%) to remove the cent-rounding distortion
N = D[(D.ptpct >= .45) & (D.ptpct <= .55)]
print('\nPT within 0.45-0.55% only:', len(N), 'name-days')
T2 = pd.DataFrame({y: [np.median([spearmanr(g[y], g[v], nan_policy='omit')[0] for _, g in N.groupby('day')]) for v in V] for y in ['cyc', 'ret']}, index=V).round(3); print(T2)
# does the back-and-forth ratio add anything once the size of the day is known?  rank regression per day
def incr(df, y, base, add):
    r2b, r2a = [], []
    for _, g in df.groupby('day'):
        g = g[[y] + base + add].dropna().rank()
        if len(g) < 30: continue
        X = np.c_[np.ones(len(g)), g[base]]; Xa = np.c_[X, g[add]]
        yy = g[y].values
        for XX, L in ((X, r2b), (Xa, r2a)):
            b = np.linalg.lstsq(XX, yy, rcond=None)[0]; L.append(1 - ((yy - XX @ b) ** 2).sum() / ((yy - yy.mean()) ** 2).sum())
    return np.median(r2b), np.median(r2a)
for y in ['cyc', 'ret']:
    for base, add in ((['wdrg'], ['bf']), (['wdtr'], ['bf']), (['pathpct'], ['bf']), (['wdrg'], ['sw05']), (['wdrg', 'bf'], ['sw05'])):
        a, b = incr(N, y, base, add); print(f'{y}: rank R2 {"+".join(base)} {a:.3f} -> +{"+".join(add)} {b:.3f}')
N.to_csv('xsec_rows.csv', index=False)
# bot over the day vs. the stored day: overnight included in the bot, not in the stored measures
print('\nreport day range vs stored whole-day range (median ratio):', round((D.rng / D.wdrg).median(), 3))

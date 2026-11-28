import json, math, numpy as np, pandas as pd
exec(open('common.py').read())
h = json.load(open('hist.json')); td = json.load(open('today.json'))
bars = get(f'{B}/v2/stocks/bars', symbols='NVDA', timeframe='1Day', start='2025-06-01', end='2026-11-28', adjustment='raw', feed='sip', limit=10000)['bars']['NVDA']
D = pd.DataFrame([dict(d=b['t'][:10], o=b['o'], h=b['h'], l=b['l'], c=b['c']) for b in bars]).set_index('d')
D['r'] = np.log(D.c / D.c.shift(1)); D['pc'] = D.c.shift(1)
D['tr'] = np.maximum(D.h, D.pc) - np.minimum(D.l, D.pc)
for n in (10, 20, 60): D[f'hv{n}'] = D.r.rolling(n).std(ddof=1) * math.sqrt(252)
D['atr20'] = D.tr.rolling(20).mean() / D.c
D['iv30'] = pd.Series(h['iv30'])
D['rv_fwd'] = D.r[::-1].rolling(20).std(ddof=1)[::-1].shift(-1) * math.sqrt(252)   # next 20 sessions t+1..t+20
t = '2026-11-27'; L = D.loc[t]
print('closes 13-27 Nov:', D.loc['2026-11-13':, 'c'].round(2).to_dict())
print(f"IV30 {L.iv30:.4f} | HV10 {L.hv10:.4f} HV20 {L.hv20:.4f} HV60 {L.hv60:.4f} | IV/HV20 {L.iv30 / L.hv20:.2f} | ATR20 {L.atr20:.4f}")
print(f"implied daily move {L.iv30 / math.sqrt(252):.4f} (${L.c * L.iv30 / math.sqrt(252):.2f}) | HV20 daily {L.hv20 / math.sqrt(252):.4f}")
Y = D.dropna(subset=['iv30']).loc[:t].iloc[-252:]
rank = (L.iv30 - Y.iv30.min()) / (Y.iv30.max() - Y.iv30.min()); pct = (Y.iv30 < L.iv30).mean()
print(f"IV30 52w: min {Y.iv30.min():.4f} ({Y.iv30.idxmin()}) max {Y.iv30.max():.4f} ({Y.iv30.idxmax()}) median {Y.iv30.median():.4f} | rank {rank:.2f} pct {pct:.2f} | window {Y.index[0]}..{Y.index[-1]}")
# ATR20 vs HV20 daily: empirical factor
f = (D.atr20 / (D.hv20 / math.sqrt(252))).loc[Y.index]; print(f"ATR20 / daily HV20 over the year: median {f.median():.2f}, p10 {f.quantile(.1):.2f}, p90 {f.quantile(.9):.2f}")
print(f"IV30-implied daily range x that median: {L.iv30 / math.sqrt(252) * f.median():.4f} vs ATR20 {L.atr20:.4f}")
# forecast check
d20 = D.index[D.index.get_loc(t) - 20]; print(f"forecast check: IV30 on {d20} {D.loc[d20, 'iv30']:.4f} vs realised next 20 sessions {D.loc[d20, 'rv_fwd']:.4f} (= HV20 on {t} {L.hv20:.4f})")
F = D.dropna(subset=['iv30', 'rv_fwd', 'hv20'])
F = F[F.index >= Y.index[0]]
print(f"forecast checks over the year: {len(F)} days ({F.index[0]}..{F.index[-1]}); IV above the realised: {(F.iv30 > F.rv_fwd).mean():.2f}; median IV/realised {(F.iv30 / F.rv_fwd).median():.2f}")
print(f"  mean abs error as a forecast of the next 20 sessions: IV30 {np.mean(abs(F.iv30 - F.rv_fwd)):.4f}  HV20 {np.mean(abs(F.hv20 - F.rv_fwd)):.4f}  HV60 {np.mean(abs(F.hv60 - F.rv_fwd)):.4f}")
print(f"  correlation with the realised: IV30 {np.corrcoef(F.iv30, F.rv_fwd)[0, 1]:.2f}  HV20 {np.corrcoef(F.hv20, F.rv_fwd)[0, 1]:.2f}")
Fx = F[F.index < '2026-10-15']; print(f"  same without the last 6 weeks (to {Fx.index[-1]}): IV err {np.mean(abs(Fx.iv30 - Fx.rv_fwd)):.4f} HV20 err {np.mean(abs(Fx.hv20 - Fx.rv_fwd)):.4f}, IV above {(Fx.iv30 > Fx.rv_fwd).mean():.2f}")
# month ends
M = D.loc[Y.index].groupby(pd.to_datetime(D.loc[Y.index].index).to_period('M')).tail(1)[['c', 'iv30', 'hv20', 'atr20']]
print(M.round(4).to_string())
W = D.loc[Y.index]; W = W[pd.to_datetime(W.index).weekday == 4]
json.dump(dict(dates=[pd.Timestamp(x).strftime('%d %b %y') for x in W.index], iv=[round(x * 100, 1) for x in W.iv30], hv=[round(x * 100, 1) for x in W.hv20]), open('chart.json', 'w'))
print(len(W), 'weekly points')

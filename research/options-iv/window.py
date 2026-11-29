"""NVDA: the last 30 days (IV30 vs what happened, day by day) and the next 30 days (what the option chain prices, by expiry and by
stretch), from the Fri 27 Nov close."""
import io, contextlib, math, json, numpy as np, pandas as pd
with contextlib.redirect_stdout(io.StringIO()): exec(open('today.py').read())
h = json.load(open('hist.json'))
bars_ = get(f'{B}/v2/stocks/bars', symbols='NVDA', timeframe='1Day', start='2025-06-01', end='2026-11-28', adjustment='raw', feed='sip', limit=10000)['bars']['NVDA']
Dd = pd.DataFrame([dict(d=b['t'][:10], c=b['c']) for b in bars_]).set_index('d')
Dd['r'] = np.log(Dd.c / Dd.c.shift(1)); Dd['iv30'] = pd.Series(h['iv30'])
for n in (10, 20): Dd[f'hv{n}'] = Dd.r.rolling(n).std(ddof=1) * math.sqrt(252)
L = Dd.loc['2026-10-28':'2026-11-27'].copy()
L['imp'] = Dd.iv30.shift(1).loc[L.index] / math.sqrt(252)          # the move priced the evening before (1 s.d.)
L['act'] = (np.exp(L.r) - 1)
L['x'] = L.act.abs() / L.imp
print('LAST 30 DAYS', len(L), 'sessions')
print(pd.DataFrame(dict(close=L.c.round(2), move=(L.act * 100).round(1), priced=(L.imp * 100).round(1), times=L.x.round(1),
                        iv30=(L.iv30 * 100).round(1), hv10=(L.hv10 * 100).round(1), hv20=(L.hv20 * 100).round(1))).to_string())
print(f"inside the priced move: {(L.x <= 1).sum()} of {len(L)} (a normal day: 68%) | mean actual |move| {L.act.abs().mean()*100:.2f}% vs mean priced {L.imp.mean()*100:.2f}%"
      f" | without 20 and 23 Nov: {L.drop(['2026-11-20', '2026-11-23']).act.abs().mean()*100:.2f}% vs {L.drop(['2026-11-20', '2026-11-23']).imp.mean()*100:.2f}%")
rv = L.r.std(ddof=1) * math.sqrt(252); rv2 = L.drop(['2026-11-20', '2026-11-23']).r.std(ddof=1) * math.sqrt(252)
print(f"realised over the window {rv*100:.1f}% (without the two days {rv2*100:.1f}%) vs IV30 at the start (27 Oct close) {Dd.loc['2026-10-27','iv30']*100:.1f}%")
# NEXT 30 DAYS
cal = get(f'{T}/v2/calendar', start='2026-11-28', end='2027-01-15'); sess = [c['date'] for c in cal]
Q = P[P.dte <= 35].copy()
Q['ivu'] = Q.iv_mid.fillna(Q.iv_alpaca)
Q['n'] = [sum(1 for s in sess if s <= e) for e in Q.e]
Q['move_pct'] = Q.ivu * np.sqrt(Q.dte / 365); Q['move_usd'] = S0 * Q.move_pct
L20 = Dd.loc['2026-11-27']
Q['hv20_pct'] = L20.hv20 * np.sqrt(Q.n / 252); Q['hv60_pct'] = Dd.r.iloc[-60:].std(ddof=1) * math.sqrt(252) * np.sqrt(Q.n / 252)
print('\nNEXT 30 DAYS: priced move to each expiry close (1 s.d.)')
print(pd.DataFrame(dict(expiry=Q.e, days=Q.dte, sessions=Q.n, iv=(Q.ivu * 100).round(1), src=np.where(Q.iv_mid.isna(), 'alpaca', 'mid'),
                        move=(Q.move_pct * 100).round(1), usd=Q.move_usd.round(2), lo=(S0 - Q.move_usd).round(2), hi=(S0 + Q.move_usd).round(2),
                        hv20=(Q.hv20_pct * 100).round(1), hv60=(Q.hv60_pct * 100).round(1))).to_string(index=False))
# forward stretches between Friday expiries
F = Q[pd.to_datetime(Q.e).dt.weekday == 4].sort_values('dte'); prev = (0, 0.0, 0)
print('\nstretches:')
for r in F.itertuples():
    var = (r.ivu ** 2 * r.dte - prev[1] * prev[0]) / 365; nses = r.n - prev[2]
    fw = math.sqrt(var / ((r.dte - prev[0]) / 365)); per = math.sqrt(var / nses)
    print(f"  to {r.e} ({nses} sessions): forward IV {fw*100:.1f}%, priced daily move {per*100:.2f}% (${S0*per:.2f})")
    prev = (r.dte, r.ivu ** 2, r.n)

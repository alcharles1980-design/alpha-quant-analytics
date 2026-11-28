"""NVDA option chain as of the Fri 27 Nov 2026 close (early close), from Alpaca's OPRA snapshot: per expiry ATM IV (Alpaca's own and
ours from the quote mid), the 25-delta skew, volume, open interest and the ATM spread. Writes today.json."""
import math, numpy as np
exec(open('hist2.py').read().split("out, used = {}, {}")[0].replace("print('bar requests'", "pass #").replace("print('Friday expiries'", "pass #"))
S0 = 150.49; D0 = '2026-11-27'
snap = {}; tok = None; nreq = 0
while True:
    p = dict(feed='opra', limit=1000, expiration_date_lte='2027-03-31')
    if tok: p['page_token'] = tok
    j = get(f'{B}/v1beta1/options/snapshots/NVDA', **p); nreq += 1; snap.update(j.get('snapshots') or {}); tok = j.get('next_page_token')
    if not tok: break
def parse(sym):
    e = dt.date(2000 + int(sym[4:6]), int(sym[6:8]), int(sym[8:10])); return e, ('call' if sym[10] == 'C' else 'put'), int(sym[11:]) / 1000
rows = []
for sym, v in snap.items():
    e, ty, k = parse(sym); q = v.get('latestQuote') or {}; db = v.get('dailyBar') or {}
    rows.append(dict(sym=sym, e=e.isoformat(), dte=(e - dt.date(2026, 11, 27)).days, ty=ty, k=k, iv=v.get('impliedVolatility'), delta=(v.get('greeks') or {}).get('delta'),
                     bp=q.get('bp'), ap=q.get('ap'), qt=q.get('t'), vol=db.get('v', 0) if (db.get('t') or '')[:10] == D0 else 0))
import pandas as pd
X = pd.DataFrame(rows)
print('snapshot requests', nreq, '| contracts', len(X), '| expiries', X.e.nunique(), '| quote times (ET) of ATM Dec 18:',
      X[(X.e == '2026-12-18') & (X.k == 150)].qt.tolist())
def mid_iv(r):
    if not r.bp or not r.ap or r.ap < r.bp or r.bp <= 0: return None
    return iv((r.bp + r.ap) / 2, S0, r.k, r.dte / 365.0, r.ty)
X['ivmid'] = X.apply(mid_iv, axis=1)
per = []
for e, g in X[X.dte >= 2].groupby('e'):
    dte = int(g.dte.iloc[0]); ks = sorted(set(g[g.ty == 'call'].k) & set(g[g.ty == 'put'].k))
    bl = [k for k in ks if k <= S0][-1:]; ab = [k for k in ks if k > S0][:1]
    if not bl or not ab: continue
    w = (S0 - bl[0]) / (ab[0] - bl[0])
    def at(col):
        vals = []
        for k in (bl[0], ab[0]):
            x = g[(g.k == k)][col].dropna()
            if len(x) < 2: return None
            vals.append(x.mean())
        return vals[0] * (1 - w) + vals[1] * w
    # 25-delta: interpolate IV in delta on each side
    c = g[(g.ty == 'call') & g.delta.notna() & g.iv.notna()].sort_values('delta'); pu = g[(g.ty == 'put') & g.delta.notna() & g.iv.notna()].sort_values('delta')
    c25 = float(np.interp(0.25, c.delta, c.iv)) if len(c) > 3 and c.delta.min() < 0.25 < c.delta.max() else None
    p25 = float(np.interp(-0.25, pu.delta, pu.iv)) if len(pu) > 3 and pu.delta.min() < -0.25 < pu.delta.max() else None
    atmc = g[(g.k == (bl[0] if S0 - bl[0] < ab[0] - S0 else ab[0]))]
    sp = [(r.ap - r.bp) / ((r.ap + r.bp) / 2) for r in atmc.itertuples() if r.bp and r.ap and r.ap >= r.bp > 0]
    a_bar = atm(D0, e, dte) if e in byexp else None
    per.append(dict(e=e, dte=dte, iv_alpaca=at('iv'), iv_mid=at('ivmid'), iv_bars=a_bar, c25=c25, p25=p25, spread=float(np.mean(sp)) if sp else None,
                    vol_c=int(g[g.ty == 'call'].vol.sum()), vol_p=int(g[g.ty == 'put'].vol.sum())))
P = pd.DataFrame(per).sort_values('dte')
pd.set_option('display.width', 200)
print(P[P.dte <= 120].round(4).to_string(index=False))
def interp(col, t):
    q = P.dropna(subset=[col]); lo_ = q[q.dte <= t]; hi_ = q[q.dte > t]
    if lo_.empty or hi_.empty: return None
    t1, s1 = lo_.iloc[-1].dte, lo_.iloc[-1][col]; t2, s2 = hi_.iloc[0].dte, hi_.iloc[0][col]
    return math.sqrt((s1 * s1 * t1 + (s2 * s2 * t2 - s1 * s1 * t1) * (t - t1) / (t2 - t1)) / t)
res = {f'{c}_{t}': interp(c, t) for c in ('iv_alpaca', 'iv_mid', 'iv_bars') for t in (7, 30, 90)}
res.update({f'{c}_30': interp(c, 30) for c in ('c25', 'p25')})
res['vol_c'] = int(X[X.ty == 'call'].vol.sum()); res['vol_p'] = int(X[X.ty == 'put'].vol.sum())
oi = [(c['type'], int(c['open_interest'] or 0), c.get('open_interest_date')) for c in con if c['status'] == 'active']
res['oi_c'] = sum(x[1] for x in oi if x[0] == 'call'); res['oi_p'] = sum(x[1] for x in oi if x[0] == 'put'); res['oi_date'] = max((x[2] or '') for x in oi)
res['spread30'] = interp('spread', 30) if P.spread.notna().sum() > 2 else None
print({k: (round(v, 4) if isinstance(v, float) else v) for k, v in res.items()})
json.dump(res, open('today.json', 'w'))

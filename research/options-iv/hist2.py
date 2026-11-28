"""NVDA IV30 for every session since 25 Sep 2025, from Alpaca's daily option bars (OPRA closes), computed here with
Black-Scholes (r 4%, no dividend). Per Friday expiry 5-75 days out: ATM IV = mean of call and put IV at the nearest traded strikes
below and above the close, interpolated to the close. IV30 = total-variance interpolation between the nearest expiries with an
ATM IV on either side of 30 days. Writes hist.json."""
import math, numpy as np
from scipy.optimize import brentq
from scipy.stats import norm
exec(open('common.py').read())
R = 0.04
raw = get(f'{B}/v2/stocks/bars', symbols='NVDA', timeframe='1Day', start='2025-06-01', end='2026-11-28', adjustment='raw', feed='sip', limit=10000)['bars']['NVDA']
S = {b['t'][:10]: b['c'] for b in raw}; days = sorted(S)
use = [d for d in days if d >= '2025-09-25']
lo, hi = min(S[d] for d in use) * 0.85, max(S[d] for d in use) * 1.15
con = []
for st in ('inactive', 'active'):
    tok = None
    while True:
        p = dict(underlying_symbols='NVDA', status=st, expiration_date_gte='2025-09-26', expiration_date_lte='2027-02-28', strike_price_gte=f'{lo:.0f}', strike_price_lte=f'{hi:.0f}', limit=10000)
        if tok: p['page_token'] = tok
        j = get(f'{T}/v2/options/contracts', **p); con += j.get('option_contracts') or []; tok = j.get('next_page_token')
        if not tok: break
byexp = {}
for c in con:
    e = c['expiration_date']
    if dt.date.fromisoformat(e).weekday() == 4: byexp.setdefault(e, {}).setdefault(float(c['strike_price']), {})[c['type']] = c['symbol']
exps = sorted(byexp)
def cands(d):
    t0 = dt.date.fromisoformat(d); return [(e, (dt.date.fromisoformat(e) - t0).days) for e in exps if 5 <= (dt.date.fromisoformat(e) - t0).days <= 75]
def strikes(e): return sorted(k for k, v in byexp[e].items() if 'call' in v and 'put' in v)
need = set()
for d in use:
    for e, _ in cands(d):
        ks = strikes(e)
        for k in [k for k in ks if k <= S[d]][-4:] + [k for k in ks if k > S[d]][:4]:
            need.add(byexp[e][k]['call']); need.add(byexp[e][k]['put'])
syms = sorted(need); print('Friday expiries', len(exps), '| contracts to price', len(syms))
bars = {}; nreq = 0
for i in range(0, len(syms), 100):
    ch = syms[i:i + 100]; tok = None
    while True:
        p = dict(symbols=','.join(ch), timeframe='1Day', start='2025-09-20', end='2026-11-28', limit=10000)
        if tok: p['page_token'] = tok
        j = get(f'{B}/v1beta1/options/bars', **p); nreq += 1
        for s, bb in (j.get('bars') or {}).items():
            for b in bb: bars[(s, b['t'][:10])] = b
        tok = j.get('next_page_token')
        if not tok: break
print('bar requests', nreq, '| bars', len(bars))
def bs(S0, K, Tt, sig, ty):
    d1 = (math.log(S0 / K) + (R + sig * sig / 2) * Tt) / (sig * math.sqrt(Tt)); d2 = d1 - sig * math.sqrt(Tt)
    return S0 * norm.cdf(d1) - K * math.exp(-R * Tt) * norm.cdf(d2) if ty == 'call' else K * math.exp(-R * Tt) * norm.cdf(-d2) - S0 * norm.cdf(-d1)
def iv(px, S0, K, Tt, ty):
    intr = max(0.0, S0 - K * math.exp(-R * Tt)) if ty == 'call' else max(0.0, K * math.exp(-R * Tt) - S0)
    if px <= intr + 1e-6: return None
    try: return brentq(lambda s: bs(S0, K, Tt, s, ty) - px, 0.01, 5.0)
    except ValueError: return None
def atm(d, e, dte):
    Tt = dte / 365.0
    def kiv(k):
        xs = []
        for ty in ('call', 'put'):
            b = bars.get((byexp[e][k][ty], d))
            if not (b and b['v'] > 0): return None
            x = iv(b['c'], S[d], k, Tt, ty)
            if not x: return None
            xs.append(x)
        return float(np.mean(xs))
    ks = strikes(e)
    bl = next(((k, v) for k in reversed([k for k in ks if k <= S[d]][-4:]) if (v := kiv(k))), None)
    ab = next(((k, v) for k in [k for k in ks if k > S[d]][:4] if (v := kiv(k))), None)
    if not bl or not ab: return None
    w = (S[d] - bl[0]) / (ab[0] - bl[0]); return bl[1] * (1 - w) + ab[1] * w
out, used = {}, {}
for d in use:
    pts = [(dte, a) for e, dte in cands(d) if (a := atm(d, e, dte))]
    lo_ = [p for p in pts if p[0] <= 30]; hi_ = [p for p in pts if p[0] > 30]
    if not lo_ or not hi_: continue
    (t1, s1), (t2, s2) = lo_[-1], hi_[0]
    v30 = s1 * s1 * t1 + (s2 * s2 * t2 - s1 * s1 * t1) * (30 - t1) / (t2 - t1); out[d] = math.sqrt(v30 / 30); used[d] = (t1, t2)
json.dump(dict(iv30=out, close=S, used=used), open('hist.json', 'w'))
miss = [d for d in use if d not in out]
print('IV30 for', len(out), 'of', len(use), '| missing', miss, '| last', max(out), round(out[max(out)] * 100, 1), used[max(out)])

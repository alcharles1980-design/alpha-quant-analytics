"""Gamma engine, Phases 2-3 (EXP-0238; docs/gamma/ASSESSMENT.md). Research only: Alpaca market data GET with AQA's Algo
Trader Plus key (read from the lab's config, never printed); no orders.

Per name: open interest (contracts endpoint) + quotes (chain snapshot, feed opra) -> own implied volatility (Black-76 on
the put-call-parity forward, out-of-the-money mid, sticky strike) -> gamma and GEX ($ per 1% move) per contract -> GEX by
strike and expiry class under labelled positioning scenarios -> levels (G1-G3, walls, 0DTE level, zero gamma, controls).
Definitions are frozen in registry/experiments/EXP-0238.yaml."""
import json
import sys
import time
from datetime import date, datetime, timedelta
from pathlib import Path

import numpy as np
import pandas as pd
import requests
from scipy.stats import norm

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from momentum.data import headers  # noqa: E402

DATA = 'https://data.alpaca.markets'
TRADE = 'https://paper-api.alpaca.markets'
ET = 'America/New_York'
NAMES = ['AAPL', 'AMD', 'AMZN', 'AVGO', 'GOOGL', 'META', 'MSFT', 'MU', 'NVDA', 'QQQ', 'SNDK', 'SOXL', 'SPCX', 'SPY', 'TSLA']
RATE = 0.04          # flat rate for the discount factor (short-dated: D within 0.5% of 1)
OVN = 0.3            # an overnight counts as 0.3 of a session's variance
MAXDAYS = 60         # expiries up to 60 calendar days
SPACING = 0.15       # minimum distance between chosen levels, in W
BAND = 1.5           # level band, in W
CTRL_MAX = 0.40      # a control strike lies 0.15-0.40 W from its G level (amendment A1 of EXP-0238)
_H = None
_SES = requests.Session()


def H():
    global _H
    if _H is None:
        _H = headers()
    return _H


def get(base, path, params, tries=6):
    for k in range(tries):
        try:
            r = _SES.get(base + path, params=params, headers=H(), timeout=60)
            if r.status_code == 200:
                return r.json()
            if r.status_code in (400, 403, 404, 422):
                raise RuntimeError(f'{path}: status {r.status_code} {r.text[:120]}')
        except requests.RequestException:
            pass
        time.sleep(1.5 * (k + 1))
    raise RuntimeError(f'{path}: no answer after {tries} tries')


# ---------------------------------------------------------------- calendar
_CAL = None


def sessions():
    """trading sessions (dates) from the lab's calendar plus Alpaca's calendar for the next months (cached)."""
    global _CAL
    if _CAL is None:
        f = ROOT / 'data' / 'validated' / 'gamma' / 'calendar.json'
        if f.exists() and json.loads(f.read_text())['made'] == str(date.today()):
            c = json.loads(f.read_text())['days']
        else:
            j = get(TRADE, '/v2/calendar', dict(start='2026-01-01', end=str(date.today() + timedelta(days=200))))
            c = [dict(d=x['date'], close=x['close']) for x in j]
            f.parent.mkdir(parents=True, exist_ok=True); f.write_text(json.dumps(dict(made=str(date.today()), days=c)))
        _CAL = {pd.Timestamp(x['d']).date(): x['close'] for x in c}
    return _CAL


def close_minutes(d):
    c = sessions().get(d, '16:00')
    hh, mm = map(int, c.split(':'))
    return hh * 60 + mm - 570


def t_session(now, expiry):
    """time to the expiry's close in years of session time: minutes left today / session length + later sessions up to the
    expiry + OVN x overnights left. now: tz-aware ET timestamp; expiry: date."""
    cal = sessions(); d = now.date()
    m = now.hour * 60 + now.minute + now.second / 60 - 570
    if d in cal:
        L = close_minutes(d)
        rem = 1.0 if m <= 0 else max(0.0, (L - m) / L)
    else:
        rem = 0.0
    if expiry < d or (expiry == d and rem == 0):
        return 0.0
    n_after = sum(1 for s in cal if d < s <= expiry)
    return (rem + n_after * (1 + OVN)) / 252


# ---------------------------------------------------------------- data
def parse_occ(sym):
    tail = sym[-15:]
    return pd.Timestamp('20' + tail[:6]).date(), ('call' if tail[6] == 'C' else 'put'), int(tail[7:]) / 1000


def contracts(sym, d0, d1, lo, hi):
    out, tok = [], None
    while True:
        p = dict(underlying_symbols=sym, expiration_date_gte=str(d0), expiration_date_lte=str(d1), strike_price_gte=f'{lo:.2f}',
                 strike_price_lte=f'{hi:.2f}', limit=10000)
        if tok:
            p['page_token'] = tok
        j = get(TRADE, '/v2/options/contracts', p)
        out += j.get('option_contracts') or []
        tok = j.get('next_page_token')
        if not tok:
            break
    C = pd.DataFrame([dict(symbol=c['symbol'], expiry=pd.Timestamp(c['expiration_date']).date(), type=c['type'], strike=float(c['strike_price']),
                           oi=float(c.get('open_interest') or 0), oi_date=c.get('open_interest_date'), mult=float(c.get('size') or 100))
                      for c in out if c.get('root_symbol', sym) == sym or True])
    return C


def chain(sym, d1, lo, hi):
    out, tok = {}, None
    while True:
        p = dict(feed='opra', expiration_date_lte=str(d1), strike_price_gte=f'{lo:.2f}', strike_price_lte=f'{hi:.2f}', limit=1000)
        if tok:
            p['page_token'] = tok
        j = get(DATA, f'/v1beta1/options/snapshots/{sym}', p)
        out.update(j.get('snapshots') or {})
        tok = j.get('next_page_token')
        if not tok:
            break
    rows = []
    for s, v in out.items():
        q = v.get('latestQuote') or {}; t = v.get('latestTrade') or {}; g = v.get('greeks') or {}; db = v.get('dailyBar') or {}
        rows.append(dict(symbol=s, bid=q.get('bp'), ask=q.get('ap'), bs=q.get('bs'), as_=q.get('as'), qt=q.get('t'), lp=t.get('p'), lt=t.get('t'),
                         vol=db.get('v'), vday=db.get('t'), a_iv=v.get('impliedVolatility'), a_gamma=g.get('gamma'), a_delta=g.get('delta')))
    return pd.DataFrame(rows)


def stocks(syms):
    j = get(DATA, '/v2/stocks/snapshots', dict(symbols=','.join(syms), feed='sip'))
    out = {}
    for s, v in j.items():
        lt = v.get('latestTrade') or {}; pb = v.get('prevDailyBar') or {}; db = v.get('dailyBar') or {}
        out[s] = dict(price=lt.get('p'), t=lt.get('t'), prev_close=pb.get('c'), day_close=db.get('c'), day_t=db.get('t'))
    return out


def adv20(sym, d):
    j = get(DATA, '/v2/stocks/bars', dict(symbols=sym, timeframe='1Day', start=str(d - timedelta(days=45)), end=f'{d}T00:00:00Z', feed='sip',
                                         adjustment='split', limit=1000))
    b = (j.get('bars') or {}).get(sym, [])
    b = [x for x in b if pd.Timestamp(x['t']).tz_convert(ET).date() < d][-20:]
    return float(np.mean([x['v'] * x['vw'] for x in b])) if b else float('nan')


# ---------------------------------------------------------------- pricing
def black76(F, K, T, s, D, call):
    sq = s * np.sqrt(T); d1 = (np.log(F / K) + 0.5 * sq ** 2) / sq; d2 = d1 - sq
    c = D * (F * norm.cdf(d1) - K * norm.cdf(d2))
    return np.where(call, c, c - D * (F - K))


def implied_vol(price, F, K, T, D, call, lo=0.01, hi=6.0, it=60):
    price, F, K, T, D, call = map(np.asarray, (price, F, K, T, D, call))
    a = np.full(price.shape, lo); b = np.full(price.shape, hi)
    pa = black76(F, K, T, a, D, call); pb = black76(F, K, T, b, D, call)
    ok = (price > pa) & (price < pb)
    for _ in range(it):
        m = 0.5 * (a + b); pm = black76(F, K, T, m, D, call)
        up = pm < price; a = np.where(up, m, a); b = np.where(up, b, m)
    return np.where(ok, 0.5 * (a + b), np.nan)


def gamma(S, F, K, T, s, D, carry):
    sq = s * np.sqrt(T); d1 = (np.log(F / K) + 0.5 * sq ** 2) / sq
    return carry * D * norm.pdf(d1) / (S * sq)


def third_friday(y, m):
    d = date(y, m, 15)
    return d + timedelta(days=(4 - d.weekday()) % 7)


def monthly_expiry(d):
    f = third_friday(d.year, d.month)
    if f < d:
        y, m = (d.year + (d.month == 12), d.month % 12 + 1)
        f = third_friday(y, m)
    return f


def price_chain(C, S_ref, t_quote, S_now, t_now, fresh_after=None):
    """C: contracts merged with quotes. Implied volatility from quotes taken at t_quote with the underlying around S_ref
    (forward from parity); gamma at S_now, time t_now. fresh_after: quotes older than this time are not used for IV."""
    C = C.copy()
    C['mid'] = (C.bid + C.ask) / 2
    qt = pd.to_datetime(C.qt, utc=True, errors='coerce')
    good = (C.bid > 0) & (C.ask >= C.bid) & ((C.ask - C.bid) <= C.mid)
    if fresh_after is not None:
        good &= qt >= fresh_after
    C['good'] = good
    C['T_q'] = [t_session(t_quote, e) for e in C.expiry]
    C['T_now'] = [t_session(t_now, e) for e in C.expiry]
    C['T_cal'] = [max((e - t_now.date()).days, 0) / 365 + 1e-6 for e in C.expiry]
    C['D'] = np.exp(-RATE * C.T_cal)
    C = C[(C.T_q > 0) & (C.T_now > 0)].copy()
    fw = {}
    for e, g in C.groupby('expiry'):
        p = g.pivot_table(index='strike', columns='type', values='mid', aggfunc='first')
        gd = g[g.good].pivot_table(index='strike', columns='type', values='mid', aggfunc='first')
        if {'call', 'put'} <= set(gd.columns):
            gd = gd.dropna()
        else:
            gd = gd.iloc[0:0]
        if len(gd):
            k = gd.index.values; near = k[np.argsort(np.abs(k - S_ref))[:3]]
            D = g.D.iloc[0]
            fw[e] = float(np.median([K + (gd.loc[K, 'call'] - gd.loc[K, 'put']) / D for K in near]))
    if not fw:
        raise RuntimeError('no expiry with a parity forward')
    e0 = min(fw); F0 = fw[e0]
    carry = {e: float(np.clip(fw.get(e, F0) / F0, 0.97, 1.03)) for e in C.expiry.unique()}
    C['carry'] = C.expiry.map(carry)
    C['F_q'] = F0 * C.carry
    otm = np.where(C.type == 'call', C.strike >= C.F_q, C.strike < C.F_q)
    use = C.good & otm
    C['iv_obs'] = np.nan
    if use.any():
        C.loc[use, 'iv_obs'] = implied_vol(C.mid[use].values, C.F_q[use].values, C.strike[use].values, C.T_q[use].values, C.D[use].values,
                                           (C.type[use] == 'call').values)
    C['iv'] = np.nan; C['iv_src'] = ''
    atm = {}
    for e, g in C.groupby('expiry'):
        v = g.dropna(subset=['iv_obs']).drop_duplicates('strike').sort_values('strike')
        if len(v) >= 1:
            x = np.log(v.strike.values / v.F_q.iloc[0]); y = v.iv_obs.values
            iv = np.interp(np.log(g.strike.values / g.F_q.values), x, y)
            C.loc[g.index, 'iv'] = iv
            C.loc[g.index, 'iv_src'] = np.where(g.strike.isin(v.strike), 'own', 'interp')
            atm[e] = float(np.interp(0.0, x, y))
    miss = C.iv.isna()
    if miss.any() and atm:
        ex = np.array(sorted(atm));
        for e in C.loc[miss, 'expiry'].unique():
            near = ex[np.argmin([abs((x - e).days) for x in ex])]
            C.loc[miss & (C.expiry == e), 'iv'] = atm[near]; C.loc[miss & (C.expiry == e), 'iv_src'] = 'other expiry'
    C['F'] = S_now * C.carry
    C['gamma'] = gamma(S_now, C.F.values, C.strike.values, C.T_now.values, C.iv.values, C.D.values, C.carry.values)
    C['gex'] = C.gamma * C.oi * 100 * S_now ** 2 * 0.01
    return C, dict(forward_nearest=F0, nearest_expiry=str(e0), carry={str(k): v for k, v in carry.items()},
                   iv_own=int((C.iv_src == 'own').sum()), iv_interp=int((C.iv_src == 'interp').sum()), iv_other=int((C.iv_src == 'other expiry').sum()),
                   iv_missing=int(C.iv.isna().sum()))


def gex_at(C, X):
    """S1 net and unsigned GEX recomputed at hypothetical prices X (array), sticky strike, same time."""
    X = np.asarray(X, float)[:, None]
    F = X * C.carry.values[None]; s = C.iv.values[None]; T = C.T_now.values[None]
    sq = s * np.sqrt(T); d1 = (np.log(F / C.strike.values[None]) + 0.5 * sq ** 2) / sq
    g = C.carry.values[None] * C.D.values[None] * norm.pdf(d1) / (X * sq)
    G = g * C.oi.values[None] * 100 * X ** 2 * 0.01
    sign = np.where(C.type.values == 'call', 1.0, -1.0)[None]
    return np.nansum(G * sign, 1), np.nansum(G, 1)


def classes(C, today):
    nxt = min([e for e in C.expiry.unique() if e > today], default=None); mo = monthly_expiry(today)
    return {'0dte': C.expiry == today, 'next': C.expiry == nxt, 'week': C.expiry <= today + timedelta(days=7),
            'monthly': C.expiry == mo, 'all': C.expiry == C.expiry}


def levels(C, S, W, today):
    """the map's levels from a priced chain at price S (EXP-0238 definitions)."""
    cls = classes(C, today)
    tab = {}
    for k, m in cls.items():
        g = C[m & C.gex.notna()]
        tab[f'call_{k}'] = g[g.type == 'call'].groupby('strike').gex.sum()
        tab[f'put_{k}'] = g[g.type == 'put'].groupby('strike').gex.sum()
    T = pd.DataFrame(tab).fillna(0.0).sort_index()
    T['conc'] = T.call_all + T.put_all
    T['net_s1'] = T.call_all - T.put_all
    T['d'] = (T.index.values / S - 1) / W
    band = T[T.d.abs() <= BAND]
    out = dict(band_strikes=int(len(band)))
    picks = []
    for K, r in band.sort_values('conc', ascending=False).iterrows():
        if all(abs(r.d - p['d']) >= SPACING for p in picks):
            picks.append(dict(strike=float(K), d=float(r.d), conc=float(r.conc), call=float(r.call_all), put=float(r.put_all),
                              share=float(r.conc / band.conc.sum()) if band.conc.sum() > 0 else None))
        if len(picks) == 3:
            break
    out['G'] = picks
    med = band.conc.median() if len(band) else np.nan; ctr = []
    for p in picks:
        cand = band[(np.sign(band.d) == np.sign(p['d'])) & ((band.d - p['d']).abs() <= CTRL_MAX) & (band.conc <= med)]
        cand = cand[[all(abs(dd - q['d']) >= SPACING for q in picks) for dd in cand.d]]
        if len(cand):
            dist = (cand.d - p['d']).abs()
            j = min(cand.index, key=lambda k: (round(dist[k], 9), cand.conc[k])); r = cand.loc[j]
            ctr.append(dict(strike=float(j), d=float(r.d), conc=float(r.conc), for_level=p['strike']))
        else:
            ctr.append(dict(strike=None, for_level=p['strike']))
    out['controls'] = ctr
    # call levels C1-C3 and put levels P1-P3 (Albert, 2 Dec 2026 22:57 ET; D-279): the same band and spacing as G1-G3, ranked on
    # call gamma alone and on put gamma alone (under the dealer assumption they push opposite ways). C1 = the call wall, P1 = the
    # put wall. Ties go to the lower strike, as for the walls.
    for side, col in (('C', 'call_all'), ('P', 'put_all')):
        tot_ = float(band[col].sum()) if len(band) else 0.0; pk = []
        for K, r in band.sort_values(col, ascending=False, kind='mergesort').iterrows():
            if r[col] <= 0:
                break
            if all(abs(r.d - p['d']) >= SPACING for p in pk):
                pk.append(dict(strike=float(K), d=float(r.d), gex=float(r[col]), share=float(r[col] / tot_) if tot_ > 0 else None))
            if len(pk) == 3:
                break
        out[side] = pk
    for side, col in (('call_wall', 'call_all'), ('put_wall', 'put_all')):
        out[side] = dict(strike=float(band[col].idxmax()), d=float(band.loc[band[col].idxmax(), 'd']), gex=float(band[col].max())) if len(band) and band[col].max() > 0 else None
    z = band.call_0dte + band.put_0dte if len(band) else pd.Series(dtype=float)
    out['odte'] = dict(strike=float(z.idxmax()), d=float(band.loc[z.idxmax(), 'd']), conc=float(z.max())) if len(z) and z.max() > 0 else None
    for k in ('next', 'week', 'monthly'):
        z = band[f'call_{k}'] + band[f'put_{k}'] if len(band) else pd.Series(dtype=float)
        out[f'top_{k}'] = float(z.idxmax()) if len(z) and z.max() > 0 else None
    u = np.round(np.arange(-3, 3.0001, 0.02), 2); X = S * (1 + u * W)
    net, tot = gex_at(C[C.iv.notna()], X)
    sgn = np.sign(net); ch = np.flatnonzero(sgn[:-1] * sgn[1:] < 0)
    if len(ch):
        i = ch[np.argmin(np.abs(u[ch] + 0.01))]
        xz = X[i] - net[i] * (X[i + 1] - X[i]) / (net[i + 1] - net[i])
        out['zero_gamma'] = dict(price=float(xz), d=float((xz / S - 1) / W))
    else:
        out['zero_gamma'] = None
    i0 = int(np.argmin(np.abs(u)))
    out['net_s1'] = float(net[i0]); out['total'] = float(tot[i0])
    out['call'] = float(T.call_all.sum()); out['put'] = float(T.put_all.sum())
    out['net_s1_0dte'] = float(T.call_0dte.sum() - T.put_0dte.sum())
    return out, T


def name_map(sym, now, W, S, adv, quotes_after=None, t_quote=None, keep=False):
    """fetch and price one name; returns (summary dict, by-strike table, priced chain)."""
    today = now.date(); d1 = today + timedelta(days=MAXDAYS)
    span = min(max(3.5 * W, 0.05), 0.30)
    lo, hi = S * (1 - span), S * (1 + span)
    O = contracts(sym, today, d1, lo, hi)
    Q = chain(sym, d1, lo, hi)
    C = O.merge(Q, on='symbol', how='left')
    t_quote = t_quote or now
    P, info = price_chain(C, S, t_quote, S, now, fresh_after=quotes_after)
    L, T = levels(P, S, W, today)
    near = P[(P.strike / S - 1).abs() <= 0.02].dropna(subset=['a_gamma', 'gamma'])
    near = near[near.a_gamma > 0]
    chk = dict(n=int(len(near)), median_ratio=float(np.median(near.gamma / near.a_gamma)) if len(near) else None)
    oid = sorted({x for x in O.oi_date.dropna()})
    out = dict(sym=sym, S=S, W=W, adv20=adv, oi_date=oid[-1] if oid else None, contracts=int(len(O)), with_oi=int((O.oi > 0).sum()),
               quotes=int(Q.bid.notna().sum()) if len(Q) else 0, expiries=len(O.expiry.unique()), pricing=info, alpaca_gamma_check=chk, **L)
    out['net_s1_adv'] = out['net_s1'] / adv if adv and np.isfinite(adv) else None
    out['total_adv'] = out['total'] / adv if adv and np.isfinite(adv) else None
    out['near'] = near_levels(P, S, W, today, adv)
    out['second'] = expiry_levels(P, S, W, today, 1, adv)                    # D-278: the second nearest expiry, shown on its own
    out['implied'] = [implied_move(P, S, now, j, quotes_after) for j in (0, 1)]   # D-278: IV and expected move, nearest and second expiry
    return out, T, (P if keep else None)


def near_levels(P, S, W, today, adv=None):
    """EXP-0238 amendment A2: the same levels from the nearest expiry alone (the first expiry on or after the session:
    0DTE when one expires that day)."""
    return expiry_levels(P, S, W, today, 0, adv)


def expiry_levels(P, S, W, today, k=0, adv=None):
    """the levels from one expiry alone: k = 0 the nearest on or after the session (EXP-0238 A2), k = 1 the second nearest
    (Albert, 2 Dec 2026 20:35 ET: 'the closest expiry and the second closest expiry independently shown'). Same rules."""
    ex = sorted(e for e in P.expiry.unique() if e >= today)
    if len(ex) <= k:
        return None
    Pn = P[P.expiry == ex[k]]
    if Pn.gex.notna().sum() == 0:
        return dict(expiry=str(ex[k]), error='no priced contracts')
    L, _ = levels(Pn, S, W, today)
    keep = ('band_strikes', 'G', 'C', 'P', 'controls', 'call_wall', 'put_wall', 'zero_gamma', 'net_s1', 'total', 'call', 'put')
    out = dict(expiry=str(ex[k]), odte=bool(ex[k] == today), **{k_: L[k_] for k_ in keep})
    out['net_s1_adv'] = out['net_s1'] / adv if adv and np.isfinite(adv) else None
    return out


def implied_move(P, S, now, k=0, fresh_after=None):
    """the options' implied volatility and expected move to one expiry (k = 0 nearest, 1 second nearest; Albert, 2 Dec 2026
    20:35 ET). Two moves, shown side by side with equal weight (his choice):
      - 1 SD from IV: S x ATM IV x sqrt(T). ATM IV = this expiry's out-of-the-money implied vols (Black-76 on the parity
        forward, as the gamma pricing) interpolated in log-moneyness to the forward; T = session time to the expiry's close
        from the quotes (t_session: the rest of today, later sessions, overnights at 0.3; after the close, from the close).
        About 68% of closes at the expiry fall inside if returns were normal.
      - Straddle: the at-the-money call + put mid, interpolated in strike to the forward between the two strikes around it
        that both have usable quotes (else the nearest such strike). About 0.8 x the 1 SD move (the average absolute move)
        when the two agree; the straddle is the market's price, the 1 SD move the model's reading of the smile.
    Per-session figures divide by sqrt(sessions to the expiry) in the same session time (the lab's implied-move rule)."""
    today = now.date()
    ex = sorted(e for e in P.expiry.unique() if e >= today)
    if len(ex) <= k:
        return None
    e = ex[k]; g = P[P.expiry == e]
    out = dict(rank=k + 1, expiry=str(e), odte=bool(e == today), days=int((e - today).days))
    # time from the quotes to the expiry's close (T_q): the variance the option prices hold, the same time the implied vols are
    # solved with (after the close it includes tonight; a straddle quoted then covers it too)
    T = float(g.T_q.iloc[0]) if len(g) else 0.0; F = float(g.F.iloc[0]) if len(g) else S; Fq = float(g.F_q.iloc[0]) if len(g) else S
    out.update(T_years=round(T, 6), sessions=round(T * 252, 3))
    # usable quotes for this expiry: the gamma pricing's rule (bid > 0, spread at most the mid, fresh), except that a quote
    # crossed by up to a tenth of its mid is kept (closing quotes near the money are often crossed by a few cents, and
    # without them the at-the-money vol would be read from strikes further away)
    ok = (g.bid > 0) & (g.ask > 0) & ((g.ask - g.bid) <= g.mid) & ((g.bid - g.ask) <= 0.1 * g.mid)
    if fresh_after is not None:
        ok &= pd.to_datetime(g.qt, utc=True, errors='coerce') >= fresh_after
    # at-the-money implied vol: Black-76 on the out-of-the-money quotes (the forward from parity, time T), read at the forward
    o = g[ok & np.where(g.type == 'call', g.strike >= Fq, g.strike < Fq)].drop_duplicates('strike').sort_values('strike')
    v = pd.DataFrame(dict(x=np.log(o.strike.values / Fq), iv=implied_vol(o.mid.values, np.full(len(o), Fq), o.strike.values, np.full(len(o), T),
                                                                      o.D.values, (o.type == 'call').values) if len(o) and T > 0 else []))
    v = v[np.isfinite(v.iv) & (v.iv > 0.011) & (v.iv < 5.99)].sort_values('x') if len(v) else v
    if len(v) >= 2:
        iv = float(np.interp(0.0, v.x.values, v.iv.values)); src = f'{len(v)} out-of-the-money quotes'
    elif len(v) == 1:
        iv = float(v.iv.iloc[0]); src = '1 quote'
    else:
        iv = None; src = 'no usable quotes'
    out['atm_iv'] = round(iv, 4) if iv else None; out['iv_source'] = src
    if iv and T > 0:
        m = S * iv * np.sqrt(T)
        out['sd1'] = dict(move=round(m, 4), pct=round(100 * m / S, 3), low=round(S - m, 2), high=round(S + m, 2),
                          per_session_pct=round(100 * iv * np.sqrt(1 / 252), 3))
    else:
        out['sd1'] = None
    # straddle: the same usable quotes
    q = g[ok].pivot_table(index='strike', columns='type', values='mid', aggfunc='first')
    q = q.dropna() if {'call', 'put'} <= set(q.columns) else q.iloc[0:0]
    st = None
    if len(q):
        ks = q.index.values; tot = (q.call + q.put).values
        lo_k = ks[ks <= Fq]; hi_k = ks[ks >= Fq]
        if len(lo_k) and len(hi_k) and lo_k.max() != hi_k.min():
            k1, k2 = lo_k.max(), hi_k.min(); s1, s2 = tot[ks == k1][0], tot[ks == k2][0]
            st = s1 + (s2 - s1) * (Fq - k1) / (k2 - k1); used = f'interpolated between ${k1:g} and ${k2:g}'
        else:
            j = int(np.argmin(np.abs(ks - Fq))); st = float(tot[j]); used = f'${ks[j]:g} strike'
    if st and T > 0:
        out['straddle'] = dict(price=round(float(st), 4), move=round(float(st), 4), pct=round(100 * st / S, 3), low=round(S - st, 2), high=round(S + st, 2),
                               per_session_pct=round(100 * st / S / np.sqrt(T * 252), 3), strikes=used)
    else:
        out['straddle'] = None
    out['forward'] = round(F, 4)
    return out

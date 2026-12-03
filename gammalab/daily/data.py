"""AQA shim for the lab's daily.data (gammalab): only what engine/implied_range.py uses. option_chain_close and implied_move_rule
are verbatim copies of the lab's (quant-research-lab daily/data.py at f4e84db5); calendar_sessions reads Alpaca's market calendar
instead of the lab's file (calendar_2015-12_2026-12.json, which stops at the end of 2026: with it, an expiry in 2027 would count
too few sessions)."""
import json
import math
import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
ET = 'America/New_York'
_CAL = None


def calendar_sessions():
    global _CAL
    if _CAL is None:
        from lab.data import alpaca as A
        st, j, _, _ = A.get('/v2/calendar', {'start': '2015-12-01', 'end': str((pd.Timestamp.now(tz=ET) + pd.Timedelta(days=200)).date())}, kind='trade')
        if st != 200 or not j:
            raise RuntimeError(f'calendar: status {st}')
        _CAL = [pd.Timestamp(c['date']).date() for c in j]
    return _CAL


def option_chain_close(und, close_day, next_day, close_px):
    """contracts (2 nearest expiries on/after next_day, 3 nearest strikes to the close) and their daily bars on close_day,
    from Alpaca (GET). Returns (contracts DataFrame, {(symbol, date): close})."""
    from lab.data import alpaca as A
    out = []
    lo, hi = close_px * 0.92, close_px * 1.08
    for status in ('active', 'inactive'):
        p = {'underlying_symbols': und, 'expiration_date_gte': str(next_day),
             'expiration_date_lte': str(pd.Timestamp(next_day) + pd.Timedelta(days=45))[:10],
             'strike_price_gte': f'{lo:.2f}', 'strike_price_lte': f'{hi:.2f}', 'status': status, 'limit': 10000}
        while True:
            st, j, _, _ = A.get('/v2/options/contracts', p, kind='trade')
            if st != 200:
                raise RuntimeError(f'contracts {und} {status}: status {st}')
            out += j.get('option_contracts', [])
            if not j.get('next_page_token'):
                break
            p['page_token'] = j['next_page_token']
    if not out:                                           # no listed strike inside the window: an empty chain, no bars to fetch
        return pd.DataFrame(columns=['symbol', 'expiry', 'type', 'strike']), {}
    C = pd.DataFrame([{'symbol': c['symbol'], 'expiry': pd.Timestamp(c['expiration_date']).date(), 'type': c['type'],
                       'strike': float(c['strike_price'])} for c in out]).drop_duplicates('symbol')
    exps = sorted(e for e in C.expiry.unique() if e >= next_day)[:2]
    syms = []
    for e in exps:
        ks = sorted(C[C.expiry == e].strike.unique(), key=lambda k: abs(k - close_px))[:3]
        syms += list(C[(C.expiry == e) & C.strike.isin(ks)].symbol)
    px = {}
    for i in range(0, len(syms), 50):
        p = {'symbols': ','.join(syms[i:i + 50]), 'timeframe': '1Day', 'start': f'{close_day}T00:00:00Z',
             'end': f'{close_day}T23:59:00Z', 'limit': 10000}
        while True:
            st, j, _, _ = A.get('/v1beta1/options/bars', p)
            if st != 200:
                raise RuntimeError(f'option bars status {st}')
            for s, bs in (j.get('bars') or {}).items():
                for b in bs:
                    px[(s, pd.Timestamp(b['t']).tz_convert(ET).date())] = float(b['c'])
            if not j.get('next_page_token'):
                break
            p['page_token'] = j['next_page_token']
    return C[C.symbol.isin(syms)].reset_index(drop=True), px


def implied_move_rule(C, px, close_day, next_day, close_px, sessions):
    """EXP-0063 rule: nearest expiry on/after the next session (then the next one), strike nearest the close (ties to the
    lower strike) with both a call and a put bar on the close day; move = (call + put) / close / sqrt(sessions to expiry).
    An empty chain (no listed strike within the window of the close, as for SNXX on 20 Nov 2026) gives None, the same
    answer as a chain with no usable strike; it used to raise AttributeError."""
    if C is None or not len(C):
        return None
    for e in sorted(x for x in C.expiry.unique() if x >= next_day)[:2]:
        ce = C[C.expiry == e]
        for k in sorted(ce.strike.unique(), key=lambda k: (abs(k - close_px), k)):
            call = ce[(ce.strike == k) & (ce.type == 'call')].symbol
            put = ce[(ce.strike == k) & (ce.type == 'put')].symbol
            if not len(call) or not len(put):
                continue
            pc, pp = px.get((call.iloc[0], close_day)), px.get((put.iloc[0], close_day))
            if pc is None or pp is None:
                continue
            n = sum(1 for s in sessions if next_day <= s <= e)
            if n < 1:
                continue
            return dict(implied_move=(pc + pp) / close_px / math.sqrt(n), iv_expiry=str(e), iv_strike=k, iv_n=n, straddle=pc + pp)
    return None

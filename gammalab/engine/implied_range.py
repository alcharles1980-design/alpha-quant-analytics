"""Next-day range from the nearest-expiry option implied move plus history (EXP-0235, D-270). Research only; Alpaca GET only;
no orders. Docs: docs/IMPLIED_RANGE.md.

The recipe EXP-0235 supports: ln(range) = name intercept + b1 ln R1 + b5 ln R5 + b22 ln R22 + bIM ln IM, where R1, R5 and R22
are the last session's range and the 5- and 22-session mean ranges (each high minus low over the previous close) and IM is
the lab's implied move (daily/data.py implied_move_rule: the nearest expiry on or after the next session, the straddle at the
strike nearest the close, divided by the close and by the square root of the sessions to expiry). The 80% band comes from
each name's own last 120 out-of-sample residuals. Three targets: the regular-session range, the true range (with the gap from
the close) and the 24-hour range (16:00 to 16:00 across after-hours, the overnight venue, pre-market and the session).

  python -m engine.implied_range fit                    -> engine/artifacts/implied_range.json (from EXP-0235's frame)
  python -m engine.implied_range forecast NVDA [DATE] [--earnings]  -> next session's range forecast and 80% band from DATE's close
                                                        (--earnings: the next session is the earnings reaction; uses IM alone)
"""
import json
import math
import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
ART = ROOT / 'engine' / 'artifacts' / 'implied_range.json'
FRAME = ROOT / 'data' / 'validated' / 'exp0235' / 'frame_forecasts.parquet'
TARGETS = {'range': 'Y', 'true_range': 'YTR', 'range_24h': 'Y24'}
COLS = ['lR1', 'lR5', 'lR22', 'lIM']
HCOLS = ['lR1', 'lR5', 'lR22']
ET = 'America/New_York'


def _fit_one(A, cols, y):
    ok = np.isfinite(A[cols].values).all(1) & np.isfinite(A[y].values)
    G = A[ok]; mu = G.groupby('ticker')[cols + [y]].mean()
    Xd = G[cols].values - mu.loc[G.ticker, cols].values; yd = G[y].values - mu.loc[G.ticker, y].values
    beta = np.linalg.lstsq(Xd, yd, rcond=None)[0]
    icpt = (mu[y] - mu[cols].values @ beta)
    return beta, icpt, float(np.mean(G[y].values - G[cols].values @ beta)), int(ok.sum())


def fit():
    """coefficients on every EXP-0235 row; band quantiles from the walk-forward (out-of-sample) residuals of EXP-0235"""
    A = pd.read_parquet(FRAME); out = dict(made_from='EXP-0235 frame (data/validated/exp0235/frame_forecasts.parquet)',
                                           rows_through=str(A.date.max().date()), targets={})
    for tname, y in TARGETS.items():
        beta, icpt, pooled, n = _fit_one(A, COLS, y); hb, hicpt, hpooled, hn = _fit_one(A, HCOLS, y)
        res = A[y] - A[f'f_{tname}_HAR+IM']; A['_r'] = res
        q = {}
        for s, g in A[np.isfinite(res)].groupby('ticker'):
            r = g._r.tail(120).values
            if len(r) >= 40:
                q[s] = [float(np.quantile(r, 0.1)), float(np.quantile(r, 0.5)), float(np.quantile(r, 0.9))]
        rb = A[np.isfinite(res)].groupby('band')._r.apply(lambda r: [float(np.quantile(r.tail(5000), x)) for x in (0.1, 0.5, 0.9)]).to_dict()
        # earnings sessions: EXP-0235 found the scaled implied move alone best there (session range error 0.217 against 0.286
        # for HAR+IM and 0.617 for HAR); its scale is the name's median of ln(target / IM) over its last 60 known days
        G = A[np.isfinite(A[y]) & np.isfinite(A.lIM)]
        sc = {s: float((g[y] - g.lIM).tail(60).median()) for s, g in G.groupby('ticker') if len(g.tail(60)) >= 20}
        bsc = G.groupby('band').apply(lambda g: float((g[y] - g.lIM).median())).to_dict()
        er = (A[y] - A[f'f_{tname}_IM'])[A.earn_next & np.isfinite(A[y] - A[f'f_{tname}_IM'])]
        eq = [float(np.quantile(er, x)) for x in (0.1, 0.5, 0.9)]
        out['targets'][tname] = dict(cols=COLS, beta=[float(b) for b in beta], intercept={k: float(v) for k, v in icpt.items()}, pooled_intercept=pooled, rows=n,
                                     har_cols=HCOLS, har_beta=[float(b) for b in hb], har_intercept={k: float(v) for k, v in hicpt.items()},
                                     har_pooled_intercept=hpooled, resid_q10_q50_q90=q, band_resid_q10_q50_q90=rb,
                                     im_scale=sc, band_im_scale=bsc, earnings_resid_q10_q50_q90=eq, earnings_rows=int(len(er)))
    out['band'] = A.groupby('ticker').band.first().to_dict()
    ART.parent.mkdir(parents=True, exist_ok=True); ART.write_text(json.dumps(out, indent=1))
    print('wrote', ART, {t: [round(b, 3) for b in v['beta']] for t, v in out['targets'].items()})


def _daily(sym, end_day):
    from lab.data import alpaca as A
    p = {'symbols': sym, 'timeframe': '1Day', 'start': str((pd.Timestamp(end_day) - pd.Timedelta(days=60)).date()), 'end': f'{end_day}T23:59:00Z',
         'adjustment': 'split', 'feed': 'sip', 'limit': 10000}
    st, j, _, _ = A.get('/v2/stocks/bars', p)
    if st != 200:
        raise RuntimeError(f'daily bars {sym}: status {st}')
    d = pd.DataFrame((j.get('bars') or {}).get(sym, []))
    d['date'] = pd.to_datetime(d.t, utc=True).dt.tz_convert(ET).dt.date
    return d.set_index('date')[['o', 'h', 'l', 'c']].astype(float)


def forecast(sym, day=None, earnings=False):
    """next session's range forecast from the close of `day` (default: the last completed session). earnings=True when the
    next session is the name's earnings reaction: then the scaled implied move alone, with the pooled earnings-day band"""
    from daily.data import calendar_sessions, implied_move_rule, option_chain_close
    art = json.loads(ART.read_text()); cal = calendar_sessions()
    today = pd.Timestamp.now(tz=ET).date()
    if day is None:
        day = max(s for s in cal if s < today or (s == today and pd.Timestamp.now(tz=ET).hour >= 17))
    day = pd.Timestamp(day).date(); nxt = next(s for s in cal if s > day)
    d = _daily(sym, day); d = d[d.index <= day]
    if d.index[-1] != day:
        raise RuntimeError(f'{sym}: no daily bar for {day}')
    rng = (d.h - d.l) / d.c.shift(1)
    x = dict(lR1=math.log(rng.iloc[-1]), lR5=math.log(rng.tail(5).mean()), lR22=math.log(rng.tail(22).mean()))
    raw = _daily_raw_close(sym, day)
    C, px = option_chain_close(sym, day, nxt, raw)
    im = implied_move_rule(C, px, day, nxt, raw, cal)
    out = dict(symbol=sym, close_day=str(day), next_session=str(nxt), close=float(d.c.iloc[-1]), implied_move=im['implied_move'] if im else None,
               expiry=im['iv_expiry'] if im else None, sessions_to_expiry=im['iv_n'] if im else None, band=art['band'].get(sym, 'not in EXP-0235'))
    for tname, T in art['targets'].items():
        if im and earnings:
            f = math.log(im['implied_move']) + T['im_scale'].get(sym, T['band_im_scale'].get(out['band'], 0.0))
            q = T['earnings_resid_q10_q50_q90']
            pct = [math.exp(f + q[0]), math.exp(f + q[1]), math.exp(f + q[2])]
            out[tname] = dict(model='IM alone (earnings session)', low10_pct=round(100 * pct[0], 2), median_pct=round(100 * pct[1], 2),
                              high90_pct=round(100 * pct[2], 2), median_dollars=round(pct[1] * out['close'], 2))
            continue
        if im:
            xv = np.array([x['lR1'], x['lR5'], x['lR22'], math.log(im['implied_move'])]); b = np.array(T['beta'])
            c0 = T['intercept'].get(sym, T['pooled_intercept']); used = 'HAR+IM'
        else:
            xv = np.array([x['lR1'], x['lR5'], x['lR22']]); b = np.array(T['har_beta'])
            c0 = T['har_intercept'].get(sym, T['har_pooled_intercept']); used = 'HAR (no implied move)'
        f = c0 + xv @ b
        q = T['resid_q10_q50_q90'].get(sym) or T['band_resid_q10_q50_q90'].get(out['band']) or [-0.45, 0.0, 0.45]
        pct = [math.exp(f + q[0]), math.exp(f + q[1]), math.exp(f + q[2])]
        out[tname] = dict(model=used, low10_pct=round(100 * pct[0], 2), median_pct=round(100 * pct[1], 2), high90_pct=round(100 * pct[2], 2),
                          median_dollars=round(pct[1] * out['close'], 2))
    return out


def _daily_raw_close(sym, day):
    from lab.data import alpaca as A
    st, j, _, _ = A.get('/v2/stocks/bars', {'symbols': sym, 'timeframe': '1Day', 'start': str(day), 'end': f'{day}T23:59:00Z', 'adjustment': 'raw', 'feed': 'sip'})
    return float((j.get('bars') or {})[sym][-1]['c'])


if __name__ == '__main__':
    if sys.argv[1] == 'fit':
        fit()
    elif sys.argv[1] == 'forecast':
        a = [x for x in sys.argv[2:] if not x.startswith('--')]
        print(json.dumps(forecast(a[0].upper(), a[1] if len(a) > 1 else None, earnings='--earnings' in sys.argv), indent=1))

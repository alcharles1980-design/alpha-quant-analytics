"""Mechanics check: the cycles bot simulator (cycles/botsim.py, unchanged) against the zigzag / swing counts.
For a sample of names and bot days (8 pm the evening before -> 8 pm), 1-minute SIP bars 4:00-20:00 + BOATS overnight 20:00-4:00:
  1. botsim cycles at the base settings (step max(1c, 0.1%), PT 5 steps, $1 a level), fresh at the first bar  (= the day report's run)
  2. the zigzag identity: cycles = sum over up-legs (low m -> high M) of the PT-zigzag, on the same bar path, of the number of grid levels L
     with L >= m and target(L) <= M  (no simulation)
  3. swing counts at 0.5% on (a) the same 1-minute path and (b) 5-minute closes 4 am-8 pm (the v740 columns)
Keys from get_app_client_keys, in memory only."""
import json, re, sys, datetime as dt, collections, requests, numpy as np, pandas as pd
from zoneinfo import ZoneInfo
sys.path.insert(0, '../../cycles')
import botsim as BS
sys.path.insert(0, '../../wholeday')
import wholeday as WD
src = open(max(__import__('glob').glob('../../app_v*.jsx'), key=lambda p: int(p.split('_v')[-1].split('.')[0]))).read()
SBU = re.search(r"var SB_URL='([^']+)'", src).group(1); SBK = re.search(r"var SB_KEY='([^']+)'", src).group(1)
kv = {x['key']: x['value'] for x in requests.post(SBU + '/rest/v1/rpc/get_app_client_keys', headers={'apikey': SBK, 'Authorization': 'Bearer ' + SBK, 'Content-Type': 'application/json'}, json={}).json()}
AH = {'APCA-API-KEY-ID': kv['alpaca_key'], 'APCA-API-SECRET-KEY': kv['alpaca_secret']}
ET = ZoneInfo('America/New_York')
SYMS = ['NVDA', 'MDLZ', 'SOXL', 'SPY', 'AAPL', 'TSLA', 'F', 'SNXX', 'INSM', 'BIL']
DAYS = [('2026-11-19', '2026-11-20'), ('2026-11-20', '2026-11-23'), ('2026-11-23', '2026-11-24'), ('2026-11-24', '2026-11-25'), ('2026-11-25', '2026-11-27')]


def utc(d, h, m):
    return dt.datetime.fromisoformat(f'{d}T{h:02d}:{m:02d}').replace(tzinfo=ET).astimezone(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')


def pull(feed, start, end, tf='1Min', adj=None):
    out = []; tok = None
    while True:
        p = dict(symbols=','.join(SYMS), timeframe=tf, start=start, end=end, feed=feed, limit=10000)
        if adj: p['adjustment'] = adj
        if tok: p['page_token'] = tok
        r = requests.get('https://data.alpaca.markets/v2/stocks/bars', headers=AH, params=p, timeout=90); r.raise_for_status(); j = r.json()
        for s, bb in (j.get('bars') or {}).items():
            for b in bb: out.append(dict(sym=s, t=pd.Timestamp(b['t']).tz_convert(ET).tz_localize(None), o=b['o'], h=b['h'], l=b['l'], c=b['c']))
        tok = j.get('next_page_token')
        if not tok: return pd.DataFrame(out)


def path(g):
    """The simulator's in-bar path: previous close -> open -> low/high -> close (up bar O-L-H-C, down bar O-H-L-C)."""
    pts = []; prev = g.o.iloc[0]
    for o, h, l, c in zip(g.o, g.h, g.l, g.c):
        pts += [prev, o] + ([l, h] if c >= o else [h, l]) + [c]; prev = c
    return np.array(pts)


def zigzag_upcycles(px, a, Lv, Tg):
    """Up-legs of the a-zigzag ($ threshold, extremes-based): a reversal needs a move of at least a from the running extreme.
    Predicted cycles = sum over up-legs (low m -> high M) of the levels L with m <= L < R and target(L) <= M, where R = the highest price
    seen up to the low (a level is only bought when price FALLS to it, so it must have been above it first)."""
    eps = 1e-9; d = 0; lo = hi = px[0]; legs = []; cur_lo = None; gmax = px[0]; R_lo = px[0]; R_cur = None
    for p in px[1:]:
        if d == 0:
            if p < lo: lo = p; R_lo = gmax
            hi = max(hi, p)
            if p - lo >= a - eps: d = 1; cur_lo = lo; R_cur = R_lo; hi = p
            elif hi - p >= a - eps: d = -1; lo = p; R_lo = max(gmax, p)
        elif d == 1:
            if p > hi: hi = p
            elif hi - p >= a - eps: legs.append((cur_lo, hi, R_cur)); d = -1; lo = p; R_lo = max(gmax, p)
        else:
            if p < lo: lo = p; R_lo = gmax
            elif p - lo >= a - eps: d = 1; cur_lo = lo; R_cur = R_lo; hi = p
        gmax = max(gmax, p)
    if d == 1: legs.append((cur_lo, hi, R_cur))
    pred = sum(int(((Lv >= m - eps) & (Lv < R - eps) & (Tg <= M + eps)).sum()) for m, M, R in legs)
    return len(legs), pred, [(m, M) for m, M, R in legs]


rep = {}
for x in json.load(open('reports.json')):
    if x['kind'] != 'day': continue
    for line in x['md'].split('\n'):
        c = [v.strip() for v in line.strip('|').split('|')]
        if len(c) > 9 and c[1] in SYMS and c[0].isdigit(): rep[(c[1], x['period_end'])] = int(c[8].replace(',', ''))
WDR = {(r['ticker'], r['session_date']): r for r in json.load(open('wholeday.json'))}

rows = []
for prev, day in DAYS:
    sip = pull('sip', utc(day, 4, 0), utc(day, 19, 59), adj='split')
    ovn = pull('boats', utc(prev, 20, 0), utc(day, 3, 59))
    B = pd.concat([ovn, sip]).sort_values(['sym', 't'])
    for s in SYMS:
        g = B[B.sym == s].reset_index(drop=True)
        if len(g) < 10: continue
        cyc, opn, info = BS.run_stock(g[['t', 'o', 'h', 'l', 'c']], dict(pt=0.5, amount=1.0))
        n_bot = int(BS.daily(cyc, opn, [day]).iloc[0].cycles)
        Lv, Tg = BS.lattice_chase(g.o.iloc[0], info['step'], 'fixed', info['pt_abs'], 'fixed', g.l.min() * 0.97, g.h.max() * 1.03)
        px = path(g)
        nup, pred, legs = zigzag_upcycles(px, info['pt_abs'], Lv, Tg)
        sw_1m = WD.swings(list(px), 0.005)
        x5 = g[(g.t.dt.hour >= 4) & (g.t.dt.hour < 20) & (g.t >= pd.Timestamp(day))].copy()
        x5 = x5.set_index('t').resample('5min', label='left', closed='left').agg({'o': 'first', 'c': 'last'}).dropna()
        sw_5m = WD.swings([x5.o.iloc[0]] + list(x5.c), 0.005)
        w = WDR.get((s, day))
        ups = [M - m for m, M in legs]
        rows.append(dict(day=day, sym=s, price=round(g.c.iloc[-1], 2), step=info['step'], pt_abs=info['pt_abs'], pt_pct=round(info['pt_abs'] / g.o.iloc[0] * 100, 3),
                         bot=n_bot, report=rep.get((s, day)), identity=pred, up_legs=nup, avg_up_over_pt=round(np.mean(ups) / info['pt_abs'], 2) if ups else None,
                         sw05_1m_8to8=sw_1m, sw05_5m_4to8=sw_5m, sw05_stored=w and w['sw05'], overnight_bars=int((g.t < pd.Timestamp(day)).sum())))
R = pd.DataFrame(rows); R.to_csv('mech.csv', index=False)
pd.set_option('display.width', 250); pd.set_option('display.max_columns', 30)
print(R.to_string(index=False))
ok = R.dropna(subset=['report'])
print('\nbot == report:', int((ok.bot == ok.report).sum()), 'of', len(ok), '| identity == bot:', int((R.identity == R.bot).sum()), 'of', len(R),
      '| max |identity-bot|:', int((R.identity - R.bot).abs().max()))
print('sw05 5-min recomputed == stored:', int((R.sw05_5m_4to8 == R.sw05_stored).sum()), 'of', int(R.sw05_stored.notna().sum()))

"""Re-test of the three overlap-ratio options on whole-day (4 am-8 pm) data, 350 list names, 1 May - 27 Nov 2026.
Inputs: wd_backfill.jsonl (night job's compute_session, local), m5_daily.json (5-min bars reduced per day), bars.pkl (daily bars,
split,spin-off, for the adjustment factor and official closes). Checks first: backfill == stored wholeday_ranges; 5-min extremes ==
backfill raw extremes."""
import json, re, pickle, sys, numpy as np, pandas as pd, requests, datetime as dt
from zoneinfo import ZoneInfo
from scipy.stats import spearmanr, rankdata
ET = ZoneInfo('America/New_York'); S = sys.argv[1] if len(sys.argv) > 1 else './'
src = open('/home/claude/alpha-quant-analytics/app_v739.jsx').read()
SBU = re.search(r"var SB_URL='([^']+)'", src).group(1); SBK = re.search(r"var SB_KEY='([^']+)'", src).group(1)
H = {'apikey': SBK, 'Authorization': 'Bearer ' + SBK}
BF = [json.loads(l) for l in open(S + 'wd_backfill.jsonl')]
rows = [r for s in BF for r in s['rows']]
B = pd.DataFrame(rows)
for k in ('reg_h', 'reg_l', 'c', 'wd_h', 'wd_l', 'raw_h', 'raw_l'): B[k] = B[k].astype(float)
cal = sorted(B.session_date.unique()); print('backfill', len(B), 'rows', len(cal), 'sessions', cal[0], cal[-1], B.ticker.nunique(), 'names')
print('tape-check misses (bar extreme not seen on the tape):', sum(s['info']['ctrl'] for s in BF))
# ---- check 1: equal to the stored night-job rows
db = []; off = 0
while True:
    r = requests.get(SBU + '/rest/v1/wholeday_ranges?select=ticker,session_date,reg_h,reg_l,c,wd_h,wd_l,raw_h,raw_l&order=ticker,session_date',
                     headers={**H, 'Range-Unit': 'items', 'Range': f'{off}-{off+999}'}); r.raise_for_status(); b = r.json(); db += b
    if len(b) < 1000: break
    off += 1000
DB = pd.DataFrame(db)
for k in ('reg_h', 'reg_l', 'c', 'wd_h', 'wd_l', 'raw_h', 'raw_l'): DB[k] = DB[k].astype(float)
J = DB.merge(B, on=['ticker', 'session_date'], how='left', suffixes=('_db', ''))
miss = J.wd_h.isna().sum()
Jm = J.dropna(subset=['wd_h']); diff = {k: int((np.abs(Jm[k + '_db'] - Jm[k]) > 1e-9).sum()) for k in ('reg_h', 'reg_l', 'c', 'wd_h', 'wd_l', 'raw_h', 'raw_l')}
print('CHECK 1 stored rows', len(DB), 'matched', len(Jm), 'missing in backfill', int(miss), 'differences by field', diff)
# ---- daily adjustment factor and adjusted official close
P = pickle.load(open(S + 'bars.pkl', 'rb'))
adj = {}
for t, bb in P['D'].items():
    for x in bb:
        d = dt.datetime.fromisoformat(x['t'].replace('Z', '+00:00')).astimezone(ET).date().isoformat()
        adj[(t, d)] = x['c']
B['cadj'] = [adj.get((t, d), np.nan) for t, d in zip(B.ticker, B.session_date)]
B['f'] = B.cadj / B.c
print('rows without an adjusted close', int(B.cadj.isna().sum()), '| factor != 1 on', int((np.abs(B.f - 1) > 1e-6).sum()), 'rows')
# ---- 5-minute reduction
M5 = json.load(open(S + 'm5_daily.json'))
m = []
for t, days in M5.items():
    for d, rec in days.items():
        w = rec.get('wd'); g = rec.get('reg')
        if w: m.append(dict(ticker=t, session_date=d, p_wd=w['path'], h5=w['h'], l5=w['l'], last=w['last'], o5=w['o'],
                            p_reg=g['path'] if g else np.nan, h5r=g['h'] if g else np.nan, l5r=g['l'] if g else np.nan,
                            n_wd=w['tr'], n_reg=g['tr'] if g else np.nan))
M = pd.DataFrame(m)
X = B.merge(M, on=['ticker', 'session_date'], how='left')
c2 = X.dropna(subset=['h5'])
print('CHECK 2 5-min rows', len(M), '| backfill rows with 5-min data', len(c2), 'of', len(X),
      '| 5-min high != raw_h:', int((np.abs(c2.h5 - c2.raw_h) > 1e-9).sum()), '| 5-min low != raw_l:', int((np.abs(c2.l5 - c2.raw_l) > 1e-9).sum()),
      '| regular 5-min high != reg_h:', int((np.abs(c2.h5r - c2.reg_h) > 1e-9).sum()), '| low != reg_l:', int((np.abs(c2.l5r - c2.reg_l) > 1e-9).sum()))
bad = c2[np.abs(c2.h5 - c2.raw_h) > 1e-9][['ticker', 'session_date', 'h5', 'raw_h']].head(5); print(bad.to_string(index=False) if len(bad) else '')
# ---- per name, per day series on the common calendar
names = sorted(X.ticker.unique())
def arr(t, col):
    s = X[X.ticker == t].set_index('session_date')[col]; return s.reindex(cal).values.astype(float)
SER = {}
for t in names:
    f = arr(t, 'f')
    wh, wl = arr(t, 'wd_h') * f, arr(t, 'wd_l') * f
    rh, rl = arr(t, 'raw_h') * f, arr(t, 'raw_l') * f
    gh, gl = arr(t, 'reg_h') * f, arr(t, 'reg_l') * f
    cc = arr(t, 'cadj'); last8 = arr(t, 'last') * f
    def ovs(h, l):
        ph, pl = np.r_[np.nan, h[:-1]], np.r_[np.nan, l[:-1]]; r = h - l
        return np.clip(np.minimum(h, ph) - np.maximum(l, pl), 0, None) / np.where(r > 0, r, np.nan)
    pc = np.r_[np.nan, cc[:-1]]
    trw = np.maximum(wh, pc) - np.minimum(wl, pc); trg = np.maximum(gh, pc) - np.minimum(gl, pc)
    pw = arr(t, 'p_wd') * f; pg = arr(t, 'p_reg') * f
    SER[t] = dict(ovW=ovs(wh, wl), ovR=ovs(rh, rl), ovG=ovs(gh, gl),
                  prW=pw / np.where(wh - wl > 0, wh - wl, np.nan), prR=pw / np.where(rh - rl > 0, rh - rl, np.nan),
                  prG=pg / np.where(gh - gl > 0, gh - gl, np.nan),
                  atrW=trw / pc, atrG=trg / pc, wh=wh, wl=wl, cc=cc, last8=last8, trw=trw,
                  ext=(arr(t, 'n_wd') - arr(t, 'n_reg')) / arr(t, 'n_wd'))
def wv(t, e, n, k):
    s = SER[t]; sl = slice(e - n + 1, e + 1)
    if k in ('ovW', 'ovR', 'ovG', 'prW', 'prR', 'prG', 'atrW', 'atrG', 'ext'):
        x = s[k][sl]; return x.mean() if np.isfinite(x).all() else np.nan
    if k == 'effW':
        x = s['last8'][e - n:e + 1]; p = np.abs(np.diff(x)).sum()
        return abs(x[-1] - x[0]) / p if np.isfinite(x).all() and p > 0 else np.nan
    if k == 'chopW':
        tr = s['trw'][sl]; c0 = s['cc'][e - n]; hh = max(np.max(s['wh'][sl]), c0); ll = min(np.min(s['wl'][sl]), c0)
        return np.log10(tr.sum() / (hh - ll)) / np.log10(n) if np.isfinite(tr).all() and np.isfinite(c0) and hh > ll else np.nan
E = len(cal) - 1
CTRL = {'ovW': 'atrW', 'ovR': 'atrW', 'prW': 'atrW', 'prR': 'atrW', 'effW': 'atrW', 'chopW': 'atrW', 'atrW': 'atrW', 'ovG': 'atrG', 'prG': 'atrG', 'atrG': 'atrG'}
def pers(n, k):
    raw, part, nn = [], [], []
    ends = list(range(E, 1, -n))
    for e2, e1 in zip(ends[:-1], ends[1:]):
        if e1 - n < 1: break
        A = []
        for t in names:
            a1, a2 = wv(t, e1, n, k), wv(t, e2, n, k); v1, v2 = wv(t, e1, n, CTRL[k]), wv(t, e2, n, CTRL[k])
            if np.isfinite([a1, a2, v1, v2]).all() and v1 > 0.003: A.append((a1, a2, v1, v2))
        if len(A) < 50: continue
        A = np.array(A); nn.append(len(A))
        raw.append(spearmanr(A[:, 0], A[:, 1])[0])
        r = [rankdata(A[:, j]) for j in range(4)]
        res = [x - np.polyval(np.polyfit(v, x, 1), v) for x, v in ((r[0], r[2]), (r[1], r[3]))]
        part.append(np.corrcoef(res[0], res[1])[0, 1])
    raw = np.array(raw); h = len(raw) // 2
    if not len(raw): return dict(n=n, k=k, persist=np.nan, ex_atr=np.nan, lo=np.nan, hi=np.nan, recent_half=np.nan, earlier_half=np.nan, pairs=0, names=0)
    return dict(n=n, k=k, persist=raw.mean(), ex_atr=np.mean(part), lo=raw.min(), hi=raw.max(),
                recent_half=raw[:h].mean() if h else np.nan, earlier_half=raw[h:].mean() if h else np.nan, pairs=len(raw), names=int(np.median(nn)))
LAB = {'ovW': '1 overlap, whole day (rule)', 'ovR': '1 overlap, whole day (raw bars)', 'ovG': '1 overlap, regular hours',
       'prW': '2 path/range, whole day (rule)', 'prR': '2 path/range, whole day (raw bars)', 'prG': '2 path/range, regular hours',
       'effW': '3 trend efficiency, 8 pm prices', 'chopW': '3 Choppiness Index, whole day', 'atrW': 'control: whole-day ATR%', 'atrG': 'control: regular ATR%'}
res = [pers(n, k) for n in (20, 10, 5, 3) for k in LAB]
R = pd.DataFrame(res); R['measure'] = R.k.map(LAB)
pd.set_option('display.width', 220)
print(R[['n', 'measure', 'persist', 'ex_atr', 'lo', 'hi', 'recent_half', 'earlier_half', 'pairs', 'names']].round(3).to_string(index=False))
# single day (yesterday vs today)
for k in ('ovW', 'ovG', 'prW', 'prG', 'atrW'):
    rs = []
    for e in range(E, 2, -1):
        a = np.array([(SER[t][k][e - 1], SER[t][k][e]) for t in names]); a = a[np.isfinite(a).all(1)]
        if len(a) > 50: rs.append(spearmanr(a[:, 0], a[:, 1])[0])
    print('day to day', LAB[k], round(np.mean(rs), 3))
# how the options relate (latest 20-day window), and to ATR
L = pd.DataFrame({k: {t: wv(t, E, 20, k) for t in names} for k in ('ovW', 'prW', 'effW', 'chopW', 'atrW', 'ovG', 'prG')}).dropna()
L = L[L.atrW > 0.003]
print('latest 20-day rank correlations, names', len(L)); print(L.rank().corr().round(2).to_string())
for k in ('ovW', 'prW', 'effW', 'chopW'):
    print('20-day spread', LAB[k], 'p10/p50/p90', np.round(np.percentile(L[k], [10, 50, 90]), 3))
t = 'NVDA'
print('NVDA 20/10/5/3, prev, last:')
for k in ('ovW', 'prW', 'effW', 'chopW'):
    v = [wv(t, E, n, k) for n in (20, 10, 5, 3)]
    pv = [SER[t][k][E - 1], SER[t][k][E]] if k in ('ovW', 'prW') else []
    pct = (L[k] < L.loc[t, k]).mean() * 100 if t in L.index else np.nan
    print(' ', LAB[k], np.round(v, 3), np.round(pv, 3), f'20-day percentile {pct:.0f}')
R.to_csv(S + 'retest_persistence.csv', index=False)

# ---- is path/range thin-trading noise? liquidity and extended-hours share
adv = {t: (P['lists'].get(t) or {}).get('adv20_notional') for t in names}
Q = pd.DataFrame({k: {t: wv(t, E, 20, k) for t in names} for k in ('ovW', 'prW', 'prG', 'ovG', 'atrW', 'ext')})
Q['adv'] = pd.Series(adv).astype(float); Q = Q.dropna(); Q = Q[Q.atrW > 0.003]
print('latest 20-day rank corr with $ ADV:', Q.rank().corr()['adv'].round(2).to_dict())
print('latest 20-day rank corr with extended-hours share of trades:', Q.rank().corr()['ext'].round(2).to_dict())
print('extended-hours share of trades, 20-day p10/p50/p90', np.round(np.percentile(Q.ext, [10, 50, 90]), 3))
top = set(Q.adv.sort_values(ascending=False).index[:175]); bot = set(Q.index) - top
def pers_sub(n, k, sub):
    raw = []; ends = list(range(E, 1, -n))
    for e2, e1 in zip(ends[:-1], ends[1:]):
        if e1 - n < 1: break
        A = np.array([(wv(t, e1, n, k), wv(t, e2, n, k)) for t in sub])
        A = A[np.isfinite(A).all(1)]
        if len(A) > 40: raw.append(spearmanr(A[:, 0], A[:, 1])[0])
    return np.mean(raw) if raw else np.nan
for n in (20, 5):
    for k in ('ovW', 'ovG', 'prW', 'prG'):
        print(f'{n}-day {LAB[k]}: more traded half {pers_sub(n, k, top):.3f} | less traded half {pers_sub(n, k, bot):.3f}')
# persistence of the options with the window's extended-hours trade share partialled out (and with ATR% too)
def pers_ctrl(n, k, ctrls):
    out = []; ends = list(range(E, 1, -n))
    for e2, e1 in zip(ends[:-1], ends[1:]):
        if e1 - n < 1: break
        A = []
        for t in names:
            v = [wv(t, e1, n, k), wv(t, e2, n, k)] + [wv(t, e, n, c) for c in ctrls for e in (e1, e2)]
            if np.isfinite(v).all() and wv(t, e1, n, 'atrW') > 0.003: A.append(v)
        if len(A) < 50: continue
        A = np.array(A); r = [rankdata(A[:, j]) for j in range(A.shape[1])]
        res = []
        for j, e_i in ((0, 0), (1, 1)):
            Z = np.column_stack([np.ones(len(A))] + [r[2 + 2 * c + e_i] for c in range(len(ctrls))])
            beta = np.linalg.lstsq(Z, r[j], rcond=None)[0]; res.append(r[j] - Z @ beta)
        out.append(np.corrcoef(res[0], res[1])[0, 1])
    return np.mean(out) if out else np.nan
for n in (20, 5):
    for k in ('ovW', 'ovG', 'prW', 'prG'):
        print(f'{n}-day {LAB[k]}: ex extended share {pers_ctrl(n, k, ["ext"]):.3f} | ex extended share and ATR% {pers_ctrl(n, k, ["ext", "atrW"]):.3f}')

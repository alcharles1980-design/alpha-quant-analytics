"""All three options on whole-day (4 am-8 pm ET) data. NVDA ladder + context; persistence of the whole-day versions on the 60
most traded names (5-min bars, May-Nov 2026) next to the regular-session versions on the same names and dates."""
import pickle, re, numpy as np, pandas as pd, datetime as dt, requests
from zoneinfo import ZoneInfo
from scipy.stats import spearmanr, rankdata
ET = ZoneInfo('America/New_York'); END = '2026-11-27'
S = './'
P = pickle.load(open(S + 'bars.pkl', 'rb'))
src = open('/home/claude/alpha-quant-analytics/app_v739.jsx').read()
SBU = re.search(r"var SB_URL='([^']+)'", src).group(1); SBK = re.search(r"var SB_KEY='([^']+)'", src).group(1)
H = {'apikey': SBK, 'Authorization': 'Bearer ' + SBK}
rows = []; off = 0
while True:
    r = requests.get(SBU + '/rest/v1/wholeday_ranges?select=ticker,session_date,reg_h,reg_l,c,wd_h,wd_l&order=ticker,session_date',
                     headers={**H, 'Range-Unit': 'items', 'Range': f'{off}-{off+999}'}); r.raise_for_status(); b = r.json(); rows += b
    if len(b) < 1000: break
    off += 1000
W = pd.DataFrame(rows); 
for k in ('reg_h', 'reg_l', 'c', 'wd_h', 'wd_l'): W[k] = W[k].astype(float)
print('wholeday_ranges rows', len(W), 'names', W.ticker.nunique(), 'sessions', W.session_date.nunique())
def ovl(h, l, ph, pl):
    r = h - l; return max(0.0, min(h, ph) - max(l, pl)) / r if r > 0 else np.nan
# ---- per-day whole-day series from 5-min bars (4:00-20:00), optionally dropping bars with < 3 trades
def days5(t, lo=240, hi=1200, min_n=0):
    df = pd.DataFrame(P['M'][t]); ts = pd.to_datetime(df.t, utc=True).dt.tz_convert(ET)
    df['d'] = ts.dt.date.astype(str); m = ts.dt.hour*60 + ts.dt.minute
    df = df[(m >= lo) & (m < hi) & (df.d <= END) & (df.n >= min_n)]
    out = {}
    for d, g in df.groupby('d'):
        if len(g) < 30: continue
        cl = g.c.values; o0 = g.o.values[0]
        out[d] = dict(o=o0, last=cl[-1], path=abs(cl[0]-o0) + np.abs(np.diff(cl)).sum(), hh=g.h.max(), ll=g.l.min())
    return pd.DataFrame(out).T.sort_index()
t = 'NVDA'
w = W[W.ticker == t].set_index('session_date').sort_index()
print('\n=== Option 1, whole-day overlap (wholeday_ranges, 3-trades/$100k rule) ===')
ov = []
for i in range(1, len(w)):
    a, b = w.iloc[i-1], w.iloc[i]
    ov.append((w.index[i], b.wd_l, b.wd_h, w.index[i-1], a.wd_l, a.wd_h, ovl(b.wd_h, b.wd_l, a.wd_h, a.wd_l)))
for x in ov[-6:]: print(x[0], f'{x[1]:.2f}-{x[2]:.2f} vs {x[3]} {x[4]:.2f}-{x[5]:.2f}', 'shared', round(max(0, min(x[2], x[5]) - max(x[1], x[4])), 2), 'range', round(x[2]-x[1], 2), 'ov', round(x[6], 3))
o = np.array([x[6] for x in ov])
print({n: round(o[-n:].mean(), 3) for n in (20, 10, 5, 3)}, 'prev', round(o[-2], 3), 'last', round(o[-1], 3), 'zero days in 20', int((o[-20:] == 0).sum()))
print('\n=== Option 2, path / whole-day range (5-min closes 4:00-20:00; range = wholeday_ranges rule-based high/low) ===')
for min_n in (0, 3):
    d5 = days5(t, min_n=min_n)
    j = d5.join(w[['wd_h', 'wd_l']], how='inner')
    j['pr'] = j.path / (j.wd_h - j.wd_l); j['pr_raw'] = j.path / (j.hh - j.ll)
    print('bars with >=', min_n, 'trades; sessions', len(j))
    if min_n == 0:
        for d in j.index[-6:]: print(d, f"path {j.loc[d,'path']:.2f} / range {j.loc[d,'wd_h']-j.loc[d,'wd_l']:.2f} ({j.loc[d,'wd_l']:.2f}-{j.loc[d,'wd_h']:.2f}) = {j.loc[d,'pr']:.2f}  (raw-bar range {j.loc[d,'hh']-j.loc[d,'ll']:.2f} -> {j.loc[d,'pr_raw']:.2f})")
    pr = j.pr.values
    print({n: round(pr[-n:].mean(), 2) for n in (20, 10, 5, 3)}, 'prev', round(pr[-2], 2), 'last', round(pr[-1], 2))
print('\n=== Option 3, whole day: trend efficiency on 8 pm prices; Choppiness Index on whole-day true ranges ===')
d5 = days5(t)
p8 = d5['last']  # last 5-min close before 20:00 (17:00 on the 27 Nov early close)
for n in (20, 10, 5, 3):
    s = p8.iloc[-n-1:].values; path = np.abs(np.diff(s)).sum()
    ww = w.iloc[-n:]; pc = w.c.iloc[-n-1:-1].values
    tr = np.maximum(ww.wd_h.values, pc) - np.minimum(ww.wd_l.values, pc)
    hh = max(ww.wd_h.max(), w.c.iloc[-n-1]); ll = min(ww.wd_l.min(), w.c.iloc[-n-1])
    print(f'{n}d: 8 pm {s[0]:.2f} ({p8.index[-n-1]}) -> {s[-1]:.2f}, net {s[-1]-s[0]:+.2f}, travel {path:.2f}, eff {abs(s[-1]-s[0])/path:.3f} | CHOP {100*np.log10(tr.sum()/(hh-ll))/np.log10(n):.1f} (sum TR {tr.sum():.2f}, range {ll:.2f}-{hh:.2f})')
for d in d5.index[-3:]:
    r = d5.loc[d]; print('single day', d, f"4 am {r.o:.2f} -> 8 pm {r['last']:.2f}, travel {r.path:.2f}, eff {abs(r['last']-r.o)/r.path:.3f}")
# ---- context
print('\n=== context, latest 20 sessions ===')
ovs, chops = [], []
for tk, g in W.groupby('ticker'):
    g = g.sort_values('session_date')
    if len(g) < 21: continue
    oo = [ovl(g.wd_h.iloc[i], g.wd_l.iloc[i], g.wd_h.iloc[i-1], g.wd_l.iloc[i-1]) for i in range(len(g)-20, len(g))]
    if np.isfinite(oo).all(): ovs.append(np.mean(oo))
    ww = g.iloc[-20:]; pc = g.c.iloc[-21:-1].values
    tr = np.maximum(ww.wd_h.values, pc) - np.minimum(ww.wd_l.values, pc); hh = max(ww.wd_h.max(), g.c.iloc[-21]); ll = min(ww.wd_l.min(), g.c.iloc[-21])
    if hh > ll: chops.append(100*np.log10(tr.sum()/(hh-ll))/np.log10(20))
print('whole-day overlap 20d, 350 names p10/p50/p90', np.round(np.percentile(ovs, [10, 50, 90]), 3))
print('whole-day CHOP 20d, 350 names p10/p50/p90', np.round(np.percentile(chops, [10, 50, 90]), 1))
prs, effs = [], []
for tk in P['M']:
    g = W[W.ticker == tk].set_index('session_date')
    d5k = days5(tk).join(g[['wd_h', 'wd_l']], how='inner')
    if len(d5k) < 21: continue
    prs.append((d5k.path / (d5k.wd_h - d5k.wd_l)).iloc[-20:].mean())
    s = d5k['last'].iloc[-21:].values; effs.append(abs(s[-1]-s[0]) / np.abs(np.diff(s)).sum())
print('whole-day path/range 20d, 60 names p10/p50/p90', np.round(np.percentile(prs, [10, 50, 90]), 2), 'n', len(prs))
print('whole-day trend efficiency (8 pm) 20d, 60 names p10/p50/p90', np.round(np.percentile(effs, [10, 50, 90]), 3))
# ---- persistence on the 60 names, 5-min bars, whole day vs regular, same dates
print('\n=== persistence, 60 names, 5-min bars May-Nov 2026, consecutive 20- and 5-session windows ===')
spy = days5('SPY'); cal = [d for d in spy.index if d <= END]
def series(tk, whole):
    d = days5(tk, lo=240 if whole else 570, hi=1200 if whole else 960).reindex(cal)
    h, l, last, path, o0 = d.hh.values.astype(float), d.ll.values.astype(float), d['last'].values.astype(float), d.path.values.astype(float), d.o.values.astype(float)
    ph, pl = np.r_[np.nan, h[:-1]], np.r_[np.nan, l[:-1]]
    rng = h - l
    ov = np.clip(np.minimum(h, ph) - np.maximum(l, pl), 0, None) / np.where(rng > 0, rng, np.nan)
    pr = path / np.where(rng > 0, rng, np.nan)
    pc = np.r_[np.nan, last[:-1]]
    tr = np.maximum(h, pc) - np.minimum(l, pc)
    return dict(ov=ov, pr=pr, last=last, h=h, l=l, tr=tr, atr=tr/pc)
SER = {(tk, wh): series(tk, wh) for tk in P['M'] for wh in (True, False)}
def wv(s, e, n, k):
    sl = slice(e-n+1, e+1)
    if k in ('ov', 'pr', 'atr'):
        x = s[k][sl]; return np.mean(x) if np.isfinite(x).all() else np.nan
    if k == 'eff':
        x = s['last'][e-n:e+1]; return abs(x[-1]-x[0]) / np.abs(np.diff(x)).sum() if np.isfinite(x).all() else np.nan
    if k == 'chop':
        tr = s['tr'][sl]; hh = max(np.max(s['h'][sl]), s['last'][e-n]); ll = min(np.min(s['l'][sl]), s['last'][e-n])
        return np.log10(tr.sum()/(hh-ll))/np.log10(n) if np.isfinite(tr).all() and hh > ll else np.nan
E = len(cal) - 1
for n in (20, 5):
    for k in ('atr', 'ov', 'pr', 'eff', 'chop'):
        out = []
        for whole in (True, False):
            rs = []; ends = list(range(E, 20, -n))
            for e2, e1 in zip(ends[:-1], ends[1:]):
                a = np.array([(wv(SER[(tk, whole)], e1, n, k), wv(SER[(tk, whole)], e2, n, k)) for tk in P['M']])
                a = a[np.isfinite(a).all(1)]
                if len(a) > 20: rs.append(spearmanr(a[:, 0], a[:, 1])[0])
            out.append(f"{'whole' if whole else 'regular'} {np.mean(rs):.2f} ({len(rs)} pairs)")
        print(n, k, ' | '.join(out))

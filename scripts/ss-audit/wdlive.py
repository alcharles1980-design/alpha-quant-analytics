# Independent recompute of the page's whole day so far at the page's own moment (its run time `at`), with the night job's code
# (wholeday/wholeday.py pages() and side()): extended 1-minute bars up to that minute, the tape for candidates, the night job's edge
# (the regular high / low; no regular session yet = no edge, every pre-market minute is a candidate), previous close from split,spin-off
# daily bars, regular range from the SIP snapshot's daily bar (the page's source while the session trades).
import os, sys, re, json, math, datetime as dt, requests
from lib import APP, ROOT; sys.path.insert(0, os.path.join(ROOT, 'wholeday'))
src = open(APP).read()
SBU = re.search(r"var SB_URL='([^']+)'", src).group(1); SBK = re.search(r"var SB_KEY='([^']+)'", src).group(1)
os.environ['SUPABASE_URL'] = SBU; os.environ['SUPABASE_KEY'] = SBK; os.environ['WHOLEDAY_LOCAL'] = '1'
import wholeday as WD
WD.load_keys()
page = json.load(open(sys.argv[1])); ctrl = len(sys.argv) > 2 and sys.argv[2] == 'raw'
L = page['wdl']; d = L['d']; at = dt.datetime.fromtimestamp(L['at'] / 1000, WD.UTC).astimezone(WD.ET)
z = at.replace(second=0, microsecond=0) - dt.timedelta(minutes=(1 if os.environ.get('ZBACK') else 0)); mins_now = at.hour * 60 + at.minute
tks = sorted(t for t, r in page['rows'].items() if r.get('wcsLive') or (r.get('wcsNote') or '').startswith('No trade yet'))
notr = {t for t, r in page['rows'].items() if (r.get('wcsNote') or '').startswith('No trade yet')}
# previous official close (split,spin-off) and the snapshot's regular range
pc = {}
for i in range(0, len(tks), 100):
    for s, b in WD.pages(f'{WD.DATA}/bars', dict(symbols=','.join(tks[i:i+100]), timeframe='1Day', start=(dt.date.fromisoformat(d) - dt.timedelta(days=10)).isoformat(),
                                                 end=d + 'T00:00:00Z', limit=10000, adjustment='split,spin-off', feed='sip'), 'bars'):
        if dt.datetime.fromisoformat(b['t'][:19] + '+00:00').astimezone(WD.ET).date().isoformat() < d: pc[s] = b['c']
reg = {}
if mins_now >= 570:
    for i in range(0, len(tks), 100):
        j = WD.aget(f'{WD.DATA}/snapshots', dict(symbols=','.join(tks[i:i+100]), feed='sip'))
        for s, v in (j.get('snapshots', j) or {}).items():
            db = (v or {}).get('dailyBar')
            if db and dt.datetime.fromisoformat(db['t'][:19] + '+00:00').astimezone(WD.ET).date().isoformat() == d: reg[s] = (db['h'], db['l'])
win = [(WD.et_at(d, 4, 0), min(WD.et_at(d, 9, 29), z)), (WD.et_at(d, 16, 0), min(WD.et_at(d, 19, 59), z))]
ext = {}
for i in range(0, len(tks), 50):
    for a, b2 in win:
        if b2 < a: continue
        for s, b in WD.pages(f'{WD.DATA}/bars', dict(symbols=','.join(tks[i:i+50]), timeframe='1Min', start=WD.iso(a), end=WD.iso(b2), limit=10000, adjustment='raw', feed='sip'), 'bars'):
            m = WD.et_min(b['t'])
            if 240 <= m < 1200 and not (570 <= m < 960): ext.setdefault(s, []).append((dt.datetime.fromisoformat(b['t'][:19] + '+00:00'), b))
import concurrent.futures as cf
def one(t):
    e = ext.get(t, []); p = pc.get(t)
    if p is None: return t, None
    rg = reg.get(t)
    if ctrl:   # positive control: the rule left out (raw bar extremes)
        hs = [b['h'] for _, b in e] + ([rg[0]] if rg else []); ls = [b['l'] for _, b in e] + ([rg[1]] if rg else [])
        hi = max(hs) if hs else p; lo = min(ls) if ls else p
    else:
        eh, el = (rg[0], rg[1]) if rg else (-math.inf, math.inf)
        h = WD.side(t, e, True, eh); l = WD.side(t, e, False, el)
        hi = h[0] if math.isfinite(h[0]) else p; lo = l[0] if math.isfinite(l[0]) else p
    return t, max(hi, p) - min(lo, p), p
res = {}
with cf.ThreadPoolExecutor(8) as ex:
    for t, *v in ex.map(one, tks): res[t] = v
n = bad = 0; ex_ = []
for t in tks:
    v = res.get(t); pr = page['rows'][t]
    if not v or v[0] is None: continue
    tr, p = v; pct = tr / p * 100; n += 1
    if t in notr:   # the page says no trade yet: the recompute must find no extended-hours bar up to the window end
        if ext.get(t) or not ctrl and False: bad += 1; ex_.append((t, 'page: no trade', len(ext.get(t, []))))
        continue
    if abs(pr['wcsd'] - tr) > 1e-6 * max(1, tr) or abs(pr['wcs'] - pct) > 1e-9 * max(1, pct): bad += 1; ex_.append((t, round(pr['wcsd'], 6), round(tr, 6)))
print(json.dumps(dict(no_trade_names=len(notr), session=d, page_time_et=at.strftime('%H:%M:%S'), window_end=z.strftime('%H:%M'), regular_from_snapshot=len(reg), compared=n, mismatches=bad,
                      examples=ex_[:6], control=ctrl)))

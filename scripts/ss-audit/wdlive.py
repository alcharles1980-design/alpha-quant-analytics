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
reg = {}; regchk = {}
if mins_now >= 570:
    fresh = {}
    for i in range(0, len(tks), 100):
        j = WD.aget(f'{WD.DATA}/snapshots', dict(symbols=','.join(tks[i:i+100]), feed='sip'))
        for s, v in (j.get('snapshots', j) or {}).items():
            db = (v or {}).get('dailyBar')
            if db and dt.datetime.fromisoformat(db['t'][:19] + '+00:00').astimezone(WD.ET).date().isoformat() == d: fresh[s] = (db['h'], db['l'])
    # Regular hours (1 Dec 2026): a snapshot fetched now is newer than the one the page used (the range only widens while the session
    # trades), so the first RTH run flagged 43 names that had made a new high or low in between. Use the page's own regular range
    # (L['rows'][t].regH/regL; check.py proves it equals the captured pull's daily bar) and check it two ways instead: inside the fresh
    # snapshot's range, and between the 1-minute regular bars before the page's pull and those up to its minute. REGSRC=fresh = old way.
    if os.environ.get('REGSRC') == 'fresh': reg = fresh
    else:
        reg = {t: (r['regH'], r['regL']) for t, r in (L.get('rows') or {}).items() if r and r.get('regH') is not None}
        out_fresh = [t for t, (h, l) in reg.items() if t in fresh and (fresh[t][0] < h - 1e-9 or fresh[t][1] > l + 1e-9)]
        # v764: regular minutes only. After the close the page's minute is in after-hours, and bars up to it widened the bounds with
        # after-hours prices (54 false "beyond" on 7 Dec at 18:43 ET); cap at the session's close (calendar, early closes included).
        cal = WD.aget(f'{WD.TRADING}/calendar', dict(start=d, end=d)); cl = (cal[0]['close'] if cal else '16:00')
        cl_m = int(cl[:2]) * 60 + int(cl[3:5]); cl_at = WD.et_at(d, int(cl[:2]), int(cl[3:5]))
        rb = {}
        for i in range(0, len(tks), 50):
            for s, b in WD.pages(f'{WD.DATA}/bars', dict(symbols=','.join(tks[i:i+50]), timeframe='1Min', start=WD.iso(WD.et_at(d, 9, 30)),
                                                         end=WD.iso(min(at.replace(second=0, microsecond=0), cl_at)), limit=10000, adjustment='raw', feed='sip'), 'bars'):
                m = WD.et_min(b['t'])
                if 570 <= m < cl_m: rb.setdefault(s, []).append((m, b['h'], b['l']))
        lo_m = (at - dt.timedelta(seconds=30)).hour * 60 + (at - dt.timedelta(seconds=30)).minute - 1   # completed before the page's pull (<=30 s before its run)
        inside = cent = beyond = 0; ex_b = []
        for t, (h, l) in reg.items():
            bs = rb.get(t)
            if not bs: continue
            hl = max(x[1] for x in bs if x[0] <= lo_m) if any(x[0] <= lo_m for x in bs) else None; hu = max(x[1] for x in bs)
            ll = min(x[2] for x in bs if x[0] <= lo_m) if any(x[0] <= lo_m for x in bs) else None; lu = min(x[2] for x in bs)
            okh = (hl is None or h >= hl - 1e-9) and h <= hu + 1e-9; okl = (ll is None or l <= ll + 1e-9) and l >= lu - 1e-9
            if okh and okl: inside += 1; continue
            dh = 0 if okh else max((hl - h) if hl is not None and h < hl else 0, h - hu); dl = 0 if okl else max((l - ll) if ll is not None and l > ll else 0, lu - l)
            if max(dh, dl) <= 0.0100001: cent += 1
            else: beyond += 1
            ex_b.append((t, h, hl, hu, l, ll, lu))
        regchk = dict(regular_source='page', fresh_snapshots=len(fresh), page_outside_fresh=len(out_fresh), fresh_wider=sum(1 for t in reg if t in fresh and fresh[t] != reg[t]),
                      minute_bounds=dict(inside=inside, off_by_a_cent=cent, beyond=beyond, names=[x[0] for x in ex_b], examples=ex_b[:4]))
win = [(WD.et_at(d, 4, 0), min(WD.et_at(d, 9, 29), z)), (WD.et_at(d, 16, 0), min(WD.et_at(d, 19, 59), z))]
# v779: since v766 a session from 7 Dec on includes the night from 9 pm ET the evening before (the night job's rule, its 9 pm burst
# skipped); without it this check read 0 for every name overnight (11 Dec 01:22 ET: 163 false mismatches)
NIGHT = d >= WD.NIGHT_FROM; prev = (dt.date.fromisoformat(d) - dt.timedelta(days=1)).isoformat()
n0, n1 = WD.et_at(prev, 21, 0), WD.et_at(d, 4, 0)
if NIGHT: win = [(n0, min(WD.et_at(d, 3, 59), z))] + win
ext = {}
for i in range(0, len(tks), 50):
    for a, b2 in win:
        if b2 < a: continue
        for s, b in WD.pages(f'{WD.DATA}/bars', dict(symbols=','.join(tks[i:i+50]), timeframe='1Min', start=WD.iso(a), end=WD.iso(b2), limit=10000, adjustment='raw', feed='sip'), 'bars'):
            m = WD.et_min(b['t']); tb = dt.datetime.fromisoformat(b['t'][:19] + '+00:00')
            if (tb >= n1 and 240 <= m < 1200 and not (570 <= m < 960)) or (NIGHT and n0 <= tb < n1): ext.setdefault(s, []).append((tb, b))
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
        bu = n0.astimezone(WD.UTC) if NIGHT else None; op = WD.et_at(d, 9, 30)
        h = WD.side(t, e, True, eh, op, bu); l = WD.side(t, e, False, el, op, bu)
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
                      examples=ex_[:6], control=ctrl, **regchk)))

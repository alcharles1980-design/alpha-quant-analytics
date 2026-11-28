"""5-minute SIP bars (adjustment=raw, to match the night job's raw ranges), 4:00-20:00 ET, 1 May - 27 Nov 2026, every list name;
reduced per name and ET day to: first open, last close, path of closes, high, low, bar count; for the whole day (4:00-20:00) and the
regular session (9:30 to the calendar close). Keys from get_app_client_keys, in memory only."""
import os, sys, re, json, datetime as dt, concurrent.futures as cf
sys.path.insert(0, '/home/claude/alpha-quant-analytics/wholeday')
src = open('/home/claude/alpha-quant-analytics/app_v739.jsx').read()
os.environ['SUPABASE_URL'] = re.search(r"var SB_URL='([^']+)'", src).group(1)
os.environ['SUPABASE_KEY'] = re.search(r"var SB_KEY='([^']+)'", src).group(1)
os.environ['WHOLEDAY_LOCAL'] = '1'
import wholeday as wd
from zoneinfo import ZoneInfo
ET = ZoneInfo('America/New_York')
OUT = sys.argv[1]
wd.load_keys()
tickers = wd.universe()
cal = {c['date']: int(c['close'][:2]) * 60 + int(c['close'][3:5]) for c in wd.aget(f'{wd.TRADING}/calendar', dict(start='2026-05-01', end='2026-11-27'))}
def reduce(sym, bars):
    days = {}
    for b in bars:
        x = dt.datetime.fromisoformat(b['t'][:19] + '+00:00').astimezone(ET); d = x.date().isoformat()
        if d not in cal: continue
        m = x.hour * 60 + x.minute
        if not (240 <= m < 1200): continue
        days.setdefault(d, []).append((m, b))
    out = {}
    for d, L in days.items():
        L.sort(key=lambda z: z[0]); cm = cal[d]
        rec = {}
        for k, sel in (('wd', [b for m, b in L]), ('reg', [b for m, b in L if 570 <= m < cm])):   # whole day = 4:00-20:00, as the night job
            if not sel: continue
            cl = [b['c'] for b in sel]
            path = abs(cl[0] - sel[0]['o']) + sum(abs(cl[i] - cl[i - 1]) for i in range(1, len(cl)))
            rec[k] = dict(o=sel[0]['o'], last=cl[-1], path=path, h=max(b['h'] for b in sel), l=min(b['l'] for b in sel), n=len(sel),
                          tr=sum(b.get('n', 0) for b in sel))
        out[d] = rec
    return out
def chunk(syms):
    res = {}
    rows = wd.pages(f'{wd.DATA}/bars', dict(symbols=','.join(syms), timeframe='5Min', start='2026-05-01T08:00:00Z', end='2026-11-28T01:00:00Z',
                                          limit=10000, adjustment='raw', feed='sip'), 'bars')
    by = {}
    for s, b in rows: by.setdefault(s, []).append(b)
    for s, bb in by.items(): res[s] = reduce(s, bb)
    return res
chunks = [tickers[i:i + 4] for i in range(0, len(tickers), 4)]
allr = {}
with cf.ThreadPoolExecutor(6) as ex:
    for k, r in enumerate(ex.map(chunk, chunks)):
        allr.update(r)
        if k % 10 == 0: print('chunk', k + 1, 'of', len(chunks), 'names so far', len(allr), 'requests', wd.STATS['req'], flush=True)
json.dump(allr, open(OUT, 'w'))
print('DONE names', len(allr), 'name-days', sum(len(v) for v in allr.values()), 'requests', wd.STATS['req'], flush=True)

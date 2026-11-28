"""Option 2 with a minimum swing: re-fetch 5-min SIP bars (raw) 4:00-20:00 ET, 1 May - 27 Nov 2026, and per name-day sum only the
legs of a zigzag that reverses after a move of at least THR (0 = every 5-minute change, the original path). Output per name-day:
swing path and number of legs, for each threshold."""
import os, sys, re, json, datetime as dt, concurrent.futures as cf
sys.path.insert(0, '/home/claude/alpha-quant-analytics/wholeday')
src = open('/home/claude/alpha-quant-analytics/app_v739.jsx').read()
os.environ['SUPABASE_URL'] = re.search(r"var SB_URL='([^']+)'", src).group(1)
os.environ['SUPABASE_KEY'] = re.search(r"var SB_KEY='([^']+)'", src).group(1)
os.environ['WHOLEDAY_LOCAL'] = '1'
import wholeday as wd
from zoneinfo import ZoneInfo
ET = ZoneInfo('America/New_York'); OUT = sys.argv[1]
THRS = (0.0, 0.001, 0.0025, 0.005)
wd.load_keys(); tickers = wd.universe()
cal = set(c['date'] for c in wd.aget(f'{wd.TRADING}/calendar', dict(start='2026-05-01', end='2026-11-27')))
def zig(px, thr):
    """Sum of zigzag legs and leg count. A leg ends when price moves back from the leg's extreme by at least thr x extreme."""
    if thr == 0:
        return sum(abs(px[i] - px[i - 1]) for i in range(1, len(px))), None
    piv = px[0]; ext = px[0]; d = 0; total = 0.0; legs = 0
    for p in px[1:]:
        if d == 0:
            if p >= piv * (1 + thr): d = 1; ext = p
            elif p <= piv * (1 - thr): d = -1; ext = p
            continue
        if (d == 1 and p > ext) or (d == -1 and p < ext): ext = p; continue
        if (d == 1 and p <= ext * (1 - thr)) or (d == -1 and p >= ext * (1 + thr)):
            total += abs(ext - piv); legs += 1; piv = ext; ext = p; d = -d
    if d != 0: total += abs(ext - piv); legs += 1          # the leg still open at the end of the day
    return total, legs
def chunk(syms):
    rows = wd.pages(f'{wd.DATA}/bars', dict(symbols=','.join(syms), timeframe='5Min', start='2026-05-01T08:00:00Z', end='2026-11-28T01:00:00Z',
                                          limit=10000, adjustment='raw', feed='sip'), 'bars')
    by = {}
    for s, b in rows:
        x = dt.datetime.fromisoformat(b['t'][:19] + '+00:00').astimezone(ET); d = x.date().isoformat(); m = x.hour * 60 + x.minute
        if d in cal and 240 <= m < 1200: by.setdefault(s, {}).setdefault(d, []).append((m, b))
    out = {}
    for s, days in by.items():
        for d, L in days.items():
            L.sort(key=lambda z: z[0]); px = [L[0][1]['o']] + [b['c'] for _, b in L]
            out.setdefault(s, {})[d] = {str(t): zig(px, t) for t in THRS}
    return out
allr = {}
with cf.ThreadPoolExecutor(6) as ex:
    for r in ex.map(chunk, [tickers[i:i + 4] for i in range(0, len(tickers), 4)]): allr.update(r)
json.dump(allr, open(OUT, 'w'))
print('DONE names', len(allr), 'name-days', sum(len(v) for v in allr.values()), 'requests', wd.STATS['req'], flush=True)

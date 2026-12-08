from common import *
from p2 import tape, bars
from p3 import ts
from datetime import datetime, timezone
from zoneinfo import ZoneInfo
ET=ZoneInfo('America/New_York')
syms=['NVDA','AAPL','SOXL','SPY','F']
st,j=g('/v2/stocks/snapshots',symbols=','.join(syms),feed='sip')
for s in syms:
    x=j[s]; d=x.get('dailyBar') or {}; p=x.get('prevDailyBar') or {}; m=x.get('minuteBar') or {}
    print(f"{s:5} dailyBar t={d.get('t')} o={d.get('o')} h={d.get('h')} l={d.get('l')} c={d.get('c')} v={d.get('v')} n={d.get('n')} | prev t={p.get('t')} c={p.get('c')} v={p.get('v')} | minute t={m.get('t')}")
print()
# finished daily bar for Mon 7 Dec vs minute-bar sums by window
for s in ['NVDA','AAPL','SOXL']:
    _,db=bars(s,'sip','2026-12-03T00:00:00Z','2026-12-08T00:00:00Z','1Day')
    _,mb=bars(s,'sip','2026-12-06T23:00:00Z','2026-12-08T07:00:00Z','1Min')
    def win(a,b):
        A=ts(a); B=ts(b); xs=[x for x in mb if A<=ts(x['t'])<B]
        return dict(v=sum(x['v'] for x in xs), n=sum(x['n'] for x in xs), h=max((x['h'] for x in xs),default=None), l=min((x['l'] for x in xs),default=None))
    night=win('2026-12-07T02:00:00Z','2026-12-07T09:00:00Z')   # Sun 21:00 - Mon 04:00
    pre=win('2026-12-07T09:00:00Z','2026-12-07T14:30:00Z')
    reg=win('2026-12-07T14:30:00Z','2026-12-07T21:00:00Z')
    post=win('2026-12-07T21:00:00Z','2026-12-08T01:00:00Z')
    for x in db[-3:]:
        print(s,'1Day',x['t'][:10],'v',x['v'],'n',x['n'],'h',x['h'],'l',x['l'])
    print('   minute sums Mon7: night',night,'\n   pre',pre,'\n   reg',reg,'\n   post',post)
    print('   4am-8pm v',pre['v']+reg['v']+post['v'],' night+4-8 v',night['v']+pre['v']+reg['v']+post['v'])

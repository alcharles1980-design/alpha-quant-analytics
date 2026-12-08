from common import *
from p2 import tape, bars
from p3 import ts
import collections
from datetime import datetime,timezone
# 1) Late reports at 21:00: exact seconds, and are they all BOATS-matchable?
sym='NVDA'
_,b=tape(sym,'boats','2026-12-08T01:00:00Z','2026-12-08T02:00:00Z')
_,s=tape(sym,'sip','2026-12-08T02:00:00Z','2026-12-08T02:01:00Z')
bk=collections.Counter((t['p'],t['s']) for t in b)
lat=[]
for t in s:
    k=(t['p'],t['s'])
    if t['x']=='D' and bk[k]>0: bk[k]-=1; lat.append(ts(t['t'])-ts('2026-12-08T02:00:00Z'))
lat.sort(); print('21:00 late BOATS reports: n',len(lat),'second range',round(lat[0],3),round(lat[-1],3),'p50',round(lat[len(lat)//2],3))
ex=collections.Counter((t['x'], int(ts(t['t'])-ts('2026-12-08T02:00:00Z'))//5*5) for t in s)
print('SIP 21:00 minute prints by venue and 5-s bucket:',sorted(ex.items())[:24])
# 2) Old regime: 04:00 batch on Thu 4 Dec. Range of the 04:00 bar vs the night's BOATS range and vs the 04:01-04:10 trading
for sym in ['NVDA','SOXL','AAPL']:
    _,nb=bars(sym,'boats','2026-12-04T01:00:00Z','2026-12-04T08:59:00Z')
    _,pm=bars(sym,'sip','2026-12-04T09:00:00Z','2026-12-04T09:10:00Z')
    nh=max(x['h'] for x in nb) if nb else None; nl=min(x['l'] for x in nb) if nb else None
    print(sym,'night BOATS range',nl,nh,'| SIP 04:00 bar',[(x['t'][11:16],x['l'],x['h'],x['n']) for x in pm[:3]],'| 04:02-04:10 range',min(x['l'] for x in pm[2:]),max(x['h'] for x in pm[2:]))

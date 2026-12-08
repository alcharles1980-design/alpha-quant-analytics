from common import *
from p2 import tape, bars
import collections
for sym in ['NVDA','SOXL','AAPL','SOFI']:
    a,z='2026-12-08T06:00:00Z','2026-12-08T06:10:00Z'
    _,tt=tape(sym,'sip',a,z); _,bb=bars(sym,'sip',a,'2026-12-08T06:09:00Z')
    c=collections.Counter(t['t'][:16] for t in tt)
    diffs=[(b['t'][11:16],b['n'],c.get(b['t'][:16],0)) for b in bb]
    exact=sum(1 for _,x,y in diffs if x==y)
    print(sym,'minutes',len(diffs),'bar n == tape count on',exact,' sum bars',sum(x for _,x,_ in diffs),'sum tape',sum(y for _,_,y in diffs))

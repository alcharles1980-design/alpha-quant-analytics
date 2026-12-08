from common import *
from p2 import tape, bars
import collections, bisect
from datetime import datetime, timezone
def ts(t): 
    s=t.replace('Z','')
    a,_,f=s.partition('.')
    return datetime.fromisoformat(a).replace(tzinfo=timezone.utc).timestamp()+float('0.'+(f or '0'))
if __name__=="__main__":
 for sym in ["NVDA","AAPL","AMZN"]:
     a,b='2026-12-07T04:00:00Z','2026-12-07T04:30:00Z'   # Sun 23:00-23:30 ET
     _,bt=tape(sym,'boats',a,'2026-12-07T04:35:00Z')
     _,st=tape(sym,'sip',a,'2026-12-07T04:35:00Z')
     bt=[t for t in bt if ts(t['t'])<ts(b)]
     D=[t for t in st if t['x']=='D']
     idx=collections.defaultdict(list)
     for t in D: idx[(t['p'],t['s'])].append(ts(t['t']))
     for k in idx: idx[k].sort()
     lags=[]; miss=0; used=collections.Counter()
     for t in bt:
         k=(t['p'],t['s']); T=ts(t['t']); L=idx.get(k,[])
         i=bisect.bisect_left(L,T-0.001)
         if i<len(L) and L[i]-T<5: lags.append(L[i]-T); L.pop(i)
         else: miss+=1
     lags.sort()
     cond=collections.Counter(tuple(t['c']) for t in st[:5000])
     print(sym,'boats',len(bt),'matched in SIP D within 5s',len(lags),'missed',miss,
           'lag med %.3fs p90 %.3fs'%(lags[len(lags)//2],lags[int(len(lags)*.9)]) if lags else '')
     print('   sip conditions', cond.most_common(6))

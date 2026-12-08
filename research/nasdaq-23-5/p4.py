from common import *
from p2 import tape, bars
from p3 import ts
import collections
from datetime import datetime, timezone
from zoneinfo import ZoneInfo
ET=ZoneInfo('America/New_York')
def etm(t): return datetime.fromtimestamp(ts(t),timezone.utc).astimezone(ET)
# 1) Do 20:00-21:00 BOATS prints show up on SIP later (batch at 21:00 or 04:00)?
sym='NVDA'
_,b=tape(sym,'boats','2026-12-08T01:00:00Z','2026-12-08T02:00:00Z')
keys=collections.Counter((t['p'],t['s']) for t in b)
for wn,(a,z) in {'21:00-21:10':('2026-12-08T02:00:00Z','2026-12-08T02:10:00Z')}.items():
    _,s=tape(sym,'sip',a,z)
    D=[t for t in s if t['x']=='D']
    per=collections.Counter(etm(t['t']).strftime('%H:%M') for t in D)
    print('SIP D prints by minute', wn, sorted(per.items())[:12])
    c=collections.Counter((t['p'],t['s']) for t in D)
    print('  boats 20-21 prints',len(b),'; of their (price,size) pairs found in SIP D 21:00-21:10:',sum(min(n,c[k]) for k,n in keys.items()))
# check the 04:00 report batch for Monday 20:00-21:00 later? (not yet) ; check Sunday 20-21 prints in Monday 04:00 batch
_,b0=tape(sym,'boats','2026-12-07T01:00:00Z','2026-12-07T02:00:00Z')
k0=collections.Counter((t['p'],t['s']) for t in b0)
for a,z in [('2026-12-07T02:00:00Z','2026-12-07T02:05:00Z'),('2026-12-07T09:00:00Z','2026-12-07T09:10:00Z'),('2026-12-07T08:55:00Z','2026-12-07T09:00:00Z')]:
    _,s=tape(sym,'sip',a,z); D=[t for t in s if t['x']=='D']
    c=collections.Counter((t['p'],t['s']) for t in D)
    print('Sun 20-21 boats prints',len(b0),'pairs in SIP D',a,'-',z,':',sum(min(n,c[k]) for k,n in k0.items()), 'D prints',len(D))
# 2) SIP 1-min bars overnight: exist? n vs tape count
st,bb=bars(sym,'sip','2026-12-07T04:00:00Z','2026-12-07T04:30:00Z')
_,tt=tape(sym,'sip','2026-12-07T04:00:00Z','2026-12-07T04:30:00Z')
print('SIP 1Min bars 23:00-23:30 Sun:',len(bb),'sum n',sum(x['n'] for x in bb),'tape count',len(tt),'sum v',sum(x['v'] for x in bb),'tape v',sum(t['s'] for t in tt))
st,bb=bars(sym,'boats','2026-12-07T04:00:00Z','2026-12-07T04:30:00Z')
print('BOATS 1Min bars same window:',len(bb),'sum n',sum(x['n'] for x in bb),'sum v',sum(x['v'] for x in bb))

from common import *
from p2 import tape, bars
from p3 import ts
import collections
sym='NVDA'
_,b=tape(sym,'boats','2026-12-08T01:00:00Z','2026-12-08T02:00:00Z')
print('BOATS 20-21 Mon: n',len(b),'price range',min(t['p'] for t in b),max(t['p'] for t in b))
_,s=tape(sym,'sip','2026-12-08T02:00:00Z','2026-12-08T02:01:00Z')
bk=collections.Counter((t['p'],t['s']) for t in b)
late=[];live=[]
for t in s:
    k=(t['p'],t['s'])
    if t['x']=='D' and bk[k]>0: bk[k]-=1; late.append(t)
    else: live.append(t)
print('SIP 21:00 minute prints',len(s),'matched to 20-21 BOATS',len(late))
print('  conditions of the late batch',collections.Counter(tuple(t['c']) for t in late).most_common(5))
print('  conditions of the rest      ',collections.Counter(tuple(t['c']) for t in live).most_common(5))
print('  late price range',min(t['p'] for t in late),max(t['p'] for t in late),' rest range',min(t['p'] for t in live),max(t['p'] for t in live))
_,mb=bars(sym,'sip','2026-12-08T02:00:00Z','2026-12-08T02:02:00Z')
print('SIP 1Min bars 21:00,21:01,21:02',[(x['t'][11:16],x['o'],x['h'],x['l'],x['c'],x['n'],x['v']) for x in mb])
# pre-market 04:00 minute old vs new
for d in ['2026-12-03','2026-12-04','2026-12-07','2026-12-08']:
    _,mb=bars(sym,'sip',d+'T09:00:00Z',d+'T09:02:00Z')
    print('premarket 04:00-04:02',d,[(x['t'][11:16],x['n'],x['v']) for x in mb])

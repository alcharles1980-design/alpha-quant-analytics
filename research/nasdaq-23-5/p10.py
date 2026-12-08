from common import *
from p3 import ts
import bisect
L=[('ARM',159.30,'2026-12-07T02:45:32Z'),('BE',214.71,'2026-12-07T02:24:41Z'),('TSM',346.85,'2026-12-08T02:31:55Z'),('NVDA',134.07,'2026-12-08T06:59:59Z'),
   ('PLTR',176.51,'2026-12-07T02:32:14Z'),('CRWD',268.99,'2026-12-07T02:17:22Z'),('BABA',87.42,'2026-12-08T03:06:58Z'),('NBIS',97.26,'2026-12-08T05:07:45Z'),('SMCI',24.33,'2026-12-07T03:46:04Z'),('RKLB',55.74,'2026-12-07T06:12:23Z')]
for sym,px,t in L:
    T=ts(t)
    from datetime import datetime,timezone
    a=datetime.fromtimestamp(T-60,timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'); z=datetime.fromtimestamp(T+5,timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    out={}
    for feed in ['sip','boats']:
        st,j=g(f'/v2/stocks/{sym}/quotes',feed=feed,start=a,end=z,limit=10000)
        q=[x for x in (j.get('quotes') or []) if ts(x['t'])<=T]
        out[feed]=q[-1] if q else None
    s,b=out['sip'],out['boats']
    def pos(q): 
        return None if not q or q['ap']<=q['bp'] else round((px-q['bp'])/(q['ap']-q['bp']),2)
    print(f"{sym:5} {px}: SIP NBBO {s and (s['bp'],s['ap'])} pos {pos(s)} | BOATS {b and (b['bp'],b['ap'])} pos {pos(b)}")

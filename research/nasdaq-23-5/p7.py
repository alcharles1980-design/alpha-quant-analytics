from common import *
from p3 import ts
import time
from datetime import datetime,timezone
for k in range(2):
    now=time.time()
    out=[]
    for feed in ['boats','overnight','sip']:
        st,j=g('/v2/stocks/trades/latest',symbols='NVDA,TSLA,SPY',feed=feed)
        st2,q=g('/v2/stocks/quotes/latest',symbols='NVDA,TSLA,SPY',feed=feed)
        out.append(feed+': '+'; '.join(f"{s} T{round(now-ts(t['t']))}s@{t['p']} Q{round(now-ts(q['quotes'][s]['t']))}s {q['quotes'][s]['bp']}/{q['quotes'][s]['ap']}" for s,t in j['trades'].items()))
    print('\n'.join(out)); print()
    time.sleep(20) if k==0 else None
# historical overnight feed?
st,j=g('/v2/stocks/NVDA/trades',feed='overnight',start='2026-12-08T07:00:00Z',limit=5)
print('historical feed=overnight', st, str(j)[:200])
st,j=g('/v2/stocks/NVDA/bars',feed='boats',timeframe='1Day',start='2026-12-03T00:00:00Z')
print('boats 1Day', st, [(b['t'][:10],b['v'],b['n']) for b in j.get('bars',[])])

from common import *
from p2 import bars
for sym in ['NVDA','AAPL','SOXL','TSLA','SPY','AMZN']:
    row=[]
    for d in ['2026-12-01','2026-12-02','2026-12-03','2026-12-04','2026-12-07']:
        _,mb=bars(sym,'sip',d+'T09:00:00Z',d+'T14:29:00Z')
        n=sum(x['n'] for x in mb); v=sum(x['v'] for x in mb)
        b=[x for x in mb if x['t'][11:16] in ('09:00','09:01')]
        row.append(f"{d[5:]} pre n={n:,} 04:00-01 share n={sum(x['n'] for x in b)/n:.0%} v={sum(x['v'] for x in b)/v:.0%}")
    print(sym,' | '.join(row))

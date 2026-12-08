from common import *
import collections
from datetime import datetime, timezone
from zoneinfo import ZoneInfo
ET=ZoneInfo('America/New_York')
def tape(sym, feed, start, end):
    out=[]; tok=None
    for _ in range(60):
        p=dict(start=start,end=end,feed=feed,limit=10000)
        if tok: p['page_token']=tok
        st,j=g(f'/v2/stocks/{sym}/trades',**p)
        if st!=200: return st, j
        out+=j.get('trades') or []
        tok=j.get('next_page_token')
        if not tok: break
    return 200,out
def bars(sym, feed, start, end, tf='1Min'):
    out=[]; tok=None
    for _ in range(30):
        p=dict(start=start,end=end,feed=feed,timeframe=tf,limit=10000,adjustment='raw')
        if tok: p['page_token']=tok
        st,j=g(f'/v2/stocks/{sym}/bars',**p)
        if st!=200: return st,j
        out+=j.get('bars') or []
        tok=j.get('next_page_token')
        if not tok: break
    return 200,out
# Sunday night session 6->7 Dec: 21:00 ET Sun = 02:00Z Mon; to 04:00 ET Mon = 09:00Z
# also 20:00-21:00 Mon 7 Dec ET = 01:00-02:00Z Tue 8
wins={'sun_night 21:00-04:00':('2026-12-07T02:00:00Z','2026-12-07T09:00:00Z'),
      'mon 20:00-21:00 gap':('2026-12-08T01:00:00Z','2026-12-08T02:00:00Z'),
      'mon night 21:00-now':('2026-12-08T02:00:00Z','2026-12-08T07:10:00Z'),
      'sun 20:00-21:00':('2026-12-07T01:00:00Z','2026-12-07T02:00:00Z')}
if __name__=="__main__":
 for sym in ["NVDA","AAPL","SOXL"]:
     for wn,(a,b) in wins.items():
         res={}
         for feed in ['sip','boats']:
             st,tr=tape(sym,feed,a,b)
             if st!=200: res[feed]=f'ERR {st} {str(tr)[:120]}'; continue
             ex=collections.Counter(t['x'] for t in tr)
             sh=collections.Counter(); 
             for t in tr: sh[t['x']]+=t['s']
             res[feed]=(len(tr), sum(t['s'] for t in tr), dict(ex.most_common(8)), dict(sh.most_common(6)))
         print(sym, wn)
         for f,v in res.items(): print('   ',f, v)

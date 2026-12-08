# Rebuild a SIP 1-minute bar from the tape, to replace the 21:00 ET minute without the 8-9 pm burst (cycles kit).
# Calibration: the rule must reproduce Alpaca's own SIP minute bars on ordinary night minutes.
from common import *
import collections, itertools
EXCL_PX = set('B C G H I M N P Q R U V W Z 4 7 9'.split())   # candidate: conditions that do not update high / low / last
def pull(syms,feed,a,b):
    res=collections.defaultdict(list);tok=None
    while True:
        p=dict(symbols=','.join(syms),start=a,end=b,feed=feed,limit=10000)
        if tok:p['page_token']=tok
        s,j=g('/v2/stocks/trades',**p); assert s==200,j
        for k,v in (j.get('trades') or {}).items(): res[k]+=v
        tok=j.get('next_page_token')
        if not tok:break
    return res
def bars(syms,a,b):
    res=collections.defaultdict(list);tok=None
    while True:
        p=dict(symbols=','.join(syms),start=a,end=b,feed='sip',timeframe='1Min',limit=10000,adjustment='raw')
        if tok:p['page_token']=tok
        s,j=g('/v2/stocks/bars',**p)
        for k,v in (j.get('bars') or {}).items(): res[k]+=v
        tok=j.get('next_page_token')
        if not tok:break
    return res
def rebuild(tr, excl):
    px=[t for t in tr if not (set(t.get('c') or [])-{' ','@','F'} & excl)]
    v=sum(t['s'] for t in tr); n=len(tr)
    if not px: return dict(o=None,h=None,l=None,c=None,v=v,n=n)
    return dict(o=px[0]['p'],h=max(t['p'] for t in px),l=min(t['p'] for t in px),c=px[-1]['p'],v=v,n=n)
if __name__=='__main__':
    syms=['NVDA','SOXL','AAPL','TSLA','AMZN','PLTR','SMCI','MU']
    for a in ['2026-12-08T02:01:00Z','2026-12-08T02:05:00Z','2026-12-08T04:30:00Z','2026-12-08T07:10:00Z']:
        b=a[:14]+'%02d'%(int(a[14:16])+1)+':00Z'
        T=pull(syms,'sip',a,b); B=bars(syms,a,a[:14]+'%02d'%(int(a[14:16]))+':00Z')
        for s in syms:
            bb=[x for x in B.get(s,[]) if x['t'][:16]==a[:16]]
            tr=sorted(T.get(s,[]),key=lambda t:t['t'])
            for name,ex in [('excl',EXCL_PX),('excl-noI',EXCL_PX-{'I'}),('none',set())]:
                r=rebuild(tr,ex)
                ref=bb[0] if bb else None
                ok=ref and all(abs((r[k] or 0)-ref[k])<1e-9 for k in 'ohlcv') and r['n']==ref['n']
                if name=='excl' or not ok: print(a[11:16],s,name,'OK' if ok else 'DIFF', {k:r[k] for k in 'ohlcvn'}, ref and {k:ref[k] for k in 'ohlcvn'})

from common import *
import time, concurrent.futures as cf
uni=[]
for off in range(0,40000,1000):
    r=requests.get(SBU+'/rest/v1/market_universe_full?select=ticker&type=in.(CS,ADRC,ETF)&order=ticker',headers={**H,'Range':f'{off}-{off+999}','Range-Unit':'items'}).json()
    uni+= [x['ticker'] for x in r]
    if len(r)<1000: break
print('universe',len(uni))
def run(B, start, end, tf='1Hour'):
    t0=time.time(); calls=0; rows=0; syms=set(); maxpages=0; last={}
    def one(chunk):
        nonlocal_rows=[]; tok=None; c=0; pages=0
        while True:
            p=dict(symbols=','.join(chunk),timeframe=tf,start=start,end=end,limit=10000,feed='sip',adjustment='raw')
            if tok: p['page_token']=tok
            st,j=g('/v2/stocks/bars',**p); c+=1; pages+=1
            if st!=200: return c,pages,[],str(j)[:100]
            for s,bs in (j.get('bars') or {}).items(): nonlocal_rows.append((s,bs))
            tok=j.get('next_page_token')
            if not tok: break
        return c,pages,nonlocal_rows,None
    chunks=[uni[i:i+B] for i in range(0,len(uni),B)]
    with cf.ThreadPoolExecutor(4) as ex:
        for c,pg,rs,err in ex.map(one,chunks):
            calls+=c; maxpages=max(maxpages,pg)
            if err: print('ERR',err)
            for s,bs in rs:
                syms.add(s); rows+=len(bs); last[s]=bs[-1]['t']
    print(f'B={B} {tf} calls {calls} max pages/chunk {maxpages} rows {rows} names {len(syms)} {time.time()-t0:.1f}s; latest bar stamps', sorted(set(last.values()))[-3:])
run(800,'2026-12-08T02:00:00Z','2026-12-08T08:59:59Z')

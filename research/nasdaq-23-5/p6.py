from common import *
import collections
names=[r['ticker'] for r in requests.get(SBU+'/rest/v1/stock_selection_names?select=ticker',headers=H).json()]
print('names',len(names))
def mbars(feed,start,end,tf):
    agg=collections.defaultdict(lambda: dict(v=0,n=0,dv=0.0))
    for i in range(0,len(names),100):
        tok=None
        for _ in range(50):
            p=dict(symbols=','.join(names[i:i+100]),start=start,end=end,feed=feed,timeframe=tf,limit=10000,adjustment='raw')
            if tok: p['page_token']=tok
            st,j=g('/v2/stocks/bars',**p)
            if st!=200: print('ERR',st,str(j)[:200]); break
            for s,bs in (j.get('bars') or {}).items():
                for b in bs: a=agg[s]; a['v']+=b['v']; a['n']+=b['n']; a['dv']+=b['v']*b['vw']
            tok=j.get('next_page_token')
            if not tok: break
    return agg
import json
res={}
for wn,(a,b) in {'sun_night':('2026-12-07T02:00:00Z','2026-12-07T08:59:59Z'),'mon_night_sofar':('2026-12-08T02:00:00Z','2026-12-08T07:00:00Z'),'mon_20_21':('2026-12-08T01:00:00Z','2026-12-08T01:59:59Z'),
                 'thu_night_old':('2026-12-04T01:00:00Z','2026-12-04T08:59:59Z')}.items():
    S=mbars('sip',a,b,'1Hour'); B=mbars('boats',a,b,'1Hour')
    sdv=sum(x['dv'] for x in S.values()); bdv=sum(x['dv'] for x in B.values())
    noB=[s for s in names if S.get(s,{}).get('dv',0)>1e5 and B.get(s,{}).get('dv',0)==0]
    print(f"{wn}: SIP $ {sdv/1e6:,.0f}m in {sum(1 for x in S.values() if x['v'])} names; BOATS $ {bdv/1e6:,.0f}m in {sum(1 for x in B.values() if x['v'])} names; BOATS/SIP {bdv/sdv if sdv else float('nan'):.3f}")
    print('   names with >$100k on SIP but 0 on BOATS:',len(noB), noB[:25])
    res[wn]={'S':{k:dict(v) for k,v in S.items()},'B':{k:dict(v) for k,v in B.items()}}
json.dump(res,open('p6.json','w'))

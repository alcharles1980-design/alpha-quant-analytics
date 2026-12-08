from common import *
import collections, sys
sd=sys.argv[1]; a,z=sys.argv[2],sys.argv[3]
rows=requests.get(SBU+f'/rest/v1/overnight_actives?session_date=eq.{sd}&select=ticker,trades,volume,open,high,low,close,vwap&order=trades.desc&limit=120',headers=H).json()
names=[r['ticker'] for r in rows]
agg={}
for i in range(0,len(names),50):
    tok=None
    while True:
        p=dict(symbols=','.join(names[i:i+50]),timeframe='1Min',start=a,end=z,feed='sip',adjustment='raw',limit=10000)
        if tok:p['page_token']=tok
        st,j=g('/v2/stocks/bars',**p)
        for s,bs in (j.get('bars') or {}).items():
            for b in bs:
                x=agg.setdefault(s,dict(n=0,v=0,h=-1,l=1e18,o=None,c=None,dv=0.0,t0='9',t1=''))
                x['n']+=b['n'];x['v']+=b['v'];x['h']=max(x['h'],b['h']);x['l']=min(x['l'],b['l']);x['dv']+=b['v']*b['vw']
                if b['t']<x['t0']:x['t0']=b['t'];x['o']=b['o']
                if b['t']>=x['t1']:x['t1']=b['t'];x['c']=b['c']
        tok=j.get('next_page_token')
        if not tok:break
bad=0
for r in rows:
    x=agg.get(r['ticker'])
    if not x: print('missing',r['ticker']); bad+=1; continue
    ok = x['n']==r['trades'] and x['v']==r['volume'] and abs(x['h']-float(r['high']))<1e-9 and abs(x['l']-float(r['low']))<1e-9 and abs(x['o']-float(r['open']))<1e-9 and abs(x['c']-float(r['close']))<1e-9 and abs(x['dv']/x['v']/float(r['vwap'])-1)<1e-3
    if not ok:
        bad+=1
        if bad<=8: print(r['ticker'],'table',r['trades'],r['volume'],r['open'],r['high'],r['low'],r['close'],r['vwap'],'| 1-min',x['n'],x['v'],x['o'],x['h'],x['l'],x['c'],round(x['dv']/x['v'],4))
print(sd,'checked',len(rows),'mismatch',bad)

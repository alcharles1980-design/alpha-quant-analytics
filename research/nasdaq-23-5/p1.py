from common import *
from datetime import datetime, timezone
from zoneinfo import ZoneInfo
ET=ZoneInfo('America/New_York')
syms='AAPL,NVDA,TSLA,SPY,SOXL,AMZN,F,QQQ'
def et(t):
    if not t: return None
    return datetime.fromisoformat(t.replace('Z','+00:00')[:26]+('+00:00' if '+' not in t[19:] else '')).astimezone(ET).strftime('%a %H:%M:%S') if False else t
now=datetime.now(timezone.utc)
print('now', now.astimezone(ET))
for feed in ['sip','boats','overnight','iex','delayed_sip']:
    st,j=g('/v2/stocks/trades/latest', symbols=syms, feed=feed)
    st2,q=g('/v2/stocks/quotes/latest', symbols=syms, feed=feed)
    print(f'--- feed={feed} trades {st} quotes {st2}')
    if st!=200: print('  ', str(j)[:200]); continue
    for s,t in (j.get('trades') or {}).items():
        qq=(q.get('quotes') or {}).get(s,{}) if st2==200 else {}
        age=(now-datetime.fromisoformat(t['t'].replace('Z','+00:00')[:26]+'+00:00' if len(t['t'])>26 else t['t'].replace('Z','+00:00'))).total_seconds() if t.get('t') else None
        qt=qq.get('t')
        print(f"  {s:5} T {t.get('p')} x{t.get('s')} ex={t.get('x')} c={t.get('c')} t={t.get('t')} age={age and round(age)}s | Q {qq.get('bp')}/{qq.get('ap')} bx={qq.get('bx')} ax={qq.get('ax')} t={qt}")

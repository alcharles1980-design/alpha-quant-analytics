"""Observe what Alpaca's SIP snapshot holds in pre-market: dailyBar / prevDailyBar dates and values, latest trade time.
Keys read from the app's get_app_client_keys (memory only). GET only."""
import json, re, sys, datetime
import requests
from lib import APP, ROOT; src = open(APP).read()
SBU = re.search(r"var SB_URL='([^']+)'", src).group(1); SBK = re.search(r"var SB_KEY='([^']+)'", src).group(1)
H = {'apikey': SBK, 'Authorization': 'Bearer ' + SBK}
kv = {x['key']: x['value'] for x in requests.post(SBU + '/rest/v1/rpc/get_app_client_keys', headers={**H, 'Content-Type': 'application/json'}, json={}).json()}
AH = {'APCA-API-KEY-ID': kv['alpaca_key'], 'APCA-API-SECRET-KEY': kv['alpaca_secret']}
syms = sys.argv[1] if len(sys.argv) > 1 else 'NVDA,AAPL,TSLA,SPY,AMD,PLTR,SOXL,F,MSFT,SNXX'
j = requests.get('https://data.alpaca.markets/v2/stocks/snapshots', headers=AH, params={'symbols': syms, 'feed': 'sip'}, timeout=60).json()
now = datetime.datetime.now(datetime.timezone.utc)
print('now UTC', now.isoformat()[:19])
for s, x in sorted(j.items()):
    db = x.get('dailyBar') or {}; pb = x.get('prevDailyBar') or {}; lt = x.get('latestTrade') or {}; mb = x.get('minuteBar') or {}
    print(f"{s:5} daily t={db.get('t')} o={db.get('o')} h={db.get('h')} l={db.get('l')} c={db.get('c')} v={db.get('v')} n={db.get('n')} | prev t={pb.get('t')} c={pb.get('c')} | trade {lt.get('t')} {lt.get('p')} | minute {mb.get('t')} c={mb.get('c')}")

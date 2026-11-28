import re, glob, json, requests, datetime as dt
src = open(max(glob.glob('/home/claude/alpha-quant-analytics/app_v*.jsx'), key=lambda p: int(p.split('_v')[-1].split('.')[0]))).read()
U = re.search(r"var SB_URL='([^']+)'", src).group(1); K = re.search(r"var SB_KEY='([^']+)'", src).group(1)
kv = {x['key']: x['value'] for x in requests.post(U + '/rest/v1/rpc/get_app_client_keys', headers={'apikey': K, 'Authorization': 'Bearer ' + K, 'Content-Type': 'application/json'}, json={}).json()}
H = {'APCA-API-KEY-ID': kv['alpaca_key'], 'APCA-API-SECRET-KEY': kv['alpaca_secret']}
B = 'https://data.alpaca.markets'; T = 'https://paper-api.alpaca.markets'
def get(url, **p):
    r = requests.get(url, headers=H, params=p, timeout=90); r.raise_for_status(); return r.json()

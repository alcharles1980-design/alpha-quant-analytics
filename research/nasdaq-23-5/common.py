import requests, json, os, sys, time
SBU='https://haeqzegdlwryvaecanrn.supabase.co'
src=open('/home/claude/alpha-quant-analytics/scripts/ss-audit/check.py').read()
import re
SBK=re.search(r"eyJ[A-Za-z0-9_\-\.]+", open([f for f in [os.popen('ls /home/claude/alpha-quant-analytics/app_v*.jsx | sort -V | tail -1').read().strip()]][0]).read()).group(0)
H={'apikey':SBK,'Authorization':'Bearer '+SBK,'Content-Type':'application/json'}
kv={x['key']:x['value'] for x in requests.post(SBU+'/rest/v1/rpc/get_app_client_keys',headers=H,json={}).json()}
AH={'APCA-API-KEY-ID':kv['alpaca_key'],'APCA-API-SECRET-KEY':kv['alpaca_secret']}
DATA='https://data.alpaca.markets'
def g(path, **p):
    r=requests.get(DATA+path, headers=AH, params=p, timeout=60)
    try: j=r.json()
    except Exception: j={'_text':r.text[:300]}
    return r.status_code, j

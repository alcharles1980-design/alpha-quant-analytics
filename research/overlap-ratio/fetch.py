"""Fetch daily bars (all 350 list names, ~15 months) and 5-min regular-session bars (60 names, ~6 months) for the
overlap-ratio discussion. Alpaca SIP, split,spin-off. Keys from get_app_client_keys, in memory only."""
import json, re, sys, datetime as dt, requests, pickle, time
from zoneinfo import ZoneInfo
OUT = './'
src = open('/home/claude/alpha-quant-analytics/app_v739.jsx').read()
SBU = re.search(r"var SB_URL='([^']+)'", src).group(1); SBK = re.search(r"var SB_KEY='([^']+)'", src).group(1)
H = {'apikey': SBK, 'Authorization': 'Bearer ' + SBK}
kv = {x['key']: x['value'] for x in requests.post(SBU + '/rest/v1/rpc/get_app_client_keys', headers={**H, 'Content-Type': 'application/json'}, json={}).json()}
AH = {'APCA-API-KEY-ID': kv['alpaca_key'], 'APCA-API-SECRET-KEY': kv['alpaca_secret']}
rows = []; off = 0
while True:
    r = requests.get(SBU + '/rest/v1/segmented_lists?select=ticker,list,adv20_notional,asset_type&order=list_order,rank_in_list', headers={**H, 'Range-Unit': 'items', 'Range': f'{off}-{off+999}'}); r.raise_for_status(); b = r.json(); rows += b
    if len(b) < 1000: break
    off += 1000
lists = {}
for x in rows: lists.setdefault(x['ticker'], x)
tks = sorted(lists)
print('names', len(tks))
def bars(syms, tf, start, end, extra=None):
    out = {}; tok = None; pages = 0
    while True:
        p = {'symbols': ','.join(syms), 'timeframe': tf, 'start': start, 'end': end, 'limit': 10000, 'adjustment': 'split,spin-off', 'feed': 'sip'}
        if tok: p['page_token'] = tok
        r = requests.get('https://data.alpaca.markets/v2/stocks/bars', headers=AH, params=p, timeout=90); r.raise_for_status(); j = r.json(); pages += 1
        for s, b in (j.get('bars') or {}).items(): out.setdefault(s, []).extend(b)
        tok = j.get('next_page_token')
        if not tok: break
        assert pages < 400
    return out
D = {}
for i in range(0, len(tks), 50):
    D.update(bars(tks[i:i+50], '1Day', '2025-08-01T00:00:00Z', '2026-11-28T00:00:00Z'))
print('daily names', len(D), 'bars', sum(len(v) for v in D.values()))
# intraday sample: top 60 by snapshot ADV across lists, plus SNXX
by_adv = sorted(tks, key=lambda t: -(lists[t]['adv20_notional'] or 0))
samp = by_adv[:59] + (['SNXX'] if 'SNXX' not in by_adv[:59] else [by_adv[59]])
M = {}
for i in range(0, len(samp), 6):
    M.update(bars(samp[i:i+6], '5Min', '2026-05-20T00:00:00Z', '2026-11-28T00:00:00Z'))
    time.sleep(0.2)
print('5-min names', len(M), 'bars', sum(len(v) for v in M.values()))
pickle.dump({'lists': lists, 'D': D, 'M': M, 'samp': samp}, open(OUT + 'bars.pkl', 'wb'))

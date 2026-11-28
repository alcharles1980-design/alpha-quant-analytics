# Do 1-hour SIP bars give the same 4 am-8 pm high, low and 8 pm price as 1-minute bars? (decides whether a page version can be cheap)
import os, json, requests, datetime as dt
from zoneinfo import ZoneInfo
S = '/tmp/claude-0/-home-claude/569a8f2c-5d1f-5688-a5e0-19b4d361a66e/scratchpad'
H = {'APCA-API-KEY-ID': os.environ['APCA_API_KEY_ID'], 'APCA-API-SECRET-KEY': os.environ['APCA_API_SECRET_KEY']}
ET = ZoneInfo('America/New_York')
R = json.load(open(f'{S}/nvda_ext_rows.json')); rows = {r['d']: r for r in R['rows']}
out, tok = [], None
while True:
    p = dict(timeframe='1Hour', start='2026-07-01T08:00:00Z', end='2026-11-26T02:00:00Z', limit=10000, adjustment='split,spin-off', feed='sip')
    if tok: p['page_token'] = tok
    j = requests.get('https://data.alpaca.markets/v2/stocks/NVDA/bars', params=p, headers=H, timeout=60).json()
    out += j.get('bars') or []; tok = j.get('next_page_token')
    if not tok: break
G = {}
for b in out:
    x = dt.datetime.fromisoformat(b['t'].replace('Z', '+00:00')).astimezone(ET)
    if 4 <= x.hour < 20: G.setdefault(x.date().isoformat(), []).append(b)
n = bad = 0
for d, bs in G.items():
    if d not in rows: continue
    r = rows[d]; n += 1
    xh, xl, xc = max(b['h'] for b in bs), min(b['l'] for b in bs), bs[-1]['c']
    if abs(xh - r['xh']) > 1e-9 or abs(xl - r['xl']) > 1e-9 or abs(xc - r['xc']) > 1e-9:
        bad += 1; print('diff', d, xh, r['xh'], xl, r['xl'], xc, r['xc'])
print(f'hourly bars: {len(out)} bars, {n} sessions compared, {bad} differ')

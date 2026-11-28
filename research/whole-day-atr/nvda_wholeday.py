# NVDA, the whole day 4 am - 8 pm (pre-market + regular + after-hours): highest and lowest price of the day.
# Compares, per session and as ATR 20/14/5/3:
#   A  regular true range (what Stock Selection shows): max(reg high, prev 4 pm close) - min(reg low, prev 4 pm close)
#   W  whole-day true range: max(4am-8pm high, prev 4 pm close) - min(4am-8pm low, prev 4 pm close)   <- the user's definition
#   R  whole-day high - low, no previous close at all
# Checks: (1) regular figures vs the page's own NVDA values; (2) whole-day high / low from Alpaca minute bars vs Polygon minute
# aggregates (an independent source); (3) the trades at each whole-day high and low read from the raw SIP tape;
# (4) W >= A on every session.
import os, json, requests, datetime as dt
from zoneinfo import ZoneInfo
S = '/tmp/claude-0/-home-claude/569a8f2c-5d1f-5688-a5e0-19b4d361a66e/scratchpad'
H = {'APCA-API-KEY-ID': os.environ['APCA_API_KEY_ID'], 'APCA-API-SECRET-KEY': os.environ['APCA_API_SECRET_KEY']}
ET = ZoneInfo('America/New_York')
R = json.load(open(f'{S}/nvda_ext_rows.json')); rows = R['rows']; fin = rows[:R['nfin']]
def etd(ms): return dt.datetime.fromtimestamp(ms / 1000, dt.timezone.utc).astimezone(ET)
# ---- recompute with the official previous close
for r in rows:
    r['A'] = max(r['h'], r['pc']) - min(r['l'], r['pc'])
    r['W'] = max(r['xh'], r['pc']) - min(r['xl'], r['pc'])
    r['R'] = r['xh'] - r['xl']
print('(4) whole-day true range >= regular true range on', sum(1 for r in rows if r['W'] >= r['A'] - 1e-9), 'of', len(rows), 'sessions')
page = json.load(open(f'{S}/ss_rows735.json'))['NVDA']
def mean(a): return sum(a) / len(a)
lc = fin[-1]['c']
print(f'\nATR to {fin[-1]["d"]}; % = ATR $ / last close {lc}')
print(f'{"":10}{"page":>9}{"regular":>10}{"whole-day TR":>14}{"chg":>8}{"high-low only":>15}{"chg":>8}')
for n, pk in ((20, 'atr20d'), (14, 'atr14d'), (5, 'atr5d'), (3, 'atr3d'), (1, 'trd')):
    a = mean([r['A'] for r in fin[-n:]]); w = mean([r['W'] for r in fin[-n:]]); x = mean([r['R'] for r in fin[-n:]])
    print(f'{("ATR"+str(n)) if n>1 else "25 Nov":10}{page[pk]:9.2f}{a:10.2f}{w:9.2f} {w/lc*100:5.2f}%{(w/a-1)*100:+7.1f}%{x:9.2f} {x/lc*100:5.2f}%{(x/a-1)*100:+7.1f}%')
print('page Prev day (24 Nov) true range', round(page['trprevd'], 2), 'mine', round(fin[-2]['A'], 2), 'whole-day', round(fin[-2]['W'], 2))
# ---- (2) Polygon minute aggregates, an independent source for the whole-day high and low
PK = os.environ.get('POLYGON_API_KEY')
P = {}
if PK:
    url = f'https://api.polygon.io/v2/aggs/ticker/NVDA/range/1/minute/2026-07-01/2026-11-27?adjusted=true&sort=asc&limit=50000'
    while url:
        j = requests.get(url + ('&' if '?' in url else '?') + 'apiKey=' + PK, timeout=90).json()
        for b in j.get('results') or []:
            x = etd(b['t']); m = x.hour * 60 + x.minute
            if 240 <= m < 1200: P.setdefault(x.date().isoformat(), []).append(b)
        url = j.get('next_url')
    diff = []
    for r in rows:
        bs = P.get(r['d'])
        if not bs: diff.append((r['d'], 'no polygon bars')); continue
        ph, pl = max(b['h'] for b in bs), min(b['l'] for b in bs)
        if abs(ph - r['xh']) > 0.005 or abs(pl - r['xl']) > 0.005: diff.append((r['d'], 'high', r['xh'], ph, 'low', r['xl'], pl))
    print(f'\n(2) Polygon minute aggregates: {len(P)} sessions; whole-day high/low differ by more than half a cent on {len(diff)} of {len(rows)} sessions')
    for d in diff[:12]: print('   ', d)
else:
    print('no Polygon key in the environment')
# ---- (3) the raw tape at each whole-day high and low, last 20 finished sessions
MB = {}
def minute_bars(d):
    out, tok = [], None
    while True:
        p = dict(timeframe='1Min', start=f'{d}T08:00:00Z', end=(dt.date.fromisoformat(d) + dt.timedelta(days=1)).isoformat() + 'T02:00:00Z', limit=10000, adjustment='split,spin-off', feed='sip')
        if tok: p['page_token'] = tok
        j = requests.get('https://data.alpaca.markets/v2/stocks/NVDA/bars', params=p, headers=H, timeout=60).json()
        out += j.get('bars') or []; tok = j.get('next_page_token')
        if not tok: return out
def tape(t0, t1):
    out, tok = [], None
    while True:
        p = dict(start=t0, end=t1, limit=10000, feed='sip')
        if tok: p['page_token'] = tok
        j = requests.get('https://data.alpaca.markets/v2/stocks/NVDA/trades', params=p, headers=H, timeout=60).json()
        out += j.get('trades') or []; tok = j.get('next_page_token')
        if not tok: return out
print('\n(3) raw SIP tape at each whole-day extreme (last 20 finished sessions): session | which | price | when ET | trades at that price | shares | conditions')
odd = []
for r in fin[-20:]:
    mb = [b for b in minute_bars(r['d']) if 240 <= (lambda x: x.hour * 60 + x.minute)(dt.datetime.fromisoformat(b['t'].replace('Z', '+00:00')).astimezone(ET)) < 1200]
    for side, v in (('high', r['xh']), ('low', r['xl'])):
        b = next(b for b in mb if abs((b['h'] if side == 'high' else b['l']) - v) < 1e-9)
        t0 = dt.datetime.fromisoformat(b['t'].replace('Z', '+00:00')); t1 = t0 + dt.timedelta(minutes=1)
        tr = [t for t in tape(t0.strftime('%Y-%m-%dT%H:%M:%SZ'), t1.strftime('%Y-%m-%dT%H:%M:%SZ')) if abs(t['p'] - v) < 1e-9]
        conds = sorted({c for t in tr for c in (t.get('c') if isinstance(t.get('c'), list) else [t.get('c') or ''])})
        sh = sum(t['s'] for t in tr)
        x = t0.astimezone(ET); sess = 'pre' if x.hour * 60 + x.minute < 570 else ('aft' if x.hour * 60 + x.minute >= r['close_hm'] else 'reg')
        print(f'  {r["d"]} | {side:4} {sess} | {v:8.2f} | {x:%H:%M} | {len(tr):4} | {sh:7} | {",".join(conds)}')
        if len(tr) == 0 or sh < 100: odd.append((r['d'], side, v, len(tr), sh))
print('extremes with no trade at that price, or under 100 shares in total:', odd)
json.dump([{k: r[k] for k in ('d', 'h', 'l', 'c', 'xh', 'xl', 'pc', 'A', 'W', 'R', 'ph', 'pl', 'ah', 'al')} for r in rows], open(f'{S}/nvda_wholeday_rows.json', 'w'))

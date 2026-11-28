# NVDA: true range and ATR on the regular session (what Stock Selection uses) against the full 4 am - 8 pm range.
# Regular: Alpaca SIP daily bars (adjustment=split,spin-off), previous official close.
# 4 am-8 pm: high / low of every 1-minute SIP bar from 04:00 to 19:59 ET; previous close = the last price by 8 pm
#   of the previous session (variant B: the previous official close instead).
import os, json, sys, requests, datetime as dt
from zoneinfo import ZoneInfo
S = '/tmp/claude-0/-home-claude/569a8f2c-5d1f-5688-a5e0-19b4d361a66e/scratchpad'
SYM = sys.argv[1] if len(sys.argv) > 1 else 'NVDA'
H = {'APCA-API-KEY-ID': os.environ['APCA_API_KEY_ID'], 'APCA-API-SECRET-KEY': os.environ['APCA_API_SECRET_KEY']}
ET = ZoneInfo('America/New_York')
START = '2026-07-01'
def get(url, p):
    out, tok = [], None
    while True:
        q = dict(p)
        if tok: q['page_token'] = tok
        j = requests.get(url, params=q, headers=H, timeout=90); j.raise_for_status(); j = j.json()
        out.extend(j.get('bars') or []); tok = j.get('next_page_token')
        if not tok: return out
now = dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
B = 'https://data.alpaca.markets/v2/stocks/%s/bars' % SYM
day = get(B, dict(timeframe='1Day', start=START, end=now, limit=10000, adjustment='split,spin-off', feed='sip'))
mins = get(B, dict(timeframe='1Min', start=START + 'T08:00:00Z', end=now, limit=10000, adjustment='split,spin-off', feed='sip'))
cal = requests.get('https://paper-api.alpaca.markets/v2/calendar', params=dict(start=START, end=now[:10]), headers=H, timeout=60).json()
close_hm = {c['date']: int(c['close'][:2]) * 60 + int(c['close'][3:5]) for c in cal}
def etd(t): return dt.datetime.fromisoformat(t.replace('Z', '+00:00')).astimezone(ET)
D = {}
for b in day:
    d = etd(b['t']).date().isoformat(); D[d] = dict(h=b['h'], l=b['l'], c=b['c'], o=b['o'])
M = {}
for b in mins:
    x = etd(b['t']); m = x.hour * 60 + x.minute; d = x.date().isoformat()
    if 240 <= m < 1200: M.setdefault(d, []).append((m, b))
rows, prev = [], None
for d in sorted(D):
    if d not in M: continue
    mb = M[d]; ch = close_hm.get(d, 960)
    reg = [b for m, b in mb if 570 <= m < ch]; pre = [b for m, b in mb if m < 570]; aft = [b for m, b in mb if m >= ch]
    r = dict(d=d, **D[d], close_hm=ch,
             xh=max(b['h'] for _, b in mb), xl=min(b['l'] for _, b in mb), xc=mb[-1][1]['c'],
             mrh=max(b['h'] for b in reg) if reg else None, mrl=min(b['l'] for b in reg) if reg else None,
             ph=max(b['h'] for b in pre) if pre else None, pl=min(b['l'] for b in pre) if pre else None,
             ah=max(b['h'] for b in aft) if aft else None, al=min(b['l'] for b in aft) if aft else None,
             first=mb[0][0], lastm=mb[-1][0])
    if prev:
        pc, pxc = prev['c'], prev['xc']
        r['tr'] = max(r['h'], pc) - min(r['l'], pc)
        r['trx'] = max(r['xh'], pxc) - min(r['xl'], pxc)
        r['trxb'] = max(r['xh'], pc) - min(r['xl'], pc)
        r['pc'], r['pxc'] = pc, pxc
        rows.append(r)
    prev = r
# finished sessions: a session is finished at 8 pm ET (5 pm on an early close day for the extended range)
nowET = dt.datetime.now(ET)
fin = [r for r in rows if r['d'] < nowET.date().isoformat() or nowET.hour >= 20]
live = [r for r in rows if r not in fin]
json.dump(dict(rows=rows, nfin=len(fin)), open(f'{S}/{SYM.lower()}_ext_rows.json', 'w'))
# positive control 1: regular high / low from minute bars = the daily bar
bad = [(r['d'], r['h'], r['mrh'], r['l'], r['mrl']) for r in rows if r['mrh'] is None or abs(r['h'] - r['mrh']) > 0.011 or abs(r['l'] - r['mrl']) > 0.011]
print(f'{SYM}: {len(rows)} sessions {rows[0]["d"]}..{rows[-1]["d"]}, finished {len(fin)}; minute bars {len(mins)}')
print('control: regular high/low from minute bars vs daily bar, sessions differing by more than 1c:', len(bad), bad[:5])
last_close = fin[-1]['c']
def mean(a): return sum(a) / len(a)
print(f'\nATR, finished sessions to {fin[-1]["d"]}, % = ATR$ / last close {last_close}')
print(f'{"":8}{"regular $":>11}{"%":>8}{"4am-8pm $":>11}{"%":>8}{"diff":>8}{"B (4pm prev close) $":>22}')
for n in (20, 14, 5, 3, 1):
    a = mean([r['tr'] for r in fin[-n:]]); b = mean([r['trx'] for r in fin[-n:]]); c = mean([r['trxb'] for r in fin[-n:]])
    print(f'{("ATR"+str(n)) if n>1 else "Prev":8}{a:11.2f}{a/last_close*100:7.2f}%{b:11.2f}{b/last_close*100:7.2f}%{(b/a-1)*100:+7.1f}%{c:15.2f} ({(c/a-1)*100:+.1f}%)')
print('\nper session (last 25 finished):  date | reg H L | 4-8 H L | pc | 8pm pc | TR reg | TR 4-8 | +% | widened by')
for r in fin[-25:]:
    why = []
    if r['ph'] is not None and r['ph'] > r['h'] + 1e-9: why.append(f'pre hi {r["ph"]}')
    if r['ah'] is not None and r['ah'] > r['h'] + 1e-9: why.append(f'aft hi {r["ah"]}')
    if r['pl'] is not None and r['pl'] < r['l'] - 1e-9: why.append(f'pre lo {r["pl"]}')
    if r['al'] is not None and r['al'] < r['l'] - 1e-9: why.append(f'aft lo {r["al"]}')
    print(f'{r["d"]} | {r["h"]:.2f} {r["l"]:.2f} | {r["xh"]:.2f} {r["xl"]:.2f} | {r["pc"]:.2f} | {r["pxc"]:.2f} | {r["tr"]:6.2f} | {r["trx"]:6.2f} | {(r["trx"]/r["tr"]-1)*100:+6.1f}% | {", ".join(why)}  [{r["first"]//60:02d}:{r["first"]%60:02d}-{r["lastm"]//60:02d}:{r["lastm"]%60:02d}]')
w = [r for r in fin[-60:]]
print(f'\nlast {len(w)} finished sessions: 4am-8pm range wider than regular on', sum(1 for r in w if r['xh'] > r['h'] + 1e-9 or r['xl'] < r['l'] - 1e-9),
      '| true range larger on', sum(1 for r in w if r['trx'] > r['tr'] + 1e-9), '| smaller on', sum(1 for r in w if r['trx'] < r['tr'] - 1e-9),
      '| median ratio', sorted(r['trx'] / r['tr'] for r in w)[len(w) // 2])
for r in live: print('\nlive (not finished):', r['d'], 'reg', r['h'], r['l'], '4-8', r['xh'], r['xl'], 'TR reg', round(r['tr'], 2), 'TR 4-8', round(r['trx'], 2), 'bars to', r['lastm'] // 60, r['lastm'] % 60)

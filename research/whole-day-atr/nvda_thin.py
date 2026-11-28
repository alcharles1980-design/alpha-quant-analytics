# NVDA, whole-day (4 am - 8 pm) true range: what happens to ATR under different rules for thin extended-hours trades.
# Only extended-hours prices beyond the "band" [min(regular low, prev close), max(regular high, prev close)] can change the
# true range, so the raw tape is read only for the extended-hours minutes whose bar went beyond the band.
# Rules for how far beyond the band a side extends:
#   raw          the bar high / low (what was reported)
#   $X           the furthest price with at least $X traded at or beyond it (beyond-band trades only)
#   Nt           the furthest price with at least N trades at or beyond it
#   pre from H   pre-market counted from H:00 only (after-hours unchanged)
#   minute VWAP  extended-hours extremes from each minute's average price instead of its high / low
import os, json, requests, datetime as dt
from zoneinfo import ZoneInfo
S = '/tmp/claude-0/-home-claude/569a8f2c-5d1f-5688-a5e0-19b4d361a66e/scratchpad'
H = {'APCA-API-KEY-ID': os.environ['APCA_API_KEY_ID'], 'APCA-API-SECRET-KEY': os.environ['APCA_API_SECRET_KEY']}
ET = ZoneInfo('America/New_York')
rows = json.load(open(f'{S}/nvda_wholeday_rows.json'))[:103]
W = rows[-20:]
cal = {c['date']: int(c['close'][:2]) * 60 + int(c['close'][3:5]) for c in requests.get('https://paper-api.alpaca.markets/v2/calendar', params=dict(start=W[0]['d'], end=W[-1]['d']), headers=H, timeout=60).json()}
def iso(x): return x.astimezone(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
def pull(path, p, key):
    out, tok = [], None
    while True:
        q = dict(p)
        if tok: q['page_token'] = tok
        j = requests.get('https://data.alpaca.markets/v2/stocks/NVDA/' + path, params=q, headers=H, timeout=60).json()
        out += j.get(key) or []; tok = j.get('next_page_token')
        if not tok: return out
def etm(t): x = dt.datetime.fromisoformat(t.replace('Z', '+00:00')).astimezone(ET); return x, x.hour * 60 + x.minute
RULES = ['raw', '$25k', '$100k', '$250k', '$1m', '3 trades', '10 trades', 'pre from 7', 'pre from 8', 'minute VWAP']
res = {k: [] for k in RULES}; det = []; ctrl = []; tapecount = 0; DROP = {}; DROPEX = []; KEEP = {}
for r in W:
    print('..', r['d'], flush=True)
    d = r['d']; ch = cal.get(d, 960); pc = r['pc']
    bh, bl = max(r['h'], pc), min(r['l'], pc)            # the band the regular true range already covers
    mb = []
    for b in pull('bars', dict(timeframe='1Min', start=f'{d}T08:00:00Z', end=(dt.date.fromisoformat(d) + dt.timedelta(days=1)).isoformat() + 'T02:00:00Z', limit=10000, adjustment='split,spin-off', feed='sip'), 'bars'):
        x, m = etm(b['t'])
        if 240 <= m < 1200 and not (570 <= m < ch): mb.append((x, m, b))   # extended hours only
    out = [(x, m, b) for x, m, b in mb if b['h'] > bh + 1e-9 or b['l'] < bl - 1e-9]
    BAR = {m: b for x, m, b in mb}
    trades = []
    runs = []                                              # contiguous runs of beyond-band minutes: one tape read each
    for x, m, b in out:
        if runs and m == runs[-1][2] + 1: runs[-1][2] = m; runs[-1][1] = x
        else: runs.append([x, x, m])
    for x0, x1, _ in runs:
        tt = pull('trades', dict(start=iso(x0), end=iso(x1 + dt.timedelta(minutes=1)), limit=10000, feed='sip'), 'trades')
        tapecount += len(tt)
        for t in tt:
            c = t.get('c') or []; c = c if isinstance(c, list) else [c]
            if 'I' in c: continue                          # odd lots do not set a bar's high / low
            tm = dt.datetime.fromisoformat(t['t'][:19] + '+00:00').astimezone(ET); mm = tm.hour * 60 + tm.minute
            bb = BAR.get(mm)
            if bb is None or t['p'] > bb['h'] + 1e-9 or t['p'] < bb['l'] - 1e-9:   # a print the bar itself leaves out
                k = ','.join(sorted(c)); DROP[k] = DROP.get(k, 0) + 1
                if len(DROPEX) < 12 and (t['p'] > bh + 1e-9 or t['p'] < bl - 1e-9): DROPEX.append((d, f'{tm:%H:%M:%S}', t['p'], t['s'], k, t.get('x')))
                continue
            trades.append((t['p'], t['s'], 0))
    KEEP[d] = trades
    up = sorted([t for t in trades if t[0] > bh + 1e-9], key=lambda t: -t[0]); dn = sorted([t for t in trades if t[0] < bl - 1e-9], key=lambda t: t[0])
    rawh = max([b['h'] for _, _, b in out] + [bh]); rawl = min([b['l'] for _, _, b in out] + [bl])
    th = max([t[0] for t in up] + [bh]); tl = min([t[0] for t in dn] + [bl])
    if abs(th - rawh) > 1e-9 or abs(tl - rawl) > 1e-9: ctrl.append((d, rawh, th, rawl, tl))
    def by_dollars(side, X, edge):
        cum = 0
        for p, s, _ in side:
            cum += p * s
            if cum >= X: return p
        return edge
    def by_count(side, N, edge): return side[N - 1][0] if len(side) >= N else edge
    ext = {'raw': (rawh, rawl)}
    for lab, X in (('$25k', 25e3), ('$100k', 1e5), ('$250k', 2.5e5), ('$1m', 1e6)): ext[lab] = (by_dollars(up, X, bh), by_dollars(dn, X, bl))
    for lab, N in (('3 trades', 3), ('10 trades', 10)): ext[lab] = (by_count(up, N, bh), by_count(dn, N, bl))
    for lab, h0 in (('pre from 7', 420), ('pre from 8', 480)):
        keep = [b for x, m, b in out if m >= h0 or m >= ch]
        ext[lab] = (max([b['h'] for b in keep] + [bh]), min([b['l'] for b in keep] + [bl]))
    vw = [b['vw'] for _, _, b in mb]
    ext['minute VWAP'] = (max(vw + [bh]), min(vw + [bl]))
    for k in RULES:
        hh, ll = max(ext[k][0], bh), min(ext[k][1], bl); res[k].append(hh - ll)
    det.append(dict(d=d, A=bh - bl, **{k: max(ext[k][0], bh) - min(ext[k][1], bl) for k in RULES},
                    up_usd=sum(p * s for p, s, _ in up), dn_usd=sum(p * s for p, s, _ in dn), up_n=len(up), dn_n=len(dn), rawh=rawh, rawl=rawl, bh=bh, bl=bl))
print(f'tape trades read: {tapecount}; control (tape extreme without odd lots = bar extreme) mismatches: {len(ctrl)}', ctrl[:6])
reg = [x['A'] for x in det]; lc = rows[-1]['c']
def m(a, n): return sum(a[-n:]) / n
print(f'\n{"rule":13}{"ATR20":>9}{"chg":>7}{"ATR14":>9}{"ATR5":>9}{"chg":>7}{"ATR3":>9}{"chg":>7}  days changed vs raw')
print(f'{"regular":13}{m(reg,20):9.2f}{"":7}{m(reg,14):9.2f}{m(reg,5):9.2f}{"":7}{m(reg,3):9.2f}')
for k in RULES:
    a = res[k]; ch_ = sum(1 for x, y in zip(a, res['raw']) if abs(x - y) > 1e-9)
    print(f'{k:13}{m(a,20):9.2f}{(m(a,20)/m(reg,20)-1)*100:+6.1f}%{m(a,14):9.2f}{m(a,5):9.2f}{(m(a,5)/m(reg,5)-1)*100:+6.1f}%{m(a,3):9.2f}{(m(a,3)/m(reg,3)-1)*100:+6.1f}%  {ch_}')
print('\nper day (true range $): date | regular | raw | $25k | $100k | $250k | $1m | 3t | 10t | pre7 | pre8 | vwap | $ beyond band up/down, trades up/down')
for x in det:
    print(f"{x['d'][5:]} | {x['A']:6.2f} | {x['raw']:6.2f} | {x['$25k']:6.2f} | {x['$100k']:6.2f} | {x['$250k']:6.2f} | {x['$1m']:6.2f} | {x['3 trades']:6.2f} | {x['10 trades']:6.2f} | {x['pre from 7']:6.2f} | {x['pre from 8']:6.2f} | {x['minute VWAP']:6.2f} | ${x['up_usd']/1e3:,.0f}k/${x['dn_usd']/1e3:,.0f}k {x['up_n']}/{x['dn_n']}")
json.dump(det, open(f'{S}/nvda_thin_det.json', 'w'))
import pickle; pickle.dump(KEEP, open(f'{S}/nvda_thin_trades.pkl', 'wb'))
print('\ndropped (outside their own minute bar), by conditions:', sorted(DROP.items(), key=lambda x: -x[1])[:15])
for e in DROPEX: print('   ', e)

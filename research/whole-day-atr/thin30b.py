# Thin-trade rules for a whole-day (4 am - 8 pm) true range, on 30 names from the $1bn-5bn and $500m-1bn bands
# (15 evenly spaced by ADV rank in each band, lists snapshot 2026-11-24 from segmented_lists), 20 sessions 29 Oct - 25 Nov.
# Regular true range = max(reg high, prev close) - min(reg low, prev close) on Alpaca SIP daily bars, split,spin-off (the page's basis).
# Whole day: an extended-hours price beyond that band counts only if the rule confirms it, from the raw SIP tape
# (odd lots and any print outside its own minute bar left out, as the bars do).
# All per-session work is done in that session's raw share basis (prev close converted with the split factor), then scaled back.
import os, json, requests, datetime as dt, statistics as st, sys, time
from zoneinfo import ZoneInfo
S = '/tmp/claude-0/-home-claude/569a8f2c-5d1f-5688-a5e0-19b4d361a66e/scratchpad'
H = {'APCA-API-KEY-ID': os.environ['APCA_API_KEY_ID'], 'APCA-API-SECRET-KEY': os.environ['APCA_API_SECRET_KEY']}
U, K = os.environ['SB_URL'], os.environ['SB_PUBLISHABLE_KEY']
ET = ZoneInfo('America/New_York'); D = 'https://data.alpaca.markets/v2/stocks'
FIRST, LAST = '2026-10-29', '2026-11-25'
def get(url, p, key):
    out, tok, n = [], None, 0
    while True:
        q = dict(p)
        if tok: q['page_token'] = tok
        for a in range(5):
            r = requests.get(url, params=q, headers=H, timeout=90)
            if r.status_code == 200: break
            time.sleep(2 + 3 * a)
        r.raise_for_status(); j = r.json(); n += 1
        x = j.get(key) or {}
        if isinstance(x, dict):
            for s, b in x.items(): out.extend((s, v) for v in b)
        else: out.extend(x)
        tok = j.get('next_page_token')
        if not tok: return out
def etm(t):
    x = dt.datetime.fromisoformat(t[:19] + '+00:00').astimezone(ET); return x, x.hour * 60 + x.minute
# ---- sample
rows = requests.get(f'{U}/rest/v1/segmented_lists?select=ticker,name,asset_type,list,list_order,rank_in_list,adv20_notional,snapshot_date&order=list_order,rank_in_list',
                    headers={'apikey': K, 'Authorization': 'Bearer ' + K, 'Range-Unit': 'items', 'Range': '0-999'}, timeout=60).json()
top = {}
for r in rows: top.setdefault(r['ticker'], r)          # first row = the name's highest list (ordered by list_order)
bands = {'$1bn-5bn': sorted([r for r in top.values() if r['list'] == '$1bn'], key=lambda r: -r['adv20_notional']),
         '$500m-1bn': sorted([r for r in top.values() if r['list'] == '$500m'], key=lambda r: -r['adv20_notional'])}
SAMPLE = []
for b, rs in bands.items():
    n = len(rs); idx = [round(i * (n - 1) / 14) for i in range(15)]
    for i in idx: SAMPLE.append(dict(band=b, ticker=rs[i]['ticker'], name=rs[i]['name'], type=rs[i]['asset_type'], adv=rs[i]['adv20_notional'], band_n=n, band_rank=i + 1))
print('snapshot', rows[0]['snapshot_date'], {b: len(v) for b, v in bands.items()}, flush=True)
print('sample:', ', '.join(f"{x['ticker']}({x['band_rank']})" for x in SAMPLE), flush=True)
T = [x['ticker'] for x in SAMPLE]
cal = {c['date']: int(c['close'][:2]) * 60 + int(c['close'][3:5]) for c in requests.get('https://paper-api.alpaca.markets/v2/calendar', params=dict(start='2026-10-20', end=LAST), headers=H, timeout=60).json()}
# ---- daily bars, adjusted and raw
def daily(adj):
    out = {}
    for s, b in get(f'{D}/bars', dict(symbols=','.join(T), timeframe='1Day', start='2026-10-20', end=LAST + 'T23:59:59Z', limit=10000, adjustment=adj, feed='sip'), 'bars'):
        out.setdefault(s, {})[etm(b['t'])[0].date().isoformat()] = b
    return out
DA, DR = daily('split,spin-off'), daily('raw')
# ---- minute bars, raw, 4 am - 8 pm
MB = {}
for i in range(0, len(T), 6):
    for s, b in get(f'{D}/bars', dict(symbols=','.join(T[i:i + 6]), timeframe='1Min', start=FIRST + 'T08:00:00Z', end='2026-11-26T02:00:00Z', limit=10000, adjustment='raw', feed='sip'), 'bars'):
        x, m = etm(b['t'])
        if 240 <= m < 1200: MB.setdefault(s, {}).setdefault(x.date().isoformat(), []).append((x, m, b))
print('minute bars loaded', sum(len(v) for d in MB.values() for v in d.values()), flush=True)
page = json.load(open(f'{S}/ss_rows735.json'))
RULES = ['raw', '2 trades', '3 trades', '5 trades', '10 trades', '$25k', '$100k', '0.001% ADV', '0.01% ADV', '3t or $100k', '3t or $250k', '3t or 0.01% ADV']
out = []; tape_n = 0; ctrl = []; t0 = time.time()
for x in SAMPLE:
    s = x['ticker']; days = sorted(d for d in DA.get(s, {}) if d <= LAST)
    sess = [d for d in days if d >= FIRST]
    recs = []
    for d in sess:
        p = days[days.index(d) - 1]
        a, r = DA[s][d], DR[s][d]; f = a['c'] / r['c']
        pcr = DA[s][p]['c'] / f                          # previous close in today's raw basis
        bh, bl = max(r['h'], pcr), min(r['l'], pcr)
        ch = cal.get(d, 960)
        mb = [(xx, m, b) for xx, m, b in MB.get(s, {}).get(d, []) if not (570 <= m < ch)]
        BAR = {m: b for _, m, b in mb}
        outm = [(xx, m, b) for xx, m, b in mb if b['h'] > bh + 1e-9 or b['l'] < bl - 1e-9]
        runs = []
        for xx, m, b in outm:
            if runs and m - runs[-1][2] <= 5: runs[-1][1] = xx; runs[-1][2] = m
            else: runs.append([xx, xx, m])
        up, dn = [], []
        for x0, x1, _ in runs:
            tt = get(f'{D}/{s}/trades', dict(start=x0.astimezone(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'), end=(x1 + dt.timedelta(minutes=1)).astimezone(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'), limit=10000, feed='sip'), 'trades')
            tape_n += len(tt)
            for t in tt:
                c = t.get('c') or []; c = c if isinstance(c, list) else [c]
                if 'I' in c: continue
                tm, mm = etm(t['t']); bb = BAR.get(mm)
                if bb is None or t['p'] > bb['h'] + 1e-9 or t['p'] < bb['l'] - 1e-9: continue
                if t['p'] > bh + 1e-9: up.append((t['p'], t['s'], mm))
                elif t['p'] < bl - 1e-9: dn.append((t['p'], t['s'], mm))
        up.sort(key=lambda t: -t[0]); dn.sort(key=lambda t: t[0])
        rawh = max([b['h'] for _, _, b in outm] + [bh]); rawl = min([b['l'] for _, _, b in outm] + [bl])
        th = max([t[0] for t in up] + [bh]); tl = min([t[0] for t in dn] + [bl])
        if abs(th - rawh) > 1e-9 or abs(tl - rawl) > 1e-9: ctrl.append((s, d, rawh, th, rawl, tl))
        def by_n(side, N, edge): return side[N - 1][0] if len(side) >= N else edge
        def by_usd(side, X, edge):
            cum = 0
            for pp, ss, _ in side:
                cum += pp * ss
                if cum >= X: return pp
            return edge
        e = {'raw': (rawh, rawl)}
        for N in (2, 3, 5, 10): e[f'{N} trades'] = (by_n(up, N, bh), by_n(dn, N, bl))
        for lab, X in (('$25k', 25e3), ('$100k', 1e5), ('0.001% ADV', x['adv'] * 1e-5), ('0.01% ADV', x['adv'] * 1e-4)): e[lab] = (by_usd(up, X, bh), by_usd(dn, X, bl))
        for lab, X in (('3t or $100k', 1e5), ('3t or $250k', 2.5e5), ('3t or 0.01% ADV', x['adv'] * 1e-4)):
            e[lab] = (max(by_n(up, 3, bh), by_usd(up, X, bh)), min(by_n(dn, 3, bl), by_usd(dn, X, bl)))
        rec = dict(d=d, f=f, A=(bh - bl) * f, **{k: (max(e[k][0], bh) - min(e[k][1], bl)) * f for k in RULES})
        rec['side'] = {k: [e[k][0] * f, e[k][1] * f] for k in RULES}; rec['band_hl'] = [bh * f, bl * f]
        rec['ext'] = int(rawh > bh + 1e-9) + int(rawl < bl - 1e-9)
        # how many trades confirm the reported extreme itself (price at or beyond it)
        rec['n_at_hi'] = sum(1 for t in up if t[0] >= rawh - 1e-9) if rawh > bh + 1e-9 else None
        rec['n_at_lo'] = sum(1 for t in dn if t[0] <= rawl + 1e-9) if rawl < bl - 1e-9 else None
        rec['up_n'], rec['dn_n'] = len(up), len(dn)
        rec['up_usd'], rec['dn_usd'] = sum(p * q for p, q, _ in up), sum(p * q for p, q, _ in dn)
        recs.append(rec)
    w = recs[-20:]; lc = DA[s][LAST]['c']
    def atr(k, n=20): return sum(r[k] for r in w[-n:]) / n
    pg = page.get(s, {}).get('atr20d')
    x.update(sessions=len(w), last=lc, page_atr20=pg, atr={k: {n: atr(k, n) for n in (20, 14, 5, 3)} for k in ['A'] + RULES}, days=w)
    ok = pg is not None and abs(x['atr']['A'][20] - pg) <= 1e-6 * max(1, pg)
    a20, r20 = x['atr']['A'][20], x['atr']['raw'][20]
    print(f"{s:6} {x['band']:9} ADV ${x['adv']/1e6:7.0f}m  ATR20 reg {a20:8.4f} ({a20/lc*100:5.2f}%) page {pg if pg is None else round(pg,4)} {'OK' if ok else 'MISMATCH'}  whole-day {r20:8.4f} ({(r20/a20-1)*100:+5.1f}%)  ext days {sum(1 for r in w if r['ext'])}  tape so far {tape_n:,}  {time.time()-t0:.0f}s", flush=True)
    out.append(x)
json.dump(dict(sample=out, ctrl=ctrl, tape=tape_n), open(f'{S}/thin30b.json', 'w'))
print('control (tape extreme without odd lots / off-bar prints = bar extreme) mismatches:', len(ctrl), ctrl[:5])
print('tape trades read', tape_n)

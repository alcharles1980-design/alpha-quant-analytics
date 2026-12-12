"""Stray prints out of the 1-minute bars (AQA, 12 Dec 2026).

Albert, 12 Dec 2026 02:43 ET: Beta's cycle counts "seem too high per day"; 03:02 ET: "yes, and just check again for stray prints, and
anything else that might be throwing off the counts, such as the opening minute, pre-market, and overnight, and all the rest."

What was found (all page names, bot days 7-11 Dec 2026, every 1-minute bar whose high or low reaches more than 0.8% beyond the prices
around it checked against the tape):
  - Off-exchange trades (FINRA TRF prints, exchange D) reported LATE, at the price of hours earlier, set the bars' highs and lows.
    The SIP's night session from 9 pm ET (Nasdaq 23/5, 6 Dec 2026 on) opens with waves of them at 21:00-21:03 and again at 21:05
    every night (NVDA, 9 Dec: exchanges 131.3-132.0, TRF prints to 135.38, the after-hours price). The 21:00 burst rebuild in
    pull_boats.py left out only the first 14-40 s of 21:00. Single late prints also turn up in the day: 08:00-08:12 ET most mornings,
    the 9:30 open, the 4 pm close and after-hours (NVDA 7 Dec 08:10, 6.2% off; ADBE 9 Dec 16:34, 5.9% off; MU 11 Dec 07:58, 2.5%).
    Of 802 such spikes, 199 were stray TRF prints, 430 real exchange trades (the 9:30 open, 8:30 news, regular hours), the rest thin.
  - Before Nasdaq 23/5 (sessions to 4 Dec 2026) the pre-market opened with the night's off-exchange trades reported in waves at
    04:00-04:08 ET, at overnight prices (SOXL 4 Dec: exchanges 40.1-40.6, bars to 41.75 and 39.54). Cleaning took Beta's pre-market
    cycles on 4 Dec from 949 to 572 over the page's names (SOXL 66 -> 30); the whole-day job had 74 names a session with a high or low
    set at 04:00-04:09.
  - The cycles bot simulator takes a bar's high / low as prices that traded at that time, so a stray print sells lots at a price the
    market never offered and buys them back a minute later: NVDA 10 Dec Beta 10 cycles -> 4, TQQQ 45 -> 23, MUU 122 -> 95.

The rule (clean): a bar is checked when its high or low lies more than FLAG beyond both the close before it and the open after it, and
every bar of 21:00-21:09 ET on a night read from the tape (and of 04:00-04:09 ET before 7 Dec 2026) is checked. A checked bar is rebuilt from its trades with Alpaca's bar rule
(conditions in EXCL_PX do not set a price); a TRF print (exchange D) is left out when it lies more than TOL outside the range of the
exchange prints (every exchange but D) from a minute before to a minute after (at least MIN_LIT of them). With fewer exchange prints
the bar is kept as it is (also when the tape has no priced print in its minute, and Blue Ocean's own bars are never checked), except
at 21:00-21:09 ET, where a TRF print more than NIGHT_TOL outside the range of the name's own bars of
21:10-21:39 is left out. A bar with no print left is dropped. Opens and closes are rebuilt too (a stray can be a bar's last print).
"""
import os, time, collections, requests, numpy as np, pandas as pd

RULE = 2              # bump when the rule changes: files cleaned under another rule are pulled again (consist_report)
FLAG = 0.003          # a high / low this far beyond both neighbours is checked against the tape
TOL = 0.002           # a TRF print further than this outside the exchanges' range is a stray
NIGHT_TOL = 0.01      # 21:00-21:09 ET without exchange prints: against the name's own 21:10-21:39 bars
MIN_LIT = 3
BURST_S = 45          # 21:00 ET on a tape night: TRF prints in the first 45 s are the 8-9 pm burst (14-40 s on 6-11 Dec)
WORKERS = 8           # tape requests at once
EXCL_PX = set('B C G H I M N P Q R U V W Z 4 7 9'.split())
TAPE_FROM = pd.Timestamp('2026-12-06 21:00')   # nights read from the consolidated tape (pull_boats.SIP_FROM's first night)
URL = 'https://data.alpaca.markets/v2/stocks/trades'


def _hdr():
    return {'APCA-API-KEY-ID': os.environ['APCA_API_KEY_ID'], 'APCA-API-SECRET-KEY': os.environ['APCA_API_SECRET_KEY']}


def _z(t):
    return pd.Timestamp(t).tz_localize('America/New_York').tz_convert('UTC').strftime('%Y-%m-%dT%H:%M:%SZ')


def trades(syms, a, b):
    """SIP trades of these names in [a, b) (naive ET); every page followed; a failed request raises."""
    out = collections.defaultdict(list)
    for i in range(0, len(syms), 100):
        tok = None
        while True:
            p = dict(symbols=','.join(syms[i:i + 100]), start=_z(a), end=_z(b), feed='sip', limit=10000)
            if tok: p['page_token'] = tok
            for k in range(5):
                try: r = requests.get(URL, headers=_hdr(), params=p, timeout=90)
                except requests.RequestException as ex:
                    if k == 4: raise
                    time.sleep(1.5 * (k + 1)); continue
                if r.status_code == 200: break
                if r.status_code not in (429, 500, 502, 503, 504) or k == 4: raise RuntimeError(f'trades {r.status_code}: {r.text[:200]}')
                time.sleep(1.5 * (k + 1))
            j = r.json()
            for s, ts in (j.get('trades') or {}).items(): out[s] += ts
            tok = j.get('next_page_token')
            if not tok: break
    return out


def _night(t):
    m = t.hour * 60 + t.minute
    return t >= TAPE_FROM and 1260 <= m < 1270


def _forced(t):
    """Bars always checked: 21:00-21:09 ET on tape nights, and 04:00-04:09 ET before the session of 7 Dec 2026 (until Nasdaq 23/5 the
    pre-market opened with the night's off-exchange trades reported in waves at 04:00-04:08, at overnight prices)."""
    m = t.hour * 60 + t.minute
    return _night(t) or (240 <= m < 250 and t < TAPE_FROM)


def _boats(t):
    """Bars from Blue Ocean (feed boats), not the consolidated tape: 20:00-03:59 ET before 23/5, 20:00-20:59 ET after. Never checked:
    the tape does not hold them (rule 2: rule 1 dropped such bars when it found no tape print in their minute)."""
    m = t.hour * 60 + t.minute
    if t < TAPE_FROM - pd.Timedelta(hours=1): return m >= 1200 or m < 240
    return 1200 <= m < 1260


def flags(B):
    """(sym, t) of the bars to check: B has sym, t (naive ET), o, h, l, c, sorted by sym and t."""
    B = B.sort_values(['sym', 't'])
    pc = B.groupby('sym').c.shift(1); no = B.groupby('sym').o.shift(-1)
    hi = np.fmax(pc, no); lo = np.fmin(pc, no)
    f = ((B.h > hi * (1 + FLAG)) | (B.l < lo * (1 - FLAG)) | B.t.map(_forced)) & ~B.t.map(_boats)
    return B.loc[f.fillna(False), ['sym', 't']]


def _rebuild(ts, m, ref):
    """The bar of minute m from trades ts (one name, m-1 .. m+2) without stray TRF prints; None = no print left; 'keep' = unjudgeable."""
    rows = []
    for t in ts:
        tt = pd.Timestamp(t['t']).tz_convert('America/New_York').tz_localize(None)
        c = t.get('c') or []; c = c if isinstance(c, list) else [c]
        if set(c) & EXCL_PX: continue
        rows.append((tt, t['p'], t.get('x')))
    lit = [p for tt, p, x in rows if x != 'D']
    inm = sorted([r for r in rows if m <= r[0] < m + pd.Timedelta(minutes=1)], key=lambda r: r[0])
    if not inm: return 'keep'                             # no priced print of the tape in the minute (Alpaca's own bar stays)
    if len(lit) >= MIN_LIT: lo, hi = min(lit) * (1 - TOL), max(lit) * (1 + TOL)
    elif _night(m) and ref is not None: lo, hi = ref[0] * (1 - NIGHT_TOL), ref[1] * (1 + NIGHT_TOL)
    else: return 'keep'
    cut = m + pd.Timedelta(seconds=BURST_S) if (_night(m) and m.minute == 0) else m   # 21:00: the 8-9 pm report burst (pull_boats.py)
    kept = [p for tt, p, x in inm if x != 'D' or (lo <= p <= hi and tt >= cut)]
    if not kept: return None
    return dict(o=kept[0], h=max(kept), l=min(kept), c=kept[-1], n_drop=len(inm) - len(kept))


def clean(B, log=None):
    """B: 1-minute bars (sym, t naive ET, o, h, l, c, ...). Returns (cleaned bars, stats). Bars not flagged are untouched."""
    if not len(B): return B, dict(checked=0, rebuilt=0, dropped=0, prints=0)
    B = B.sort_values(['sym', 't']).reset_index(drop=True)
    F = flags(B)
    st = dict(checked=len(F), rebuilt=0, dropped=0, prints=0)
    if not len(F): return B, st
    ref = {}                                              # the name's own 21:10-21:39 range, per night
    nb = B[B.t.map(lambda t: t >= TAPE_FROM and 1270 <= t.hour * 60 + t.minute < 1300)]
    for (s, d), g in nb.groupby([nb.sym, nb.t.dt.date]): ref[(s, d)] = (g.l.min(), g.h.max())
    idx = {(s, t): i for i, (s, t) in enumerate(zip(B.sym, B.t))}
    drop = []
    from concurrent.futures import ThreadPoolExecutor
    G = [(m, sorted(g.sym.unique())) for m, g in F.groupby('t')]
    get = lambda mg: trades(mg[1], mg[0] - pd.Timedelta(minutes=1), mg[0] + pd.Timedelta(minutes=2))
    def one(mg):                                          # rebuilt bars of one minute; its trades are not kept (memory)
        m, syms = mg; T = get(mg)
        return m, [(s, _rebuild(T.get(s, []), m, ref.get((s, m.date())))) for s in syms]
    with ThreadPoolExecutor(WORKERS) as ex:
        done = list(ex.map(one, G))
    for m, rs in done:
        for s, r in rs:
            i = idx[(s, m)]
            if r == 'keep': continue
            if r is None: drop.append(i); st['dropped'] += 1; continue
            if r['n_drop']:
                st['rebuilt'] += 1; st['prints'] += r['n_drop']
                for k in 'ohlc': B.at[i, k] = r[k]
    if drop: B = B.drop(index=drop).reset_index(drop=True)
    if log: log(f"strays: {st['checked']} bars checked, {st['rebuilt']} rebuilt ({st['prints']} stray TRF prints left out), {st['dropped']} dropped")
    return B, st

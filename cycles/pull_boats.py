"""Overnight 1-minute bars for a ticker list, one parquet per session in <boats folder>/<session>.parquet, holding the night BEFORE
that session (prev day 20:00 -> session 04:00), so it slots straight into the bot's 20:00 -> 20:00 day.
   python3 pull_boats.py START END ticker_file   (needs Alpaca keys in env)

Which feed (AQA, 8 Dec 2026, Nasdaq 23/5; Albert's choice "the consolidated tape 9 pm-4 am + Blue Ocean 8-9 pm"):
  - sessions before Mon 7 Dec 2026: Blue Ocean (feed='boats') 20:00-04:00, as the kit always did (the night existed only there);
  - sessions from Mon 7 Dec 2026 (the night from Sun 6 Dec 20:00 ET): Blue Ocean 20:00-20:59 (the exchanges and the SIP are dark),
    then the consolidated tape (feed='sip', every venue, Blue Ocean's own trades included) 21:00-03:59. Never both for one minute.
  - The tape's 21:00 minute holds every dark-venue trade of 20:00-20:59 too: the ATSs report them to FINRA in one burst at 21:00
    (21:00:00-21:00:14 on Mon 7 Dec, to 21:00:37 on Sun 6 Dec, all as TRF prints, exchange D). Alpaca's 21:00 bar therefore spans
    the whole 8-9 pm hour. It is rebuilt here from the tape without the burst: every exchange print of the minute, and the TRF prints
    from the end of the burst (the first second after which the night's TRF print count stays under 3% of its burst peak for 3
    seconds). The bar follows Alpaca's own rule (checked on 23 night minutes of 8 names: o / h / l / c / v / n equal): price from
    trades without conditions B C G H I M N P Q R U V W Z 4 7 9, volume and count from every trade, no bar if no trade sets a price.
    TRF prints of 21:00 inside the burst are lost with it (about 1% of that minute's trades on NVDA).
  - The tape's 00:00 ET minute bar arrives about a day late (measured 9 Dec 2026: the night before 9 Dec had no 00:00 bar for any name
    at 22:35 ET, though NVDA traded 145 times in that minute; the night before 8 Dec had it, 58 names, a day later). Every other minute
    arrives on time. When Alpaca has no 00:00 bar for a name, the minute is built here from the tape with the same rule as 21:00 (no
    burst to leave out); Alpaca's bar is used whenever it exists, so a re-pull a day later replaces the built one (AQA, 9 Dec 2026)."""
import os, sys, datetime as dt, collections, pandas as pd, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import config as C, data as D, scan_orig as S
OUT = C.BOATS
SIP_FROM = pd.Timestamp('2026-12-07')                                 # first session whose night is on the consolidated tape
EXCL_PX = set('B C G H I M N P Q R U V W Z 4 7 9'.split())            # conditions that do not set a bar's price (Alpaca SIP bars)
BAR_URL = 'https://data.alpaca.markets/v2/stocks/bars'
TRADE_URL = 'https://data.alpaca.markets/v2/stocks/trades'


def utc(ts):
    return pd.Timestamp(ts).tz_localize('America/New_York').tz_convert('UTC').strftime('%Y-%m-%dT%H:%M:%SZ')


def pull_bars(syms, start, end, feed):
    rows = []
    for i in range(0, len(syms), 100):
        tok = None
        while True:
            p = dict(symbols=','.join(syms[i:i + 100]), timeframe='1Min', start=start, end=end, feed=feed, limit=10000, adjustment='raw')
            if tok: p['page_token'] = tok
            r = D.get(BAR_URL, p, D.AH())
            if r.status_code != 200: raise RuntimeError(r.text[:200])
            j = r.json()
            for s, bs in (j.get('bars') or {}).items():
                for x in bs: x['sym'] = s; rows.append(x)
            tok = j.get('next_page_token')
            if not tok: break
    return rows


def pull_trades(syms, start, end):
    out = collections.defaultdict(list)
    for i in range(0, len(syms), 100):
        tok = None
        while True:
            p = dict(symbols=','.join(syms[i:i + 100]), start=start, end=end, feed='sip', limit=10000)
            if tok: p['page_token'] = tok
            r = D.get(TRADE_URL, p, D.AH())
            if r.status_code != 200: raise RuntimeError(r.text[:200])
            j = r.json()
            for s, ts in (j.get('trades') or {}).items(): out[s] += ts
            tok = j.get('next_page_token')
            if not tok: break
    return out


def burst_end(trades, open_utc):
    """Seconds after 21:00:00 ET at which the 8-9 pm report burst is over: the first second s >= 1 from which the TRF print count
    (all names) stays under 3% of its peak second for 3 seconds. 0 when there is no burst."""
    c = collections.Counter()
    for ts in trades.values():
        for t in ts:
            if t.get('x') == 'D':
                sec = int((pd.Timestamp(t['t']) - open_utc).total_seconds())
                if 0 <= sec < 60: c[sec] += 1
    if not c: return 0
    lim = max(c.values()) * 0.03
    for s in range(1, 58):
        if all(c.get(k, 0) <= lim for k in (s, s + 1, s + 2)): return s
    return 60


def rebuild_minute(trades, open_utc, end_s=0):
    """One bar per name for the minute starting at open_utc, from its trades with Alpaca's bar rule; TRF prints (exchange D) in the
    first end_s seconds are left out (the 21:00 ET burst; 0 = keep every trade, as for the 00:00 ET minute). See the module text."""
    cut = open_utc + pd.Timedelta(seconds=end_s); stop = open_utc + pd.Timedelta(minutes=1); rows = []
    for s, ts in trades.items():
        kept = []
        for t in ts:
            tt = pd.Timestamp(t['t'])
            if tt < open_utc or tt >= stop: continue
            if t.get('x') == 'D' and tt < cut: continue
            kept.append((tt, t))
        kept.sort(key=lambda z: z[0])
        px = [t for _, t in kept if not (set(t.get('c') or []) - {' ', '@', 'F', 'T'}) & EXCL_PX]
        if not px: continue
        rows.append(dict(sym=s, t=open_utc.isoformat(), o=px[0]['p'], h=max(t['p'] for t in px), l=min(t['p'] for t in px),
                         c=px[-1]['p'], v=sum(t['s'] for _, t in kept), n=len(kept)))
    return rows


def main():
    a, b = dt.date.fromisoformat(sys.argv[1]), dt.date.fromisoformat(sys.argv[2])
    syms = open(sys.argv[3]).read().split()
    sess = [pd.Timestamp(d) for d in S.cal(a, b)]
    start = utc(sess[0] - pd.Timedelta(days=4)); end = utc(sess[-1] + pd.Timedelta(hours=4))
    rows = pull_bars(syms, start, end, 'boats')
    for x in rows: x['src'] = 'boats'
    new = [s for s in sess if s >= SIP_FROM]
    burst = {}
    if new:
        rows += [dict(x, src='sip') for x in pull_bars(syms, utc(new[0] - pd.Timedelta(hours=3)), end, 'sip')]
        for s in new:                                                 # the 21:00 minute of the night before session s
            op = pd.Timestamp(s - pd.Timedelta(hours=3)).tz_localize('America/New_York').tz_convert('UTC')
            tr = pull_trades(syms, op.strftime('%Y-%m-%dT%H:%M:%SZ'), (op + pd.Timedelta(minutes=1)).strftime('%Y-%m-%dT%H:%M:%SZ'))
            e = burst_end(tr, op); burst[s] = e
            rows += [dict(x, src='sip2100') for x in rebuild_minute(tr, op, e)]
            m0 = pd.Timestamp(s).tz_localize('America/New_York').tz_convert('UTC')      # 00:00 ET of the night before session s
            tr0 = pull_trades(syms, m0.strftime('%Y-%m-%dT%H:%M:%SZ'), (m0 + pd.Timedelta(minutes=1)).strftime('%Y-%m-%dT%H:%M:%SZ'))
            rows += [dict(x, src='sip0000') for x in rebuild_minute(tr0, m0, 0)]
    if not rows:                                                     # AQA, 1 Nov 2026: names with no overnight trades in the range
        print('BOATS sessions 0 bars 0 symbols 0 of', len(syms)); sys.exit(0)
    X = pd.DataFrame(rows)
    X['t'] = pd.to_datetime(X.t, utc=True).dt.tz_convert('America/New_York').dt.tz_localize(None)
    h = X.t.dt.hour; X = X[(h >= 20) | (h < 4)].copy()
    # session the night belongs to: the first session date whose 04:00 is after the bar
    sd = pd.Series(sess); edge = (sd + pd.Timedelta(hours=4)).values
    ix = np.searchsorted(edge, X.t.values, side='right')            # first session whose 04:00 is after the bar (vectorised)
    X['session'] = pd.Series(np.where(ix < len(sd), sd.values[np.minimum(ix, len(sd) - 1)], np.datetime64('NaT', 'ns')), index=X.index)
    X = X.dropna(subset=['session'])
    X = X[X.t >= X.session - pd.Timedelta(hours=4)]          # only the night right before the session (prev day 20:00 on)
    # 23/5 rule: before SIP_FROM Blue Ocean only; from it Blue Ocean 20:00-20:59, the tape from 21:00 with its 21:00 minute rebuilt
    old = X.session < SIP_FROM; hr = X.t.dt.hour; m2100 = (hr == 21) & (X.t.dt.minute == 0)
    keep = (old & (X.src == 'boats')) | (~old & (((X.src == 'boats') & (hr == 20)) | ((X.src == 'sip') & (hr != 20) & ~m2100) | (X.src == 'sip2100')
                                                  | (X.src == 'sip0000')))
    X = X[keep]
    key = X.sym + '|' + X.t.astype(str)                              # 00:00 built from the tape only where Alpaca has no bar yet
    late = (X.src == 'sip0000') & ~key.isin(set(key[X.src == 'sip']))
    X = X[(X.src != 'sip0000') | late]; filled = int(late.sum())
    dup = X.duplicated(['sym', 't']).sum()
    if dup: raise RuntimeError(f'{dup} duplicate (sym, minute) rows after the feed rule')
    n = 0
    for s, g in X.groupby('session'):
        p = f'{OUT}/{s:%Y-%m-%d}.parquet'; g = g[['sym', 't', 'o', 'h', 'l', 'c', 'v']]
        if os.path.exists(p): g = pd.concat([pd.read_parquet(p), g]).drop_duplicates(['sym', 't'], keep='last')   # merge with symbols already saved
        g.sort_values(['sym', 't']).to_parquet(p); n += 1
    bt = ' '.join(f'{s:%m-%d}:{e}s' for s, e in burst.items())
    print('BOATS sessions', n, 'bars', len(X), 'symbols', X.sym.nunique(), 'of', len(syms),
          '| 23/5 nights (Blue Ocean 20-21, tape 21-04):', len(new), ('burst ends ' + bt) if bt else '',
          f'| 00:00 ET built from the tape for {filled} names (no Alpaca bar yet)' if new else '')


if __name__ == '__main__':
    main()

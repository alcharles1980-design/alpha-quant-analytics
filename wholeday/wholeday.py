#!/usr/bin/env python3
"""Whole-day (4 am - 8 pm ET) high and low of every ADV-list name, per finished session (AQA v736, 27 Nov 2026).
v757 (2 Dec 2026): and of every name in Stock Selection's Other and Shortlist (stock_selection_names), the same way.

For Stock Selection's Whole-day ATR group. The user's definition (27 Nov 2026):
  * the whole day = pre-market + regular + after-hours, 4 am to 8 pm ET (the overnight session is not included);
  * a pre-market or after-hours price counts only if at least 3 trades OR at least $100,000 traded at or beyond it
    ("3 trades or $100k"), so a single small print cannot stretch the range;
  * trades come from the SIP tape with odd lots (condition I) and any print outside its own 1-minute bar left out, which is what
    the bars themselves do (checked on 600 sessions: the tape's extremes then equal the bars' extremes exactly).
The regular-session high and low are the daily bar's (regular session only, CLAUDE.md 5.9). The page keeps the official previous close,
so a whole-day true range is never below the regular one. Research and the rule's test: research/whole-day-atr/README.md.

How it stays cheap: per name and side, the extended-hours minutes whose bar goes beyond the regular high (or low) are read from the
tape highest first, and reading stops as soon as the confirmed price is at or beyond the next minute's bar extreme (no later minute
can then change it). Most names need one or two minutes of tape per side.

Prices are stored AS TRADED that day (adjustment=raw) with the day's raw close, so the page can scale them to its split-adjusted
history (f = adjusted close / raw close), which stays right after a later split.

v740 (28 Nov 2026) adds, per name and session, the back-and-forth path and swing counts for Stock Selection's Back-and-forth group
(the user's "option 2", research/overlap-ratio/README.md), from the session's 5-minute SIP bars 4:00-20:00 ET (adjustment=raw):
  * path5 = |first bar's close - its open| + sum of |close - previous close| (the distance price walked in 5-minute steps; the page
    divides it by the confirmed range wd_h - wd_l, both as traded that day);
  * sw05 / sw10 / sw15 / sw20 = moves of at least 0.5% / 1% / 1.5% / 2% between turning points on the same prices (first open, then
    every close): a zigzag where a turning point needs price to come back that much from it; the move still running at 8 pm counts;
  * bars5 = how many 5-minute bars the session had (a check).
A stored row without path5 (written before v740) counts as missing, so the next run recomputes it.

v751 (30 Nov 2026) keeps 12 months: every list name complete for the last 260 finished sessions (the path and swings only for the last
25, which is all the Back-and-forth group reads), for Stock Selection's 12-month baseline (Last session x usual, Current regime x usual:
the median whole-day true range of the last 252 sessions, rpc wholeday_usual). Each row also carries
  * pc = the previous official close in this row's price basis (as traded that session): the prior session's close x this session's raw
    close / its adjusted close, adjustment split,spin-off (the page's basis), so a whole-day true range can be worked out from the row
    alone, right across a split or spin-off: (max(wd_h, pc) - min(wd_l, pc)) / pc. None for a name's first session.
A stored row without pc (written before v751) counts as missing.

v762 (7 Dec 2026): the path and swings are PAUSED (PATH_ON = False). Stock Selection's Back and forth group was replaced by Choppiness
(Albert: "pause the old back and forth"), so nothing reads them: no 5-minute bars are fetched, new rows carry none, and a stored row
without them no longer counts as missing. The code stays; set PATH_ON = True to resume (the next run then fills the last NEED_PATH
sessions again, as it did when v740 started).

v766 (8 Dec 2026, Nasdaq 23/5; Albert's choice "add the night session"): from the session of Mon 7 Dec the whole day starts at
9 pm ET the evening before (the exchanges' night session, every venue on the consolidated tape) and runs to 8 pm: 21:00 the previous
calendar day to 03:59, then 4 am to 8 pm as before, with the same 3-trades-or-$100k rule for every price outside the regular session.
Blue Ocean's 8-9 pm trades are not part of it. The tape reports every dark-venue 8-9 pm trade in one burst at 9:00 pm (FINRA TRF prints,
exchange D, 21:00:00 to 21:00:37 on the first nights), so in the 9:00 pm minute TRF prints are left out (that minute's exchange prints
count). A night extreme is stored with src 'pre' (it is before the open; the table's check allows pre / reg / post) and the time of its
first qualifying trade, which tells it apart (evening before, 21:00-23:59, or 00:00-03:59). Sessions before 7 Dec are unchanged.

9 Dec 2026: Alpaca's 1-minute bar for 00:00 ET arrives about a day late (the night before 9 Dec had none for any name at 22:35 ET; the
other minutes arrive on time), so a night computed the same evening never saw that minute as a candidate. When a name has no 00:00 bar,
it is built from that minute's trades with Alpaca's bar rule (as cycles/pull_boats.py: price from trades without conditions
B C G H I M N P Q R U V W Z 4 7 9; checked equal to Alpaca's own 00:00 bar, o / h / l / c / v / n, on the 108 bars of the nights before
7 and 8 Dec), and side() reads its tape like any other candidate minute. No row stored for 7-9 Dec would have changed (their midnight
minute held no name's night extreme).

Writes public.wholeday_ranges through the Edge Function wholeday-publish, which accepts only this workflow's GitHub OIDC token
(permissions: id-token: write; the v725 pattern). Alpaca keys come from the app (rpc get_app_client_keys) into this process only.

  python3 wholeday/wholeday.py                    # nightly: every current list name complete for the last 260 finished sessions
  python3 wholeday/wholeday.py --day 2026-11-25   # recompute these sessions for every name
  python3 wholeday/wholeday.py --local out.json --tickers NVDA,DUK --sessions 20   # compute only, no publish (testing)
"""
import os, sys, json, time, argparse, threading, datetime as dt, concurrent.futures as cf
import requests
from zoneinfo import ZoneInfo

ET, UTC = ZoneInfo('America/New_York'), dt.timezone.utc
DATA = 'https://data.alpaca.markets/v2/stocks'
TRADING = 'https://paper-api.alpaca.markets/v2'          # market calendar only (GET)
MIN_TRADES, MIN_USD = 3, 100_000.0
FN, AUD = 'wholeday-publish', 'aqa-wholeday'
NEED = 260                                              # sessions kept complete per list name (v751: the 12-month baseline reads 252)
NEED_PATH = 25                                          # of those, the last ones with the 5-minute path and swings (Back and forth reads 20)
PATH_ON = False                                         # v762: paused (nothing reads the path and swings since Back and forth left the page)
ADJ = 'split,spin-off'                                  # the page's price basis (prices as traded, splits and spin-offs adjusted)
WORKERS = 8
SWINGS = (('sw05', 0.005), ('sw10', 0.01), ('sw15', 0.015), ('sw20', 0.02))
NIGHT_FROM = '2026-12-07'                                # v766: sessions from here include the night from 9 pm ET the evening before
EXCL_PX = set('B C G H I M N P Q R U V W Z 4 7 9'.split())  # conditions that do not set a bar's price (Alpaca SIP bars; cycles/pull_boats.py)


def minute_bars(trades, t0):
    """{sym: bar} for the minute starting at t0 (UTC) from its trades, with Alpaca's bar rule (high / low from trades whose
    conditions are not in EXCL_PX; volume from every trade); no bar for a name with no such trade."""
    out = {}
    for s, ts in trades.items():
        px = []
        for t in ts:
            c = t.get('c') or []; c = c if isinstance(c, list) else [c]
            if not (set(c) - {' ', '@', 'F', 'T'}) & EXCL_PX: px.append(t)
        if not px: continue
        px.sort(key=lambda t: t['t'])
        out[s] = dict(t=t0.strftime('%Y-%m-%dT%H:%M:%SZ'), o=px[0]['p'], h=max(t['p'] for t in px), l=min(t['p'] for t in px),
                      c=px[-1]['p'], v=sum(t['s'] for t in ts), n=len(ts), built=True)
    return out


def sb_headers():
    k = os.environ['SUPABASE_KEY']
    return {'apikey': k, 'Authorization': f'Bearer {k}', 'Content-Type': 'application/json'}


def load_keys():
    url = os.environ['SUPABASE_URL']
    if not os.environ.get('APCA_API_KEY_ID'):
        r = requests.post(f'{url}/rest/v1/rpc/get_app_client_keys', headers=sb_headers(), data='{}', timeout=30); r.raise_for_status()
        kv = {x['key']: x['value'] for x in r.json()}
        if not kv.get('alpaca_key') or not kv.get('alpaca_secret'): sys.exit('alpaca_key / alpaca_secret not returned by get_app_client_keys')
        os.environ['APCA_API_KEY_ID'] = kv['alpaca_key']; os.environ['APCA_API_SECRET_KEY'] = kv['alpaca_secret']
    print('keys loaded (alpaca from app_config, not printed)', flush=True)


STATUS_ID = None


def status(st, msg, pct=0):
    """pipeline_status row (mode 'wholeday'), so a failed night is visible like every other pipeline job."""
    global STATUS_ID
    print(f'[{st}] {msg}', flush=True)
    if os.environ.get('WHOLEDAY_LOCAL'): return
    try:
        url = os.environ['SUPABASE_URL']; h = dict(sb_headers(), Prefer='return=representation')
        body = dict(mode='wholeday', ticker='ALL', status=st, message=msg[:500], progress_pct=pct, run_id=os.environ.get('GITHUB_RUN_ID'),
                    updated_at=dt.datetime.now(UTC).isoformat())
        if STATUS_ID is None:
            r = requests.post(f'{url}/rest/v1/pipeline_status', headers=h, json=body, timeout=30)
            if r.ok and r.json(): STATUS_ID = r.json()[0]['id']
        else:
            requests.patch(f'{url}/rest/v1/pipeline_status?id=eq.{STATUS_ID}', headers=h, json=body, timeout=30)
    except Exception as e:
        print('status write failed:', e, flush=True)


_tl = threading.local()
LOCK = threading.Lock()
STATS = dict(req=0, trades=0, ctrl=0)


def session():
    s = getattr(_tl, 's', None)
    if s is None:
        s = _tl.s = requests.Session()
        s.headers.update({'APCA-API-KEY-ID': os.environ['APCA_API_KEY_ID'], 'APCA-API-SECRET-KEY': os.environ['APCA_API_SECRET_KEY']})
    return s


def aget(url, params):
    for a in range(7):
        try:
            r = session().get(url, params=params, timeout=90)
            if r.status_code == 200:
                with LOCK: STATS['req'] += 1
                return r.json()
            if r.status_code not in (429, 500, 502, 503, 504): raise RuntimeError(f'{url} HTTP {r.status_code} {r.text[:200]}')
        except (requests.ConnectionError, requests.Timeout):
            pass
        time.sleep(min(60, 2 * 2 ** a))
    raise RuntimeError(f'{url}: no answer after 7 tries')


def pages(url, params, key):
    """Every page (next_page_token followed); returns [(symbol, item)] for a dict reply, [item] for a list."""
    out, tok, n = [], None, 0
    while True:
        q = dict(params)
        if tok: q['page_token'] = tok
        j = aget(url, q); n += 1
        x = j.get(key) or {}
        if isinstance(x, dict):
            for s, v in x.items(): out.extend((s, i) for i in v)
        else: out.extend(x)
        tok = j.get('next_page_token')
        if not tok: return out
        if n > 400: raise RuntimeError(f'{url}: more than 400 pages')


def et_at(d, hh, mm):
    return dt.datetime(int(d[:4]), int(d[5:7]), int(d[8:]), hh, mm, tzinfo=ET)


def iso(x):
    return x.astimezone(UTC).strftime('%Y-%m-%dT%H:%M:%SZ')


def et_min(ts):
    x = dt.datetime.fromisoformat(ts[:19] + '+00:00').astimezone(ET); return x.hour * 60 + x.minute


def finished_sessions(n):
    """The last n sessions finished by now (a session is finished at 8 pm ET, the page's rule), with each one's close time."""
    now = dt.datetime.now(ET); today = now.date().isoformat()
    back = max(60, int(n * 1.5) + 20)                     # v751: 260 sessions reach back about 380 calendar days
    cal = aget(f'{TRADING}/calendar', dict(start=(now.date() - dt.timedelta(days=back)).isoformat(), end=today))
    fin = [(c['date'], c['close']) for c in cal if c['date'] < today or (c['date'] == today and now.hour >= 20)]
    return fin[-n:]


def universe():
    """Every name Stock Selection shows (v757): the four ADV lists, plus its Other and Shortlist names (stock_selection_names)."""
    url = os.environ['SUPABASE_URL']; out = set(); off = 0
    while True:                                   # Range pages: the REST cap is 1,000 rows (CLAUDE.md 5.1b)
        r = requests.get(f'{url}/rest/v1/stock_selection_names', params={'select': 'ticker'},
                         headers=dict(sb_headers(), **{'Range-Unit': 'items', 'Range': f'{off}-{off + 999}'}), timeout=60)
        r.raise_for_status(); pg = r.json(); out |= {x['ticker'] for x in pg}
        if len(pg) < 1000: break
        off += 1000
    if len(out) < 100: raise RuntimeError(f'stock_selection_names returned only {len(out)} names')
    return sorted(out)


def sb_get(path, params, rng=None):
    """A Supabase REST read, retried on a 5xx / timeout (the anon key's 3 s limit is close on a busy night)."""
    url = os.environ['SUPABASE_URL']; h = sb_headers()
    if rng: h = dict(h, **{'Range-Unit': 'items', 'Range': rng})
    for a in range(4):
        try:
            r = requests.get(f'{url}/rest/v1/{path}', params=params, headers=h, timeout=60)
            if r.status_code < 500:
                r.raise_for_status(); return r.json()
        except (requests.ConnectionError, requests.Timeout):
            pass
        time.sleep(3 * 2 ** a)
    raise RuntimeError(f'{path}: no answer after 4 tries')


def existing(sessions, path_from, first_of):
    """(ticker, session) pairs already stored complete: a row needs pc (v751; not on a name's first session, which has no previous
    close), and from path_from on also path5 (v740); others are recomputed. Read two sessions at a time (~700 rows, under the 1,000-row
    cap; a short index read each, retried on a 5xx)."""
    have = set()
    for i in range(0, len(sessions), 2):
        ds = sessions[i:i + 2]
        pg = sb_get('wholeday_ranges', {'select': 'ticker,session_date,path5,pc', 'session_date': 'in.(' + ','.join(ds) + ')'}, '0-999')
        if len(pg) >= 1000: raise RuntimeError('existing(): 1,000 rows or more for ' + ','.join(ds))
        have |= {(x['ticker'], x['session_date']) for x in pg
                 if (x['pc'] is not None or x['session_date'] == first_of.get(x['ticker'])) and (x['session_date'] < path_from or x['path5'] is not None)}
    return have


def own_history(tickers, first):
    """The sessions each name has in its own daily history: one range request, split,spin-off, as the page makes it. A single-day
    request can return another security's bar under the same ticker, or a zero-volume placeholder (SPCX before 12 Jun 2026: an old ETF,
    then 0-volume bars at $21.98), which a range request leaves out. Only these sessions are computed (v751)."""
    out = {}; end = dt.datetime.now(ET).date().isoformat() + 'T23:59:59Z'
    for i in range(0, len(tickers), 50):
        for s, b in pages(f'{DATA}/bars', dict(symbols=','.join(tickers[i:i + 50]), timeframe='1Day', start=first, end=end, limit=10000,
                                               adjustment=ADJ, feed='sip'), 'bars'):
            out.setdefault(s, set()).add(bar_day(b))
    return out


def swings(px, thr):
    """Moves of at least thr (a fraction) between turning points of px. The first move starts at px[0] once price has gone thr either way;
    a move ends at its extreme when price comes back at least thr x that extreme; the move still running at the end counts."""
    # A move of exactly thr counts ("at least"). Prices move in whole cents, so they land on the threshold exactly ($46.00 -> $46.23 is
    # 0.5%), and plain float tests round such a move either way (p >= x * 1.005 and p / x - 1 >= 0.005 disagree). The tolerance (1e-9 of
    # the price) is far below one cent on any price, so it only settles exact ties.
    t = thr - 1e-9
    piv = ext = px[0]; d = 0; legs = 0
    for p in px[1:]:
        if d == 0:
            if p - piv >= t * piv: d, ext = 1, p
            elif piv - p >= t * piv: d, ext = -1, p
            continue
        if (d == 1 and p > ext) or (d == -1 and p < ext): ext = p; continue
        if (d == 1 and ext - p >= t * ext) or (d == -1 and p - ext >= t * ext):
            legs += 1; piv, ext, d = ext, p, -d
    return legs + (1 if d else 0)


def path_swings(bars):
    """path5, the four swing counts and bars5 from one session's 5-minute bars (time order); all None when there are none."""
    if not bars: return dict(path5=None, bars5=None, **{k: None for k, _ in SWINGS})
    px = [bars[0]['o']] + [b['c'] for b in bars]
    out = dict(path5=round(sum(abs(px[i] - px[i - 1]) for i in range(1, len(px))), 6), bars5=len(bars))
    out.update({k: swings(px, t) for k, t in SWINGS})
    return out


def confirmed(got, hi):
    """The furthest price with at least MIN_TRADES trades or MIN_USD traded at or beyond it, among the trades read; None if none."""
    n, usd = 0, 0.0
    for p, s, _ in sorted(got, key=(lambda g: -g[0]) if hi else (lambda g: g[0])):
        n += 1; usd += p * s
        if n >= MIN_TRADES or usd >= MIN_USD: return p
    return None


STRAY_TOL, STRAY_NIGHT_TOL = 0.002, 0.01                   # 12 Dec 2026: late TRF prints (side(); cycles/strays.py)


def side(sym, ext, hi, edge, opens=None, burst=None):
    """Confirmed extended-hours extreme beyond the regular high (hi) or low; (price, src, first time) or (edge, 'reg', None).
    opens = the session's 9:30 ET (src 'pre' before it, else 'post'); burst = the night's 9:00 pm minute, whose TRF prints are skipped."""
    if hi: cands = sorted(((b['h'], t0, b) for t0, b in ext if b['h'] > edge + 1e-9), key=lambda x: -x[0])
    else: cands = sorted(((b['l'], t0, b) for t0, b in ext if b['l'] < edge - 1e-9), key=lambda x: x[0])
    got, best = [], None
    nref = None                                                         # 12 Dec 2026: the name's own 21:10-21:39 range (stray rule)
    if burst is not None:
        nb = [bb for tb, bb in ext if burst + dt.timedelta(minutes=10) <= tb < burst + dt.timedelta(minutes=40)]
        if nb: nref = (min(x['l'] for x in nb), max(x['h'] for x in nb))
    for i, (bx, t0, b) in enumerate(cands):
        # 12 Dec 2026 (cycles/strays.py): read a minute either side too, and leave out TRF prints (exchange D) more than 0.2% outside the
        # exchanges' range of those 3 minutes: off-exchange trades reported late at the price of hours earlier (21:00-21:05 ET every
        # night since Nasdaq 23/5, single prints in the day). With fewer than 3 exchange prints, at 21:00-21:09 ET a TRF print more than
        # 1% outside the name's own 21:10-21:39 bars is left out; otherwise every print counts.
        tw = pages(f'{DATA}/{sym}/trades', dict(start=iso(t0 - dt.timedelta(minutes=1)), end=iso(t0 + dt.timedelta(minutes=2)), limit=10000,
                                                feed='sip'), 'trades')
        t1 = t0 + dt.timedelta(minutes=1)
        def _c(t):
            c = t.get('c') or []; return c if isinstance(c, list) else [c]
        lit = [t['p'] for t in tw if t.get('x') != 'D' and not (set(_c(t)) & EXCL_PX)]
        nightm = burst is not None and burst <= t0 < burst + dt.timedelta(minutes=10)
        if len(lit) >= 3: rng = (min(lit) * (1 - STRAY_TOL), max(lit) * (1 + STRAY_TOL))
        elif nightm and nref: rng = (nref[0] * (1 - STRAY_NIGHT_TOL), nref[1] * (1 + STRAY_NIGHT_TOL))
        else: rng = None
        tt = [t for t in tw if t0 <= dt.datetime.fromisoformat(t['t'][:19] + '+00:00') < t1]
        found = False
        for t in tt:
            c = _c(t)
            if 'I' in c: continue                                       # odd lots do not set a bar's high / low
            if burst is not None and t0 == burst and t.get('x') == 'D': continue   # v766: the 8-9 pm dark-venue report burst
            p = t['p']
            if abs(p - bx) < 1e-9: found = True
            if rng and t.get('x') == 'D' and not (rng[0] <= p <= rng[1]):
                with LOCK: STATS['stray'] = STATS.get('stray', 0) + 1
                continue
            if p > b['h'] + 1e-9 or p < b['l'] - 1e-9: continue           # a print the bar itself leaves out
            if (hi and p > edge + 1e-9) or (not hi and p < edge - 1e-9): got.append((p, t['s'], t['t']))
        with LOCK:
            STATS['trades'] += len(tt)
            if not found: STATS['ctrl'] += 1                               # the tape did not show the bar's own extreme
        best = confirmed(got, hi)
        if i + 1 >= len(cands): break
        nxt = cands[i + 1][0]
        if best is not None and ((hi and best >= nxt - 1e-12) or (not hi and best <= nxt + 1e-12)): break
    if best is None: return edge, 'reg', None
    first = min(ts for p, s, ts in got if (p >= best - 1e-9 if hi else p <= best + 1e-9))
    if opens is not None:
        return best, ('pre' if dt.datetime.fromisoformat(first[:19] + '+00:00') < opens else 'post'), first
    return best, ('pre' if et_min(first) < 570 else 'post'), first


def bar_day(b):
    return dt.datetime.fromisoformat(b['t'][:19] + '+00:00').astimezone(ET).date().isoformat()


def compute_session(d, close, tickers, with_path=True):
    t_0 = time.time(); r0, tr0, c0 = STATS['req'], STATS['trades'], STATS['ctrl']
    ch, cm = int(close[:2]), int(close[3:5])
    daily = {}
    for i in range(0, len(tickers), 100):
        for s, b in pages(f'{DATA}/bars', dict(symbols=','.join(tickers[i:i + 100]), timeframe='1Day', start=d, end=d + 'T23:59:59Z',
                                               limit=10000, adjustment='raw', feed='sip'), 'bars'):
            if bar_day(b) == d: daily[s] = b
    # v751: pc, the previous official close in this session's basis = the prior bar's adjusted close x raw close / adjusted close (split,
    # spin-off adjusted, the page's basis; the ratio of two adjusted closes does not change with a later split). The prior bar is the
    # last one before d in the 14 days before it, as the page takes the previous bar of its history (a halt skips sessions).
    adj = {}
    d0 = (dt.date.fromisoformat(d) - dt.timedelta(days=14)).isoformat()
    for i in range(0, len(tickers), 100):
        for s, b in pages(f'{DATA}/bars', dict(symbols=','.join(tickers[i:i + 100]), timeframe='1Day', start=d0, end=d + 'T23:59:59Z',
                                               limit=10000, adjustment=ADJ, feed='sip'), 'bars'):
            adj.setdefault(s, []).append((bar_day(b), b['c']))

    def prev_close(sym):
        a = sorted(adj.get(sym, [])); today = [c for x, c in a if x == d]; before = [c for x, c in a if x < d]
        if not today or not before or not (today[-1] > 0) or not (before[-1] > 0): return None
        return round(before[-1] * daily[sym]['c'] / today[-1], 6)
    win = [(et_at(d, 4, 0), et_at(d, 9, 29)), (et_at(d, ch, cm), et_at(d, 19, 59))]   # extended hours; `end` is inclusive for bars
    night = d >= NIGHT_FROM                                         # v766: the night from 9 pm ET the evening before
    prev = (dt.date.fromisoformat(d) - dt.timedelta(days=1)).isoformat()
    n0, n1 = et_at(prev, 21, 0), et_at(d, 4, 0)
    if night: win = [(n0, et_at(d, 3, 59))] + win
    opens = et_at(d, 9, 30)
    ext = {}
    names = [t for t in tickers if t in daily and (daily[t].get('v') or 0) > 0]      # v751: a 0-volume bar is no session
    for i in range(0, len(names), 50):
        for a, z in win:
            for s, b in pages(f'{DATA}/bars', dict(symbols=','.join(names[i:i + 50]), timeframe='1Min', start=iso(a), end=iso(z), limit=10000,
                                                   adjustment='raw', feed='sip'), 'bars'):
                m = et_min(b['t']); tb = dt.datetime.fromisoformat(b['t'][:19] + '+00:00')
                if (bar_day(b) == d and 240 <= m < 1200 and not (570 <= m < ch * 60 + cm)) or (night and n0 <= tb < n1):
                    ext.setdefault(s, []).append((tb, b))
    mid = 0
    if night:                                                       # 9 Dec 2026: the 00:00 ET bar arrives a day late; build it from the tape
        m0 = et_at(d, 0, 0).astimezone(UTC)
        miss = [t for t in names if not any(tb == m0 for tb, _ in ext.get(t, []))]
        tr = {}
        for i in range(0, len(miss), 100):
            for s, t in pages(f'{DATA}/trades', dict(symbols=','.join(miss[i:i + 100]), start=iso(m0), end=iso(m0 + dt.timedelta(minutes=1)),
                                                     limit=10000, feed='sip'), 'trades'):
                tr.setdefault(s, []).append(t)
        for s, b in minute_bars(tr, m0).items():
            ext.setdefault(s, []).append((m0, b)); mid += 1

    m5 = {}                                                         # v740: 5-minute bars 4:00-20:00 ET for the path and swings
    for i in (range(0, len(names), 50) if with_path else ()):       # v751: only for the last NEED_PATH sessions
        for s, b in pages(f'{DATA}/bars', dict(symbols=','.join(names[i:i + 50]), timeframe='5Min', start=iso(et_at(d, 4, 0)),
                                               end=iso(et_at(d, 19, 55)), limit=10000, adjustment='raw', feed='sip'), 'bars'):
            if 240 <= et_min(b['t']) < 1200: m5.setdefault(s, []).append(b)

    def one(sym):
        db = daily[sym]; e = ext.get(sym, [])
        bu = n0.astimezone(UTC) if night else None
        h, hs, ha = side(sym, e, True, db['h'], opens, bu)
        l, ls, la = side(sym, e, False, db['l'], opens, bu)
        return dict(ticker=sym, session_date=d, reg_h=db['h'], reg_l=db['l'], c=db['c'], wd_h=h, wd_l=l,
                    raw_h=max([db['h']] + [b['h'] for _, b in e]), raw_l=min([db['l']] + [b['l'] for _, b in e]),
                    wd_h_src=hs, wd_l_src=ls, wd_h_at=ha, wd_l_at=la, pc=prev_close(sym), **path_swings(sorted(m5.get(sym, []), key=lambda b: b['t'])))

    with cf.ThreadPoolExecutor(WORKERS) as ex:
        rows = list(ex.map(one, names))
    info = dict(session=d, names=len(rows), no_bar=len(tickers) - len(names), midnight_built=mid, requests=STATS['req'] - r0, trades=STATS['trades'] - tr0,
                ctrl=STATS['ctrl'] - c0, night=night, night_hi=sum(1 for r in rows if r['wd_h_at'] and r['wd_h_at'] < iso(et_at(d, 4, 0))),
                night_lo=sum(1 for r in rows if r['wd_l_at'] and r['wd_l_at'] < iso(et_at(d, 4, 0))), ext_hi=sum(1 for r in rows if r['wd_h_src'] != 'reg'), ext_lo=sum(1 for r in rows if r['wd_l_src'] != 'reg'),
                no_path=sum(1 for r in rows if r['path5'] is None), no_pc=sum(1 for r in rows if r['pc'] is None), with_path=with_path,
                seconds=round(time.time() - t_0, 1))
    print('session', json.dumps(info), flush=True)
    return rows, info


def oidc_token(aud):
    u, t = os.environ.get('ACTIONS_ID_TOKEN_REQUEST_URL'), os.environ.get('ACTIONS_ID_TOKEN_REQUEST_TOKEN')
    if not u or not t: raise RuntimeError('no GitHub OIDC token: rows are published only from the wholeday workflow (permissions: id-token: write)')
    r = requests.get(u, params={'audience': aud}, headers={'Authorization': f'bearer {t}'}, timeout=30); r.raise_for_status()
    return r.json()['value']


def publish(rows):
    """Upsert through the Edge Function, then read the session back: every row must be there with these values."""
    url = os.environ['SUPABASE_URL']; d = rows[0]['session_date']
    r = requests.post(f'{url}/functions/v1/{FN}', headers=dict(sb_headers(), **{'x-github-oidc': oidc_token(AUD)}), json={'rows': rows}, timeout=120)
    if not r.ok: raise RuntimeError(f'publish {d}: HTTP {r.status_code} {r.text[:300]}')
    got = {}; off = 0
    while True:
        pg = sb_get('wholeday_ranges', {'select': 'ticker,wd_h,wd_l,path5,sw05,sw10,sw15,sw20,bars5,pc', 'session_date': f'eq.{d}', 'order': 'ticker'},
                    f'{off}-{off + 999}')
        got.update({x['ticker']: x for x in pg})
        if len(pg) < 1000: break
        off += 1000
    def same(a, b):                                 # b = sent; a path sent as None keeps the stored one (coalesce in the writer)
        return b is None or (a is not None and abs(float(a) - float(b)) <= 1e-9)
    bad = [x['ticker'] for x in rows if x['ticker'] not in got
           or not all(same(got[x['ticker']][k], x[k]) for k in ('wd_h', 'wd_l', 'path5', 'sw05', 'sw10', 'sw15', 'sw20', 'bars5', 'pc'))]
    if bad: raise RuntimeError(f'publish {d}: {len(bad)} rows not read back as sent ({", ".join(bad[:8])})')
    print(f'published {d}: {r.json()}; {len(rows)} rows read back', flush=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--sessions', type=int, default=NEED)
    ap.add_argument('--day', default='', help='recompute these sessions (comma-separated) for every name')
    ap.add_argument('--tickers', default='', help='restrict to these names (testing)')
    ap.add_argument('--local', default='', help='compute only and write the rows to this JSON file (no publish)')
    a = ap.parse_args()
    if a.local: os.environ['WHOLEDAY_LOCAL'] = '1'
    load_keys()
    status('running', 'whole-day ranges: planning', 1)
    tickers = [t.strip().upper() for t in a.tickers.split(',') if t.strip()] or universe()
    fin = finished_sessions(max(a.sessions, 1))
    close_of = dict(fin)
    recent = [d for d, _ in fin[-NEED_PATH:]] if PATH_ON else []    # v751: the path and swings only for these; v762: none while paused
    days = [d for d in a.day.split(',') if d]
    own = own_history(tickers, min([fin[0][0]] + days))              # v751: only sessions in each name's own history
    if a.day:
        todo = {d: [t for t in tickers if d in own.get(t, ())] for d in days}
        for d in todo:
            if d not in close_of: close_of.update(dict(finished_sessions(NEED)))
            if d not in close_of: raise SystemExit(f'{d} is not a finished session in the last {NEED}')
        if PATH_ON and not set(todo) <= set(recent): recent = [d for d, _ in finished_sessions(NEED_PATH)]
    elif a.local:
        todo = {d: [t for t in tickers if d in own.get(t, ())] for d, _ in fin}
    else:
        have = existing([d for d, _ in fin], recent[0] if recent else '9999-12-31', {t: min(v) for t, v in own.items() if v})
        todo = {d: [t for t in tickers if d in own.get(t, ()) and (t, d) not in have] for d, _ in fin}
        todo = {d: v for d, v in todo.items() if v}
    total = sum(len(v) for v in todo.values())
    status('running', f'whole-day ranges: {total} name-sessions to compute over {len(todo)} sessions ({len(tickers)} names, last {len(fin)} sessions)', 3)
    out, infos, err = [], [], []
    for k, d in enumerate(sorted(todo)):
        try:
            rows, info = compute_session(d, close_of[d], todo[d], with_path=d in recent)
            infos.append(info)
            if a.local: out.extend(rows)
            elif rows: publish(rows)
        except Exception as e:
            err.append(f'{d}: {e}'); print('ERROR', d, e, flush=True)
        status('running', f'whole-day ranges: {k + 1} of {len(todo)} sessions done', 5 + int(90 * (k + 1) / max(1, len(todo))))
    if a.local: json.dump(dict(rows=out, sessions=infos), open(a.local, 'w')); print('wrote', a.local, len(out), 'rows', flush=True)
    msg = (f'whole-day ranges: {sum(i["names"] for i in infos)} rows over {len(infos)} sessions; {STATS["req"]:,} Alpaca requests, '
           f'{STATS["trades"]:,} tape trades read; tape check misses {STATS["ctrl"]}')
    if err:
        status('error', msg + '; FAILED: ' + '; '.join(err)[:300], 100); sys.exit(1)
    status('complete', msg, 100)


if __name__ == '__main__':
    main()

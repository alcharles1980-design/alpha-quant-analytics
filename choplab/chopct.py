"""AQA (choplab, v772, 10 Dec 2026): chop % for Stock Selection's "Chop %" group, worked out in the choppiness job for every name on the
page. Albert, 10 Dec 2026 01:06 ET: "add our chop percentage, which is the skill we just saved, as a new section and the foldable column
element in the same existing format that we added the other metrics."

The measure is the chop-percent skill's (SKILL.md and scripts/chop.py, saved 10 Dec 2026; Supabase claude_reference skill_chop_percent,
md5 93934d65c545b08a96d0ee0854241085), unchanged:

    chop % = 100 x ( |c1 - open| + sum |c_i - c_(i-1)| - |c_last - open| ) / open

over the 1-minute SIP bars (split-adjusted) of one regular session, 09:30-16:00 ET (the bars starting 09:30 to 15:59); open = the first
bar's open. A session with fewer than 300 bars gets no figure (the name barely traded); half days (closes before 16:00) are left out; the
window is the last 20 full sessions finished, and an average is the mean of the sessions with a figure (as chop.py: P.mean(axis=1)).

What this module adds, beyond the skill:
- the session in progress so far, from its bars to the last complete minute (needs 300/390 of the minutes so far), with the usual figure
  by that point of the day (the mean over the window's sessions of the same minutes, 09:30 to that minute);
- a cache of the window's 1-minute bars (choplab_data/min1.parquet + min1.json, saved with the half-hour cache), so a run reads only the
  session in progress and the newest finished one again (~30 requests) instead of 20 sessions (~320). The newest finished session is read
  again on every run: Alpaca's late corrections replace it, and a split (every earlier price re-adjusted) sends that name's whole window
  back to be read again, so the stored prices are always the ones the skill would fetch now.

Output per name (added to the lab's snapshot dict as r['aqa_cpct']), and the run's session list in meta.bars['min1']:
    v  [20 chop % or None, oldest first, the window's sessions]       x  {index: bars} for sessions with fewer than 390 bars
    l / p  the last / previous full session: d, o (open), tr (travel), net (|last - open|), pct, n (bars)
    c  the current session: d, st ('so far' | 'complete' | 'half day' | 'not started' | 'no session today'), k (minutes counted), n, o,
       tr, net, pct, u (usual by this point), un (sessions in u), need (bars needed so far)
Research only: Alpaca market data GET; no orders."""
from __future__ import annotations

import concurrent.futures as cf
import hashlib
import json
import math
import time
from pathlib import Path

import numpy as np
import pandas as pd

ET = 'America/New_York'
W = 20                 # the window (the skill's --days default)
MINBARS = 300          # the skill: a session with fewer bars is left out (the name barely traded)
FULL = 390             # 09:30-15:59
CHUNK = 100            # names per request (the skill's)
VERSION = 'chop % v1 (chop-percent skill, saved 10 Dec 2026)'
COLS = ['sym', 'd', 'm', 'o', 'c']


def _empty():
    return pd.DataFrame({'sym': pd.Series(dtype=str), 'd': pd.Series(dtype=str), 'm': pd.Series(dtype='int16'),
                         'o': pd.Series(dtype=float), 'c': pd.Series(dtype=float)})


def _r(x, k=4):
    return None if x is None or not math.isfinite(x) else round(float(x), k)


def chop(o, c):
    """the skill's formula on one session's bars (c in time order, o = the first bar's open): (pct, travel, net)"""
    c = np.asarray(c, float)
    tr = abs(c[0] - o) + float(np.abs(np.diff(c)).sum())
    net = abs(c[-1] - o)
    return 100 * (tr - net) / o, tr, net


def fetch_day(day, syms, upto=None):
    """the skill's request (chop.py day_bars): 1Min, SIP, adjustment=split, 09:30 to 15:59 ET (end inclusive), 100 names a request, paged.
    upto: an ET timestamp; only bars starting before it are kept (the session in progress). Returns bars, pages, {sym: error}"""
    from lab.data import alpaca as A
    t0 = pd.Timestamp(f'{day} 09:30', tz=ET)
    end = pd.Timestamp(f'{day} 15:59', tz=ET)
    if upto is not None:                                  # bars that closed at least a minute ago
        end = min(end, upto.floor('min') - pd.Timedelta(minutes=2))
    if end < t0:
        return _empty(), 0, {}
    iso = lambda t: t.tz_convert('UTC').isoformat().replace('+00:00', 'Z')
    rows, pages, errs = [], 0, {}
    for i in range(0, len(syms), CHUNK):
        grp = syms[i:i + CHUNK]
        p = dict(symbols=','.join(grp), timeframe='1Min', start=iso(t0), end=iso(end), feed='sip', adjustment='split', limit=10000)
        try:
            for _, items, _, _ in A.paged('/v2/stocks/bars', p, 'bars'):
                pages += 1
                for s, bs in (items or {}).items():
                    for b in bs:
                        rows.append((s, b['t'], b['o'], b['c']))
        except Exception as e:  # noqa: BLE001
            for s in grp:
                errs[s] = repr(e)[:200]
    if not rows:
        return _empty(), pages, errs
    B = pd.DataFrame(rows, columns=['sym', 't', 'o', 'c'])
    t = pd.to_datetime(B.t, utc=True).dt.tz_convert(ET)
    B['m'] = ((t.dt.hour * 60 + t.dt.minute) - 570).astype('int16')
    B['d'] = str(day)
    B = B[(B.m >= 0) & (B.m < FULL)].drop_duplicates(['sym', 'm'], keep='last')
    return B[COLS].sort_values(['sym', 'm']).reset_index(drop=True), pages, errs


class Cache:
    """the window's 1-minute bars of finished full sessions: min1.parquet (sym, d, m, o, c) and min1.json {d: [names asked]}"""

    def __init__(self, folder):
        self.dir = Path(folder); self.dir.mkdir(parents=True, exist_ok=True)
        self.pq, self.mf = self.dir / 'min1.parquet', self.dir / 'min1.json'
        self.B = pd.read_parquet(self.pq) if self.pq.exists() else _empty()
        self.M = json.loads(self.mf.read_text()) if self.mf.exists() else {}
        self.changed = False

    def signature(self):
        h = hashlib.sha256(json.dumps(self.M, sort_keys=True).encode())
        if len(self.B):
            B = self.B.sort_values(['sym', 'd', 'm'])
            h.update(pd.util.hash_pandas_object(B[COLS], index=False).values.tobytes())
        return h.hexdigest()

    def save(self):
        self.B.sort_values(['sym', 'd', 'm']).reset_index(drop=True).to_parquet(self.pq, index=False)
        self.mf.write_text(json.dumps(self.M, sort_keys=True))


def plan(S, now):
    """the window (the last 20 full sessions finished by `now`) and the state of today's session"""
    full = S[~S.early]
    done = [d.strftime('%Y-%m-%d') for d, c in zip(full.d, full.close) if c + pd.Timedelta(minutes=2) <= now]
    win = done[-W:]
    today = now.tz_localize(None).normalize()
    row = S[S.d == today]
    if row.empty:
        st = 'no session today'
    elif bool(row.early.iloc[0]):
        st = 'half day'
    elif now < row.open.iloc[0] + pd.Timedelta(minutes=3):
        st = 'not started'
    elif now >= row.close.iloc[0] + pd.Timedelta(minutes=2):
        st = 'complete'
    else:
        st = 'so far'
    return win, today.strftime('%Y-%m-%d'), st


def run(names, S, now, folder, workers=8, log=print):
    """returns ({sym: aqa_cpct dict}, meta dict for meta.bars['min1'], cache)"""
    t0 = time.time()
    cache = Cache(folder)
    win, today, st = plan(S, now)
    errs, pages = {}, 0
    if not win:
        return {}, dict(v=VERSION, s=[], err='no full session in the calendar'), cache
    newest = win[-1]
    # what to read: every (session, name) of the window never asked for, the newest finished session again for every name, and the
    # session in progress (so far)
    jobs = {}
    for d in win:
        asked = set(cache.M.get(d) or [])
        need = names if d == newest else [s for s in names if s not in asked]
        if need:
            jobs[d] = sorted(need)
    if st == 'so far':
        jobs[today] = list(names)
    F, ferr = {}, {}
    with cf.ThreadPoolExecutor(workers) as ex:
        fut = {}
        for d, syms in jobs.items():
            for i in range(0, len(syms), CHUNK):
                part = syms[i:i + CHUNK]
                fut[ex.submit(fetch_day, d, part, now if d == today and st == 'so far' else None)] = (d, part)
        for f in cf.as_completed(fut):
            d, part = fut[f]
            b, n, e = f.result()
            pages += n
            F.setdefault(d, []).append(b)
            for s in e:
                ferr.setdefault(d, {})[s] = e[s]
    F = {d: pd.concat(v, ignore_index=True) if v else _empty() for d, v in F.items()}
    # a split re-adjusts every earlier price: the newest finished session read again and changed by more than 0.1% -> read the name's
    # whole window again (a small change is Alpaca correcting a print: the new copy replaces the old)
    resplit = []
    if newest in F and len(cache.B):
        old = cache.B[cache.B.d == newest]
        x = old.merge(F[newest], on=['sym', 'm'], suffixes=('', '_n'))
        if len(x):
            with np.errstate(all='ignore'):
                g = (x.c_n / x.c - 1).abs().groupby(x.sym).median()
            resplit = sorted(g[g > 1e-3].index)
    if resplit:
        log(f'chop %: re-adjusted prices (split?) for {", ".join(resplit)}: their window read again')
        with cf.ThreadPoolExecutor(workers) as ex:
            got = list(ex.map(lambda d: (d, fetch_day(d, resplit)), [d for d in win if d != newest]))
        for d, (b, n, e) in got:
            pages += n
            F[d] = pd.concat([F.get(d, _empty())[lambda z: ~z.sym.isin(resplit)], b], ignore_index=True)
            for s in e:
                ferr.setdefault(d, {})[s] = e[s]
    # the cache: finished sessions of the window only; a fetched (session, name) replaces the stored one
    sig0 = cache.signature()
    keepB = cache.B[cache.B.d.isin(win) & cache.B.sym.isin(names)]
    for d in win:
        if d not in F:
            continue
        fetched = set(jobs.get(d, [])) | (set(resplit) if d != newest else set())
        fetched -= set(ferr.get(d, {}))
        keepB = keepB[~((keepB.d == d) & keepB.sym.isin(fetched))]
        keepB = pd.concat([keepB, F[d][F[d].sym.isin(fetched)]], ignore_index=True)
        cache.M[d] = sorted((set(cache.M.get(d) or []) & set(names)) | fetched)
    cache.M = {d: [s for s in cache.M[d] if s in set(names)] for d in win if d in cache.M}
    cache.B = keepB.sort_values(['sym', 'd', 'm']).reset_index(drop=True)[COLS]
    cache.changed = cache.signature() != sig0
    # the figures
    Bg = {k: g for k, g in cache.B.groupby(['sym', 'd'])}
    T = F.get(today) if st == 'so far' else None
    Tg = {k: g for k, g in T.groupby('sym')} if T is not None and len(T) else {}
    k_now = None
    if st == 'so far':
        k_now = int((now.floor('min') - pd.Timedelta(minutes=2) - pd.Timestamp(f'{today} 09:30', tz=ET)).total_seconds() // 60) + 1
        k_now = max(0, min(FULL, k_now))
    elif st == 'complete':
        k_now = FULL
    out = {}
    for s in names:
        miss = [d for d in win if s not in (cache.M.get(d) or [])]
        e = next((ferr[d][s] for d in ferr if s in ferr[d]), None)
        v, x, det = [], {}, {}
        for i, d in enumerate(win):
            g = Bg.get((s, d))
            n = 0 if g is None else len(g)
            if n < FULL:
                x[str(i)] = n
            if n >= MINBARS:
                pct, tr, net = chop(float(g.o.iloc[0]), g.c.to_numpy(float))
                v.append(_r(pct))
                det[d] = dict(d=d, o=_r(float(g.o.iloc[0])), tr=_r(tr), net=_r(net), pct=_r(pct), n=n)
            else:
                v.append(None)
                det[d] = dict(d=d, n=n)
        o = dict(v=v, x=x, l=det.get(win[-1]), p=det.get(win[-2]) if len(win) > 1 else None)
        if miss:
            o['miss'] = miss          # sessions this name could not be read for (an Alpaca error), not "no bars"
        if e:
            o['err'] = e
        # the current session
        c = dict(d=today, st=st)
        if st == 'complete':
            c.update(det.get(today, {}), k=FULL)
            c['d'] = today
            c['u'] = _r(np.nanmean([a for a in v if a is not None])) if any(a is not None for a in v) else None
            c['un'] = sum(a is not None for a in v)
        elif st == 'so far':
            c['k'] = k_now
            c['need'] = math.ceil(k_now * MINBARS / FULL)
            g = Tg.get(s)
            n = 0 if g is None else int((g.m < k_now).sum())
            c['n'] = n
            if today in ferr and s in ferr[today]:
                c['err'] = ferr[today][s]
            elif n and n >= c['need'] and k_now >= 2:
                gg = g[g.m < k_now]
                pct, tr, net = chop(float(gg.o.iloc[0]), gg.c.to_numpy(float))
                c.update(o=_r(float(gg.o.iloc[0])), tr=_r(tr), net=_r(net), pct=_r(pct))
            # the usual by this point of the day: the window's sessions (with a figure), the same minutes
            us = []
            for d in win:
                gw = Bg.get((s, d))
                if gw is None or len(gw) < MINBARS:
                    continue
                gw = gw[gw.m < k_now]
                if len(gw) >= 2:
                    us.append(chop(float(gw.o.iloc[0]), gw.c.to_numpy(float))[0])
            c['u'] = _r(float(np.mean(us))) if us else None
            c['un'] = len(us)
        o['c'] = c
        out[s] = o
    meta = dict(v=VERSION, s=win, today=today, st=st, k=k_now, pages=pages, resplit=resplit,
                errors=sum(len(v) for v in ferr.values()), seconds=round(time.time() - t0, 1))
    log(f"chop %: window {win[0]} to {win[-1]} ({len(win)} full sessions), today {st}{'' if k_now is None else f' ({k_now} minutes)'}; "
        f"{pages} requests, {meta['errors']} not read, {meta['seconds']} s; cache changed: {cache.changed}")
    return out, meta, cache

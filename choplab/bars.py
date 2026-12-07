"""AQA (choplab): a cache of the regular-session 30-minute bars the lab's choppiness engine reads, so a run does not fetch ~14 months
of bars for every name each time (336 names x ~22 pages each = ~7,400 Alpaca requests; a cached run asks for the last few sessions:
~40 requests). The bars are the ones engine.choppiness.fetch() asks for (30Min, adjustment=split, feed=sip), kept only for the slots
engine.choppiness.regular() uses (starts 09:30-15:30 ET), so a snapshot from them equals a snapshot from a fresh fetch.

choplab_data/bars.parquet   sym, t (UTC bar start), o, h, l, c
choplab_data/manifest.json  {sym: {"from": first date asked, "through": last session stored complete}}

Each run: a name not in the cache, or whose cache starts after the date the engine asks from (today - 435 days), is fetched in full;
every other name from the third-last session before today (or the session after its last stored one, if earlier) to now. A stored
bar of a session older than the newest stored one that comes back different (a split re-adjusts every earlier price) sends the
name back for a full fetch. The cache keeps sessions through the last one finished 30 minutes before the run."""
from __future__ import annotations

import concurrent.futures as cf
import json
from pathlib import Path

import numpy as np
import pandas as pd

ET = 'America/New_York'
COLS = ['sym', 't', 'o', 'h', 'l', 'c']


def _empty():
    return pd.DataFrame({'sym': pd.Series(dtype=str), 't': pd.Series(dtype='datetime64[ns, UTC]'),
                         **{c: pd.Series(dtype=float) for c in 'ohlc'}})


def _regular(B):
    t = B.t.dt.tz_convert(ET)
    m = (t.dt.hour * 60 + t.dt.minute).to_numpy()
    return B[(m >= 570) & (m <= 930) & ((m - 570) % 30 == 0)]


def _rows(items):
    rows = []
    for s, bars in (items or {}).items():
        for b in bars:
            rows.append((s, b['t'], b['o'], b['h'], b['l'], b['c']))
    return rows


def fetch(syms, start, end):
    """the engine's own request (engine.choppiness.fetch: 30Min, split-adjusted SIP, paged), regular slots only"""
    from lab.data import alpaca as A
    p = dict(symbols=','.join(syms), timeframe='30Min', start=str(start), end=str(end), adjustment='split', feed='sip',
             limit=10000, sort='asc')
    rows, pages = [], 0
    for _, items, _, _ in A.paged('/v2/stocks/bars', p, 'bars'):
        rows += _rows(items); pages += 1
    B = pd.DataFrame(rows, columns=COLS)
    B['t'] = pd.to_datetime(B.t, utc=True)
    return _regular(B.drop_duplicates(['sym', 't'])).reset_index(drop=True), pages


def fetch_many(groups, end, workers=8, chunk=40):
    """groups: {(kind, start): [syms]} -> one DataFrame, total pages, {sym: error}; one request per chunk of names (multi-symbol),
    in parallel; kind 'full' fetches each name on its own (a long range pages by name anyway)."""
    jobs = []
    for (kind, start), syms in groups.items():
        size = 1 if kind == 'full' else chunk
        for i in range(0, len(syms), size):
            jobs.append((syms[i:i + size], start))
    parts, pages, errs = [], 0, {}
    with cf.ThreadPoolExecutor(workers) as ex:
        fut = {ex.submit(fetch, s, st, end): (s, st) for s, st in jobs}
        for f in cf.as_completed(fut):
            s, st = fut[f]
            try:
                b, n = f.result(); parts.append(b); pages += n
            except Exception as e:  # noqa: BLE001
                for x in s:
                    errs[x] = repr(e)[:200]
    B = pd.concat(parts, ignore_index=True) if parts else _empty()
    return B, pages, errs



class Cache:
    def __init__(self, folder):
        self.dir = Path(folder); self.dir.mkdir(parents=True, exist_ok=True)
        self.pq, self.mf = self.dir / 'bars.parquet', self.dir / 'manifest.json'
        self.B = pd.read_parquet(self.pq) if self.pq.exists() else _empty()
        if len(self.B):
            self.B['t'] = pd.to_datetime(self.B.t, utc=True)
        self.M = json.loads(self.mf.read_text()) if self.mf.exists() else {}
        self.changed = False

    def signature(self):
        import hashlib
        h = hashlib.sha256(json.dumps(self.M, sort_keys=True).encode())
        if len(self.B):
            B = self.B.sort_values(['sym', 't'])
            h.update(pd.util.hash_pandas_object(B[COLS], index=False).values.tobytes())
        return h.hexdigest()

    def save(self):
        self.B.sort_values(['sym', 't']).reset_index(drop=True).to_parquet(self.pq, index=False)
        self.mf.write_text(json.dumps(self.M, sort_keys=True))


def _date(t):
    return t.dt.tz_convert(ET).dt.tz_localize(None).dt.normalize()


def refresh(cache, names, S, now, need_from, workers=8, log=print):
    """bring every name's bars up to `now` (ET timestamp); returns {sym: DataFrame of bars from need_from}, {sym: error}, stats"""
    today = now.tz_localize(None).normalize()
    past = list(S[S.d < today].d)
    recent = past[-3] if len(past) >= 3 else past[0]
    done = [d for d, c in zip(S.d, S.close) if c + pd.Timedelta(minutes=30) <= now]
    through = done[-1] if done else None
    end = now.tz_convert('UTC').isoformat()
    full, groups = [], {}
    for s in names:
        m = cache.M.get(s)
        if not m or pd.Timestamp(m['from']) > need_from or not m.get('through'):
            full.append(s); continue
        before = [d for d in S.d if d < pd.Timestamp(m['through'])]     # start one session before the newest stored one, so that
        st = min(recent, before[-1]) if before else recent                 # an older stored session is always fetched again (split check)
        groups.setdefault(('recent', st.strftime('%Y-%m-%d')), []).append(s)
    stats = dict(full=len(full), recent=sum(len(v) for v in groups.values()))
    if full:
        groups[('full', need_from.strftime('%Y-%m-%d'))] = full
    F, pages, errs = fetch_many(groups, end, workers)
    stats['pages'] = pages
    # a split re-adjusts every earlier price: a session before the newest stored one that came back different -> fetch in full
    resplit = []
    if len(F) and len(cache.B):
        rec = set(s for k, v in groups.items() if k[0] == 'recent' for s in v)
        old = cache.B[cache.B.sym.isin(rec)]
        last_st = old.assign(d=_date(old.t)).groupby('sym').d.max()
        x = old.merge(F, on=['sym', 't'], suffixes=('', '_n'))
        x = x[_date(x.t) < x.sym.map(last_st)]
        with np.errstate(all='ignore'):
            rel = np.nanmax(np.abs(x[['o', 'h', 'l', 'c']].to_numpy(float) / x[['o_n', 'h_n', 'l_n', 'c_n']].to_numpy(float) - 1), axis=1) if len(x) else np.array([])
        resplit = sorted(set(x.sym[rel > 1e-9])) if len(x) else []
    if resplit:
        log(f're-adjusted history (split?) for {", ".join(resplit)}: fetched in full')
        F2, p2, e2 = fetch_many({('full', need_from.strftime('%Y-%m-%d')): resplit}, end, workers)
        F = pd.concat([F[~F.sym.isin(resplit)], F2], ignore_index=True); stats['pages'] += p2; errs.update(e2)
    stats['resplit'] = resplit
    # merge: fetched bars replace the cache from their first session on (full names: entirely)
    newB = [cache.B[~cache.B.sym.isin(set(full) | set(resplit))]]
    first = F.assign(d=_date(F.t)).groupby('sym').d.min() if len(F) else pd.Series(dtype='datetime64[ns]')
    keep = newB[0]
    if len(keep) and len(first):
        d0 = keep.sym.map(first)
        keep = keep[d0.isna() | (_date(keep.t) < d0)]
    out = pd.concat([x for x in (keep, F) if len(x)] or [_empty()], ignore_index=True).drop_duplicates(['sym', 't'], keep='last')
    out['t'] = pd.to_datetime(out.t, utc=True)
    out = out[_date(out.t) >= need_from - pd.Timedelta(days=7)]
    have = {}
    for s_, b in out[out.sym.isin(names) & ~out.sym.isin(errs)].groupby('sym'):
        have[s_] = b.sort_values('t').reset_index(drop=True)
    # the cache: every name on the page that was read, sessions through the last one finished 30 minutes ago
    if through is not None:
        sig0 = cache.signature()
        ok = [s_ for s_ in names if s_ not in errs]
        failed_old = cache.B[cache.B.sym.isin(errs)]                    # a name this run could not read keeps what it had
        cache.B = pd.concat([x for x in (out[out.sym.isin(ok) & (_date(out.t) <= through)], failed_old) if len(x)] or [_empty()], ignore_index=True)
        cache.B = cache.B.sort_values(['sym', 't']).reset_index(drop=True)[COLS]
        for s_ in ok:
            m = cache.M.get(s_) or {}
            if s_ in full or s_ in resplit or not m:
                m = {'from': need_from.strftime('%Y-%m-%d')}
            cache.M[s_] = dict(m, through=through.strftime('%Y-%m-%d'))
        for s_ in [x for x in cache.M if x not in names]:
            del cache.M[s_]
        cache.B = cache.B[cache.B.sym.isin(set(cache.M))].reset_index(drop=True)
        cache.changed = cache.signature() != sig0
    stats['names_read'] = len(have)
    return have, errs, stats

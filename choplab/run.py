"""AQA choppiness job (v762, 7 Dec 2026): Stock Selection's Choppiness group, for every name on the page.

Albert, 7 Dec 2026 00:31 ET: "we have a new skill called choppiness, and I want to fit that into our stocks opportunity page in our
standard format"; then: replace the whole Back and forth group with it, on Stock Selection only.

The definitions are the lab's, unchanged: choplab/engine/choppiness.py is a verbatim copy of quant-research-lab engine/choppiness.py at
657ba0c9 (v1, D-360; docs/CHOPPINESS.md there): efficiency and overlap of each regular session from its 13 half-hour bars, today so far,
the last 3 / 5 / 10 / 20 sessions inside the day and across days, each against the stock's own previous 250 sessions (percentiles), the
chop score. The other files are AQA's: shims that give that code AQA's key and Alpaca's calendar (direction/calendar.py,
lab/data/alpaca.py), a bar cache (bars.py) and this runner.

Per name: engine.choppiness.snapshot(sym, bars=<the cached bars from the date the engine itself asks from>, at=<the run's minute>): the
lab's own dict, unchanged (r), plus `aqa_prev` = the engine's feature row before the last one (the session before the last finished
one, which snapshot leaves out while a session is in progress), formatted the way snapshot formats `yesterday`. The rows go to
public.chop_levels and the run's meta to public.chop_meta through the Edge Function chop-publish, which accepts only this workflow's
GitHub OIDC token (the v725 / v736 / v760 pattern; no secret anywhere).

    python3 choplab/run.py                         every name on the page (view stock_selection_names), publish, read back
    python3 choplab/run.py --names SNXX,AMZN --dry  those names, print and save, publish nothing
    python3 choplab/run.py --dry --at "2026-12-04 11:45"   a past moment (checks against the lab's own snapshot(..., at=...))
Research only: Alpaca market data GET; no orders."""
import argparse
import concurrent.futures as cf
import json
import os
import sys
import time
from pathlib import Path

import pandas as pd
import requests

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
from engine import choppiness as CH  # noqa: E402
import bars as BC  # noqa: E402
import chopct as CP  # noqa: E402

FN, AUD = 'chop-publish', 'aqa-chop'
COPY_OF = 'quant-research-lab 657ba0c9'
ET = 'America/New_York'
DATA = Path(os.environ.get('CHOPLAB_DATA', ROOT.parent / 'choplab_data'))


def sb():
    url, key = os.environ.get('SUPABASE_URL'), os.environ.get('SUPABASE_KEY')
    if not url or not key:
        sys.exit('SUPABASE_URL and SUPABASE_KEY (the public key) are needed')
    return url.rstrip('/'), {'apikey': key, 'Authorization': f'Bearer {key}', 'Content-Type': 'application/json'}


def keys():
    """AQA's Algo Trader Plus key from the app (rpc get_app_client_keys) into this process only; never printed."""
    if os.environ.get('APCA_DATA_KEY_ID') and os.environ.get('APCA_DATA_SECRET_KEY'):
        return
    url, h = sb()
    r = requests.post(f'{url}/rest/v1/rpc/get_app_client_keys', headers=h, data='{}', timeout=30)
    r.raise_for_status()
    kv = {x.get('key'): x.get('value') for x in r.json()} if isinstance(r.json(), list) else r.json()
    if not kv.get('alpaca_key') or not kv.get('alpaca_secret'):
        sys.exit('alpaca_key / alpaca_secret not returned by get_app_client_keys')
    os.environ['APCA_DATA_KEY_ID'] = kv['alpaca_key']; os.environ['APCA_DATA_SECRET_KEY'] = kv['alpaca_secret']


def page_names():
    """every name Stock Selection shows (the four lists, then Other and the Shortlist)"""
    url, h = sb(); out, i = [], 0
    while True:
        r = requests.get(f'{url}/rest/v1/stock_selection_names?select=ticker,on_lists&order=on_lists.desc,ticker.asc',
                         headers=dict(h, **{'Range-Unit': 'items', 'Range': f'{i}-{i + 999}'}), timeout=60)
        r.raise_for_status(); b = r.json(); out += b
        if len(b) < 1000:
            break
        i += 1000
    seen, names = set(), []
    for x in out:
        if x['ticker'] not in seen:
            seen.add(x['ticker']); names.append(x['ticker'])
    return names


# ------------------------------------------------------------------ one name (in a worker process)
_S = None


def _init(S):
    """each worker gets the calendar once (the engine calls direction.calendar.sessions(), cached by lru_cache in the shim)"""
    global _S
    _S = S
    from direction import calendar as C
    C.sessions = lambda path=None: S


def one(sym, bars, at):
    """the lab's snapshot, plus the feature row before the last one (aqa_prev); the engine's features() is wrapped only to keep its
    result (the engine file is not touched)"""
    cap = {}
    orig = CH.features

    def keep(D, *a, **k):
        F = orig(D, *a, **k); cap['F'] = F
        return F
    CH.features = keep
    try:
        o = CH.snapshot(sym, None, bars=bars, at=at)
    finally:
        CH.features = orig
    F = cap['F']; F = F[F.eff_1.notna() | F.ovl_1.notna()].reset_index(drop=True)
    if len(F) >= 2:
        p = F.iloc[-2]; r = CH._r
        o['aqa_prev'] = dict(date=str(pd.Timestamp(p.date).date()), eff=r(p.eff_1), ovl=r(p.ovl_1), eff_pct=r(p.eff_1_pct, 0),
                             ovl_pct=r(p.ovl_1_pct, 0), chop=r(p.chop_1, 0))
    return json.loads(json.dumps(o, default=str))


def _one(args):
    sym, bars, at = args
    try:
        return sym, one(sym, bars, at), None
    except Exception as e:  # noqa: BLE001
        return sym, None, repr(e)[:240]


# ------------------------------------------------------------------ the run
def run(names, at, workers=4, fetch_workers=8, log=print):
    from direction import calendar as C
    S = C.sessions()
    now = pd.Timestamp(at).tz_localize(ET)
    today = now.tz_localize(None).normalize()
    need_from = today - pd.Timedelta(days=int((CH.HIST + 40) * 1.5))        # the date engine.choppiness.snapshot fetches from
    cache = BC.Cache(DATA)
    t0 = time.time()
    have, ferr, st = BC.refresh(cache, names, S, now, need_from, fetch_workers, log)
    st['fetch_seconds'] = round(time.time() - t0, 1)
    log(f"bars: {st['full']} names fetched in full, {st['recent']} from recent sessions, {st['pages']} requests, "
        f"{st['fetch_seconds']} s; {len(ferr)} not read; cache changed: {cache.changed}")
    jobs = []
    for s in names:
        b = have.get(s)
        if b is None or not len(b):
            continue
        b = b[BC._date(b.t) >= need_from]
        jobs.append((s, b, at))
    rows, errs = {}, dict(ferr)
    for s in names:
        if s not in errs and s not in {j[0] for j in jobs}:
            errs[s] = 'no 30-minute bars from Alpaca'
    t1 = time.time()
    with cf.ProcessPoolExecutor(workers, initializer=_init, initargs=(S,)) as ex:
        for k, (s, o, e) in enumerate(ex.map(_one, jobs, chunksize=4), 1):
            if o:
                rows[s] = o
            else:
                errs[s] = e
            if k % 50 == 0:
                log(f'{k}/{len(jobs)} computed, {time.time() - t1:.0f} s')
    st['compute_seconds'] = round(time.time() - t1, 1)
    # v772: chop % (Albert's chop-percent skill) for Stock Selection's Chop % group, added to each name's row as r['aqa_cpct'], the run's
    # window in meta.bars['min1'] (choplab/chopct.py; its own cache of 1-minute bars beside the half-hour one)
    cpc = None
    try:
        cp, cpm, cpc = CP.run(names, S, now, DATA, fetch_workers, log)
        for s, o in rows.items():
            if s in cp:
                o['aqa_cpct'] = json.loads(json.dumps(cp[s], allow_nan=False))
    except Exception as e:  # noqa: BLE001
        cpm = dict(v=CP.VERSION, err=repr(e)[:300])
        log(f'chop %: failed: {cpm["err"]}')
    st['min1'] = cpm
    srow = S[S.d == today]
    status = {}
    for o in rows.values():
        k = o['today']['status'].split(':')[0]; status[k] = status.get(k, 0) + 1
    meta = dict(made=now.isoformat(), at=at, session=str(today.date()), version=f'{CH.VERSION}; AQA copy of {COPY_OF}',
                trading_day=not srow.empty, early=bool(srow.early.iloc[0]) if not srow.empty else None,
                counts=dict(names=len(names), with_figures=len(rows), status=status),
                errors=errs, bars=st, seconds=round(time.time() - t0, 1))
    out = [dict(sym=s, err=None, r=rows[s]) for s in names if s in rows]
    out += [dict(sym=s, err=errs[s], r=None) for s in names if s not in rows]
    return dict(meta=meta, rows=out), (cache, cpc)


def oidc_token(aud):
    u, t = os.environ.get('ACTIONS_ID_TOKEN_REQUEST_URL'), os.environ.get('ACTIONS_ID_TOKEN_REQUEST_TOKEN')
    if not u or not t:
        raise RuntimeError('no GitHub OIDC token: the figures are published only from the choppiness workflow (permissions: id-token: write)')
    r = requests.get(u + '&audience=' + aud, headers={'Authorization': f'Bearer {t}'}, timeout=30); r.raise_for_status()
    return r.json()['value']


def publish(P):
    url, h = sb()
    r = requests.post(f'{url}/functions/v1/{FN}', headers=dict(h, **{'x-github-oidc': oidc_token(AUD)}), json=P, timeout=180)
    if r.status_code != 200:
        raise RuntimeError(f'{FN}: {r.status_code} {r.text[:400]}')
    return r.json()


def read_back(P):
    """every published row is stored as chop_publish's rule says: a name with figures holds exactly those; a name this run could not
    read carries this run's error, and any figures it kept are from the same session (chop_publish keeps them, the page greys them)"""
    url, h = sb(); got, i = [], 0
    while True:
        r = requests.get(f'{url}/rest/v1/chop_levels?select=sym,session,err,r', headers=dict(h, **{'Range-Unit': 'items', 'Range': f'{i}-{i + 999}'}), timeout=60)
        r.raise_for_status(); b = r.json(); got += b
        if len(b) < 1000:
            break
        i += 1000
    G = {g['sym']: g for g in got}; bad, kept = [], []
    sess = P['meta']['session']
    for x in P['rows']:
        g = G.get(x['sym'])
        if not g:
            bad.append((x['sym'], 'missing')); continue
        if x['err'] and not x['r']:
            if (g['err'] or None) != x['err']:
                bad.append((x['sym'], 'error not stored'))
            elif g['r'] is not None:
                if str(g.get('session')) != sess:
                    bad.append((x['sym'], 'kept figures of another session'))
                else:
                    kept.append(x['sym'])
            continue
        if x['r'] != g['r'] or g['err'] is not None or str(g.get('session')) != sess:
            bad.append((x['sym'], 'differs'))
    return dict(rows=len(P['rows']), stored=len(got), kept_earlier=kept, mismatches=bad[:20], n_mismatches=len(bad))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--names', default='')
    ap.add_argument('--dry', action='store_true')
    ap.add_argument('--workers', type=int, default=4)
    ap.add_argument('--at', default='', help="a past moment 'YYYY-MM-DD HH:MM' ET (only with --dry)")
    ap.add_argument('--out', default=str(ROOT / 'out' / 'latest.json'))
    ap.add_argument('--save-cache', action='store_true', help='also save the bar cache after a --at run (for checks)')
    a = ap.parse_args()
    keys()
    names = [s.strip().upper() for s in a.names.split(',') if s.strip()] if a.names else page_names()
    if a.at and not a.dry:
        sys.exit('--at only with --dry')
    at = a.at or pd.Timestamp.now(tz=ET).strftime('%Y-%m-%d %H:%M')
    print(f'{len(names)} names, at {at} ET', flush=True)
    P, (cache, cpc) = run(names, at, a.workers)
    if (cache.changed or (cpc is not None and cpc.changed)) and (not a.at or a.save_cache) and not a.names:   # a run over some names
        cache.save()                                                                                           # would drop the others
        if cpc is not None:
            cpc.save()
        (ROOT / 'out').mkdir(exist_ok=True); (ROOT / 'out' / 'cache_changed').write_text(P['meta']['made'])   # the workflow saves a new cache
        print('bar cache saved', flush=True)
    Path(a.out).parent.mkdir(parents=True, exist_ok=True)
    Path(a.out).write_text(json.dumps(P))
    m = P['meta']
    print(json.dumps(dict(session=m['session'], counts=m['counts'], bars=m['bars'], seconds=m['seconds'],
                          errors=dict(list(m['errors'].items())[:10]))), flush=True)
    if a.dry:
        return
    print('published', json.dumps(publish(P)), flush=True)
    chk = read_back(P)
    print('read back', json.dumps(chk), flush=True)
    if chk['n_mismatches']:
        sys.exit('read-back mismatches')
    if not m['counts']['with_figures']:
        sys.exit('no name got figures')


if __name__ == '__main__':
    main()

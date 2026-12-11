"""AQA gamma job (v760, 2 Dec 2026): Stock Selection's GEX & gamma and Options implied volatility groups, for every name on the page.

Albert, 2 Dec 2026 20:56 ET: "add a new column called gex and gamma ... the relevant respective gex levels for the nearest two expiries"
and "a separate section called options implied volatility with the relevant levels for the nearest 2 expiries"; then (21:0x ET) every
name on the page, before the open + every 30 minutes + once after the close, run as an AQA job with a copy of the lab's code.

The definitions are the lab's, unchanged: gammalab/gamma/engine.py, gamma/levels.py and engine/implied_range.py are verbatim copies
of quant-research-lab at f4e84db5 (D-275, D-276, D-278; docs/GAMMA.md there); the other files in gammalab/ are shims that give that
code AQA's key and Alpaca's calendar. When the lab changes those files, copy them here again (gammalab/README.md).

Per name: gamma.levels.snapshot (live option quotes inside the session, the last close's otherwise; after the close the levels are
for the next session) -> gamma.levels.summary_row: one flat row keyed as gamma/schema.json (schema v3). The rows go to
public.gamma_levels and the run's meta (schema included, so the page shows the lab's wording) to public.gamma_meta, through the
Edge Function gamma-publish, which accepts only this workflow's GitHub OIDC token (the v725 / v736 pattern; no secret anywhere).

    python3 gammalab/run.py                 every name on the page (view stock_selection_names), publish, read back
    python3 gammalab/run.py --names NVDA,SNXX --dry    those names, print and save, publish nothing
Research only: Alpaca market data GET; no orders."""
import argparse
import concurrent.futures as cf
import json
import os
import sys
import time
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
from gamma import engine as G  # noqa: E402
from gamma import levels as GL  # noqa: E402

FN, AUD = 'gamma-publish', 'aqa-gamma'
COPY_OF = 'quant-research-lab 9033a494'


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
    """every name Stock Selection shows (the four lists, then Other and the Shortlist), with where it comes from"""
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
        t = x['ticker']
        if t in seen:
            continue
        seen.add(t); names.append((t, 'lists' if x.get('on_lists') else 'own'))
    return names


# ---- v780 (Albert, 11 Dec 2026 01:38 ET: "the options implied price moves for ... the nearest [expiry] with the implied volatility,
# ... a range for the remaining period to that ... date, and then ... for 1 week, and then ... for 1 month out"): the term structure.
# The lab's name_map already prices every expiry to 60 calendar days; keep its priced chain for this name (a thread of its own per
# name, so a thread-local), then read the lab's own at-the-money implied vol (engine.implied_move) for EVERY expiry, and give the
# vol at a fixed horizon (5 and 21 sessions from the quotes) by interpolating TOTAL variance (iv² × T) linearly in time between the
# two expiries around it (the VIX method), flat vol outside the listed expiries. Time is the lab's session time (t_session: the rest of
# today, later sessions, overnights at 0.3). No extra Alpaca request; the lab's files are unchanged.
import threading  # noqa: E402
_TL = threading.local()
_NAME_MAP = G.name_map
NWEEKS = 4   # v780: weeks 1-4, each ending on the last trading day of a calendar week


def _name_map_keep(sym, now, W, S, adv, quotes_after=None, t_quote=None, keep=False):
    out, T, P = _NAME_MAP(sym, now, W, S, adv, quotes_after=quotes_after, t_quote=t_quote, keep=True)
    _TL.chain = (P, S, now, quotes_after, t_quote or now)
    return out, T, (P if keep else None)


G.name_map = _name_map_keep


def term_structure(P, S, now, fresh, t_quote):
    """[(T_years, atm_iv, expiry)] for every expiry with an at-the-money vol, and weeks 1-4 (v780)"""
    today = now.date()
    ex = sorted(e for e in P.expiry.unique() if e >= today)
    pts = []
    for k in range(len(ex)):
        try:
            im = G.implied_move(P, S, now, k, fresh)
        except Exception:  # noqa: BLE001
            im = None
        if im and im.get('atm_iv') and (im.get('T_years') or 0) > 0:
            pts.append((float(im['T_years']), float(im['atm_iv']), im['expiry']))
    pts.sort()
    cal = sorted(s for s in G.sessions() if s > t_quote.date())

    def ivcal(iv, T, d):
        # the same total variance (iv² × T) over calendar time to that day's close (/365): the way a broker quotes implied vol
        import pandas as pd
        d = pd.Timestamp(d).date()
        close = pd.Timestamp(f'{d} 09:30', tz='America/New_York') + pd.Timedelta(minutes=G.close_minutes(d))
        Tc = (close - t_quote).total_seconds() / (365 * 86400)
        return round((iv * iv * T / Tc) ** 0.5, 4) if Tc > 0 and iv else None
    out = dict(aqa_term=[[e, round(v, 4), round(t * 252, 3), ivcal(v, t, e)] for t, v, e in pts])
    # v780 (Albert, 11 Dec 2026): weeks 1-4. Week k = the trading days of a calendar week (Mon-Fri), ending on its last trading day;
    # week 1 = the first such week with at least 2 trading days left from the quotes (counting the quotes' own day if they were
    # taken before its close). For each week: its own (forward) vol = √((w(end) − w(start)) / (T(end) − T(start))), where
    # w = vol² × T is the total variance at that close (a listed expiry's own when one expires that day, else interpolated between
    # the expiries around it, flat outside them), and the cumulative vol from the quotes to its close.
    import pandas as pd
    cal_all = G.sessions(); qd = t_quote.date()
    intraday = qd in cal_all and (t_quote.hour * 60 + t_quote.minute - 570) < G.close_minutes(qd)
    pool = ([qd] if intraday else []) + cal
    groups = []
    for d in pool:
        key = d.isocalendar()[:2]
        if groups and groups[-1][0] == key:
            groups[-1][1].append(d)
        else:
            groups.append((key, [d]))
    skipped = None
    if groups and len(groups[0][1]) < 2:
        skipped = groups[0][1][-1]; groups = groups[1:]   # the rest of this week (1 trading day): its own period, before week 1
    exp_T = {e: t for t, v, e in pts}

    def wvar(T, end):
        """(total variance, source) at session time T (years) to the close of `end`"""
        if not pts or T <= 0:
            return None, None
        e = str(end)
        if e in exp_T:
            v = [x for x in pts if x[2] == e][0]
            return v[1] * v[1] * T, 'listed'
        if T <= pts[0][0]:
            return pts[0][1] ** 2 * T, 'flat:' + pts[0][2]
        if T >= pts[-1][0]:
            return pts[-1][1] ** 2 * T, 'flat:' + pts[-1][2]
        j = max(i for i in range(len(pts)) if pts[i][0] <= T)
        (t1, v1, e1), (t2, v2, e2) = pts[j], pts[j + 1]
        return v1 * v1 * t1 + (v2 * v2 * t2 - v1 * v1 * t1) * (T - t1) / (t2 - t1), 'interp:' + e1 + '|' + e2

    wk = []; pw = 0.0; pT = 0.0
    if skipped is not None:   # week 1's own vol starts after that day's close, so it covers only the dates shown
        T0 = float(G.t_session(t_quote, skipped)); w0, _ = wvar(T0, skipped)
        if w0 is not None:
            pw, pT = w0, T0
    for key, days in groups[:NWEEKS]:
        end = days[-1]; T = float(G.t_session(t_quote, end)); w, src = wvar(T, end)
        fv = None; note = None
        if w is not None and T > pT:
            if w - pw > 0:
                fv = round(((w - pw) / (T - pT)) ** 0.5, 4)
            else:
                note = 'neg'   # the options price this week calmer than no movement at all: quotes, not a figure
        cv = round((w / T) ** 0.5, 4) if w and T > 0 else None
        wk.append([str(days[0]), str(end), len(days), round(T * 252, 3), round((T - pT) * 252, 3), fv, cv, src, note,
                   ivcal(cv, T, end) if cv else None])
        if w is not None:
            pw, pT = w, T
    out['aqa_wk'] = wk
    out['aqa_wk_from'] = 'now' if intraday else None
    return out


def extra(rec):
    """a few fields of the lab's record that summary_row leaves out, for the page's headers and hovers (prefixed aqa_; outside the
    lab's schema, which is unchanged): each implied move's expiry, session time to it and quote source, the price's trade time, W's source"""
    out = dict(aqa_price_time=rec.get('price_time'), aqa_W_source=rec.get('W_source'), aqa_adv20_musd=rec.get('adv20_musd'))
    ims = (rec.get('implied') or []) + [None, None]
    for tag, im in (('near', ims[0]), ('second', ims[1])):
        im = im or {}
        out[f'aqa_iv_expiry_{tag}'] = im.get('expiry'); out[f'aqa_iv_sessions_{tag}'] = im.get('sessions'); out[f'aqa_iv_source_{tag}'] = im.get('iv_source')
    return out


def one(sym, label, now):
    err = None
    for attempt in (1, 2):
        try:
            _TL.chain = None
            rec = GL.snapshot(sym, now=now)
            row = GL.summary_row(rec, [label]); row.update(extra(rec))
            ch = getattr(_TL, 'chain', None)
            if ch is not None:
                try:
                    row.update(term_structure(*ch))
                except Exception as e:  # noqa: BLE001  (the gamma figures stand without the term structure)
                    row['aqa_term_err'] = repr(e)[:160]
            return row, None
        except Exception as e:  # noqa: BLE001
            err = repr(e)[:240]
            time.sleep(2 * attempt)
    return None, err


def run(names, workers=6, now=None):
    now = now or GL._now()
    G.sessions()                                              # the calendar once, before the workers (it writes a cache file)
    from daily import data as DD
    DD.calendar_sessions()
    rows, errs, t0 = {}, {}, time.time()
    with cf.ThreadPoolExecutor(workers) as ex:
        fut = {ex.submit(one, s, lab, now): s for s, lab in names}
        for k, f in enumerate(cf.as_completed(fut), 1):
            s = fut[f]; r, e = f.result()
            if r:
                rows[s] = r
            else:
                errs[s] = e
            if k % 25 == 0:
                print(f'{k}/{len(names)} done, {len(errs)} without figures, {time.time() - t0:.0f} s', flush=True)
    order = [s for s, _ in names]
    R = [rows[s] for s in order if s in rows]
    q = R[0]['quotes'] if R else None
    meta = dict(made=str(now), session=R[0]['for_session'] if R else str(GL.session_for(now).date()), quotes=q,
                oi_date=max((r['oi_date'] for r in R if r.get('oi_date')), default=None), version=f'{GL.VERSION}; AQA copy of {COPY_OF}',
                counts=dict(positive=sum(r['gamma_state'] == 'positive' for r in R), negative=sum(r['gamma_state'] == 'negative' for r in R),
                            names=len(names), with_figures=len(R)),
                errors=errs, schema=GL.schema(), seconds=round(time.time() - t0, 1))
    out = [dict(sym=r['sym'], as_of=r['as_of'], for_session=r['for_session'], err=None, r=r) for r in R]
    out += [dict(sym=s, as_of=str(now), for_session=meta['session'], err=e, r=None) for s, e in errs.items()]
    return dict(meta=meta, rows=out)


def oidc_token(aud):
    u, t = os.environ.get('ACTIONS_ID_TOKEN_REQUEST_URL'), os.environ.get('ACTIONS_ID_TOKEN_REQUEST_TOKEN')
    if not u or not t:
        raise RuntimeError('no GitHub OIDC token: the figures are published only from the gamma workflow (permissions: id-token: write)')
    r = requests.get(u + '&audience=' + aud, headers={'Authorization': f'Bearer {t}'}, timeout=30); r.raise_for_status()
    return r.json()['value']


def publish(P):
    url, h = sb()
    r = requests.post(f'{url}/functions/v1/{FN}', headers=dict(h, **{'x-github-oidc': oidc_token(AUD)}), json=P, timeout=180)
    if r.status_code != 200:
        raise RuntimeError(f'{FN}: {r.status_code} {r.text[:400]}')
    return r.json()


def read_back(P):
    """every published row equals what the table holds (the payload's numbers, compared as JSON)"""
    url, h = sb(); got, i = [], 0
    while True:
        r = requests.get(f'{url}/rest/v1/gamma_levels?select=sym,as_of,for_session,err,r', headers=dict(h, **{'Range-Unit': 'items', 'Range': f'{i}-{i + 999}'}), timeout=60)
        r.raise_for_status(); b = r.json(); got += b
        if len(b) < 1000:
            break
        i += 1000
    G2 = {g['sym']: g for g in got}; bad = []; kept = []
    for x in P['rows']:
        g = G2.get(x['sym'])
        if not g:
            bad.append((x['sym'], 'missing')); continue
        if x['err'] and not x['r']:
            # gamma_publish keeps a name's figures from an earlier run of the same session when this run could not read it (marked
            # with the error, the page greys them): the stored row must carry this run's error, and any figures kept must be that
            # session's (3 Dec 2026: INSM, IEFA, VTEB had figures at 23:51 and none at 9:12, and the old check failed the job).
            if (g['err'] or None) != x['err']:
                bad.append((x['sym'], 'error not stored'))
            elif g['r'] is not None:
                if str(g.get('for_session')) != str(x['for_session']):
                    bad.append((x['sym'], 'kept figures of another session'))
                else:
                    kept.append(x['sym'])
            continue
        a = json.loads(json.dumps(x['r'], default=str)) if x['r'] else None
        if (a or None) != (g['r'] or None) or (x['err'] or None) != (g['err'] or None):
            bad.append((x['sym'], 'differs'))
    return dict(rows=len(P['rows']), stored=len(got), kept_earlier=kept, mismatches=bad[:20], n_mismatches=len(bad))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--names', default='')
    ap.add_argument('--dry', action='store_true')
    ap.add_argument('--workers', type=int, default=6)
    ap.add_argument('--out', default=str(ROOT / 'out' / 'latest.json'))
    ap.add_argument('--now', default='', help='a fixed moment (ISO, for checks against the lab); only with --dry')
    a = ap.parse_args()
    keys()
    names = [(s.strip().upper(), 'given') for s in a.names.split(',') if s.strip()] if a.names else page_names()
    print(f'{len(names)} names', flush=True)
    if a.now and not a.dry:
        sys.exit('--now only with --dry')
    import pandas as pd
    P = run(names, a.workers, pd.Timestamp(a.now).tz_convert('America/New_York') if a.now else None)
    Path(a.out).parent.mkdir(parents=True, exist_ok=True)
    Path(a.out).write_text(json.dumps(P, default=str))
    m = P['meta']
    print(json.dumps(dict(session=m['session'], quotes=m['quotes'], oi_date=m['oi_date'], counts=m['counts'], seconds=m['seconds'],
                          errors=dict(list(m['errors'].items())[:10])), default=str), flush=True)
    if a.dry:
        return
    P = json.loads(json.dumps(P, default=str))
    print('published', json.dumps(publish(P)), flush=True)
    chk = read_back(P)
    print('read back', json.dumps(chk), flush=True)
    if chk['n_mismatches']:
        sys.exit('read-back mismatches')
    if not m['counts']['with_figures']:
        sys.exit('no name got figures')


if __name__ == '__main__':
    main()

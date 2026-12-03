"""Gamma levels for any stock: the shared logic (docs/GAMMA.md; Albert, 2 Dec 2026). Research only: Alpaca market data GET with
AQA's Algo Trader Plus key; no orders.

    python -m gamma.levels SYM [SYM ...] [--out DIR] [--no-chart] [--no-log]   levels now (live quotes in session, else the last close)
    python -m gamma.levels watch [--out DIR]                                  every name in gamma/watchlist.json
    python -m gamma.levels daily [SYM ...]                                   the shared daily file: $10bn+ list + watchlist -> latest.json/.csv/.md
    from gamma import levels as GL; rec = GL.snapshot('AMZN'); GL.chart(rec, 'AMZN.png'); print(GL.md(rec))

Headline (Albert, 2 Dec 2026 03:24 ET): the GAMMA STATE = the sign of the nearest expiry's net dealer gamma at the current price
(0DTE when one expires today), positive = above the flip (hedging damps moves), negative = below it (hedging adds to moves),
assuming dealers are long calls and short puts. All definitions are those of gamma/engine.py (EXP-0238): nothing is redefined
here, so the daily map (gamma/track.py) and this module always agree."""
import argparse
import json
import sys
from datetime import timedelta
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from gamma import engine as G  # noqa: E402

ET = G.ET
OUT = ROOT / 'daily' / 'gamma' / 'levels'
WATCH = ROOT / 'gamma' / 'watchlist.json'
VERSION = 'gamma-levels v1 (2 Dec 2026)'


def _now():
    return pd.Timestamp.now(tz=ET)


def quote_time(now):
    """(t_quote, fresh_after, live): live quotes inside the session (until 15 minutes after the close), else the last close."""
    cal = G.sessions(); d = now.date()
    if d in cal:
        o = pd.Timestamp(f'{d} 09:30', tz=ET); c = o + pd.Timedelta(minutes=G.close_minutes(d))
        if o <= now <= c + pd.Timedelta(minutes=15):
            return now, (now - pd.Timedelta(minutes=10)).tz_convert('UTC'), True
        last = d if now > c else max(s for s in cal if s < d)
    else:
        last = max(s for s in cal if s < d)
    c = pd.Timestamp(f'{last} 09:30', tz=ET) + pd.Timedelta(minutes=G.close_minutes(last))
    return c, (c - pd.Timedelta(minutes=60)).tz_convert('UTC'), False


def session_for(now):
    """(the moment the levels are computed for, rolled): inside a session (until its close) the levels are for now; after the
    close, at night or on a non-trading day they are for the next session as it opens (09:12 ET, as the EXP-0238 morning map),
    so today's expired options drop out and the nearest expiry is the next session's."""
    cal = G.sessions(); d = now.date()
    if d in cal and now < pd.Timestamp(f'{d} 09:30', tz=ET) + pd.Timedelta(minutes=G.close_minutes(d)):
        return now
    return pd.Timestamp(f'{min(s for s in cal if s > d)} 09:12', tz=ET)


def day_width(sym, now):
    """W, the day's forecast range as a fraction of the price: EXP-0235's forecast from the last completed session's close
    (median); if it cannot be made, the 20-session average (high - low) / previous close."""
    cal = G.sessions(); d = now.date()
    last = max(s for s in cal if s < d or (s == d and now.hour >= 17))
    try:
        from engine import implied_range as IR
        f = IR.forecast(sym, str(last))
        return float(f['range']['median_pct']) / 100, f'EXP-0235 forecast ({f["range"]["model"]}) from the {last} close'
    except Exception as e:  # noqa: BLE001
        j = G.get(G.DATA, '/v2/stocks/bars', dict(symbols=sym, timeframe='1Day', start=str(d - timedelta(days=45)), end=str(d), feed='sip',
                                                 adjustment='split', limit=1000))
        b = pd.DataFrame((j.get('bars') or {}).get(sym, []))
        r = ((b.h - b.l) / b.c.shift(1)).dropna().tail(20)
        return float(r.mean()), f'20-session average range (forecast unavailable: {str(e)[:60]})'


def _implied(x):
    """the implied volatility and expected move to one expiry (gamma/engine.py implied_move; D-278), as stored in the record"""
    if not x:
        return None
    keep = ('rank', 'expiry', 'odte', 'days', 'sessions', 'atm_iv', 'iv_source', 'sd1', 'straddle')
    return {k: x.get(k) for k in keep}


def _record(sym, out, P, S, W, now, t_quote, live, wsrc, S_time, as_of=None):
    today = now.date()
    n = out.get('near') or {}
    ex = sorted(e for e in P.expiry.unique() if e >= today)
    Pn = P[(P.expiry == ex[0]) & P.iv.notna()] if ex else P.iloc[0:0]
    P2 = P[(P.expiry == ex[1]) & P.iv.notna()] if len(ex) > 1 else P.iloc[0:0]          # the second nearest expiry (D-278)
    u = np.round(np.arange(-3, 3.0001, 0.02), 2); X = S * (1 + u * W)
    netn, totn = G.gex_at(Pn, X) if len(Pn) else (np.zeros_like(X), np.zeros_like(X))
    net2, _ = G.gex_at(P2, X) if len(P2) else (np.zeros_like(X), np.zeros_like(X))
    neta, tota = G.gex_at(P[P.iv.notna()], X)
    band = lambda k: abs(k / S - 1) <= 3 * W  # noqa: E731
    byn = Pn.pivot_table(index='strike', columns='type', values='gex', aggfunc='sum', fill_value=0.0) if len(Pn) else pd.DataFrame()
    by2 = P2.pivot_table(index='strike', columns='type', values='gex', aggfunc='sum', fill_value=0.0) if len(P2) else pd.DataFrame()
    bya = P.pivot_table(index='strike', columns='type', values='gex', aggfunc='sum', fill_value=0.0)

    def rows(t):
        t = t.reindex(columns=['call', 'put'], fill_value=0.0)
        return [dict(strike=float(k), call=round(float(r.call) / 1e6, 4), put=round(float(r.put) / 1e6, 4), net=round(float(r.call - r.put) / 1e6, 4))
                for k, r in t.iterrows() if band(k)]

    def lv(x):
        if not x:
            return None
        z = x.get('zero_gamma')
        return dict(gamma_state=('positive' if x['net_s1'] > 0 else 'negative') if x.get('net_s1') is not None else None,
                    net_gamma_musd_per_1pct=round(x['net_s1'] / 1e6, 3) if x.get('net_s1') is not None else None,
                    total_gamma_musd_per_1pct=round(x['total'] / 1e6, 3) if x.get('total') is not None else None,
                    flip=dict(price=round(z['price'], 2), pct_from_price=round(100 * (z['price'] / S - 1), 2)) if z else None,
                    levels=[dict(rank=i + 1, strike=g['strike'], pct_from_price=round(100 * (g['strike'] / S - 1), 2),
                                 share_of_band=round(g['share'], 3) if g.get('share') is not None else None,
                                 call_musd=round(g['call'] / 1e6, 3), put_musd=round(g['put'] / 1e6, 3)) for i, g in enumerate(x.get('G', []))],
                    put_wall=(x.get('put_wall') or {}).get('strike'), call_wall=(x.get('call_wall') or {}).get('strike'),
                    # D-279: call levels C1-C3 and put levels P1-P3, ranked separately (C1 = call wall, P1 = put wall)
                    call_levels=[dict(rank=i + 1, strike=c['strike'], pct_from_price=round(100 * (c['strike'] / S - 1), 2), gamma_musd=round(c['gex'] / 1e6, 3),
                                      share_of_calls=round(c['share'], 3) if c.get('share') is not None else None) for i, c in enumerate(x.get('C', []))],
                    put_levels=[dict(rank=i + 1, strike=c['strike'], pct_from_price=round(100 * (c['strike'] / S - 1), 2), gamma_musd=round(c['gex'] / 1e6, 3),
                                     share_of_puts=round(c['share'], 3) if c.get('share') is not None else None) for i, c in enumerate(x.get('P', []))],
                    controls=[c.get('strike') for c in x.get('controls', [])])
    rec = dict(sym=sym, version=VERSION, as_of=str(as_of or now), for_session=str(today), price=round(S, 4), price_time=S_time, W=round(W, 5), W_source=wsrc,
               quotes='live (last 10 minutes)' if live else f'last close ({t_quote:%Y-%m-%d %H:%M} ET)',
               oi_date=out.get('oi_date'), adv20_musd=round(out['adv20'] / 1e6, 1) if out.get('adv20') == out.get('adv20') and out.get('adv20') else None,
               nearest_expiry=n.get('expiry'), odte=bool(n.get('odte')),
               near=lv(n), all_expiries=lv(out),
               second_expiry=(out.get('second') or {}).get('expiry'), second=lv(out.get('second') if not (out.get('second') or {}).get('error') else None),
               implied=[_implied(x) for x in (out.get('implied') or [None, None])],
               by_strike_near=rows(byn) if len(byn) else [], by_strike_second=rows(by2) if len(by2) else [], by_strike_all=rows(bya),
               curve=[dict(price=round(float(x), 4), net_near=round(float(a) / 1e6, 4), net_second=round(float(c) / 1e6, 4), net_all=round(float(b) / 1e6, 4))
                      for x, a, c, b in zip(X, netn, net2, neta)],
               pricing=out.get('pricing'), alpaca_gamma_check=out.get('alpaca_gamma_check'),
               assumption='dealers long calls, short puts (convention; not observed). Reversed positioning flips every state.')
    rec['gamma_state'] = (rec['near'] or {}).get('gamma_state')
    return rec


def snapshot(sym, now=None, W=None):
    """the standard gamma record for one name (see docs/GAMMA.md for every field)."""
    now = now or _now(); sym = sym.upper()
    t_quote, fresh, live = quote_time(now)
    when = session_for(now)
    q = G.stocks([sym]).get(sym) or {}
    S = q.get('price') or q.get('day_close')
    if not S:
        raise RuntimeError(f'{sym}: no price')
    S = float(S)
    wsrc = 'given'
    if W is None:
        W, wsrc = day_width(sym, now)
    adv = G.adv20(sym, now.date())
    try:
        out, _, P = G.name_map(sym, when, W, S, adv, quotes_after=fresh, t_quote=t_quote, keep=True)
    except RuntimeError as e:
        if 'parity forward' not in str(e):
            raise
        out, _, P = G.name_map(sym, when, W, S, adv, quotes_after=None, t_quote=t_quote, keep=True); wsrc += '; quotes: any age (no fresh ones)'
    out['adv20'] = adv
    return _record(sym, out, P, S, W, when, t_quote, live, wsrc, q.get('t'), as_of=now)


def md(rec):
    n = rec['near'] or {}; a = rec['all_expiries'] or {}
    f = n.get('flip'); fa = a.get('flip')
    ex = pd.Timestamp(rec['nearest_expiry']).strftime('%a %-d %b') if rec.get('nearest_expiry') else '-'
    L = [f"**{rec['sym']} gamma, {pd.Timestamp(rec['as_of']):%a %-d %b %H:%M} ET** - price ${rec['price']:,.2f}; nearest expiry {ex}"
         + (' (0DTE)' if rec['odte'] else '') + f"; quotes {rec['quotes']}; open interest {rec['oi_date']}", '',
         f"- Gamma state: **{n.get('gamma_state', '-')}**"
         + (f"; flip ${f['price']:,.2f} ({f['pct_from_price']:+.1f}%)" if f else '; no flip within 3 x the day range'),
         '- Gamma levels: ' + ', '.join(f"${g['strike']:g} ({g['pct_from_price']:+.1f}%)" for g in n.get('levels', [])),
         f"- Put wall ${n.get('put_wall') or 0:g} · call wall ${n.get('call_wall') or 0:g}",
         '- ' + cp_line(n)[0].upper() + cp_line(n)[1:],
         f"- All expiries to 60 days: {a.get('gamma_state', '-')}" + (f", flip ${fa['price']:,.2f} ({fa['pct_from_price']:+.1f}%)" if fa else ', no flip near'),
         f"- Net gamma ${n.get('net_gamma_musd_per_1pct', 0):,.1f}m per 1% move (nearest expiry). {rec['assumption']}"]
    s2 = rec.get('second')
    if s2:
        f2 = s2.get('flip')
        L.insert(-2, f"- Second expiry ({_day(rec.get('second_expiry'))}): gamma state **{s2.get('gamma_state', '-')}**"
                 + (f"; flip ${f2['price']:,.2f} ({f2['pct_from_price']:+.1f}%)" if f2 else '; no flip within 3 x the day range')
                 + '; levels ' + (', '.join(f"${g['strike']:g}" for g in s2.get('levels', [])) or 'none')
                 + f"; put wall ${s2.get('put_wall') or 0:g} · call wall ${s2.get('call_wall') or 0:g}; " + cp_line(s2))
    for im in rec.get('implied') or []:
        if im:
            L.insert(-2, '- ' + implied_line(im))
    return '\n'.join(L) + '\n'


def cp_line(x):
    """call levels C1-C3 and put levels P1-P3 in one line (D-279)"""
    f = lambda L: ', '.join(f"${c['strike']:g} ({c['pct_from_price']:+.1f}%)" for c in L) or 'none'
    return f"call levels C1-C3 {f(x.get('call_levels') or [])} · put levels P1-P3 {f(x.get('put_levels') or [])}"


def _day(d):
    return pd.Timestamp(d).strftime('%a %-d %b') if d else '-'


def implied_line(im):
    """one plain line: the expiry's implied volatility and both expected-move ranges (equal weight; D-278)"""
    a, b = im.get('sd1'), im.get('straddle')
    w = 'Nearest expiry' if im['rank'] == 1 else 'Second expiry'
    s = f"{w} {_day(im['expiry'])}{' (0DTE)' if im.get('odte') else ''}: implied vol {100 * im['atm_iv']:.0f}%" if im.get('atm_iv') else f"{w} {_day(im['expiry'])}: implied vol n/a"
    s += f"; 1 SD move ±{a['pct']:.1f}% (${a['low']:,.2f}-{a['high']:,.2f})" if a else '; 1 SD move n/a'
    s += f"; straddle ±{b['pct']:.1f}% (${b['low']:,.2f}-{b['high']:,.2f})" if b else '; straddle n/a'
    return s


def chart(rec, path):
    """price (session so far or the last one) | gamma by strike (nearest expiry) | net gamma if the price were there; one price axis."""
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    from gamma import track as T
    ORG, PUR, GRY, CALL, PUT, INK = '#d97706', '#7c3aed', '#9ca3af', '#2563eb', '#e11d48', '#1f2937'
    now = pd.Timestamp(rec['as_of']); cal = G.sessions()
    d = now.date() if (now.date() in cal and now >= pd.Timestamp(f'{now.date()} 09:30', tz=ET)) else max(s for s in cal if s < now.date())
    B = T.minute_bars(rec['sym'], d)
    n = rec['near'] or {}; S = rec['price']; W = rec['W']
    lv = [g['strike'] for g in n.get('levels', []) + n.get('call_levels', []) + n.get('put_levels', [])] + [x for x in (n.get('put_wall'), n.get('call_wall')) if x]
    lo = min([S * (1 - 1.6 * W)] + ([B.l.min()] if len(B) else []) + lv); hi = max([S * (1 + 1.6 * W)] + ([B.h.max()] if len(B) else []) + lv)
    fig = plt.figure(figsize=(11, 6), dpi=200)
    gs = fig.add_gridspec(1, 3, width_ratios=[2.6, 1.1, 1.1], wspace=0.05)
    ax = fig.add_subplot(gs[0]); bx = fig.add_subplot(gs[1], sharey=ax); cx = fig.add_subplot(gs[2], sharey=ax)
    if len(B):
        t = (pd.Timestamp(f'{d} 09:30', tz=ET) + pd.to_timedelta(B.index, unit='m')).tz_localize(None)
        ax.plot(t, B.c.values, color=INK, lw=1.2)
        ax.xaxis.set_major_formatter(matplotlib.dates.DateFormatter('%H:%M'))
        ax.set_title(f'Price, {pd.Timestamp(d):%a %-d %b} (1-minute closes)', fontsize=8, loc='left')
    ax.axhline(S, color=INK, lw=0.8, ls=(0, (2, 2)))
    ax.text(0.01, S, f' now \\${S:,.2f}', transform=ax.get_yaxis_transform(), va='bottom', fontsize=7, color=INK)
    names = {}
    for g in n.get('levels', []):
        names.setdefault(g['strike'], []).append(f"G{g['rank']}")
    for c in n.get('call_levels', []):                          # D-279: C1 = the call wall, P1 = the put wall
        names.setdefault(c['strike'], []).append(f"C{c['rank']}" + (' call wall' if c['rank'] == 1 else ''))
    for c in n.get('put_levels', []):
        names.setdefault(c['strike'], []).append(f"P{c['rank']}" + (' put wall' if c['rank'] == 1 else ''))
    for L, tags in names.items():
        for z in (ax, bx, cx):
            z.axhline(L, color=ORG, lw=1.4 if z is ax else 0.9, alpha=1 if z is ax else 0.6)
        cx.text(1.02, L, f"{' · '.join(tags)} \\${L:g}", transform=cx.get_yaxis_transform(), va='center', fontsize=7, color='#374151', clip_on=False)
    for c in n.get('controls', []):
        if c:
            ax.axhline(c, color=GRY, lw=0.8, ls=(0, (3, 3)))
    f = n.get('flip')
    if f and lo <= f['price'] <= hi:
        for z in (ax, bx, cx):
            z.axhline(f['price'], color=PUR, lw=1.3, ls=(0, (6, 2, 1, 2)))
        cx.text(1.02, f['price'], f"flip \\${f['price']:,.2f}", transform=cx.get_yaxis_transform(), va='center', fontsize=7, color=PUR, clip_on=False)
    bs = pd.DataFrame(rec['by_strike_near'])
    if len(bs):
        bs = bs[(bs.strike >= lo) & (bs.strike <= hi)]
        hgt = np.diff(np.sort(bs.strike.values)).min() * 0.8 if len(bs) > 1 else S * 0.002
        bx.barh(bs.strike, bs.call, height=hgt, color=CALL, alpha=0.85); bx.barh(bs.strike, -bs.put, height=hgt, color=PUT, alpha=0.85)
        m = max(bs.call.max(), bs.put.max(), 1e-9) * 1.1; bx.set_xlim(-m, m)
    bx.axvline(0, color='#6b7280', lw=0.6); bx.set_title('Gamma by strike, $m per 1%\nputs ←  → calls', fontsize=7.5)
    cv = pd.DataFrame(rec['curve']); cv = cv[(cv.price >= lo) & (cv.price <= hi)]
    cx.plot(cv.net_near, cv.price, color=INK, lw=1.3)
    cx.fill_betweenx(cv.price, 0, cv.net_near, where=cv.net_near >= 0, color=CALL, alpha=0.15, lw=0)
    cx.fill_betweenx(cv.price, 0, cv.net_near, where=cv.net_near < 0, color=PUT, alpha=0.15, lw=0)
    cx.axvline(0, color='#6b7280', lw=0.6); cx.set_title('Net gamma if the price were here\n$m per 1% (blue +, red -)', fontsize=7.5)
    for z in (bx, cx):
        z.tick_params(labelleft=False, labelsize=7)
    for z in (ax, bx, cx):
        for sp in ('top', 'right'):
            z.spines[sp].set_visible(False)
    ax.tick_params(labelsize=7.5); ax.grid(axis='y', color='#e5e7eb', lw=0.6); ax.set_ylim(lo, hi)
    ex = pd.Timestamp(rec['nearest_expiry']).strftime('%a %-d %b') if rec.get('nearest_expiry') else '-'
    st = n.get('gamma_state', '-')
    fig.suptitle(f"{rec['sym']}: gamma state {st.upper()} at \\${S:,.2f} (nearest expiry {ex}{', 0DTE' if rec['odte'] else ''})"
                 + (f"; flip \\${f['price']:,.2f} ({f['pct_from_price']:+.1f}%)" if f else '; no flip near') + '\n'
                 f"{pd.Timestamp(rec['as_of']):%a %-d %b %H:%M} ET · quotes {rec['quotes']} · open interest {rec['oi_date']} · "
                 "dealers assumed long calls, short puts", fontsize=8.6, x=0.06, ha='left', y=0.99)
    fig.subplots_adjust(left=0.06, right=0.88, top=0.86, bottom=0.08)
    fig.savefig(path); plt.close(fig)
    return path


def log_row(rec):
    n = rec['near'] or {}; a = rec['all_expiries'] or {}
    return dict(as_of=rec['as_of'], sym=rec['sym'], price=rec['price'], quotes=rec['quotes'], oi_date=rec['oi_date'], expiry=rec['nearest_expiry'],
                state=n.get('gamma_state'), flip=(n.get('flip') or {}).get('price'), net_musd=n.get('net_gamma_musd_per_1pct'),
                G1=(n.get('levels') or [{}])[0].get('strike') if n.get('levels') else None,
                G2=n['levels'][1]['strike'] if len(n.get('levels', [])) > 1 else None, G3=n['levels'][2]['strike'] if len(n.get('levels', [])) > 2 else None,
                put_wall=n.get('put_wall'), call_wall=n.get('call_wall'), state_all=a.get('gamma_state'), flip_all=(a.get('flip') or {}).get('price'),
                **{f'{t}{i + 1}': (L[i]['strike'] if i < len(L) else None) for t, L in (('C', n.get('call_levels') or []), ('P', n.get('put_levels') or [])) for i in range(3)})


def run(syms, out=None, draw=True, log=True):
    now = _now(); out = Path(out) if out else OUT / str(now.date()); out.mkdir(parents=True, exist_ok=True)
    recs, errs = [], {}
    for s in syms:
        try:
            r = snapshot(s, now=now)
        except Exception as e:  # noqa: BLE001
            errs[s] = repr(e)[:200]; continue
        stem = out / f"{r['sym']}_{now:%Y-%m-%d_%H%M}"
        stem.with_suffix('.json').write_text(json.dumps(r, indent=1, default=str))
        stem.with_suffix('.md').write_text(md(r))
        if draw:
            chart(r, str(stem) + '.png')
        recs.append(r)
    if log and recs:
        f = OUT / 'log.csv'; f.parent.mkdir(parents=True, exist_ok=True)
        D = pd.DataFrame([log_row(r) for r in recs])
        if f.exists() and list(pd.read_csv(f, nrows=0).columns) != list(D.columns):     # columns added (D-279): rewrite with the union
            D = pd.concat([pd.read_csv(f), D], ignore_index=True); D.to_csv(f, index=False)
        else:
            D.to_csv(f, mode='a', header=not f.exists(), index=False)
    return recs, errs, out


SCHEMA = ROOT / 'gamma' / 'schema.json'


def schema():
    return json.loads(SCHEMA.read_text())


def daily_names():
    """[(sym, lists)]: SNXX first (primary focus name), then the $10bn+ ADV list in its order, then the rest of the watchlist.
    Inverse ETFs are never included."""
    from engine import adv_lists as AL
    cur = AL.current(); inv = set(cur.get('inverse') or [])
    big = [s for s in cur['lists']['10bn'] if s not in inv]
    watch = [s for s in json.loads(WATCH.read_text())['names'] if s not in inv]
    order = (['SNXX'] if 'SNXX' in watch else []) + big + [s for s in watch if s not in big and s != 'SNXX']
    seen, out = set(), []
    for s in order:
        if s in seen:
            continue
        seen.add(s)
        out.append((s, [x for x, on in (('$10bn+', s in big), ('watchlist', s in watch)) if on]))
    return out, cur['day']


def _pct(x, S):
    return round(100 * (x / S - 1), 2) if x else None


def _cp(x, S, pre):
    """C1-C3 and P1-P3 with their % from the price (D-279)"""
    o = {}
    for t, L in (('C', x.get('call_levels') or []), ('P', x.get('put_levels') or [])):
        for i in range(3):
            k = L[i]['strike'] if i < len(L) else None
            o[f'{pre}{t}{i + 1}'] = k
            if not pre:
                o[f'{t}{i + 1}_pct'] = _pct(k, S)
    return o


def summary_row(rec, lists):
    """one flat row per name, keys as in gamma/schema.json 'fields'."""
    n = rec['near'] or {}; a = rec['all_expiries'] or {}; S = rec['price']
    g = [x['strike'] for x in n.get('levels', [])] + [None] * 3
    f = n.get('flip') or {}; fa = a.get('flip') or {}
    net = n.get('net_gamma_musd_per_1pct'); adv = rec.get('adv20_musd')
    row = dict(sym=rec['sym'], lists=' + '.join(lists), price=S, gamma_state=n.get('gamma_state'),
               flip=f.get('price'), flip_pct=f.get('pct_from_price'),
               G1=g[0], G1_pct=_pct(g[0], S), G2=g[1], G2_pct=_pct(g[1], S), G3=g[2], G3_pct=_pct(g[2], S),
               put_wall=n.get('put_wall'), put_wall_pct=_pct(n.get('put_wall'), S),
               call_wall=n.get('call_wall'), call_wall_pct=_pct(n.get('call_wall'), S),
               **_cp(n, S, ''),
               net_gamma_musd=net, net_gamma_pct_adv=round(100 * net / adv, 2) if net is not None and adv else None,
               total_gamma_musd=n.get('total_gamma_musd_per_1pct'),
               nearest_expiry=rec.get('nearest_expiry'), odte=rec.get('odte'),
               state_all=a.get('gamma_state'), flip_all=fa.get('price'), flip_all_pct=fa.get('pct_from_price'),
               W_pct=round(100 * rec['W'], 2), quotes=rec['quotes'], oi_date=rec['oi_date'], for_session=rec.get('for_session'), as_of=rec['as_of'])
    # D-278: the second nearest expiry on its own, and the implied volatility and expected move of both expiries
    s2 = rec.get('second') or {}; f2 = s2.get('flip') or {}; g2 = [x['strike'] for x in s2.get('levels', [])] + [None] * 3
    row.update(second_expiry=rec.get('second_expiry'), second_state=s2.get('gamma_state'), second_flip=f2.get('price'), second_flip_pct=f2.get('pct_from_price'),
               second_G1=g2[0], second_G2=g2[1], second_G3=g2[2], second_put_wall=s2.get('put_wall'), second_call_wall=s2.get('call_wall'),
               **_cp(s2, S, 'second_'))
    ims = (rec.get('implied') or []) + [None, None]
    for tag, im in (('near', ims[0]), ('second', ims[1])):
        im = im or {}; a = im.get('sd1') or {}; b = im.get('straddle') or {}
        row.update({f'iv_{tag}': round(100 * im['atm_iv'], 1) if im.get('atm_iv') else None,
                    f'sd_move_{tag}_pct': a.get('pct'), f'sd_low_{tag}': a.get('low'), f'sd_high_{tag}': a.get('high'),
                    f'straddle_move_{tag}_pct': b.get('pct'), f'straddle_low_{tag}': b.get('low'), f'straddle_high_{tag}': b.get('high')})
    return row


def detail(rec):
    """compact data for small charts: gamma by strike (nearest expiry, within 2 day-ranges; $m per 1%) and the net gamma curve
    (step 0.1 day-range across +-3; nearest and all expiries)."""
    S, W = rec['price'], rec['W']
    bs = [[r['strike'], r['call'], r['put']] for r in rec['by_strike_near'] if abs(r['strike'] / S - 1) <= 2 * W]
    b2 = [[r['strike'], r['call'], r['put']] for r in rec.get('by_strike_second', []) if abs(r['strike'] / S - 1) <= 2 * W]
    cv = [[round(c['price'], 2), round(c['net_near'], 3), round(c['net_all'], 3)] for i, c in enumerate(rec['curve']) if i % 5 == 0]
    return dict(by_strike=dict(columns=['strike', 'call_musd', 'put_musd'], rows=bs),
                by_strike_second=dict(columns=['strike', 'call_musd', 'put_musd'], rows=b2),
                curve=dict(columns=['price', 'net_near_musd', 'net_all_musd'], rows=cv))


def daily_md(D):
    """the table for messages and reports: SNXX first, plain labels from the schema."""
    sc = D['schema']; lab = {k: v['label'] for k, v in sc['fields'].items()}
    pos = [r['sym'] for r in D['rows'] if r['gamma_state'] == 'positive']; neg = [r['sym'] for r in D['rows'] if r['gamma_state'] == 'negative']
    st = sc['states']
    L = [f"## Gamma levels, {pd.Timestamp(D['made']):%a %-d %b %H:%M} ET", '',
         f"*Gamma state = the sign of dealers' net gamma at the price, nearest expiry. Positive = {st['positive']['short'][0].lower()}"
         f"{st['positive']['short'][1:]} Negative = {st['negative']['short'][0].lower()}{st['negative']['short'][1:]} "
         f"Gamma flip = the price where it changes sign. Gamma levels G1-G3 = the strikes near the price with the most option gamma, "
         f"calls and puts together; call levels C1-C3 and put levels P1-P3 = the same ranked on calls alone and on puts alone (C1 = call "
         f"wall, P1 = put wall). Quotes: {D['quotes']}; open interest of {D['oi_date']}. "
         f"Dealers assumed long calls, short puts (if not, every state reverses). Too few sessions to judge (EXP-0238).*", '',
         f"**{len(pos)} positive** ({', '.join(pos) or '–'}); **{len(neg)} negative** ({', '.join(neg) or '–'}).", '',
         f"| {lab['sym']} | {lab['price']} | {lab['gamma_state']} | {lab['flip']} | Gamma levels G1-G3 | Call levels C1-C3 | Put levels P1-P3 | {lab['nearest_expiry']} |",
         '|---|---|---|---|---|---|---|---|']
    for r in D['rows']:
        fl = f"${r['flip']:,.2f} ({r['flip_pct']:+.1f}%)" if r['flip'] else 'none near'
        gl = ', '.join(f"${r[k]:g} ({r[k + '_pct']:+.1f}%)" for k in ('G1', 'G2', 'G3') if r[k])
        ex = pd.Timestamp(r['nearest_expiry']).strftime('%a %-d %b') + (' 0DTE' if r['odte'] else '') if r['nearest_expiry'] else '–'
        st = (r['gamma_state'] or '–').capitalize()
        cl = ', '.join(f"${r[k]:g}" for k in ('C1', 'C2', 'C3') if r.get(k)) or '–'; pl = ', '.join(f"${r[k]:g}" for k in ('P1', 'P2', 'P3') if r.get(k)) or '–'
        L.append(f"| {r['sym']} | ${r['price']:,.2f} | **{st}** | {fl} | {gl} | {cl} | {pl} | {ex} |")
    # D-278: the second nearest expiry on its own, then the implied move of both expiries (two ranges, equal weight)
    L += ['', '**Second expiry, on its own**', '',
          f"| {lab['sym']} | {lab['second_expiry']} | {lab['gamma_state']} | {lab['flip']} | Gamma levels G1-G3 | Call levels C1-C3 | Put levels P1-P3 |",
          '|---|---|---|---|---|---|---|']
    for r in D['rows']:
        if not r.get('second_expiry'):
            L.append(f"| {r['sym']} | – | – | – | – | – | – |"); continue
        fl = f"${r['second_flip']:,.2f} ({r['second_flip_pct']:+.1f}%)" if r.get('second_flip') else 'none near'
        gl = ', '.join(f"${r[k]:g}" for k in ('second_G1', 'second_G2', 'second_G3') if r.get(k))
        cl = ', '.join(f"${r[k]:g}" for k in ('second_C1', 'second_C2', 'second_C3') if r.get(k)) or '–'
        pl = ', '.join(f"${r[k]:g}" for k in ('second_P1', 'second_P2', 'second_P3') if r.get(k)) or '–'
        L.append(f"| {r['sym']} | {_day(r['second_expiry'])} | **{(r['second_state'] or '–').capitalize()}** | {fl} | {gl} | {cl} | {pl} |")
    L += ['', f"**Implied move to each expiry** *(implied vol = the at-the-money option's; 1 SD move = price x implied vol x sqrt(time to "
              f"the expiry), about 68% of outcomes inside; straddle = the at-the-money call + put price, about 0.8 x the 1 SD move. Both shown with equal weight.)*", '',
          f"| {lab['sym']} | Expiry | {lab['iv_near']} | {lab['sd_move_near_pct']} (range) | {lab['straddle_move_near_pct']} (range) |", '|---|---|---|---|---|']
    for r in D['rows']:
        for tag, ex_ in (('near', r.get('nearest_expiry')), ('second', r.get('second_expiry'))):
            iv = r.get(f'iv_{tag}')
            sd = f"±{r[f'sd_move_{tag}_pct']:.1f}% (${r[f'sd_low_{tag}']:,.2f}-{r[f'sd_high_{tag}']:,.2f})" if r.get(f'sd_move_{tag}_pct') is not None else '–'
            st_ = f"±{r[f'straddle_move_{tag}_pct']:.1f}% (${r[f'straddle_low_{tag}']:,.2f}-{r[f'straddle_high_{tag}']:,.2f})" if r.get(f'straddle_move_{tag}_pct') is not None else '–'
            L.append(f"| {r['sym'] if tag == 'near' else ''} | {_day(ex_)}{', 0DTE' if tag == 'near' and r.get('odte') else ''} | {f'{iv:.0f}%' if iv else '–'} | {sd} | {st_} |")
    if D['errors']:
        L += ['', 'Not computed: ' + '; '.join(f'{k} ({v[:60]})' for k, v in D['errors'].items())]
    return '\n'.join(L) + '\n'


def daily(out=None, names=None, log=True):
    """the shared daily file: every name on the $10bn+ list plus the watchlist -> daily/gamma/levels/latest.json (rows keyed as
    gamma/schema.json, the schema itself, compact chart data), latest.csv, latest.md, and a dated copy."""
    now = _now()
    nl, list_day = daily_names()
    if names:
        nl = [(s, lists) for s, lists in nl if s in names] + [(s, ['other']) for s in names if s not in dict(nl)]
    recs, rows, det, errs = [], [], {}, {}
    for s, lists in nl:
        for attempt in (1, 2):
            try:
                r = snapshot(s, now=now); break
            except Exception as e:  # noqa: BLE001
                r = None; errs[s] = repr(e)[:200]
        if r is None:
            continue
        errs.pop(s, None)
        recs.append(r); rows.append(summary_row(r, lists)); det[s] = detail(r)
    q = rows[0]['quotes'] if rows else None
    D = dict(made=str(now), session=rows[0]['for_session'] if rows else str(session_for(now).date()), version=VERSION, schema=schema(), adv_lists_of=list_day,
             quotes=q, oi_date=rows[0]['oi_date'] if rows else None,
             counts=dict(positive=sum(r['gamma_state'] == 'positive' for r in rows), negative=sum(r['gamma_state'] == 'negative' for r in rows)),
             names=[r['sym'] for r in rows], rows=rows, detail=det, errors=errs)
    base = Path(out) if out else OUT; base.mkdir(parents=True, exist_ok=True)
    day = base / str(now.date()); day.mkdir(parents=True, exist_ok=True)
    txt = json.dumps(D, separators=(',', ':'), default=str)
    (base / 'latest.json').write_text(txt); (day / f'all_{now:%H%M}.json').write_text(txt)
    pd.DataFrame(rows).to_csv(base / 'latest.csv', index=False)
    (base / 'latest.md').write_text(daily_md(D))
    if log and recs:
        f = OUT / 'log.csv'; f.parent.mkdir(parents=True, exist_ok=True)
        pd.DataFrame([log_row(r) for r in recs]).to_csv(f, mode='a', header=not f.exists(), index=False)
    return D


def latest(max_age_min=None):
    """read the shared daily file (None if missing or older than max_age_min)."""
    f = OUT / 'latest.json'
    if not f.exists():
        return None
    D = json.loads(f.read_text())
    if max_age_min is not None and (_now() - pd.Timestamp(D['made'])).total_seconds() > 60 * max_age_min:
        return None
    return D


def main():
    if sys.argv[1:2] == ['daily']:
        ap = argparse.ArgumentParser(); ap.add_argument('cmd'); ap.add_argument('syms', nargs='*'); ap.add_argument('--out')
        ap.add_argument('--no-log', action='store_true')
        a = ap.parse_args()
        D = daily(a.out, a.syms or None, not a.no_log)
        print(daily_md(D))
        print(json.dumps(dict(done=D['names'], errors=D['errors'], counts=D['counts'])))
        return
    ap = argparse.ArgumentParser()
    ap.add_argument('syms', nargs='+'); ap.add_argument('--out'); ap.add_argument('--no-chart', action='store_true')
    ap.add_argument('--no-log', action='store_true')
    a = ap.parse_args()
    syms = a.syms
    if syms == ['watch']:
        syms = json.loads(WATCH.read_text())['names']
    recs, errs, out = run(syms, a.out, not a.no_chart, not a.no_log)
    for r in recs:
        print(md(r))
    print(json.dumps(dict(out=str(out), done=[r['sym'] for r in recs], errors=errs)))


if __name__ == '__main__':
    main()

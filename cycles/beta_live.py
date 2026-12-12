"""Beta current day (AQA, 9 Dec 2026, v771), for Stock Selection's "Current day beta return" column.

Albert, 9 Dec 2026 23:25 ET: "expand the beta returns section to have our standard time frame look back, so 20 days, 10 days, 5 days, 3
days, current day, and the relative column also"; his choices: the windows are averages of the daily runs (beta_rank.py, stored in
beta_returns), and the current day updates every hour, round the clock.

The bot day in progress (20:00 ET the evening before -> 20:00 ET, the trading day D whose bot day contains now; none from Friday 20:00 to
Sunday 20:00 or over a holiday) is simulated from its start to the last complete minute, with exactly the settings and rules of
beta_rank.py (botsim.py unchanged, the same Beta settings, the same split handling), from the same bars the nightly run uses:
  - the night: before Mon 7 Dec 2026 Blue Ocean 20:00-04:00; from then Blue Ocean 20:00-20:59 and the consolidated tape 21:00-03:59, its
    21:00 minute rebuilt without the 8-9 pm report burst and its 00:00 minute built from the tape when Alpaca has no bar yet
    (pull_boats.py's functions and rules);
  - the day: SIP 1-minute bars 04:00 -> the last complete minute (at most 19:59), raw prices, as consist_report.ensure_minutes.
Nothing is cached: every run reads the bot day so far afresh (the hourly runs share no files with the nightly bar store).

So far: return = profit from the completed cycles so far / the average capital in use so far (the time-weighted capital over the elapsed
part of the bot day), and after fees ($0.70 a cycle) the same way. At 20:00 it equals the finished bot day's return (beta_rank.py), which
is how this is checked: `python3 beta_live.py --day D --now "D 20:00:30"` must reproduce the stored row of D.

  python3 beta_live.py [--day YYYY-MM-DD] [--now "YYYY-MM-DD HH:MM[:SS]" (ET)] [--names A,B,...] [--out file.json] [--bars bars.parquet]
  (needs APCA_API_KEY_ID / APCA_API_SECRET_KEY, or SUPABASE_URL + SUPABASE_KEY to read them as run_cycles.load_keys does)
"""
import os, sys, json, time, argparse, datetime as dt, numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import botsim as BS, beta_rank as BR, pull_boats as PB, scan_orig as S

ET = 'America/New_York'
LAST_BARS = None
VERSION = BR.VERSION + '; current day so far (beta_live.py, v771)'


def trading_days(a, b):
    return [pd.Timestamp(d) for d in S.cal(a, b)]


def bot_day(now_utc):
    """The trading day whose bot day (its previous calendar day 20:00 ET -> its 20:00 ET) contains now, or None."""
    e = now_utc.tz_convert(ET).tz_localize(None)
    for D in trading_days(e.date() - dt.timedelta(days=3), e.date() + dt.timedelta(days=10)):
        if e < D + pd.Timedelta(hours=20):
            return D if e >= D - pd.Timedelta(hours=4) else None
    return None


def frame(rows):
    if not rows: return pd.DataFrame(columns=['sym', 't', 'o', 'h', 'l', 'c', 'src'])
    X = pd.DataFrame(rows)
    X['t'] = pd.to_datetime(X.t, utc=True).dt.tz_convert(ET).dt.tz_localize(None)
    return X


def bars_so_far(D, names, end):
    """1-minute bars of the bot day of D from its start to `end` (the start of the last complete minute, naive ET), by the nightly run's
    rules (module text). Returns (bars, info)."""
    s0 = D - pd.Timedelta(hours=4); d4 = D + pd.Timedelta(hours=4); n21 = D - pd.Timedelta(hours=3)
    u = lambda t: PB.utc(t)
    info = dict(burst_end_s=None, midnight_built=0)
    parts = []
    night_end = min(end, d4 - pd.Timedelta(minutes=1))
    if D < PB.SIP_FROM:
        if night_end >= s0: parts.append(frame([dict(x, src='boats') for x in PB.pull_bars(names, u(s0), u(night_end), 'boats')]))
    else:
        if night_end >= s0:
            parts.append(frame([dict(x, src='boats') for x in PB.pull_bars(names, u(s0), u(min(night_end, n21 - pd.Timedelta(minutes=1))), 'boats')]))
        if night_end >= n21:
            parts.append(frame([dict(x, src='sip') for x in PB.pull_bars(names, u(n21), u(night_end), 'sip')]))
            op = pd.Timestamp(n21).tz_localize(ET).tz_convert('UTC')                  # the 21:00 minute, rebuilt without the burst
            tr = PB.pull_trades(names, op.strftime('%Y-%m-%dT%H:%M:%SZ'), (op + pd.Timedelta(minutes=1)).strftime('%Y-%m-%dT%H:%M:%SZ'))
            e = PB.burst_end(tr, op); info['burst_end_s'] = e
            parts.append(frame([dict(x, src='sip2100') for x in PB.rebuild_minute(tr, op, e)]))
            if night_end >= D:                                                        # 00:00 ET, built from the tape where no bar yet
                m0 = pd.Timestamp(D).tz_localize(ET).tz_convert('UTC')
                tr0 = PB.pull_trades(names, m0.strftime('%Y-%m-%dT%H:%M:%SZ'), (m0 + pd.Timedelta(minutes=1)).strftime('%Y-%m-%dT%H:%M:%SZ'))
                parts.append(frame([dict(x, src='sip0000') for x in PB.rebuild_minute(tr0, m0, 0)]))
    if end >= d4:
        parts.append(frame([dict(x, src='day') for x in PB.pull_bars(names, u(d4), u(min(end, D + pd.Timedelta(hours=19, minutes=59))), 'sip')]))
    X = pd.concat([p for p in parts if len(p)], ignore_index=True) if any(len(p) for p in parts) else frame([])
    if not len(X): return X, info
    X = X[(X.t >= s0) & (X.t <= end)].copy()
    hr, mi = X.t.dt.hour, X.t.dt.minute
    night = X.t < d4
    if D < PB.SIP_FROM:
        keep = (night & (X.src == 'boats')) | (~night & (X.src == 'day'))
    else:
        keep = (night & (((X.src == 'boats') & (hr == 20)) | ((X.src == 'sip') & (hr != 20) & ~((hr == 21) & (mi == 0)))
                         | (X.src == 'sip2100') | (X.src == 'sip0000'))) | (~night & (X.src == 'day'))
    X = X[keep]
    key = X.sym + '|' + X.t.astype(str)
    late = (X.src == 'sip0000') & ~key.isin(set(key[X.src == 'sip']))
    X = X[(X.src != 'sip0000') | late]; info['midnight_built'] = int(late.sum())
    dup = int(X.duplicated(['sym', 't']).sum())
    if dup: raise RuntimeError(f'{dup} duplicate (sym, minute) rows after the feed rule')
    return X[['sym', 't', 'o', 'h', 'l', 'c']].sort_values(['sym', 't']).reset_index(drop=True), info


def compute(D, names, now_utc):
    """The bot day of D so far, for every name: (meta, rows). Rows as beta_rank.run_day's, plus upto (the end of the last complete
    minute, ET) and elapsed_h; exposure = the average capital in use so far, so ret x exposure = profit as in the finished rows."""
    t0 = time.time()
    e = now_utc.tz_convert(ET).tz_localize(None)
    end = min(e.floor('min') - pd.Timedelta(minutes=1), D + pd.Timedelta(hours=19, minutes=59))
    upto = end + pd.Timedelta(minutes=1)
    s0 = D - pd.Timedelta(hours=4); elapsed = (upto - s0) / pd.Timedelta(days=1)
    if elapsed <= 0: raise RuntimeError(f'the bot day of {D:%Y-%m-%d} has not started at {e}')
    B, info = bars_so_far(D, names, end)
    import strays as SR                                                         # stray prints out (12 Dec 2026, strays.py)
    B, info['strays'] = SR.clean(B)
    global LAST_BARS; LAST_BARS = B                                             # kept for --bars (scripts/ss-audit/betacheck.py LIVE)
    G = {s: g for s, g in B.groupby('sym')} if len(B) else {}
    try: SPL = BR.split_today(names, f'{D:%Y-%m-%d}')
    except Exception as ex: SPL = {}; info['split_check'] = f'failed: {ex}'[:200]
    t4 = D + pd.Timedelta(hours=4); day = f'{D:%Y-%m-%d}'
    pdate, PH = BR.prev_highs(day, names); info['prev_session'] = pdate                # v777: the top range of each name
    rows = []
    for s in names:
        g = G.get(s)
        if g is None or not len(g): rows.append(dict(sym=s, session=day, err='no 1-minute bars from Alpaca in this bot day so far')); continue
        if len(g) < BR.MINBARS: rows.append(dict(sym=s, session=day, err=f'only {len(g)} 1-minute bars in this bot day so far (needs {BR.MINBARS})')); continue
        g = g.reset_index(drop=True); note = None
        if s in SPL:                                     # beta_rank.run_day's split rule, unchanged
            rel = SPL[s]; kind = (f'1-for-{round(1 / rel):g} reverse split' if rel < 1 else f'{round(rel):g}-for-1 split')
            note = f'a {kind} took effect on this session'
            night, day_ = g[g.t < t4], g[g.t >= t4]
            if len(night) and len(day_):
                mn, p0 = float(night.c.median()), float(day_.o.iloc[0])
                if abs(np.log(mn / (p0 * rel))) < abs(np.log(mn / p0)):
                    g = g.copy(); k = g.t < t4
                    for c in 'ohlc': g.loc[k, c] = g.loc[k, c] / rel
                    note += '; the night before traded on the old share basis and its prices are put on the new one'
        g5 = g[['t', 'o', 'h', 'l', 'c']]
        cfg, sp, tn = BR.start_cfg(s, float(g.o.iloc[0]), PH, pdate, SPL.get(s))   # v777, as beta_rank.run_day
        if float(g.h.max()) > sp: tn += '; the price traded above it (nothing bought there)'
        note = tn if not note else note + '; ' + tn
        cyc, opn, info_s = BS.run_stock(g5, cfg)
        Dd = BS.daily(cyc, opn, [day], end=upto).iloc[0]
        avg = float(Dd.exposure) / elapsed                                  # capital-days so far / days elapsed
        last = float(g.c.iloc[-1]); fee = BR.CYCLE_FEE * int(Dd.cycles); ok = avg >= BR.MINCAP
        rows.append(dict(sym=s, session=day, ret=float(Dd.profit) / avg if ok else None, net=(float(Dd.profit) - fee) / avg if ok else None,
                         profit=round(float(Dd.profit), 4), fees=round(fee, 4), cycles=int(Dd.cycles), exposure=round(avg, 4),
                         peak=round(BR.peak_capital(cyc, opn), 4), open_lots=int(len(opn)), open_cost=round(float(opn.cost.sum()), 4),
                         unreal=round(float((opn.qty * (last - opn.entry)).sum()), 4), first=float(g.o.iloc[0]), last=last,
                         low=float(g.l.min()), high=float(g.h.max()), bars=int(len(g)), levels=int(info_s['levels']),
                         start_t=pd.Timestamp(g.t.iloc[0]).strftime('%Y-%m-%dT%H:%M'), end_t=pd.Timestamp(g.t.iloc[-1]).strftime('%Y-%m-%dT%H:%M'),
                         note=note))
        rows[-1].update(BR.pt_sweep(g5, day, rows[-1], end=upto, elapsed=elapsed, cfg=cfg))   # v775: the optimal profit taker so far
    meta = dict(made=pd.Timestamp.now(tz='UTC').isoformat(), sessions=[day], version=VERSION,
                settings=dict(inc_pct=0.5, pt_pct=1.5, lot_usd=BR.LOT, fee_per_cycle=BR.CYCLE_FEE, min_capital=BR.MINCAP, day='20:00 ET -> 20:00 ET',
                              top_range=BR.TOP_RULE, headroom=BR.HEADROOM, so_far='return so far = profit / average capital in use so far', pt_sweep=BR.PTS,
                              pt_sweep_rule='best = highest return after fees, the lowest profit taker on a tie (v775)'),
                counts=dict(names=len(names), rows=len(rows), with_figures=sum(1 for x in rows if 'err' not in x),
                            upto=pd.Timestamp(upto).tz_localize(ET).isoformat(), elapsed_h=round(elapsed * 24, 3), **info),
                seconds=round(time.time() - t0, 1))
    return meta, rows


if __name__ == '__main__':
    ap = argparse.ArgumentParser(); ap.add_argument('--day'); ap.add_argument('--now'); ap.add_argument('--names'); ap.add_argument('--out'); ap.add_argument('--bars')
    a = ap.parse_args()
    if not os.environ.get('APCA_API_KEY_ID'):
        import run_cycles as RC; RC.load_keys()
    now = pd.Timestamp(a.now).tz_localize(ET).tz_convert('UTC') if a.now else pd.Timestamp.now(tz='UTC')
    D = pd.Timestamp(a.day) if a.day else bot_day(now)
    if D is None: print('no bot day in progress at', now.tz_convert(ET)); sys.exit(0)
    names = a.names.split(',') if a.names else BR.page_names()
    meta, rows = compute(D, names, now)
    print(json.dumps(meta, default=str)[:600])
    if a.out: json.dump(dict(meta=meta, rows=rows), open(a.out, 'w'), default=str)
    if a.bars and LAST_BARS is not None: LAST_BARS.to_parquet(a.bars)

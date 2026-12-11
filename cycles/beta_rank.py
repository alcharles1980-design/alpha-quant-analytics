"""Beta return (AQA, 8 Dec 2026, v767), for Stock Selection's "Beta return" group.

Albert, 8 Dec 2026 23:32 ET: "add a new metric and simulation ... called beta return. Increment 0.50% and profit taker of 1.5 based on
buying $500 per range". His choices (AskUserQuestion): on Stock Selection; the last session and the previous day; the cycles bot's own
8 pm -> 8 pm ET day; each cell shows the return % and the cycles.

The cycles bot simulator (botsim.py) is used UNCHANGED, run with the Beta settings below instead of the kit's base settings:
  - increment 0.5% (percent, i.e. a geometric ladder: a level every 0.5% of price, both ways from the bot day's first price, rounded to
    the whole cent; shape=None switches off the kit's whole-cent 'cents' shape, so the levels follow the live bot's percent rule);
  - profit taker 1.5% (each lot sells at its level x 1.015, rounded to the cent);
  - $500 bought at each level (fractional shares), never a sale below the buy price, no cap on open lots;
  - fills when the price touches a level or target; after a pause of more than a minute a bar that opens beyond it fills at the open;
  - the bot day: 20:00 ET the evening before -> 20:00 ET (1-minute SIP bars 04:00-20:00 + the night's bars from pull_boats.py:
    Blue Ocean 20:00-04:00 before Mon 7 Dec 2026, Blue Ocean 20:00-20:59 and the consolidated tape 21:00-04:00 from then on);
  - each bot day starts fresh (no lots carried in);
  - v777 (Albert, 10 Dec 2026 19:11 / 19:12 ET: "make an assumption in the logic that we have entered ranges 5% above the ... high",
    "fix it to the previous day high"): the ranges are entered from a top range 5% above the PREVIOUS trading session's high (its
    highest 1-hour SIP bar high 04:00-20:00 ET, as traded; divided by the split factor when a split takes effect on the bot day) and
    hang down from it every 0.5% (botsim's starting_price / lattice rule, the live bot's rule); nothing is bought above the top range.
    Until v776 the levels ran both ways from the bot day's first price with no ceiling (botsim's chase rule). A name with no
    previous-session bars gets its top range 5% above the bot day's first price (said in the row's note).
Return = realised profit from completed cycles / time-weighted capital in use over the 24 hours (botsim.daily). Fees: $0.70 per
completed cycle (a buy and its sale, round trip), Beta only (Albert, 9 Dec 2026 22:22 ET: "factor in fees of 0.70 cents per cycle round
trip ... this is only for Beta simulation"; read as $0.70 = two $0.35 order minimums). Until v2 Beta used the kit's $0.005 per share
sold (botsim.FEE, unchanged for the cycles reports). Fees are shown separately and taken off in `net`; lots still open at 20:00 carry no
fee. Needs at least $250 in use on average (half a lot, the kit's MINCAP rule) for a return. Lots still open at 20:00 are counted only in
the hover (open lots, their cost and paper P&L).

  python3 beta_rank.py DAY [DAY ...] [--names A,B,...]    compute and print (no publish); run_cycles.py beta publishes.

Optimal profit taker (v775, Albert, 10 Dec 2026 04:04 ET: "set up the optimal profit taker discovery ... continue using the 0.5% increment
of $500 per range ... for the respective periods, display what the optimal profit taker would have been in hindsight"; his choices: profit
takers 0.5% to 3% in 0.1% steps; windows = the average of each day's best; each cell the best profit taker with its return and cycles;
the current day hourly). For every name and bot day the same simulation is run once per profit taker in PTS (the Beta settings otherwise
unchanged: increment 0.5%, $500 a level, fresh start at 8 pm, fee $0.70 a completed cycle, at least $250 in use on average for a return).
The optimal profit taker = the one with the highest return after fees (ties: the lowest); none when no profit taker had $250 in use
('u') or none completed a cycle ('z'). The 1.5% run of the sweep must equal the Beta row exactly (checked on every row).
"""
import os, sys, json, time, datetime as dt, numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import config as C, botsim as BS

VERSION = 'beta v3 (10 Dec 2026): increment 0.5%, profit taker 1.5%, $500 a level, fee $0.70 a cycle, 8 pm-8 pm ET bot day, fresh start; ranges from 5% above the previous session high down, nothing bought above (v777); optimal profit taker sweep 0.5%-3% in 0.1% steps (v775)'
LOT = 500.0
BETA = dict(inc=0.5, inc_type='percent', pt=1.5, pt_type='percent', amount=LOT, quantity=None, shape=None)
HEADROOM = 0.05                                # v777: the top range = the previous session's high x 1.05 (Albert, 10 Dec 2026)
TOP_RULE = 'ranges from 5% above the previous session high (04:00-20:00 ET, as traded) down every 0.5%; nothing bought above (v777)'
MINCAP = LOT / 2
CYCLE_FEE = 0.70                               # $ per completed cycle (buy + sale), Beta only (v2, 9 Dec 2026)
MINBARS = 10                                   # day_rank.py's rule: a bot day with fewer 1-minute bars is not simulated
PTS = [round(0.5 + 0.1 * i, 1) for i in range(26)]   # v775: the profit takers tried, 0.5% .. 3.0% in 0.1% steps (Albert, 10 Dec 2026)
I15 = PTS.index(1.5)


def pt_sweep(g, day, beta, end=None, elapsed=None, cfg=None):
    """v775: the bot day once per profit taker in PTS (Beta settings otherwise). `beta` = the Beta row just computed (1.5%), which the
    sweep's 1.5% run must reproduce. Finished days: exposure = botsim.daily's 24-hour average; so far (end, elapsed): capital-days so far /
    days elapsed, as beta_live.compute. Returns the row fields: sw_net, sw_cyc (one per profit taker; sw_net None when under $250 in
    use), opt_pt / opt_net / opt_cyc / opt_exp (the best: highest return after fees, the lowest profit taker on a tie) or opt_why."""
    nets, cycs, exps = [], [], []
    for pt in PTS:
        cyc, opn, _ = BS.run_stock(g, dict(cfg or BETA, pt=pt))         # v777: cfg carries the name's top range
        D = BS.daily(cyc, opn, [day], **({'end': end} if end is not None else {})).iloc[0]
        exp = float(D.exposure) / elapsed if elapsed else float(D.exposure); n = int(D.cycles)
        nets.append(round((float(D.profit) - CYCLE_FEE * n) / exp, 8) if exp >= MINCAP else None); cycs.append(n); exps.append(round(exp, 4))
    b = beta.get('net')
    if cycs[I15] != beta['cycles'] or (b is None) != (nets[I15] is None) or (b is not None and abs(nets[I15] - b) > 1e-7):
        raise RuntimeError(f'{beta["sym"]} {day}: the sweep at 1.5% ({cycs[I15]} cycles, {nets[I15]}) differs from Beta ({beta["cycles"]}, {b})')
    out = dict(sw_net=nets, sw_cyc=cycs)
    ok = [i for i, v in enumerate(nets) if v is not None]
    if not ok: out['opt_why'] = 'u'
    else:
        i = max(ok, key=lambda j: (nets[j], -j))
        if nets[i] <= 0: out['opt_why'] = 'z'
        else: out.update(opt_pt=PTS[i], opt_net=nets[i], opt_cyc=cycs[i], opt_exp=exps[i])
    return out


def page_names():
    """Every name Stock Selection shows (view stock_selection_names: the four lists, Other, Shortlist), read with the app's key."""
    import requests
    url, k = os.environ['SUPABASE_URL'], os.environ['SUPABASE_KEY']
    h = {'apikey': k, 'Authorization': f'Bearer {k}', 'Range-Unit': 'items'}
    out, off = [], 0
    while True:
        r = requests.get(f'{url}/rest/v1/stock_selection_names', headers=dict(h, Range=f'{off}-{off + 999}'), params={'select': 'ticker'}, timeout=60)
        r.raise_for_status(); page = r.json(); out += [x['ticker'] for x in page]
        if len(page) < 1000: break
        off += 1000
    if len(out) < 100: raise RuntimeError(f'stock_selection_names returned only {len(out)} names')
    return sorted(set(out))


def prev_session(day):
    """v777: the trading session before `day` (Alpaca calendar)."""
    import scan_orig as S
    d0 = pd.Timestamp(day).date()
    s = [d for d in S.cal(d0 - dt.timedelta(days=14), d0 - dt.timedelta(days=1)) if d < d0]
    if not s: raise RuntimeError(f'no trading session found before {day}')
    return s[-1]


def prev_highs(day, names):
    """v777: (the previous trading session as YYYY-MM-DD, {sym: its highest price 04:00-20:00 ET}) from 1-hour SIP bars as traded
    (adjustment raw, as the bot day's own bars); 1-hour bars' 4 am-8 pm highs equal the 1-minute bars' (CLAUDE.md §5.9). One request per
    200 names; a failed request raises (the run fails and is re-run), a name with no bars is left out (start_cfg's fallback)."""
    import scan_orig as S
    p = prev_session(day)
    x = S.bars(sorted(set(names)), '1Hour', S.utc(p, 4, 0), S.utc(p, 19, 59), adj='raw')
    if not len(x): return p.isoformat(), {}
    et = x.t.dt.tz_convert('America/New_York')
    x = x[(et.dt.date == p) & (et.dt.hour >= 4) & (et.dt.hour < 20)]
    return p.isoformat(), {s: float(v) for s, v in x.groupby('sym').h.max().items()}


def _px(v):
    return f'${v:,.2f}' if v >= 1 else f'${v:.4f}'


def start_cfg(sym, first, PH, pdate, rel=None):
    """v777: the Beta settings for one name and bot day with its top range (botsim starting_price; levels hang down from it every 0.5%,
    nothing is bought above it), and the note that says where it came from. rel = the split factor when a split takes effect on the bot
    day (old prices = new x rel): the previous high is put on the new basis."""
    ph = PH.get(sym)
    if ph is not None and rel: ph = ph / rel
    if ph is None or not ph > 0:
        sp = round(first * (1 + HEADROOM), 2)
        return dict(BETA, starting_price=sp), sp, f'top range {_px(sp)}: 5% above the bot day’s first price (no previous-session high from Alpaca)'
    sp = round(ph * (1 + HEADROOM), 2)
    return dict(BETA, starting_price=sp), sp, f'top range {_px(sp)}: 5% above the previous day’s high {_px(ph)} ({pd.Timestamp(pdate):%a %-d %b})'


def peak_capital(cyc, opn):
    """Most $ held in lots at the end of any minute of the bot day: +cost at each buy, -cost at each sale, summed per minute (inside a
    minute the simulator's order of buys and sales is not kept, so the end of the minute is the finest well-defined point)."""
    if not len(cyc) and not len(opn): return 0.0
    t = np.r_[cyc.t0.values, cyc.t1.values, opn.t0.values].astype('datetime64[ns]')
    d = np.r_[cyc.cost.values, -cyc.cost.values, opn.cost.values]
    s = pd.Series(d).groupby(t).sum().sort_index()
    return float(max(0.0, s.cumsum().max()))


def bars_for(day, names):
    """The bot day's 1-minute bars for these names: the session's SIP minutes + the night before it (pulled if missing)."""
    import consist_report as CR
    CR.ensure_minutes(names, [day]); CR.ensure_overnight(names, [day])
    p = f'{C.M1}/{day}.parquet'
    B = pd.read_parquet(p) if os.path.exists(p) else pd.DataFrame(columns=['sym', 't', 'o', 'h', 'l', 'c'])
    B = B[B.sym.isin(names)][['sym', 't', 'o', 'h', 'l', 'c']]
    return BS.add_overnight(B, [day]).sort_values(['sym', 't'])


def split_today(names, day):
    """Names whose share basis changed at this session (a split or reverse split took effect on `day`): {sym: rel}, rel = the share
    factor before / on the day (old prices = new prices x rel; SNXX 1-for-8 on 8 Dec 2026: 0.125). Raw / split-adjusted daily closes, as
    consist_report.split_factors."""
    import scan_orig as S
    from fractions import Fraction
    d0 = pd.Timestamp(day).date(); a, b = S.utc(d0 - dt.timedelta(days=12), 4, 0), S.utc(d0 + dt.timedelta(days=1), 0, 0)
    r = S.bars(names, '1Day', a, b, adj='raw'); q = S.bars(names, '1Day', a, b, adj='split')
    if not len(r) or not len(q): return {}
    for x in (r, q): x['date'] = x.t.dt.tz_convert('America/New_York').dt.date.astype(str)
    m = r[['sym', 'date', 'c']].merge(q[['sym', 'date', 'c']], on=['sym', 'date'], suffixes=('_r', '_a')).sort_values(['sym', 'date'])
    snap = lambda v: 1.0 if abs(v - 1) < 1e-3 else (float(Fraction(v).limit_denominator(10)) if v >= 1 else 1 / float(Fraction(1 / v).limit_denominator(10)))
    out = {}
    for s, g in m.groupby('sym'):
        on, before = g[g.date == day], g[g.date < day]
        if not len(on) or not len(before): continue
        f_on, f_prev = snap(on.c_r.iloc[0] / on.c_a.iloc[0]), snap(before.c_r.iloc[-1] / before.c_a.iloc[-1])
        if abs(f_prev / f_on - 1) > 1e-6: out[s] = f_prev / f_on
    return out


def run_day(day, names):
    """One bot day for every name: a row per name, with figures or an err text that says why there are none."""
    B = bars_for(day, names); s0, s1 = BS.win(day)
    B = B[(B.t >= s0) & (B.t < s1)]
    G = {s: g for s, g in B.groupby('sym')}
    SPL = split_today(names, day); t4 = pd.Timestamp(day) + pd.Timedelta(hours=4)
    pdate, PH = prev_highs(day, names)                                  # v777: the top range of each name
    rows = []
    for s in names:
        g = G.get(s)
        if g is None or not len(g): rows.append(dict(sym=s, session=day, err='no 1-minute bars from Alpaca in this bot day')); continue
        if len(g) < MINBARS: rows.append(dict(sym=s, session=day, err=f'only {len(g)} 1-minute bars in this bot day (needs {MINBARS})')); continue
        g = g.reset_index(drop=True); note = None
        if s in SPL:
            rel = SPL[s]; kind = (f'1-for-{round(1 / rel):g} reverse split' if rel < 1 else f'{round(rel):g}-for-1 split')
            note = f'a {kind} took effect on this session'
            night, day_ = g[g.t < t4], g[g.t >= t4]
            if len(night) and len(day_):
                mn, p0 = float(night.c.median()), float(day_.o.iloc[0])
                if abs(np.log(mn / (p0 * rel))) < abs(np.log(mn / p0)):    # the night traded on the old share basis: put it on the new one
                    g = g.copy(); k = g.t < t4
                    for c in 'ohlc': g.loc[k, c] = g.loc[k, c] / rel
                    note += '; the night before traded on the old share basis and its prices are put on the new one'
        g5 = g[['t', 'o', 'h', 'l', 'c']]
        cfg, sp, tn = start_cfg(s, float(g.o.iloc[0]), PH, pdate, SPL.get(s))   # v777
        if float(g.h.max()) > sp: tn += '; the price traded above it (nothing bought there)'
        note = tn if not note else note + '; ' + tn
        cyc, opn, info = BS.run_stock(g5, cfg)
        D = BS.daily(cyc, opn, [day]).iloc[0]
        last = float(g.c.iloc[-1]); exp = float(D.exposure); fee = CYCLE_FEE * int(D.cycles)      # not botsim's per-share fee (D.fees)
        ok = exp >= MINCAP
        rows.append(dict(sym=s, session=day, ret=float(D.profit) / exp if ok else None, net=(float(D.profit) - fee) / exp if ok else None,
                         profit=round(float(D.profit), 4), fees=round(fee, 4), cycles=int(D.cycles), exposure=round(exp, 4),
                         peak=round(peak_capital(cyc, opn), 4), open_lots=int(len(opn)), open_cost=round(float(opn.cost.sum()), 4),
                         unreal=round(float((opn.qty * (last - opn.entry)).sum()), 4), first=float(g.o.iloc[0]), last=last,
                         low=float(g.l.min()), high=float(g.h.max()), bars=int(len(g)), levels=int(info['levels']),
                         start_t=pd.Timestamp(g.t.iloc[0]).strftime('%Y-%m-%dT%H:%M'), end_t=pd.Timestamp(g.t.iloc[-1]).strftime('%Y-%m-%dT%H:%M'),
                         note=note))
        rows[-1].update(pt_sweep(g5, day, rows[-1], cfg=cfg))           # v775: the optimal profit taker (v777: the same top range)
    return rows


def compute(days, names):
    t0 = time.time(); rows = []
    for d in days:
        r = run_day(d, names); rows += r
        print(f'beta {d}: {sum(1 for x in r if "err" not in x)} of {len(names)} names simulated', flush=True)
    meta = dict(made=pd.Timestamp.now(tz='UTC').isoformat(), sessions=list(days), version=VERSION,
                settings=dict(inc_pct=0.5, pt_pct=1.5, lot_usd=LOT, fee_per_cycle=CYCLE_FEE, min_capital=MINCAP, day='20:00 ET -> 20:00 ET',
                              top_range=TOP_RULE, headroom=HEADROOM, pt_sweep=PTS, pt_sweep_rule='best = highest return after fees, the lowest profit taker on a tie (v775)'),
                counts=dict(names=len(names), rows=len(rows), with_figures=sum(1 for x in rows if 'err' not in x)),
                seconds=round(time.time() - t0, 1))
    return meta, rows


if __name__ == '__main__':
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    nm = [a.split('=', 1)[1] for a in sys.argv[1:] if a.startswith('--names=')]
    names = sorted(nm[0].split(',')) if nm else page_names()
    meta, rows = compute(args, names)
    out = os.environ.get('BETA_OUT')
    if out: json.dump(dict(meta=meta, rows=rows), open(out, 'w'))
    df = pd.DataFrame(rows)
    print(json.dumps(meta, indent=1))
    if len(df) and 'net' in df: print(df.sort_values('net', ascending=False).head(20).to_string())

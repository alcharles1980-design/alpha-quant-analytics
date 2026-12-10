"""Beta return, recomputed independently (v767; fee v769). Does not import botsim or beta_rank: the grid rules are written again from
the definition (a level every 0.5% of price both ways from the bot day's first price, whole cents rounded as numpy rounds; $500 bought
at a free level the price falls to; sold at level x 1.015 rounded to the cent; touch fills, gap fills at the open after a pause of more
than a minute; return = profit / time-weighted capital over the 24 hours; fee $0.70 per completed cycle), run on the same bars as the
run being checked (the kit's minute and night files), and compared field by field with its output.

  python3 betarun.py OUT.json DAY [DAY ...]        # beta_rank.py into OUT.json (the run to check; needs the app's keys, see betarun.py)
  python3 betacheck.py OUT.json [DATA_DIR]         # DATA_DIR = the kit's data folder (default $ADV_KIT_DATA)
  CYCLE_FEE=0 python3 betacheck.py OUT.json        # control: the old fee ($0.005 a share sold) must show mismatches in fees / net
  python3 beta_live.py --day D --now "D HH:MM" --out live.json --bars live.parquet; python3 betacheck.py live.json live.parquet
                                                    # v771: a current-day run, its own bars (average capital over the elapsed part)

Passing: "checked N name-days, 10 fields each: 0 mismatches" (9 Dec 2026: 918 name-days, 0; the control 1,160)."""
import sys, json, math, os
import pandas as pd

out = json.load(open(sys.argv[1])); DATA = sys.argv[2] if len(sys.argv) > 2 else os.environ['ADV_KIT_DATA']
LOT, INC, PT, FEE, MINCAP = 500.0, 0.005, 0.015, 0.005, 250.0
CYCLE_FEE = float(os.environ.get('CYCLE_FEE', '0.70'))   # v769: $0.70 per completed cycle; CYCLE_FEE=0 -> v767's $0.005 a share sold


def levels(anchor, lo, hi):
    # every whole-cent price anchor x 1.005^k (k any integer) inside [lo, hi]; distinct after rounding
    # rounded to the cent as numpy rounds (x * 100, half to even on the binary value), the simulator's convention: at a half-cent
    # (first prices like 202.805) Python's round() can land on the other cent
    import numpy as np
    ks = np.arange(int(math.floor(math.log(lo / anchor) / math.log(1 + INC))) - 3, int(math.ceil(math.log(hi / anchor) / math.log(1 + INC))) + 4)
    return sorted({float(x) for x in np.round(anchor * (1 + INC) ** ks, 2) if x > 0})


def sim(g, s0, s1):
    t = list(g.t); o, h, l, c = (list(g[k]) for k in 'ohlc')
    L = levels(o[0], min(l) * 0.9, max(h) * 1.1)
    import numpy as np
    T = {x: float(np.round(x * (1 + PT), 2)) for x in L}
    held = {}                                   # level -> [buy minute, fill price, qty, target]
    cycles = []; prev = o[0]; held_cost = 0.0; peak = 0.0
    for k in range(len(o)):
        gap = k == 0 or (t[k] - t[k - 1]) > pd.Timedelta(minutes=1)
        path = [o[k], l[k], h[k], c[k]] if c[k] >= o[k] else [o[k], h[k], l[k], c[k]]
        a = prev
        for s, b in enumerate(path):
            if b < a:                                           # falling: every free level in [b, a) buys
                for x in reversed(L):
                    if b <= x < a and x not in held:
                        fp = b if (gap and s == 0 and b < x) else x
                        q = LOT / x; held[x] = [t[k], fp, q, T[x]]; held_cost += q * fp
            elif b > a:                                         # rising: every held lot whose target is in (a, b] sells
                for x in sorted(held):
                    bt, fp, q, tg = held[x]
                    if a < tg <= b:
                        sp = b if (gap and s == 0 and b > tg) else tg
                        cycles.append((bt, t[k], q * fp, q * (sp - fp), q)); held_cost -= q * fp; del held[x]
            a = b
        prev = c[k]; peak = max(peak, held_cost)
    day = pd.Timedelta(days=1)
    frac = lambda a0, a1: max(0.0, (min(a1, s1) - max(a0, s0)) / day)
    exp = sum(frac(b0, b1) * cost for b0, b1, cost, _, _ in cycles) + sum(frac(v[0], s1) * v[2] * v[1] for v in held.values())
    prof = sum(p for b0, b1, _, p, _ in cycles if s0 <= b1 < s1); fees = (sum(1 for x in cycles if s0 <= x[1] < s1) * CYCLE_FEE) if CYCLE_FEE else sum(q for b0, b1, _, _, q in cycles if s0 <= b1 < s1) * FEE
    return dict(cycles=sum(1 for x in cycles if s0 <= x[1] < s1), profit=prof, fees=fees, exposure=exp, peak=peak, open_lots=len(held),
                open_cost=sum(v[2] * v[1] for v in held.values()), unreal=sum(v[2] * (c[-1] - v[1]) for v in held.values()),
                ret=prof / exp if exp >= MINCAP else None, net=(prof - fees) / exp if exp >= MINCAP else None)


bad = n = 0; fields = ['cycles', 'profit', 'fees', 'exposure', 'peak', 'open_lots', 'open_cost', 'unreal', 'ret', 'net']
UPTO = (out['meta'].get('counts') or {}).get('upto')       # v771: a current-day run (beta_live.py): DATA_DIR = its --bars parquet
for d in out['meta']['sessions']:
    s0, s1 = pd.Timestamp(d) - pd.Timedelta(hours=4), pd.Timestamp(d) + pd.Timedelta(hours=20)
    if UPTO:
        B = pd.read_parquet(DATA)[['sym', 't', 'o', 'h', 'l', 'c']]; s1 = pd.Timestamp(UPTO).tz_convert('America/New_York').tz_localize(None)
    else:
        B = pd.read_parquet(f'{DATA}/minutes/{d}.parquet')[['sym', 't', 'o', 'h', 'l', 'c']]
        p = f'{DATA}/boats/{d}.parquet'
        if os.path.exists(p): B = pd.concat([B, pd.read_parquet(p)[['sym', 't', 'o', 'h', 'l', 'c']]])
    el = (s1 - s0) / pd.Timedelta(days=1)                   # 1 for a finished bot day; the elapsed part for a current day
    B = B[(B.t >= s0) & (B.t < s1)].sort_values(['sym', 't'])
    G = dict(tuple(B.groupby('sym')))
    for r in [x for x in out['rows'] if x['session'] == d]:
        g = G.get(r['sym'])
        if r.get('err'):
            ok = g is None or len(g) < 10
            if not ok: bad += 1; print('ERR row but bars exist', d, r['sym'], len(g))
            continue
        if r.get('note') and 'old share basis' in r['note']: print('skip rescaled', r['sym']); continue
        m = sim(g.reset_index(drop=True), s0, s1); n += 1
        if UPTO:                                                # so far: average capital over the elapsed part, as beta_live.py
            avg = m['exposure'] / el; m['exposure'] = avg
            m['ret'] = m['profit'] / avg if avg >= MINCAP else None; m['net'] = (m['profit'] - m['fees']) / avg if avg >= MINCAP else None
        for f in fields:
            a, b = r.get(f), m[f]
            if a is None or b is None:
                if (a is None) != (b is None): bad += 1; print('MISMATCH', d, r['sym'], f, a, b)
                continue
            tol = 1e-6 * max(1.0, abs(b)) if f not in ('cycles', 'open_lots') else 0
            if f in ('profit', 'fees', 'exposure', 'peak', 'open_cost', 'unreal'): tol = max(tol, 6e-4)   # stored rounded to 4 places
            if abs(a - b) > tol: bad += 1; print('MISMATCH', d, r['sym'], f, a, round(b, 6))
print(f'checked {n} name-days, {len(fields)} fields each: {bad} mismatches')

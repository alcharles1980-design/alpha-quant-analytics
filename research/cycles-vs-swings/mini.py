"""An independent 15-line version of the cycles bot's counting rule, to check botsim and explain the zigzag gap.
Each level: free -> bought when the path FALLS to it (L in [b, a) on a down move) -> sold when the path RISES to its target."""
import numpy as np, pandas as pd
exec(open('mech.py').read().split('rows = []')[0])
def mini(px, Lv, Tg):
    held = np.zeros(len(Lv), bool); cyc = 0; sold_other_leg = 0
    for a, b in zip(px[:-1], px[1:]):
        if b < a: held |= (Lv >= b - 1e-9) & (Lv < a - 1e-9)
        elif b > a:
            s = held & (Tg > a + 1e-9) & (Tg <= b + 1e-9); cyc += int(s.sum()); held &= ~s
    return cyc
out = []
for prev, day in DAYS:
    sip = pull('sip', utc(day, 4, 0), utc(day, 19, 59), adj='split'); ovn = pull('boats', utc(prev, 20, 0), utc(day, 3, 59))
    Bx = pd.concat([ovn, sip]).sort_values(['sym', 't'])
    for s in SYMS:
        g = Bx[Bx.sym == s].reset_index(drop=True)
        if len(g) < 10: continue
        cyc, opn, info = BS.run_stock(g[['t', 'o', 'h', 'l', 'c']], dict(pt=0.5, amount=1.0))
        nb = int(BS.daily(cyc, opn, [day]).iloc[0].cycles)
        Lv, Tg = BS.lattice_chase(g.o.iloc[0], info['step'], 'fixed', info['pt_abs'], 'fixed', g.l.min() * 0.97, g.h.max() * 1.03)
        out.append(dict(day=day, sym=s, bot=nb, mini=mini(path(g), Lv, Tg), report=rep.get((s, day))))
O = pd.DataFrame(out); print(O[O.bot != O.mini].to_string(index=False) if (O.bot != O.mini).any() else 'mini == bot on every row')
print('mini == bot:', int((O.bot == O.mini).sum()), 'of', len(O), '| mini == report:', int((O.mini == O.report).sum()), 'of', int(O.report.notna().sum()))

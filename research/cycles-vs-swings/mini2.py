import numpy as np, pandas as pd
exec(open('mini.py').read().split('out = []')[0])
def leglow(px, a):
    eps = 1e-9; d = 0; lo = hi = px[0]; cur = np.full(len(px), np.nan); cl = None
    for i, p in enumerate(px[1:], 1):
        if d == 0:
            lo = min(lo, p); hi = max(hi, p)
            if p - lo >= a - eps: d = 1; cl = lo; hi = p
            elif hi - p >= a - eps: d = -1; lo = p
        elif d == 1:
            if p > hi: hi = p
            elif hi - p >= a - eps: d = -1; lo = p
        else:
            if p < lo: lo = p
            elif p - lo >= a - eps: d = 1; cl = lo; hi = p
        if d == 1: cur[i] = cl
    return cur
def split(px, Lv, Tg, a):
    cur = leglow(px, a); held = np.zeros(len(Lv), bool); inleg = carried = 0; outside = 0
    for k, (x, y) in enumerate(zip(px[:-1], px[1:])):
        if y < x: held |= (Lv >= y - 1e-9) & (Lv < x - 1e-9)
        elif y > x:
            s = held & (Tg > x + 1e-9) & (Tg <= y + 1e-9); n = int(s.sum())
            if n:
                m = cur[k + 1]
                if np.isnan(m): outside += n
                else: c = int((s & (Lv < m - 1e-9)).sum()); carried += c; inleg += n - c
            held &= ~s
    return inleg, carried, outside
R = pd.read_csv('mech.csv'); out = []
for prev, day in DAYS:
    sip = pull('sip', utc(day, 4, 0), utc(day, 19, 59), adj='split'); ovn = pull('boats', utc(prev, 20, 0), utc(day, 3, 59))
    Bx = pd.concat([ovn, sip]).sort_values(['sym', 't'])
    for s in SYMS:
        g = Bx[Bx.sym == s].reset_index(drop=True)
        if len(g) < 10: continue
        cyc, opn, info = BS.run_stock(g[['t', 'o', 'h', 'l', 'c']], dict(pt=0.5, amount=1.0))
        Lv, Tg = BS.lattice_chase(g.o.iloc[0], info['step'], 'fixed', info['pt_abs'], 'fixed', g.l.min() * 0.97, g.h.max() * 1.03)
        i, c, o = split(path(g), Lv, Tg, info['pt_abs']); r = R[(R.day == day) & (R.sym == s)].iloc[0]
        out.append(dict(day=day, sym=s, bot=r.bot, identity=r.identity, inleg=i, carried=c, outside=o))
O = pd.DataFrame(out)
print('inleg == identity:', int((O.inleg == O.identity).sum()), 'of', len(O), '| inleg+carried+outside == bot:', int((O.inleg + O.carried + O.outside == O.bot).sum()), 'of', len(O),
      '| sells outside an up-leg:', int(O.outside.sum()), '| carried share of all cycles: %.1f%%' % (100 * O.carried.sum() / O.bot.sum()))
print(O[O.inleg != O.identity].to_string(index=False))

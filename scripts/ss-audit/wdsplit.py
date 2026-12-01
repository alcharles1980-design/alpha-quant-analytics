# Whole-day true range of every stored session in the page's window: the page's method (scaled to the adjusted history, never inside
# the adjusted daily bar, previous adjusted close) against the definition on the stored prices (row's own basis and its own pc).
import json, sys, collections, os
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'check.py')).read().split('# ---------------- the expected row ----------------')[0])
rows = []
for t in TK:
    H = HH[t]
    for x in WR.get(t, []):
        if x['session_date'] not in H['d'] or x.get('pc') is None: continue
        i = H['d'].index(x['session_date'])
        if i < 1: continue
        f = H['c'][i] / float(x['c']); pc = H['c'][i - 1]
        hh = max(float(x['wd_h']) * f, H['h'][i]); ll = min(float(x['wd_l']) * f, H['l'][i])
        pg = (max(hh, pc) - min(ll, pc)) / pc * 100
        rp = float(x['pc']); rw = (max(float(x['wd_h']), rp) - min(float(x['wd_l']), rp)) / rp * 100
        rows.append((abs(pg - rw) / rw if rw else 0, t, x['session_date'], round(pg, 4), round(rw, 4), round(f, 6)))
rows.sort(reverse=True)
print('sessions', len(rows), '| rel diff > 1e-6:', sum(r[0] > 1e-6 for r in rows), '| > 1e-3:', sum(r[0] > 1e-3 for r in rows))
by = collections.Counter(r[1] for r in rows if r[0] > 1e-6); print('names', dict(by))
for r in rows[:12]: print(' ', r)

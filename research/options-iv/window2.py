import io, contextlib, math, json, numpy as np, pandas as pd
with contextlib.redirect_stdout(io.StringIO()): exec(open('window.py').read())
for d in ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19']:
    print(d, S[d], [(e, dte, round(a * 100, 1)) for e, dte in cands(d) if (a := atm(d, e, dte))][:6], 'used', h['used'][d])
W = Q[Q.e.isin(['2026-12-04', '2026-12-11', '2026-12-18', '2026-12-24', '2026-12-31'])].sort_values('dte'); prev = (0, 0.0, 0)
for r in W.itertuples():
    var = (r.ivu ** 2 * r.dte - prev[1] * prev[0]) / 365; nses = r.n - prev[2]
    print(f"  to {r.e} ({nses} sessions): forward IV {math.sqrt(var / ((r.dte - prev[0]) / 365))*100:.1f}%, priced daily move {math.sqrt(var / nses)*100:.2f}% (${S0*math.sqrt(var / nses):.2f})")
    prev = (r.dte, r.ivu ** 2, r.n)
print('mean IV30 over the window', round(L.iv30.mean() * 100, 1), '| priced (evening before) annualised', round(L.imp.mean() * math.sqrt(252) * 100, 1))
print('sessions', sess[:24])

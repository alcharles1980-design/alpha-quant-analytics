"""The 00:00 ET minute built from the tape (cycles/pull_boats.rebuild_minute; wholeday.minute_bars follows the same rule) against
Alpaca's own 00:00 ET bar, for the nights before the given sessions (v769). Alpaca's SIP 1-minute bar for 00:00 ET arrives about a day
late (CLAUDE.md 5.9), so check nights at least a day old: every name with both must be equal in o / h / l / c / v / n.

  SUPABASE_URL=... SUPABASE_KEY=<anon key> python3 midnight.py 2026-12-07 2026-12-08 2026-12-09
  CONTROL=nocond ...      # control: without the condition rule the built bars differ

Passing (9 Dec 2026): 7 Dec 50 of 50 equal, 8 Dec 58 of 58, 9 Dec Alpaca 0 bars (late), 38 built; the control differs."""
import os, sys, json, pandas as pd
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'cycles')))
import run_cycles as RC; RC.load_keys()
import pull_boats as PB, beta_rank as BR
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'wholeday')))
import wholeday as WD
names = BR.page_names()
ctl = os.environ.get('CONTROL')
if ctl == 'nocond': PB.EXCL_PX = set()
for sess in sys.argv[1:]:
    m0 = pd.Timestamp(sess).tz_localize('America/New_York').tz_convert('UTC'); a = m0.strftime('%Y-%m-%dT%H:%M:%SZ')
    bars = {x['sym']: x for x in PB.pull_bars(names, a, a, 'sip') if pd.Timestamp(x['t']) == m0}
    tr = PB.pull_trades(names, a, (m0 + pd.Timedelta(minutes=1)).strftime('%Y-%m-%dT%H:%M:%SZ'))
    rb = {x['sym']: x for x in PB.rebuild_minute(tr, m0, 0)}
    traded = {s for s, ts in tr.items() if ts}
    wd = WD.minute_bars(tr, m0.to_pydatetime())            # the whole-day job's copy of the rule must give the same bars
    wdiff = sorted(s for s in set(rb) | set(wd) if s not in rb or s not in wd or any(abs(float(rb[s][k]) - float(wd[s][k])) > 1e-9 for k in 'ohlcvn'))
    both = sorted(set(bars) & set(rb)); diff = []
    for s in both:
        A, B = bars[s], rb[s]
        bad = [k for k in 'ohlcvn' if abs(float(A[k]) - float(B[k])) > 1e-9]
        if bad: diff.append((s, bad, {k: (A[k], B[k]) for k in bad}))
    print(f'{sess} night 00:00 ET ({a}): names with trades {len(traded)}, Alpaca bars {len(bars)}, rebuilt {len(rb)}, '
          f'both {len(both)}, differ {len(diff)}, Alpaca only {sorted(set(bars) - set(rb))}, rebuilt only {len(set(rb) - set(bars))}; wholeday.minute_bars differs on {len(wdiff)}')
    for d in diff[:8]: print('   ', d)

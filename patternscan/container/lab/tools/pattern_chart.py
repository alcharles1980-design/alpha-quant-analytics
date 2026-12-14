"""Pattern chart: trendlines, support / resistance levels, chart patterns and candlesticks (engine/patterns.py, D-261).

    python tools/pattern_chart.py SYM N OUTDIR [--csv BARS.csv] [--asof YYYY-MM-DD] [--tf weekly]

N = bars shown (160 = Finviz's phone chart). Bars from --csv (date,o,h,l,c,v) or Alpaca daily bars with AQA's key.
--asof draws the chart as it would have looked on that date (only bars up to it are read). Writes
SYM_patterns_<date>.png (250 dpi), .pdf and .json (the full scan). Description only.
"""
import os, sys, json, argparse, textwrap
import numpy as np, pandas as pd, matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.patches import Rectangle
from matplotlib.lines import Line2D

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import _ps_axis as PSX  # noqa: E402  (AQA v795)
from engine import patterns as P, trendlines as T  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument('sym'); ap.add_argument('n', type=int); ap.add_argument('out')
ap.add_argument('--csv'); ap.add_argument('--asof'); ap.add_argument('--basis', default='body')
ap.add_argument('--tf', default='daily', choices=['daily', 'weekly'])
A = ap.parse_args()
SYM = A.sym.upper()
D = P._load(SYM, A.csv).reset_index(drop=True)
D['date'] = D['date'].astype(str)
if A.asof:
    D = D[D.date <= A.asof].reset_index(drop=True)
if A.tf == 'weekly':
    D = P.to_weekly(D)
R = P.scan(D, basis=A.basis, window=A.n)
for n_ in (20, 50, 200):
    D[f'sma{n_}'] = D.c.rolling(n_).mean()
V = D.tail(A.n).reset_index(drop=True)
off = len(D) - len(V)                                  # frame row = chart bar + off
idx = {d: i for i, d in enumerate(V.date)}
X = lambda date: idx.get(str(date))

BG, GRID, TXT = '#22262f', '#343a46', '#c9ced8'
UP, DN = '#2fbf71', '#f0525a'
C_SUP, C_RES = '#3aa0ff', '#e64ce8'
PAT_COL = {'bullish': '#7CFC9A', 'bearish': '#ff8a80', 'neutral': '#ffd166'}
plt.rcParams.update({'font.family': 'DejaVu Sans', 'font.size': 9})
lv = R['levels']
above = [L for L in lv if L['dist_atr'] > 0][:2]; below = [L for L in lv if L['dist_atr'] <= 0][:2]
tl = R['trendlines']
cs = [q for q in R['candlesticks'] if 'error' not in q]
# findings (built first: the page height fits them)
lines = []
lines.append('Finviz-style: ' + (', '.join(R['finviz']) or '-') + f"   |   structure: {R['structure']['trend']}" +
             (f", {R['structure']['event']['name']} {R['structure']['event']['date']} at {R['structure']['event']['level']:.2f}"
              if R['structure']['event'] else ''))
for b in R['trendline_breaks'][:3]:
    lines.append(f"{b['name']} on {b['date']}: close {b['close']:.2f} vs line {b['line_value']:.2f}" +
                 (f", volume {b['volume_x50d']}x the 50-day average" if b.get('volume_x50d') else ''))
lines.append(f"Trendlines: {tl['pattern']}" + (f"  - resistance {tl['resistance']['value_at_end']:.2f}" if tl['resistance'] else '') +
             (f"  - support {tl['support']['value_at_end']:.2f}" if tl['support'] else ''))
if lv:
    lines.append('Levels: ' + ';  '.join(f"{L['name'].split()[1].lower()} {L['price']:.2f} ({L['touches']} touches, {L['dist_atr']:+.1f} ATR)"
                                         for L in (above[:2] + below[:2])))
for p in R['patterns']:
    tgt = f", target {p['target']:.2f}" + (" (hit)" if p.get('target_hit') else '') if p.get('target') is not None else ''
    brk = f", broke {p['breakout_date']}" if p.get('breakout_date') else ''
    lines.append(f"{p['name']} - {p['status']}{brk}: {p['level_label']} {p['level']:.2f}{tgt}; {p['start']} to {p['end']}")
fb = R['fibonacci']
pv = R['pivots_next_session']
lines.append(f"Pivots next session: S2 {pv['S2']:.2f}  S1 {pv['S1']:.2f}  P {pv['P']:.2f}  R1 {pv['R1']:.2f}  R2 {pv['R2']:.2f}" +
             (f"   |   Fibonacci of the last {fb['direction']} leg ({fb['leg_from']['date']} {fb['leg_from']['price']:.2f} to "
              f"{fb['leg_to']['date']} {fb['leg_to']['price']:.2f}): {fb['retraced'] * 100:.0f}% retraced, nearest level "
              f"{fb['nearest']['ratio']} at {fb['nearest']['price']:.2f}" if fb else ''))
gp = R['gaps']
if gp['open_gaps'] or R['fair_value_gaps'] or gp['islands']:
    lines.append('Open gaps: ' + ('; '.join(f"{g['name'].split()[1].lower()} {g['date']} {g['low']:.2f}-{g['high']:.2f}" for g in gp['open_gaps'][:3]) or '-') +
                 '   |   fair value gaps: ' + ('; '.join(f"{g['direction']} {g['date']} {g['low']:.2f}-{g['high']:.2f}" for g in R['fair_value_gaps'][:3]) or '-') +
                 ''.join(f"   |   {g['name']} {g['start']} to {g['end']}" for g in gp['islands']))
if not R['patterns']:
    lines.append('Chart patterns: none found (double / multiple tops and bottoms, head & shoulders, flags, pennants, cups, harmonics)')
if cs:
    for d in sorted({q['date'] for q in cs}, reverse=True):
        qs = [q for q in cs if q['date'] == d]
        setups = ', '.join(f"{q['name']} ({q['direction']}" + ('' if q['in_context'] in (True, None) else ', no trend context') + ')'
                           for q in qs if q['kind'] == 'pattern')
        bars_ = ', '.join(q['name'] for q in qs if q['kind'] == 'bar')
        shapes = ', '.join(q['name'] for q in qs if q['kind'] == 'shape')
        lines.append(f"Candles {d}: " + (setups or '-') + (f"   [bars: {bars_}]" if bars_ else '') + (f"   [shapes: {shapes}]" if shapes else ''))
WRAP = [textwrap.fill(s_, 150, subsequent_indent='    ') for s_ in lines]
NL = sum(w.count('\n') + 1 for w in WRAP)
CH, TXT_H = 5.6, 0.62 + 0.16 * NL                                   # inches: price panel, findings
FH = 1.0 + CH + 0.55 + TXT_H
fig = plt.figure(figsize=(11, FH), facecolor=BG)
ax = fig.add_axes([0.04, (TXT_H + 0.55) / FH, 0.86, CH / FH], facecolor=BG)
x = np.arange(len(V))
for i, r in V.iterrows():
    col = UP if r.c >= r.o else DN
    ax.plot([i, i], [r.l, r.h], color=col, lw=0.8, zorder=3)
    lo, hi = min(r.o, r.c), max(r.o, r.c)
    ax.add_patch(Rectangle((i - 0.33, lo), 0.66, max(hi - lo, 1e-9 + (V.h.max() - V.l.min()) * 0.0015), color=col, zorder=4, lw=0))
ax.plot(x, V.sma20, color='#a45bb0', lw=0.9, zorder=2)
ax.plot(x, V.sma50, color='#e8912d', lw=0.9, zorder=2)
ax.plot(x, V.sma200, color='#8f8758', lw=0.9, zorder=2)
ymin, ymax = V.l.min(), V.h.max(); span = ymax - ymin
ax.set_ylim(ymin - span * 0.25, ymax + span * 0.14); ax.set_xlim(-1, len(V) + 7)
vx = ax.twinx(); vx.set_ylim(0, V.v.max() * 4.8); vx.axis('off')
vx.bar(x, V.v, color=[(UP if c >= o else DN) for o, c in zip(V.o, V.c)], alpha=0.3, width=0.7)

tags = []
# trendlines
for kind, col in (('support', C_SUP), ('resistance', C_RES)):
    L = tl[kind]
    if not L:
        continue
    xs = np.arange(max(L['i0'] - off, 0), len(V))
    ys = L['p0'] + L['slope'] * (xs + off - L['i0'])
    ax.plot(xs, ys, color=col, lw=2.2, zorder=6)
    tags.append((ys[-1], col, f"{ys[-1]:.2f}"))
# horizontal levels (nearest 2 above and below)
for L in above + below:
    f = X(L['first']); f = 0 if f is None else f
    ax.hlines(L['price'], f, len(V) - 1, color='#9aa4ff', lw=1.0, ls=(0, (1, 2)), zorder=5)
    ax.text(f, L['price'], f" {L['price']:.2f} ({L['touches']} touches)", color='#b9c0ff', fontsize=7, va='bottom', zorder=9)
# open gaps (nearest 3) and fair value gaps (nearest 2): shaded bands from the gap to the right edge
for g in R['gaps']['open_gaps'][:3]:
    i0 = X(g['date'])
    if i0 is not None:
        ax.fill_between([i0, len(V) - 1], g['low'], g['high'], color='#ffd166', alpha=0.10, lw=0, zorder=1)
for g in R['fair_value_gaps'][:2]:
    i0 = X(g['date'])
    if i0 is not None:
        ax.fill_between([i0, len(V) - 1], g['low'], g['high'], color=PAT_COL[g['direction']], alpha=0.08, lw=0, zorder=1)
# trendline breaks
for b in R['trendline_breaks'][:3]:
    i0 = X(b['date'])
    if i0 is not None:
        ax.scatter([i0], [b['line_value']], marker='x', s=60, color='white', lw=1.6, zorder=9)
# next session's pivots at the right edge
for nm_ in ('S1', 'P', 'R1'):
    v_ = R['pivots_next_session'][nm_]
    if ax.get_ylim()[0] < v_ < ax.get_ylim()[1]:
        ax.hlines(v_, len(V) - 0.5, len(V) + 2.2, color='#c9ced8', lw=1.0, zorder=8)
        ax.text(len(V) + 2.3, v_, nm_, color='#c9ced8', fontsize=6.5, va='center', zorder=8)
# chart patterns
for k, p in enumerate(R['patterns']):
    col = PAT_COL[p['direction']] if p['direction'] in PAT_COL else '#ffd166'
    pts = [(X(q['date']), q['price'], q['label']) for q in p['points'] if X(q['date']) is not None]
    main = [q for q in pts if q[2] not in ('neck',)]
    if len(main) >= 2:
        ax.plot([q[0] for q in main], [q[1] for q in main], color=col, lw=1.3, ls='-', alpha=0.9, zorder=7, marker='o', ms=3.5)
    for q in pts:
        ax.text(q[0], q[1], q[2], color=col, fontsize=7, ha='center', va='bottom' if p['direction'] == 'bearish' else 'top', zorder=9,
                weight='bold')
    if p.get('level') is not None:
        s0 = min(q[0] for q in pts) if pts else 0
        if p['family'] == 'head & shoulders':
            n1 = [q for q in p['points'] if q['label'] == 'N1'][0]; i1 = X(n1['date'])
            xs = np.arange(i1 if i1 is not None else 0, len(V))
            ys = n1['price'] + p['neck_slope'] * (xs - (i1 if i1 is not None else 0))
            ax.plot(xs, ys, color=col, lw=1.0, ls='--', zorder=6)
        elif p['family'] == 'flags':
            fi = p['lines']['from_i'] - off
            xs = np.arange(max(fi, 0), len(V)); xa = xs + off
            for key in ('upper', 'lower'):
                s_, i_ = p['lines'][key]; ax.plot(xs, s_ * xa + i_, color=col, lw=1.0, ls='--', zorder=6)
        else:
            ax.hlines(p['level'], s0, len(V) - 1, color=col, lw=1.0, ls='--', zorder=6)
    if p.get('target') is not None and ax.get_ylim()[0] < p['target'] < ax.get_ylim()[1]:
        ax.scatter([len(V) + 1.5], [p['target']], marker='<', color=col, s=30, zorder=9, clip_on=False)
    ax.text(0.01, 0.97 - 0.055 * k, f"{p['name']} ({p['status']})", transform=ax.transAxes, color=col, fontsize=8.5,
            ha='left', va='top', weight='bold', zorder=10, bbox=dict(boxstyle='round,pad=0.2', fc=BG, ec=col, lw=0.6, alpha=0.9))
# candlestick patterns (setups only, not one-candle shapes) on the last bars
by_bar = {}
for q in cs:
    if q['kind'] == 'pattern' and q['in_context'] is not False:        # setups that fit the prior trend
        by_bar.setdefault(q['date'], []).append(q)
for d, qs in sorted(by_bar.items())[-3:]:                     # the last 3 bars with a setup, 2 names each
    i = X(d)
    if i is None:
        continue
    for k, q in enumerate(qs[:2]):
        bull = q['direction'] == 'bullish'
        y = V.l[i] - span * (0.03 + 0.045 * k) if bull else V.h[i] + span * (0.03 + 0.045 * k)
        ax.text(i, y, q['code'][3:].title()[:10], color=PAT_COL.get(q['direction'], '#ffd166'), fontsize=6.3, ha='center',
                va='top' if bull else 'bottom', rotation=0, zorder=9)
# right-edge tags
ax.yaxis.tick_right(); ax.tick_params(colors=TXT, length=0)
for s_ in ax.spines.values(): s_.set_visible(False)
ax.grid(color=GRID, lw=0.6, ls=(0, (3, 3))); ax.set_axisbelow(True)
last = V.iloc[-1]
tags.append((last.c, '#f2c94c', f"{last.c:.2f}"))
tags.sort(key=lambda q: q[0]); yl = ax.get_ylim(); sep = (yl[1] - yl[0]) * 0.035; placed = []
for y, col, txt in tags:
    yy = max(y, placed[-1] + sep) if placed else y
    placed.append(yy)
    ax.text(len(V) + 3, yy, txt, color='black' if col == '#f2c94c' else 'white', fontsize=8, va='center',
            bbox=dict(boxstyle='square,pad=0.2', fc=col, ec='none'), zorder=10, clip_on=False)
if PSX.active():                                     # AQA (v795): real bar times from stand-in dates (tools/_ps_axis.py)
    mt, _ml = PSX.ticks(V.date); ax.set_xticks(mt); ax.set_xticklabels(_ml, color=TXT)
else:
    dt = pd.to_datetime(V.date)
    mt = [i for i in range(1, len(V)) if dt[i].month != dt[i - 1].month]
    ax.set_xticks(mt); ax.set_xticklabels([dt[i].strftime('%b') for i in mt], color=TXT)
ax.yaxis.set_major_formatter(matplotlib.ticker.FuncFormatter(                 # a price tag hides the tick label under it (D-336)
    lambda v, _: '' if any(abs(v - yy) < sep * 0.8 for yy in placed) else f'{v:.2f}'))

fig.text(0.04, 1 - 0.38 / FH, (f"{SYM} {PSX.label()}: patterns as of {PSX.real(last.date)}" if PSX.active() else f"{SYM} {A.tf}: patterns as of {last.date}"), color='white', fontsize=13, weight='bold')
fig.text(0.04, 1 - 0.62 / FH, f"O {last.o:.2f}  H {last.h:.2f}  L {last.l:.2f}  C {last.c:.2f}   SMA20 {last.sma20:.2f}  SMA50 {last.sma50:.2f}  "
         f"SMA200 {last.sma200:.2f}   ATR(14) {R['atr14']:.2f}   trendlines: {tl['pattern']}", color=TXT, fontsize=8.5)
leg = [Line2D([], [], color=C_RES, lw=2.2, label='resistance line'), Line2D([], [], color=C_SUP, lw=2.2, label='support line'),
       Line2D([], [], color='#9aa4ff', lw=1, ls=(0, (1, 2)), label='horizontal level'),
       Line2D([], [], color=PAT_COL['bullish'], lw=1.3, marker='o', ms=3, label='bullish pattern'),
       Line2D([], [], color=PAT_COL['bearish'], lw=1.3, marker='o', ms=3, label='bearish pattern'),
       Line2D([], [], marker='<', ls='', color='#c9ced8', label='target'),
       Line2D([], [], marker='x', ls='', color='white', label='line broken')]
fig.legend(handles=leg, loc='upper left', bbox_to_anchor=(0.035, 1 - 0.72 / FH), ncol=7, fontsize=7.2, frameon=False, labelcolor=TXT)

txt = '\n'.join(WRAP)
fig.text(0.04, (TXT_H + 0.1) / FH, txt, color=TXT, fontsize=7.8, va='top', family='DejaVu Sans Mono')
fig.text(0.04, 0.12 / FH, "engine/patterns.py (D-261). Only bars up to the last one shown are read. Patterns also appear in random "
         "price series (docs/PATTERNS.md); description only, not a tested signal.", color='#8b919c', fontsize=7.2)
os.makedirs(A.out, exist_ok=True)
stem = os.path.join(A.out, f"{SYM}_patterns{'_weekly' if A.tf == 'weekly' else ''}_{last.date}")
fig.savefig(stem + '.png', dpi=250, facecolor=BG); fig.savefig(stem + '.pdf', facecolor=BG)
json.dump(R, open(stem + '.json', 'w'), indent=1, default=str)
print(stem + '.png')

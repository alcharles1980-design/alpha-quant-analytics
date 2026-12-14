"""Finviz-style daily chart with the lab's automatic trendlines (engine/trendlines.py, D-260).

    python tools/trendline_chart.py SYM N OUTDIR [--csv BARS.csv] [--finviz LINES.json] [--basis body|wick|close]

N = bars shown (and the window the lines are chosen in; Finviz's phone chart shows 160). Bars come from --csv (columns
date,o,h,l,c,v) or, without it, from Alpaca daily bars with AQA's key (APCA_DATA_KEY_ID / APCA_DATA_SECRET_KEY).
--finviz overlays lines measured by tools/finviz_lines.py as dashed white lines for comparison.
Writes SYM_trendlines_<last date>.png (250 dpi), .pdf and .json. Description only.
"""
import os, sys, json, argparse
import numpy as np, pandas as pd, matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.patches import Rectangle
from matplotlib.lines import Line2D

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from engine import trendlines as T  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument('sym'); ap.add_argument('n', type=int); ap.add_argument('out')
ap.add_argument('--csv'); ap.add_argument('--finviz'); ap.add_argument('--basis', default='body')
A = ap.parse_args()
SYM = A.sym.upper()


def alpaca_daily(sym, days=600):
    import requests
    H = {'APCA-API-KEY-ID': os.environ['APCA_DATA_KEY_ID'], 'APCA-API-SECRET-KEY': os.environ['APCA_DATA_SECRET_KEY']}
    start = (pd.Timestamp.now(tz='America/New_York') - pd.Timedelta(days=days)).strftime('%Y-%m-%d')
    rows, tok = [], None
    while True:
        p = dict(timeframe='1Day', start=start, adjustment='all', feed='sip', limit=10000)
        if tok: p['page_token'] = tok
        r = requests.get(f'https://data.alpaca.markets/v2/stocks/{sym}/bars', headers=H, params=p, timeout=60)
        r.raise_for_status(); j = r.json(); rows += j.get('bars') or []; tok = j.get('next_page_token')
        if not tok: break
    b = pd.DataFrame(rows)
    b['date'] = pd.to_datetime(b.t).dt.tz_convert('America/New_York').dt.date.astype(str)
    return b[['date', 'o', 'h', 'l', 'c', 'v']]


D = pd.read_csv(A.csv) if A.csv else alpaca_daily(SYM)
D = D.reset_index(drop=True)
t = len(D) - 1
res = T.lines_asof(D, t, basis=A.basis, window=A.n)
for n_ in (20, 50, 200):
    D[f'sma{n_}'] = D.c.rolling(n_).mean()
V = D.tail(A.n).reset_index(drop=True)
off = len(D) - len(V)                                  # frame row = chart bar + off (fewer bars than asked: all of them)
FV = json.load(open(A.finviz)) if A.finviz else None

BG, GRID, TXT = '#22262f', '#343a46', '#c9ced8'
UP, DN = '#2fbf71', '#f0525a'
C_SUP, C_RES = '#3aa0ff', '#e64ce8'
plt.rcParams.update({'font.family': 'DejaVu Sans', 'font.size': 9})
fig = plt.figure(figsize=(11, 7.0), facecolor=BG)
ax = fig.add_axes([0.04, 0.29, 0.86, 0.61], facecolor=BG)
x = np.arange(len(V))

# candles
for i, r in V.iterrows():
    col = UP if r.c >= r.o else DN
    ax.plot([i, i], [r.l, r.h], color=col, lw=0.8, zorder=3)
    lo, hi = min(r.o, r.c), max(r.o, r.c)
    ax.add_patch(Rectangle((i - 0.33, lo), 0.66, max(hi - lo, 0.05), color=col, zorder=4, lw=0))
ax.plot(x, V.sma20, color='#a45bb0', lw=1.0, zorder=2)
ax.plot(x, V.sma50, color='#e8912d', lw=1.0, zorder=2)
ax.plot(x, V.sma200, color='#8f8758', lw=1.0, zorder=2)

ymin, ymax = V.l.min(), V.h.max(); pad = (ymax - ymin) * 0.06
lo_y = ymin - pad - (ymax - ymin) * 0.22               # room for volume
ax.set_ylim(lo_y, ymax + pad); ax.set_xlim(-1, len(V) + 6)
vx = ax.twinx(); vx.set_ylim(0, V.v.max() * 4.8); vx.axis('off')
vx.bar(x, V.v, color=[('#2fbf71' if c >= o else '#f0525a') for o, c in zip(V.o, V.c)], alpha=0.35, width=0.7)

# our lines
labels = []
for kind, col in (('support', C_SUP), ('resistance', C_RES)):
    L = res[kind]
    if not L:
        continue
    b0 = L['i0'] - off
    xs = np.arange(max(b0, 0), len(V))
    ys = L['p0'] + L['slope'] * (xs + off - L['i0'])
    ax.plot(xs, ys, color=col, lw=2.4, zorder=6, solid_capstyle='round')
    top, bot = T.basis_series(D, A.basis)
    tb = [j - off for j in L['touch_bars']]
    ty = [(top if kind == 'resistance' else bot)[j] for j in L['touch_bars']]
    ax.scatter(tb, ty, s=46, facecolors='none', edgecolors=col, lw=1.4, zorder=7)
    labels.append((ys[-1], col, f"{ys[-1]:.2f}"))

# Finviz's measured lines
if FV:
    for kind, col in (('support', C_SUP), ('resistance', C_RES)):
        z = FV.get(kind)
        if not z:
            continue
        sh = int(np.flatnonzero(V.date.astype(str).to_numpy() == FV['first_date'])[0])   # screenshot bar 0 on this chart
        xs = np.arange(max(int(np.ceil(z['start_bar'] + sh)), 0), len(V))
        ys = z['start_value'] + z['slope_per_bar'] * (xs - sh - z['start_bar'])
        ax.plot(xs, ys, color='white', lw=1.1, ls=(0, (4, 3)), zorder=8, alpha=0.9)
        labels.append((ys[-1], '#6b7180', f"{ys[-1]:.2f}"))

    zf = FV.get('flat')
    if zf:
        ax.hlines(zf['value_on_last_bar'], 0, len(V) - 1, color='#4b5bd6', lw=1.0, ls=':', zorder=5)
        ax.text(14, zf['value_on_last_bar'] - 0.6, f"Finviz's flat dark-blue line {zf['value_on_last_bar']:.2f} (not a trendline)",
                color='#8f9bff', fontsize=7.5, va='top')

# right-edge tags
ax.yaxis.tick_right(); ax.tick_params(colors=TXT, length=0)
for s in ax.spines.values(): s.set_visible(False)
ax.grid(color=GRID, lw=0.6, ls=(0, (3, 3))); ax.set_axisbelow(True)
last = V.iloc[-1]
labels.append((last.c, '#f2c94c', f"{last.c:.2f}"))
labels.sort(key=lambda q: q[0])
yl = ax.get_ylim(); minsep = (yl[1] - yl[0]) * 0.035; placed = []
for y, col, txt in labels:
    yy = max([y] + [p + minsep for p in placed[-1:]]) if placed else y
    placed.append(yy)
    ax.text(len(V) + 0.5, yy, txt, color='black' if col == '#f2c94c' else 'white', fontsize=8, va='center',
            bbox=dict(boxstyle='square,pad=0.2', fc=col, ec='none'), zorder=10, clip_on=False)

# month ticks
dt = pd.to_datetime(V.date)
mt = [i for i in range(1, len(V)) if dt[i].month != dt[i - 1].month]
ax.set_xticks(mt); ax.set_xticklabels([dt[i].strftime('%b') for i in mt], color=TXT)
ax.yaxis.set_major_formatter(matplotlib.ticker.FuncFormatter(                 # a price tag hides the tick label under it (D-336)
    lambda v, _: '' if any(abs(v - yy) < minsep * 0.8 for yy in placed) else f'{v:.2f}'))
ax.set_yticks([v for v in ax.get_yticks() if v >= ymin - pad])

hdr = (f"{SYM}  {last.date}   O {last.o:.2f}  H {last.h:.2f}  L {last.l:.2f}  C {last.c:.2f}   "
       f"SMA20 {last.sma20:.2f}  SMA50 {last.sma50:.2f}  SMA200 {last.sma200:.2f}   ATR(14) {res['atr14']:.2f}")
fig.text(0.04, 0.955, f"{SYM} daily: the lab's automatic trendlines" + (" (solid) vs Finviz's (dashed white)" if FV else ''),
         color='white', fontsize=13, weight='bold')
fig.text(0.04, 0.925, hdr, color=TXT, fontsize=8.5)
leg = [Line2D([], [], color=C_RES, lw=2.4, label='resistance (ours)'), Line2D([], [], color=C_SUP, lw=2.4, label='support (ours)'),
       Line2D([], [], color='white', lw=1.1, ls=(0, (4, 3)), label="Finviz's line (measured)"),
       Line2D([], [], marker='o', ls='', mfc='none', mec='#9aa0ad', label='touch'),
       Line2D([], [], color='#a45bb0', label='SMA 20'), Line2D([], [], color='#e8912d', label='SMA 50'),
       Line2D([], [], color='#8f8758', label='SMA 200')]
if not FV: leg.pop(2)
lg = ax.legend(handles=leg, loc='upper left', ncol=4, fontsize=7.5, frameon=False, labelcolor=TXT)

# comparison table
rows = []
for kind in ('resistance', 'support'):
    L = res[kind]; z = FV.get(kind) if FV else None
    if not L:
        rows.append([kind.capitalize(), '-', '-', '-', '-']); continue
    ours = L['value_at_end']
    fz = z['value_on_last_bar'] if z else None
    rows.append([kind.capitalize(), f"{ours:.2f}", '-' if fz is None else f"{fz:.2f}",
                 '-' if fz is None else f"{ours - fz:+.2f}",
                 ', '.join(pd.to_datetime(L['touch_dates']).strftime('%-d %b')) + f"  ({L['slope']:+.3f} $/day)"])
tab = fig.add_axes([0.04, 0.07, 0.86, 0.14]); tab.axis('off')
tb = tab.table(cellText=rows, colLabels=['Line', 'Ours today', 'Finviz today', 'Gap', 'Touches on candle bodies'],
               cellLoc='left', colLoc='left', colWidths=[0.12, 0.12, 0.12, 0.08, 0.56], loc='upper left')
tb.auto_set_font_size(False); tb.set_fontsize(9); tb.scale(1, 1.6)
for (r_, c_), cell in tb.get_celld().items():
    cell.set_edgecolor(GRID); cell.set_facecolor('#2a2f3a' if r_ == 0 else BG)
    cell.get_text().set_color('white' if r_ == 0 else TXT)
WHY = {'Wedge': 'support rising, resistance falling, converging', 'Wedge Up': 'both lines rising, converging',
       'Wedge Down': 'both lines falling, converging', 'Triangle Ascending': 'flat resistance, rising support',
       'Triangle Descending': 'flat support, falling resistance', 'Channel Up': 'parallel lines rising',
       'Channel Down': 'parallel lines falling', 'Channel': 'parallel flat lines', 'Broadening': 'lines widening',
       'none': 'fewer than two lines'}
fig.text(0.04, 0.245, f"Pattern: {res['pattern']} ({WHY.get(res['pattern'], '')}; Finviz's definitions)   "
         f"lines on candle {dict(body='bodies', wick='wicks', close='closes')[A.basis]}, tolerance {res['params'].get('tol_atr', 0.2)} ATR", color='white', fontsize=9)
fig.text(0.04, 0.025, "engine/trendlines.py (D-260). Lines use only bars up to the last one shown. "
         "Description only - a drawn line is not a tested signal.", color='#8b919c', fontsize=7.5)

os.makedirs(A.out, exist_ok=True)
stem = os.path.join(A.out, f"{SYM}_trendlines_{last.date}")
fig.savefig(stem + '.png', dpi=250, facecolor=BG); fig.savefig(stem + '.pdf', facecolor=BG)
json.dump(res, open(stem + '.json', 'w'), indent=1, default=str)
print(stem + '.png')

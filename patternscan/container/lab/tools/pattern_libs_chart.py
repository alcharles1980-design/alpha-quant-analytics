"""Chart of the outside pattern libraries (engine/pattern_libs.py, D-328) on one stock: candles with 20 / 50 / 200-day averages,
the lab's own trendlines (engine/patterns.py) and, in one colour per library, what each library sees now: order blocks, liquidity
and fair value gaps (smc), harmonic and chart-pattern points with projected D zones (harmonic_dj, stock_pattern, neurotrader),
Elliott wave counts (taew), trend lines (trendln, pytrendline), market-profile levels (neurotrader) and candlestick names
(candlekit); then the findings and which libraries agree.

    python tools/pattern_libs_chart.py SYM [N] OUTDIR [--asof YYYY-MM-DD] [--tf weekly] [--csv BARS] [--libs smc,taew]
N = bars shown (default 160). Writes OUTDIR/SYM_libs[_weekly]_<date>.png (250 dpi), .pdf and .json. Description only."""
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
from engine import patterns as P, pattern_libs as PL  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument('sym'); ap.add_argument('rest', nargs='+'); ap.add_argument('--asof'); ap.add_argument('--tf', default='daily', choices=['daily', 'weekly'])
ap.add_argument('--csv'); ap.add_argument('--libs'); ap.add_argument('--recent', type=int, default=PL.RECENT)
A = ap.parse_args()
N, OUT = (int(A.rest[0]), A.rest[1]) if len(A.rest) > 1 else (160, A.rest[0])
SYM = A.sym.upper()
D = P._load(SYM, A.csv).reset_index(drop=True); D['date'] = D['date'].astype(str)
if A.asof:
    D = D[D.date <= A.asof].reset_index(drop=True)
if A.tf == 'weekly':
    D = P.to_weekly(D)
RES = PL.scan(D, None, tuple(A.libs.split(',')) if A.libs else PL.LIBS, A.recent)
LAB = P.scan(D, window=N)
for n_ in (20, 50, 200):
    D[f'sma{n_}'] = D.c.rolling(n_).mean()
V = D.tail(N).reset_index(drop=True)
off = len(D) - len(V)
idx = {d: i for i, d in enumerate(V.date)}
X = lambda date: idx.get(str(date)) if date is not None else None

BG, GRID, TXT = '#22262f', '#343a46', '#c9ced8'
UP, DN = '#2fbf71', '#f0525a'
C_SUP, C_RES = '#3aa0ff', '#e64ce8'
LIBC = {'smc': '#00c2a8', 'harmonic_dj': '#ffb000', 'taew': '#c77dff', 'stock_pattern': '#ff7f50', 'neurotrader': '#7fd1ff',
        'trendln': '#9ccc65', 'pytrendline': '#f48fb1', 'candlekit': '#ffd166', 'wave_alpha': '#bcaaa4', 'stumpy': '#e0e0e0',
        'trendlib': '#4dd0e1'}
ZONE = {'bullish': '#2fbf71', 'bearish': '#f0525a', 'neutral': '#c9ced8'}
plt.rcParams.update({'font.family': 'DejaVu Sans', 'font.size': 9})

# findings text (built first: the page height fits it)
lines = []
for k, v in RES['libs'].items():
    if v['error']:
        lines.append(f"{k}: error {v['error']}"); continue
    if k == 'stumpy':                                    # analogs are past windows, never 'recent': show what they were (D-339)
        summ = [it for it in v['items'] if it['name'].startswith('What followed')]
        lines.append(f"stumpy (past 20-bar shapes like now): {summ[0]['detail']}" if summ else 'stumpy: no past shape found')
        continue
    cur = [it for it in v['items'] if it.get('recent') or it.get('status') in ('level', 'zone')]
    if not cur:
        lines.append(f"{k}: nothing recent"); continue
    parts = []
    for it in cur[:6]:
        s = it['name']
        if it.get('level') is not None:
            s += f" {it['level']:.2f}"
        elif it.get('low') is not None and it.get('high') is not None:
            s += f" {it['low']:.2f}-{it['high']:.2f}"
        if it.get('status') in ('formed', 'forming', 'setup', 'event'):
            s += f" ({it['status']}" + (f", {it['end']}" if it.get('end') and it['status'] != 'forming' else '') + ')'
        parts.append(s)
    lines.append(f"{k}: " + ';  '.join(parts))
ag = '; '.join(f"{fam} {d}: {', '.join(s)}" for fam, dd in RES['agreement'].items() for d, s in dd.items() if len(s) >= 2)
lines.append('Two or more sources agree (lab = engine/patterns.py): ' + (ag or 'none'))
WRAP = [textwrap.fill(s_, 150, subsequent_indent='    ') for s_ in lines]
NL = sum(w.count('\n') + 1 for w in WRAP)
CH, TXT_H = 5.8, 0.62 + 0.16 * NL
FH = 1.15 + CH + 0.55 + TXT_H                     # top 1.15 in: title, subtitle, a two-row legend (D-339: 13 entries)
fig = plt.figure(figsize=(11, FH), facecolor=BG)
ax = fig.add_axes([0.04, (TXT_H + 0.55) / FH, 0.86, CH / FH], facecolor=BG)
x = np.arange(len(V))
span0 = V.h.max() - V.l.min()
for i, r in V.iterrows():
    col = UP if r.c >= r.o else DN
    ax.plot([i, i], [r.l, r.h], color=col, lw=0.8, zorder=3)
    lo, hi = min(r.o, r.c), max(r.o, r.c)
    ax.add_patch(Rectangle((i - 0.33, lo), 0.66, max(hi - lo, span0 * 0.0015), color=col, zorder=4, lw=0))
MAS = ((20, '#b9bec8', (0, (4, 2))), (50, '#8a909b', (0, (6, 2, 1, 2))), (200, '#626875', '-'))   # greys: library colours stay unique (D-336)
for n_, c_, ls_ in MAS:
    ax.plot(x, V[f'sma{n_}'], color=c_, lw=0.9, ls=ls_, zorder=2)
ymin, ymax = V.l.min(), V.h.max(); span = ymax - ymin
ax.set_ylim(ymin - span * 0.22, ymax + span * 0.14); ax.set_xlim(-1, len(V) + 9)
ax.set_yticks([t for t in ax.get_yticks() if ymin - span * 0.02 <= t <= ymax + span * 0.14])   # no price ticks over the volume strip
vx = ax.twinx(); vx.set_ylim(0, V.v.max() * 4.8); vx.axis('off')
vx.bar(x, V.v, color=[(UP if c >= o else DN) for o, c in zip(V.o, V.c)], alpha=0.25, width=0.7)
YL = ax.get_ylim()
inside = lambda y: y is not None and YL[0] < y < YL[1]

tags = []
ctag = {}                                                                   # candlestick labels already on a bar
# the lab's trendlines (base layer)
tl = LAB['trendlines']
for kind, col in (('support', C_SUP), ('resistance', C_RES)):
    L = tl[kind]
    if not L:
        continue
    xs = np.arange(max(L['i0'] - off, 0), len(V)); ys = L['p0'] + L['slope'] * (xs + off - L['i0'])
    ax.plot(xs, ys, color=col, lw=2.0, zorder=6, alpha=0.85)
    tags.append((ys[-1], col, f"lab {ys[-1]:.2f}"))

right = len(V) - 1
_wa = [it for it in RES['libs'].get('wave_alpha', {}).get('items', []) if it.get('recent')]
WA_BEST = id(max(_wa, key=lambda it: it.get('score') or 0)) if _wa else None      # one Elliott count drawn, the best recent one (D-339)
for k, v in RES['libs'].items():
    col = LIBC.get(k, '#ffffff')
    for it in v['items']:
        if not (it.get('recent') or it.get('status') in ('level', 'zone')):
            continue
        if k == 'wave_alpha' and id(it) != WA_BEST:
            continue
        fam = it['family']
        if it.get('status') == 'zone' and it.get('low') is not None:                 # order blocks, fair value gaps
            i0 = X(it.get('start')); i0 = 0 if i0 is None else i0
            if inside(it['low']) or inside(it['high']):
                ax.fill_between([i0, right], max(it['low'], YL[0]), min(it['high'], YL[1]), color=ZONE[it['direction']],
                                alpha=0.13 if fam == 'order block' else 0.07, lw=0, zorder=1)
                ax.hlines([it['low'], it['high']], i0, right, color=col, lw=0.6, ls=(0, (2, 2)), zorder=5)
                if fam == 'order block':
                    ax.text(i0, it['high'], ' OB', color=col, fontsize=6.5, va='bottom', zorder=9)
            continue
        if fam == 'trendline' and it.get('points'):
            pts = [(X(d), p) for _, d, p in it['points']]
            pts = [q for q in pts if q[0] is not None]
            i_a, p_a = (X(it['points'][0][1]), it['points'][0][2]); i_b, p_b = (X(it['points'][-1][1]), it['points'][-1][2])
            if i_a is not None and i_b is not None and i_b > i_a:
                m = (p_b - p_a) / (i_b - i_a); xs = np.arange(i_a, len(V)); ax.plot(xs, p_a + m * (xs - i_a), color=col, lw=1.1, ls='--', zorder=6)
            elif it.get('level') is not None:
                ax.scatter([right], [it['level']], color=col, s=12, zorder=7)
            if inside(it.get('level')):
                tags.append((it['level'], col, f"{k[:6]} {it['level']:.2f}"))
            continue
        if it.get('status') == 'level' and it.get('level') is not None:            # liquidity, market-profile levels
            if inside(it['level']):
                ax.hlines(it['level'], max(0, len(V) - 40), right, color=col, lw=0.9, ls=(0, (1, 2)), zorder=5)
                short = it['name'].replace('Liquidity above (equal highs)', 'liquidity (equal highs)').replace('Liquidity below (equal lows)', 'liquidity (equal lows)') \
                    .replace('Market-profile level above', 'market-profile level').replace('Market-profile level below', 'market-profile level')
                ax.text(max(0, len(V) - 40), it['level'], f" {short} {it['level']:.2f}", color=col, fontsize=6.3, va='bottom', zorder=9)
            continue
        if fam == 'candlestick':
            i = X(it.get('end'))
            if i is not None:
                bull = it['direction'] == 'bullish'
                y = V.l[i] - span * 0.04 if bull else V.h[i] + span * 0.04
                k_i = ctag.get(i, 0); ctag[i] = k_i + 1                                   # several candlesticks on one bar: stack them
                y = y - span * 0.075 * k_i if bull else y + span * 0.075 * k_i
                ax.text(i, y, it['name'][:20], color=col, fontsize=6, ha='center', va='top' if bull else 'bottom', rotation=90, zorder=9)
            continue
        pts = [(X(d), p, lab) for lab, d, p in (it.get('points') or [])]
        pts = [q for q in pts if q[0] is not None]
        if len(pts) >= 2:
            ax.plot([q[0] for q in pts], [q[1] for q in pts], color=col, lw=1.2, marker='o', ms=3, zorder=7, alpha=0.95)
            for q in pts:
                ax.text(q[0], q[1], str(q[2])[:6], color=col, fontsize=6.5, ha='center', va='bottom', zorder=9, weight='bold')
        if it.get('low') is not None and it.get('high') is not None:              # projected D zone (forming harmonics)
            if inside(it['low']) or inside(it['high']):
                ax.fill_between([right - 6, right + 1], max(it['low'], YL[0]), min(it['high'], YL[1]), color=col, alpha=0.25, lw=0, zorder=2)
                ax.text(right - 6, min(it['high'], YL[1]), ' D zone', color=col, fontsize=6.5, va='bottom', zorder=9)
        if it.get('level_label') and inside(it.get('level')):                    # a pattern's own line (neurotrader's neckline today)
            i0 = pts[-1][0] if pts else max(0, right - 30)
            ax.hlines(it['level'], i0, right, color=col, lw=1.0, ls=(0, (5, 3)), zorder=6)
            tags.append((it['level'], col, f"{k[:6]} {it['level']:.2f}"))
        if it.get('target') is not None and inside(it['target']):
            ax.scatter([right + 1.5], [it['target']], marker='<', color=col, s=26, zorder=9, clip_on=False)

ax.yaxis.tick_right(); ax.tick_params(colors=TXT, length=0)
for s_ in ax.spines.values():
    s_.set_visible(False)
ax.grid(color=GRID, lw=0.6, ls=(0, (3, 3))); ax.set_axisbelow(True)
last = V.iloc[-1]
tags.append((last.c, '#f2c94c', f"{last.c:.2f}"))
tags = [q for q in tags if inside(q[0])]
tags.sort(key=lambda q: q[0]); sep = (YL[1] - YL[0]) * 0.035; placed = []
for y, col, txt in tags:
    yy = max(y, placed[-1] + sep) if placed else y
    placed.append(yy)
    ax.text(len(V) + 3, yy, txt, color='black', fontsize=7, va='center', bbox=dict(boxstyle='square,pad=0.2', fc=col, ec='none'), zorder=10, clip_on=False)
if PSX.active():                                     # AQA (v795): real bar times from stand-in dates (tools/_ps_axis.py)
    mt, _ml = PSX.ticks(V.date); ax.set_xticks(mt); ax.set_xticklabels(_ml, color=TXT)
else:
    dt = pd.to_datetime(V.date)
    mt = [i for i in range(1, len(V)) if (dt[i].month != dt[i - 1].month if A.tf == 'daily' else dt[i].year != dt[i - 1].year or dt[i].month in (1, 4, 7, 10) and dt[i].month != dt[i - 1].month)]
    ax.set_xticks(mt); ax.set_xticklabels([dt[i].strftime('%b' if A.tf == 'daily' else '%b %y') for i in mt], color=TXT)
ax.yaxis.set_major_formatter(matplotlib.ticker.FuncFormatter(                 # a price tag hides the tick label under it (D-336)
    lambda v, _: '' if any(abs(v - yy) < sep * 0.8 for yy in placed) else f'{v:.2f}'))

fig.text(0.04, 1 - 0.38 / FH, (f"{SYM} {PSX.label()}: outside pattern libraries as of {PSX.real(last.date)}" if PSX.active() else f"{SYM} {A.tf}: outside pattern libraries as of {last.date}"), color='white', fontsize=13, weight='bold')
fig.text(0.04, 1 - 0.62 / FH, f"C {last.c:.2f}   SMA20 (grey dashes) {last.sma20:.2f}  SMA50 (dash-dot) {last.sma50:.2f}  SMA200 (solid) {last.sma200:.2f}   ATR(14) {RES['atr']:.2f}   "
         f"lab trendlines: {tl['pattern']}   recent = last {A.recent} bars", color=TXT, fontsize=8.5)
leg = [Line2D([], [], color=C_RES, lw=2, label='lab resistance'), Line2D([], [], color=C_SUP, lw=2, label='lab support')] + \
      [Line2D([], [], color=c, lw=2, label=k) for k, c in LIBC.items() if k in RES['libs']]
fig.legend(handles=leg, loc='upper left', bbox_to_anchor=(0.035, 1 - 0.72 / FH), ncol=7, fontsize=7, frameon=False, labelcolor=TXT)
fig.text(0.04, (TXT_H + 0.1) / FH, '\n'.join(WRAP), color=TXT, fontsize=7.6, va='top', family='DejaVu Sans Mono')
fig.text(0.04, 0.12 / FH, "engine/pattern_libs.py (D-328, D-331, D-339): eleven open-source libraries pinned in vendor/patterns/. Bars up to the last one "
         "shown only. Description only; none tested as a forecast (docs/PATTERNS.md).", color='#8b919c', fontsize=7.2)
os.makedirs(OUT, exist_ok=True)
stem = os.path.join(OUT, f"{SYM}_libs{'_weekly' if A.tf == 'weekly' else ''}_{last.date}")
fig.savefig(stem + '.png', dpi=250, facecolor=BG); fig.savefig(stem + '.pdf', facecolor=BG)
json.dump(RES, open(stem + '.json', 'w'), indent=1, default=str)
print(stem + '.png')

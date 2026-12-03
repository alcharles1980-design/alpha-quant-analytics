"""v760: every cell of the GEX & gamma and Options implied volatility groups, worked out again from the rpc gamma_read reply the page used
(captured by gxpage.js) and each row's Last, with this script's own formatting (the page's rounding: toFixed on the exact binary value,
toLocaleString on the shortest decimal form; CLAUDE.md 5.5). Checks the text, the raw values in the data attributes, the greying, the
colours of the state, the flip distance and net gamma, the "flip crossed" mark and the expiry date shown in a cell when it is not the
header's.   python3 gxcheck.py [capture.json]   (positive control: CONTROL=1 shifts every Last by 1% before checking)"""
import json, math, os, sys
from datetime import date
from decimal import Decimal, ROUND_HALF_UP

C = json.load(open(sys.argv[1] if len(sys.argv) > 1 else '/tmp/gxpage.json'))
cap, G = C['cap'], C['gam']
BLUE, RED = 'rgb(37, 99, 235)', 'rgb(225, 29, 72)'
WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']; MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']


def day(ds):
    d = date.fromisoformat(ds); return f'{WD[d.weekday()]} {d.day} {MO[d.month - 1]}'


def fixed(x, dp):          # JS toFixed: the exact binary value, ties up
    return str(Decimal(x).quantize(Decimal(1).scaleb(-dp), rounding=ROUND_HALF_UP))


def loc(x, dp):            # JS toLocaleString('en-US', {min = max = dp}): the shortest decimal form, half away from zero
    q = Decimal(repr(float(x))).quantize(Decimal(1).scaleb(-dp), rounding=ROUND_HALF_UP)
    i, _, f = f'{abs(q):.{dp}f}'.partition('.')
    return ('-' if q < 0 else '') + f'{int(i):,}' + ('.' + f if dp else '')


def px(v):
    if v is None: return '–'
    a = abs(v); dp = 4 if a < 1 else 2
    return ('-' if v < 0 else '') + '$' + loc(a, dp)


def strike(v):
    if v is None: return '–'
    a = abs(v); t = fixed(a, 4 if a < 1 else 2).rstrip('0').rstrip('.')
    i, _, f = t.partition('.')
    return ('-' if v < 0 else '') + '$' + f'{int(i):,}' + ('.' + f if f else '')


def sp1(v):
    if v is None or not math.isfinite(v): return '–'
    t = fixed(abs(v), 1)
    return '0.0%' if float(t) == 0 else ('+' if v > 0 else '−') + t + '%'


def gxm(v):
    if v is None: return '–'
    t = fixed(abs(v), 1)
    return ('' if float(t) == 0 else ('+' if v > 0 else '−')) + '$' + loc(float(t), 1) + 'm'


ctrl = os.environ.get('CONTROL') == '1'
meta = G['meta']; made = meta['made']
from datetime import datetime
madems = datetime.fromisoformat(made.replace('Z', '+00:00')).timestamp()
GR = {a[0]: a for a in G['rows']}
hdr = {k: v[len('exp. '):].split(' · ')[0] for k, v in cap['hd'].items()}
NEAR = {'gxs': 'gxExp', 'gxf': 'gxExp', 'gx1': 'gxExp', 'gx2': 'gxExp', 'gx3': 'gxExp', 'gxp': 'gxExp', 'gxc': 'gxExp', 'gxn': 'gxExp',
        'g2s': 'g2Exp', 'g2f': 'g2Exp', 'g21': 'g2Exp', 'g22': 'g2Exp', 'g23': 'g2Exp', 'g2p': 'g2Exp', 'g2c': 'g2Exp',
        **{f'gx{s}{i}': 'gxExp' for s in 'cp' for i in (1, 2, 3)}, **{f'g2{s}{i}': 'g2Exp' for s in 'cp' for i in (1, 2, 3)},
        'ivn': 'ivExp', 'ivsd': 'ivExp', 'ivst': 'ivExp', 'iv2': 'iv2Exp', 'iv2sd': 'iv2Exp', 'iv2st': 'iv2Exp'}
PX = {'gxf': 'flip', 'gx1': 'G1', 'gx2': 'G2', 'gx3': 'G3', 'gxp': 'put_wall', 'gxc': 'call_wall',
      'g2f': 'second_flip', 'g21': 'second_G1', 'g22': 'second_G2', 'g23': 'second_G3', 'g2p': 'second_put_wall', 'g2c': 'second_call_wall',
      **{f'gx{s}{i}': f'{s.upper()}{i}' for s in 'cp' for i in (1, 2, 3)}, **{f'g2{s}{i}': f'second_{s.upper()}{i}' for s in 'cp' for i in (1, 2, 3)}}   # v761
MV = {'ivsd': ('sd_move_near_pct', 'sd_low_near', 'sd_high_near'), 'ivst': ('straddle_move_near_pct', 'straddle_low_near', 'straddle_high_near'),
      'iv2sd': ('sd_move_second_pct', 'sd_low_second', 'sd_high_second'), 'iv2st': ('straddle_move_second_pct', 'straddle_low_second', 'straddle_high_second')}
bad, n_cells, n_rows, n_cross, n_old, n_own = [], 0, 0, 0, 0, 0
for t, row in cap['rows'].items():
    a = GR.get(t); r = a[5] if a else None
    for k, c in row['cells'].items():
        n_cells += 1
        if r is None:
            if c['text'] != '–': bad.append((t, k, 'no figures but', c['text']))
            continue
        S0 = float(r['price']); L = row['last'] * (1.01 if ctrl else 1) if row['last'] and row['last'] > 0 else S0
        exp = {'gxExp': r.get('nearest_expiry'), 'g2Exp': r.get('second_expiry'), 'ivExp': r.get('aqa_iv_expiry_near') or r.get('nearest_expiry'),
               'iv2Exp': r.get('aqa_iv_expiry_second') or r.get('second_expiry')}[NEAR[k]]
        own = (' ' + day(exp)) if exp and k in cap['hd'] and day(exp) != hdr.get(k) else ''
        old = bool(a[3]) or datetime.fromisoformat(a[1].replace('Z', '+00:00')).timestamp() < madems - 60
        if k in ('gxs', 'g2s'):
            st = r.get('gamma_state' if k == 'gxs' else 'second_state'); F = r.get('flip' if k == 'gxs' else 'second_flip')
            if not st: want = '–'
            else:
                x = F is not None and F > 0 and (S0 - F) * (L - F) < 0; n_cross += x
                want = ('Positive' if st == 'positive' else 'Negative') + own + ('flip crossed' if x else '')
                if c['col'] != (BLUE if st == 'positive' else RED): bad.append((t, k, 'colour', c['col']))
        elif k in PX:
            P = r.get(PX[k])
            if P is None: want = '–'
            else:
                d = (P / L - 1) * 100; want = sp1(d) + own + (px(P) if k in ('gxf', 'g2f') else strike(P))
                if abs(float(c['attrs'].get('data-ss-gd', 'nan')) - d) > 1e-9 * max(1, abs(d)): bad.append((t, k, 'raw distance', c['attrs'].get('data-ss-gd'), d))
                if k in ('gxf', 'g2f') and c['col'] != (BLUE if d < 0 else RED): bad.append((t, k, 'flip colour', c['col']))
        elif k == 'gxn':
            v = r.get('net_gamma_musd'); vv = r.get('net_gamma_pct_adv')
            want = '–' if v is None else gxm(v) + ('' if vv is None else fixed(vv, 2) + '% of ADV')
            if v is not None and c['col'] != (BLUE if v > 0 else RED if v < 0 else c['col']): bad.append((t, k, 'net colour', c['col']))
        elif k in ('ivn', 'iv2'):
            v = r.get('iv_near' if k == 'ivn' else 'iv_second'); want = '–' if v is None else str(math.floor(v + 0.5)) + '%' + own
        elif k in MV:
            m, lo, hi = (r.get(x) for x in MV[k]); want = '–' if m is None else '±' + fixed(m, 1) + '%' + own + px(lo) + '–' + px(hi)
        else:
            continue
        if c['text'] != want: bad.append((t, k, 'text', c['text'], want))
        if want != '–':
            n_own += bool(own)
            if (c['op'] == '0.55') != old: bad.append((t, k, 'greying', c['op'], old))
            if not c['title'] or 'Computed ' not in c['title']: bad.append((t, k, 'hover', c['title'][:80]))
    n_rows += 1; n_old += row['gxOld']
print(f'{n_rows} rows, {n_cells} cells checked; {n_cross} "flip crossed", {n_own} cells with their own expiry, {n_old} rows greyed; '
      f'run {made}, quotes: {meta.get("quotes")}')
print(len(bad), 'mismatches', bad[:12])
sys.exit(1 if bad else 0)

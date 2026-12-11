"""Audit (v754): every rendered cell of the Standard view (All tab) against an independent Python formatter of the page's own row value,
with JS rounding (half-up on the exact binary value, as toFixed / toLocaleString do). Also: colours consistent by sign, greying rules,
the dated cells (own date shown in gold when it differs from the header), the header date lines, the Stock column links.
python3 fmtcheck.py cap.json [--control]"""
import json, sys, re, collections, datetime as dt
from zoneinfo import ZoneInfo
ET = ZoneInfo('America/New_York')
from decimal import Decimal, ROUND_HALF_UP
D = json.load(open(sys.argv[1])); CONTROL = '--control' in sys.argv
P = D['rows']; CELLS = D['cells']; HS = [h['k'] for h in D['hs']]
if CONTROL:
    CELLS = json.loads(json.dumps(CELLS)); CELLS['NVDA']['c']['watr20']['x'] = '9.99%'; CELLS['AAPL']['c']['r20']['x'] = '+1.0%'; CELLS['MSFT']['c']['mcap']['x'] = '$9.9tn'
def fx(v, dp):   # JS toFixed on a finite double
    q = Decimal(abs(v)).quantize(Decimal(1).scaleb(-dp), rounding=ROUND_HALF_UP); s = format(q, 'f')
    return ('-' if v < 0 and float(q) != 0 else ('-' if v < 0 and dp == 0 and False else '')) + s if v < 0 else s
def jsfixed(v, dp):   # (-0.004).toFixed(2) = "-0.00" in JS
    q = Decimal(abs(v)).quantize(Decimal(1).scaleb(-dp), rounding=ROUND_HALF_UP); s = format(q, 'f')
    return ('-' + s) if v < 0 else s
def grp(s):   # thousands separators on the integer part
    a, _, b = s.partition('.'); a = '{:,}'.format(int(a)); return a + ('.' + b if b else '')
def none(v): return v is None or (isinstance(v, float) and v != v)
def locfixed(v, dp):   # toLocaleString / Intl rounds the shortest decimal form of the double (V8 + ICU), half away from zero
    q = Decimal(repr(abs(v))).quantize(Decimal(1).scaleb(-dp), rounding=ROUND_HALF_UP); return format(q, 'f')
def ssPx(v):
    if none(v): return '–'
    a = abs(v); dp = 4 if a < 1 else 2; return ('-' if v < 0 else '') + '$' + grp(locfixed(a, dp))
def ssSp(v, dp=1):
    if none(v): return '–'
    t = jsfixed(abs(v), dp)
    if float(t) == 0: return jsfixed(0, dp) + '%'
    return ('+' if v > 0 else '−') + t + '%'
def ssPc(v, dp): return '–' if none(v) else jsfixed(v, dp) + '%'
def ssCap(v):
    if none(v): return '–'
    for u, n in ((1e12, 'tn'), (1e9, 'bn'), (1e6, 'm'), (1e3, 'k')):
        if v >= u * 0.99995: return '$' + jsfixed(v / u, 1) + n
    return '$' + str(int(Decimal(v).quantize(Decimal(1), rounding=ROUND_HALF_UP)))
def jsround(v): return int(Decimal(v).quantize(Decimal(1), rounding=ROUND_HALF_UP)) if v >= 0 else -int(Decimal(-v).quantize(Decimal(1), rounding='ROUND_HALF_DOWN'))
def ssInt(v): return '–' if none(v) else '{:,}'.format(jsround(v))
def ssRg(v):
    if none(v): return '–'
    r1 = jsround(v * 10) / 10
    return (jsfixed(r1, 1) if r1 < 100 else '{:,}'.format(jsround(v))) + '%'
DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']; MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
def ssDay(d): x = dt.date.fromisoformat(d); return f'{DOW[x.weekday()]} {x.day} {MON[x.month - 1]}'
def ssWeekSpan(v):   # v780: a week's dates 'YYYY-MM-DD|YYYY-MM-DD' -> 'Mon 14 – Fri 18 Dec' (the month once when both ends share it)
    p = str(v).split('|'); a = ssDay(p[0]); b = ssDay(p[1] if len(p) > 1 and p[1] else p[0])
    if len(p) > 1 and p[0][:7] == p[1][:7]: a = a.rsplit(' ', 1)[0]
    return a + ' \u2013 ' + b
def ssDayOrSpan(d): return ssWeekSpan(d) if '|' in str(d) else ssDay(d)
FMT = {}
from lib import APP, ROOT; src = open(APP).read()
for m in re.finditer(r"\{k:'(\w+)',h:'[^']*',g:'([^']*)',f:'(\w+)'(?:,hk:'(\w+)',lk:'(\w+)'(?:,nk:'(\w+)')?)?(?:,mk:'(\w+)',vk:'(\w+)',n:(\d+))?(?:,dk:'(\w+)')?", src):
    FMT[m.group(1)] = dict(g=m.group(2), f=m.group(3), hk=m.group(4), lk=m.group(5), nk=m.group(6), mk=m.group(7), vk=m.group(8), n=m.group(9), dk=m.group(10))
miss_fmt = [k for k in HS if k not in FMT]
print('columns on screen', len(HS), '| formats parsed', len(FMT), '| without a parsed format', miss_fmt)
# header dates = the most common date among the rows (All tab)
DK = {}
for k in HS:
    dk = FMT.get(k, {}).get('dk')
    if dk and dk not in DK:
        c = collections.Counter(P[t].get(dk) for t in P if P[t].get(dk)); DK[dk] = max(c, key=lambda d: (c[d], -list(c).index(d))) if c else None
mis = collections.Counter(); unchk = collections.Counter(); ex = collections.defaultdict(list); n = 0; colours = collections.defaultdict(lambda: collections.defaultdict(collections.Counter))
for t, cr in CELLS.items():
    r = P[t]
    for k in HS:
        c = cr['c'].get(k); f = FMT.get(k)
        if not c or not f: continue
        v = r.get(k); fm = f['f']; exp = None
        if fm in ('px', 'usd'): exp = ssPx(v)
        elif fm == 'last': exp = ssPx(v)
        elif fm == 'cap': exp = ssCap(v)
        elif fm == 'big': exp = ssCap(v)
        elif fm == 'int': exp = ssInt(v)
        elif fm == 'p2': exp = ssPc(v, 2)
        elif fm == 'sp1': exp = ssSp(v, 1); colours[k]['pos' if (v or 0) > 0 else ('neg' if (v or 0) < 0 else 'zero')][c['col']] += 1
        elif fm == 'chp': exp = ssSp(v, 2); colours[k]['null' if v is None else ('neg' if v < 0 else 'other')][c['col']] += 1
        elif fm == 'x2': exp = '–' if none(v) else jsfixed(v, 2) + 'x'; colours[k]['null' if v is None else ('gold' if v >= 1.5 else ('neg' if v < 0 else 'other'))][c['col']] += 1
        elif fm == 'cps':   # v762: chop score (with the cell's own date when it differs from the header's) ¶ efficiency · overlap
            e_, o_ = r.get(k + 'E'), r.get(k + 'O')
            if none(v) and none(e_): exp = '–'
            else:
                od = r.get(f['dk']) if f['dk'] else None
                exp = ('–' if none(v) else str(jsround(v))) + (' ' + ssDay(od) if od and od != DK.get(f['dk']) else '') + ' ¶ ' + \
                      ('–' if none(e_) else jsfixed(e_, 2)) + ' · ' + ('–' if none(o_) else jsfixed(o_, 2))
                band_ = None if none(v) else ('much choppier' if v >= 80 else 'choppier' if v >= 65 else 'cleaner' if v <= 35 else 'usual')
                colours[k][str(band_)][c['col']] += 1
                if r.get('cpOld') and c['op'] != '0.55': mis[k + ' greying'] += 1; ex[k + ' greying'].append(t)
        elif fm == 'oe':   # v768: Overlap / Efficiency, the figure to 2 decimals (the cell's own date added below when it differs from the header's)
            exp = '–' if none(v) else jsfixed(v, 2)
            # colours and greying by page rank: checked by oepage.js
        elif fm == 'cpu': exp = '–' if none(v) else jsfixed(v, 2) + ' · ' + ('–' if none(r.get('cpuO')) else jsfixed(r['cpuO'], 2)) + ' ¶ ' + str(r.get('cpuN')) + ' sessions'
        elif fm in ('reg', 'rating', 'txt', 'toplist'): exp = v or '–'
        elif fm == 'hlp':
            hv, lv, rw = r.get(f['hk']), r.get(f['lk']), r.get(k + 'W')
            if hv is None and lv is None: exp = '–'
            else:
                od = r.get(f['dk']) if f['dk'] else None
                exp = ssPx(hv) + (' ' + ssDay(od) if od and od != DK.get(f['dk']) else '') + ' ¶ ' + ssPx(lv) + (' ¶ ↕' + ssRg(rw) if rw is not None else '')
                if f['nk'] and r.get(f['nk']) and c['op'] != '0.55': mis[k + ' greying'] += 1; ex[k + ' greying'].append(t)
        elif fm == 'mav':
            mv, dv = r.get(f['mk']), r.get(f['vk'])
            exp = '–' if mv is None else ssSp(dv, 1) + ' ¶ ' + ssPx(mv)
        elif fm == 'vote': exp = '–' if v is None else ssInt(v) + ' ¶ ' + ('' if r.get(k + 'W') is None else str(jsround(r[k + 'W'])) + '%')
        elif fm == 'tgt': exp = '–' if r.get(k + 'P') is None else ssSp(v, 1) + ' ¶ ' + ssPx(r[k + 'P'])
        elif fm == 'edate':
            if r.get(k + 'Fund'): exp = 'fund'
            elif not r.get(k + 'D'): exp = '–'
            else:
                d = r[k + 'D']; today = dt.datetime.fromtimestamp(D['now'] / 1000, dt.timezone.utc).astimezone(ET).date().isoformat()
                dn = (dt.date.fromisoformat(d) - dt.date.fromisoformat(today)).days; isN = k == 'enext'
                when = ('today' if dn == 0 else 'tomorrow' if dn == 1 else 'passed' if dn < 0 else f'in {dn}d') if isN else ('today' if dn == 0 else 'yesterday' if dn == -1 else f'{-dn}d ago')
                ck = r.get(k + 'Ck'); mark = ''
                if ck and (ck.get('v') == 'differ' or (ck.get('n') or 0) >= 2): mark = ' ≠' if ck['v'] == 'differ' else f" ✓{ck['n']}"
                day = ssDay(d) + (' ' + d[:4] if abs(dn) > 180 else '')
                es = r.get(k + 'S')
                exp = day + (' est.' if isN and r.get('enextEst') else '') + mark + ' ¶ ' + ((es + ' · ') if es else '') + when
        else: unchk[fm] += 1; continue   # checked by its own page script (gxcheck, im.js, btpage, popage, cpppage)
        dk = f.get('dk')
        if dk and exp != '–' and fm not in ('hlp', 'cps'):
            od = r.get(dk)
            if od and od != DK.get(dk): exp = exp + ' ' + ssDay(od)
        n += 1
        got = c['x'].strip()
        if got != exp: mis[k] += 1; ex[k].append((t, got, exp))
print(f'cells compared {n}; mismatches {sum(mis.values())}')
print('left to their own page scripts (gxcheck.py, im.js, btpage.js, popage.js, cpppage.js):', dict(unchk))
for k, cnt in mis.most_common(): print(f'  {k}: {cnt}  e.g. {ex[k][:3]}')
# colours by sign: every positive cell of a column one colour, every negative another
bad = []
for k, d in colours.items():
    for cls, cc in d.items():
        if len(cc) > 1: bad.append((k, cls, dict(cc)))
    if 'pos' in d and 'neg' in d and set(d['pos']) & set(d['neg']): bad.append((k, 'pos and neg share a colour', dict(d['pos']), dict(d['neg'])))
print('colour classes with more than one colour (or shared):', len(bad), bad[:6])
# header date lines
for h in D['hs']:
    f = FMT.get(h['k'], {})
    if f.get('dk'):
        d = DK.get(f['dk']); want = ssDayOrSpan(d) if d else None
        if want and want not in h['t']: print('  HEADER DATE', h['k'], h['t'], 'want', want)
# Stock column links
lk = collections.Counter()
for t, cr in CELLS.items():
    L = cr['stock']['links']; y = t.replace('.', '-')
    okk = [x['t'] for x in L] == ['Y', 'F', 'C'] and L[0]['h'] == 'https://finance.yahoo.com/quote/' + y and L[1]['h'] == 'https://finviz.com/quote.ashx?t=' + y and L[2]['h'] == '#chartexport:' + t and all(x['tg'] == '_blank' for x in L)
    lk['ok' if okk else 'bad'] += 1
print('stock links', dict(lk))

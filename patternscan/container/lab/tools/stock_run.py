"""Run a stock: the whole chart toolkit on one stock, read together (Albert, 6 Dec 2026 00:29 ET: "when I say run a chart scan or a
pattern scan or run a stock, I want the trend line and the patterns and everything analyzed together with a presentation"; D-332).

On the same daily bars (up to --asof), it runs:
  1. trend states, daily / weekly / monthly                      engine/trend_states.py (EXP-0268, D-324)
  2. the Finviz-style trendlines chart                           tools/trendline_chart.py (D-260; with --asof it is handed the bars cut at the date)
  3. the lab's full pattern scan, daily and weekly               tools/pattern_chart.py (D-261, D-262)
  4. the eleven outside pattern libraries, daily and weekly      tools/pattern_libs_chart.py (D-328, D-331, D-339)
and writes, beside the charts:
  OUTDIR/SYM_run_<date>.json   everything, in one file
  OUTDIR/SYM_run_<date>.md     the combined reading: headline, trend states, trendlines, patterns, where 2+ sources agree, one
                               price map of every level above and below the close (all sources), candlesticks, weekly view
  OUTDIR/slides/*.png          each chart cut to its plot area, for the slides
The presentation (a Slides deck) is built from the .md, the JSON and slides/*.png (skill pattern-scan, section 0).

    python tools/stock_run.py SYM [OUTDIR] [--asof YYYY-MM-DD] [--bars 160] [--weekly-bars 104] [--no-weekly] [--libs smc,...]
OUTDIR defaults to reports/runs/SYM_<date>/ (git-ignored outputs are fine there). Market data: Alpaca SIP daily bars, AQA's Algo
Trader Plus key (~/.config/alpaca/paper.env, GET only, never printed). Description only: nothing here is a tested forecast."""
import argparse, glob, json, os, subprocess, sys, time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))


def _env():
    e = dict(os.environ)
    p = Path.home() / '.config/alpaca/paper.env'
    if 'APCA_DATA_KEY_ID' not in e and p.exists():
        for line in p.read_text().splitlines():
            if '=' in line and not line.strip().startswith('#'):
                k, v = line.split('=', 1); e[k.strip()] = v.strip().strip('"').strip("'")
    return e


def _run(args, log):
    t0 = time.time()
    r = subprocess.run([sys.executable] + args, cwd=ROOT, env=_env(), capture_output=True, text=True)
    log.append(dict(cmd=' '.join(args), seconds=round(time.time() - t0, 1), ok=r.returncode == 0,
                    err=None if r.returncode == 0 else (r.stderr.strip().splitlines() or ['?'])[-1][:300]))
    return r.returncode == 0


def _latest(pattern):
    f = sorted(glob.glob(pattern), key=os.path.getmtime)
    return json.load(open(f[-1])) if f else None


def _p(x):
    return f'{x:,.2f}' if isinstance(x, (int, float)) and x == x else '-'


# ------------------------------------------------------------------ the combined reading
def price_map(close, lab, libs, include_lab=True):
    """Every price level from every source, one list, sorted by price (above first). A zone's distance is to its nearer edge
    (0 and inside=True when the close is in it)."""
    L = []
    def add(price, what, src, lo=None, hi=None):
        if price is None or price != price:
            return
        lo_, hi_ = (lo, hi) if lo is not None and hi is not None else (price, price)
        inside = lo_ <= close <= hi_ and lo is not None
        edge = close if inside else (lo_ if lo_ > close else hi_)
        L.append(dict(price=float(price), low=lo, high=hi, what=what, source=src, inside=bool(inside),
                      side='inside' if inside else ('above' if price > close else 'below'), dist_pct=round(100 * (edge / close - 1), 2)))
    if lab and include_lab:
        tl = lab.get('trendlines') or {}
        for k in ('support', 'resistance'):
            if tl.get(k):
                add(tl[k]['value_at_end'], f"trend line ({k}, {tl[k]['touches']} touches)", 'lab')
        for lv in lab.get('levels') or []:
            add(lv['price'], f"{lv['name'].lower()} ({lv.get('touches', '?')} touches)" if lv.get('touches') else lv['name'].lower(), 'lab')
        for g in (lab.get('fair_value_gaps') or [])[:4]:
            add((g['low'] + g['high']) / 2, f"fair value gap ({g['direction']}, {g['date']})", 'lab', g['low'], g['high'])
        for g in ((lab.get('gaps') or {}).get('open_gaps') or [])[:4]:
            add((g['low'] + g['high']) / 2, f"open gap ({g['name'].lower()}, {g['date']})", 'lab', g['low'], g['high'])
        pv = lab.get('pivots_next_session') or {}
        for k in ('R1', 'S1'):
            if k in pv:
                add(pv[k], f'pivot {k} (next session)', 'lab')
        fib = lab.get('fibonacci') or {}
        if fib.get('nearest'):
            add(fib['nearest']['price'], f"Fibonacci {fib['nearest']['ratio']} of the {fib['leg_from']['date']} - {fib['leg_to']['date']} leg", 'lab')
        for p in lab.get('patterns') or []:                     # necklines / breakout lines and measured targets of current patterns
            if p.get('level') is not None and p.get('family') not in ('divergences', 'harmonics'):
                add(p['level'], f"{p['name']} {p.get('level_label') or 'level'} ({p['status']})", 'lab')
            if p.get('target') is not None and not p.get('target_hit'):
                add(p['target'], f"{p['name']} target ({p['status']})", 'lab')
    for k, v in (libs or {}).get('libs', {}).items():
        for it in v['items']:
            if it.get('level_label') and it.get('level') is not None:
                add(it['level'], f"{it['name']} {it['level_label']} ({it.get('status')})", k)
            elif it.get('status') == 'level' and it.get('level') is not None:
                add(it['level'], it['name'].lower(), k)
            elif it.get('status') == 'zone' and it.get('low') is not None:
                add((it['low'] + it['high']) / 2, it['name'].lower(), k, it['low'], it['high'])
            elif it.get('status') == 'forming' and it.get('low') is not None:
                add((it['low'] + it['high']) / 2, f"{it['name']} projected D zone", k, it['low'], it['high'])
            elif it.get('status') == 'forming' and it.get('target') is not None:
                add(it['target'], f"{it['name']} projected D", k)
    return sorted(L, key=lambda r: -r['price'])


CONF_WIDTH_ATR = 0.6   # widest cluster of coinciding levels, in ATR (D-336)


def confluence(pm, atr, close, width_atr=CONF_WIDTH_ATR):
    """Price-map entries that sit together. Going up by each entry's low (a level's low is its price), a cluster takes every
    entry whose high is within width_atr x ATR of the cluster's lowest low, so no cluster spans more than that, zones included
    (levels are too dense to chain them). Zones wider than the width (order blocks, big gaps) stay out: they are areas, listed
    in the price map. Clusters of 2+ entries are returned with their span, sources and distance (nearer edge) from the close.
    Where levels from different methods coincide: a description, not a tested level."""
    if not pm or not (atr and atr > 0):
        return []
    width = width_atr * atr
    pts = []
    for r in pm:
        lo_ = r['low'] if r.get('low') is not None else r['price']
        hi_ = r['high'] if r.get('high') is not None else r['price']
        if hi_ - lo_ <= width:
            pts.append((lo_, hi_, r))
    pts.sort(key=lambda x: (x[0], x[1]))
    groups, cur, anchor = [], [], None
    for lo_, hi_, r in pts:
        if cur and hi_ - anchor > width + 1e-12:
            groups.append(cur); cur = []
        if not cur:
            anchor = lo_
        cur.append((lo_, hi_, r))
    if cur:
        groups.append(cur)
    out = []
    for g in groups:
        if len(g) < 2:
            continue
        lo_, hi_ = min(x[0] for x in g), max(x[1] for x in g)
        inside = lo_ <= close <= hi_
        edge = close if inside else (lo_ if lo_ > close else hi_)
        out.append(dict(low=round(lo_, 2), high=round(hi_, 2), side='inside' if inside else ('above' if lo_ > close else 'below'),
                        dist_pct=round(100 * (edge / close - 1), 2), n=len(g), sources=sorted({x[2]['source'] for x in g}),
                        what=[f"{x[2]['what']} [{x[2]['source']}]" for x in g]))
    return sorted(out, key=lambda c: abs(c['dist_pct']))


def last_sessions(bars, lab, libs, n=5):
    """The last n sessions: OHLC, change, the lab's candlestick setups and shapes (TA-Lib) and candlekit's patterns."""
    if bars is None or not len(bars):
        return []
    labc = [c for c in (lab or {}).get('candlesticks') or [] if c.get('date')]
    ck = (libs or {}).get('libs', {}).get('candlekit', {}).get('items') or []
    rows = []
    d = bars.reset_index(drop=True)
    for i in range(max(1, len(d) - n), len(d)):
        x = d.iloc[i]; day = str(x['date'])
        setups = [f"{c['name']} ({c['direction']}{', in context' if c.get('in_context') else ''})" for c in labc if c['date'] == day and c.get('kind') != 'shape']
        shapes = [f"{c['name']} ({'green' if x.c > x.o else 'red' if x.c < x.o else 'flat'} candle)" for c in labc if c['date'] == day and c.get('kind') == 'shape']
        cks = [f"{it['name']} ({it['direction']}" + (', in context' if it.get('in_context') else (', no prior trend for it' if it.get('in_context') is False else '')) + ')'
               for it in ck if it.get('end') == day]
        rows.append(dict(date=day, o=float(x.o), h=float(x.h), l=float(x.l), c=float(x.c), chg_pct=round(100 * (x.c / d.c.iloc[i - 1] - 1), 2),
                         lab_setups=setups, lab_shapes=shapes, candlekit=cks))
    return rows


def agreement(libs):
    """Pattern families where 2+ sources see the same direction now (trend lines and plain levels left out: they always agree)."""
    out = []
    zones = (libs or {}).get('agreement_zones', {})
    for fam, dd in (libs or {}).get('agreement', {}).items():
        if fam in ('trendline', 'support/resistance', 'liquidity'):
            continue
        for d, srcs in dd.items():
            if len(srcs) >= 2:
                out.append(dict(family=fam, direction=d, sources=srcs, zone=zones.get(fam, {}).get(d)))
    return out


def _lab_patterns(lab):
    out = []
    for p in (lab or {}).get('patterns') or []:
        s = f"{p['name']} [{p['status']}]"
        if p.get('level') is not None and p.get('family') not in ('harmonics', 'divergences'):
            s += f", {p.get('level_label') or 'level'} {_p(p['level'])}"            # neckline / rim / breakout line (engine/patterns.py)
        if p.get('target') is not None:
            s += f", target {_p(p['target'])}" + (' (reached)' if p.get('target_hit') else '')
        if p.get('breakout_date'):
            s += f", broke {p['breakout_date']}" + (f" on {p['volume_x50d']}x 50-day volume" if p.get('volume_x50d') is not None else '')
        pts = ', '.join(f"{q['label']} {q['date']} {_p(q['price'])}" for q in p.get('points') or [])
        s += f" ({p.get('start')} -> {p.get('end')}" + (f"; {pts}" if pts else '') + ')'
        out.append(s)
    return out


def _lab_candles(lab):
    out = []
    for c in (lab or {}).get('candlesticks') or []:
        if c.get('kind') == 'pattern':
            ctx = 'in context' if c.get('in_context') else 'against / without a clear prior trend'
            out.append(f"{c['name']} ({c['direction']}, {c['date']}, {ctx})")
    return out


def reading(sym, R):
    ts, lab, labw, libs, libsw = R.get('trend_states'), R.get('lab_daily'), R.get('lab_weekly'), R.get('libs_daily'), R.get('libs_weekly')
    close = (lab or libs or {}).get('close')
    asof = (lab or libs or {}).get('asof')
    L = [f"# {sym}: chart scan as of {asof}", '']
    head = [f"Close {_p(close)}"]
    if lab:
        head.append(f"ATR(14) {_p(lab.get('atr14'))} ({100 * lab['atr14'] / close:.1f}%)")
        head.append('Finviz-style label: ' + (', '.join(lab.get('finviz') or []) or 'none'))
    L.append(' | '.join(head))
    if (ts or {}).get('session_in_progress'):
        L.append('**The last bar is today\'s session still in progress:** its candle, any break and any pattern ending today can still change.')
    if ts:
        L.append('Trend states: ' + '; '.join(f"{t['timeframe']} {t['state']} ({t['net_move_pct']:+.1f}% over {t['window_bars']} bars)"
                                              for t in ts['timeframes'].values()))
    ag = agreement(libs)
    L += ['', '## Where two or more sources agree (daily, recent; zones only where their prices overlap)']
    L += [f"- {a['family']}: {a['direction']} ({', '.join(a['sources'])})" + (f" at {_p(a['zone'][0])}-{_p(a['zone'][1])}" if a.get('zone') else '')
          for a in ag] or ['- nothing beyond trend lines and levels']
    apart = [f"{fam} {d}: {', '.join(s)}" for fam, dd in (libs or {}).get('seen', {}).items() for d, s in dd.items()
             if len(s) >= 2 and len((libs or {}).get('agreement', {}).get(fam, {}).get(d, [])) < 2 and fam not in ('trendline',)]
    if apart:
        L.append('- Seen by several sources at prices that do not overlap (not agreement): ' + '; '.join(apart))
    cf = R.get('confluence') or []
    if cf:
        L += ['', f"## Where levels from different methods coincide (clusters no wider than {CONF_WIDTH_ATR:g} ATR; close {_p(close)})"]
        for c in cf[:6]:
            L.append(f"- {_p(c['low'])}-{_p(c['high'])} ({c['side']}, {c['dist_pct']:+.1f}%): {c['n']} levels from {', '.join(c['sources'])}: "
                     + '; '.join(c['what']))
    if ts:
        L += ['', '## Trend states (description of the last window)']
        for t in ts['timeframes'].values():
            d_, p_ = t['direction'], t['path']
            L.append(f"- {t['timeframe'].capitalize()} (last {t['window_bars']} bars to {t['bar_date']}): {t['state']} for {t['bars_in_state']} bar(s); "
                     f"moved {d_['net_move_pct']:+.1f}% (direction {d_['confidence']}), ER {p_['er']:.2f} (path {p_['confidence']}); "
                     f"market {ts['market']} {t['market_state']}; vs market {t['vs_market_state']}" + (f"; so far {t['so_far']['state']}" if 'so_far' in t else ''))
    if lab:
        tl = lab.get('trendlines') or {}
        L += ['', '## Trendlines (candle bodies, Finviz style)']
        for k in ('resistance', 'support'):
            x = tl.get(k)
            L.append(f"- {k.title()}: {_p(x['value_at_end'])} now, {x['touches']} touches from {x['date0']} ({x['slope']:+.3f} $ a bar)" if x else f"- {k.title()}: none")
        for b in lab.get('trendline_breaks') or []:
            held = '' if 'held' not in b else ('; still beyond the line' if b['held'] else f"; FAILED: closed back inside on {b['back_inside']}")
            L.append(f"- {b['name']} on {b['date']} at {_p(b['line_value'])} (close {_p(b['close'])}, {b.get('volume_x50d')}x 50-day volume{held})")
        L += ['', '## Patterns (lab scanner)']
        L += [f'- {s}' for s in _lab_patterns(lab)] or ['- none current']
        st = lab.get('structure') or {}
        if st:
            L.append(f"- Structure: {st.get('trend')} (" + ', '.join(f"{s['label']} {s['date']} {_p(s['price'])}" for s in st.get('last_swings', [])) + ')'
                     + (f"; {st['event']['name']} {st['event']['date']}" if st.get('event') else ''))
    if libs:
        L += ['', '## Outside libraries (daily, recent)']
        for k, v in libs['libs'].items():
            cur = [it for it in v['items'] if it.get('recent')]
            if v['error']:
                L.append(f'- {k}: error {v["error"]}')
            elif k == 'stumpy':                              # past windows shaped like the last 20 bars (D-339)
                an = [it for it in v['items'] if it['name'].startswith('Past 20-bar')]
                summ = [it for it in v['items'] if it['name'].startswith('What followed')]
                L.append('- stumpy (past 20-bar shapes like now, same stock): ' + (summ[0]['detail'] if summ else 'none found'))
                L += [f"    - {it['start']} to {it['end']}: correlation {it['corr']:.2f}, next 10 bars {it['next_pct']:+.1f}%" for it in an]
            else:
                L.append(f"- {k}: " + ('; '.join(_lib_item(it) for it in cur) if cur else 'nothing recent'))
    pm = price_map(close, lab, libs)
    if pm:
        L += ['', f'## Price map (every source; close {_p(close)}; % to the nearer edge of a zone)']
        line = lambda r: f"- {_p(r['price'])} ({r['dist_pct']:+.1f}%): {r['what']} [{r['source']}]" + (f" {_p(r['low'])}-{_p(r['high'])}" if r['low'] is not None else '')
        ab = [r for r in pm if r['side'] == 'above'][-8:]; ins = [r for r in pm if r['side'] == 'inside']; be = [r for r in pm if r['side'] == 'below'][:8]
        L.append('Above:'); L += [line(r) for r in ab] or ['- none']
        if ins:
            L.append('Zones holding the close:'); L += [line(r) for r in ins]
        L.append('Below:'); L += [line(r) for r in be] or ['- none']
    ls = R.get('last_sessions') or []
    if ls:
        L += ['', '## Last sessions (candles: TA-Lib in the lab scanner, and candlekit)']
        for s in ls:
            L.append(f"- {s['date']}: o {_p(s['o'])} h {_p(s['h'])} l {_p(s['l'])} c {_p(s['c'])} ({s['chg_pct']:+.2f}%); "
                     f"lab setups: {'; '.join(s['lab_setups']) or 'none'}; lab shapes: {'; '.join(s['lab_shapes']) or 'none'}; "
                     f"candlekit: {'; '.join(s['candlekit']) or 'none'}")
    else:
        cl = _lab_candles(lab)
        ck = [f"{it['name']} ({it['direction']}, {it['end']})" for it in ((libs or {}).get('libs', {}).get('candlekit', {}).get('items') or [])]
        L += ['', '## Candlesticks (last bars)', f"- TA-Lib (lab): {'; '.join(cl) or 'no setups'}", f"- candlekit: {'; '.join(ck) or 'none'}"]
    if labw or libsw:
        L += ['', '## Weekly view']
        if labw:
            tlw = labw.get('trendlines') or {}
            L.append('- Label: ' + (', '.join(labw.get('finviz') or []) or 'none') + '; trend lines ' +
                     ', '.join(f"{k} {_p(tlw[k]['value_at_end'])}" for k in ('resistance', 'support') if tlw.get(k)))
            L += [f'- {s}' for s in _lab_patterns(labw)]
        agw = agreement(libsw)
        L += [f"- Agree: {a['family']} {a['direction']} ({', '.join(a['sources'])})" for a in agw]
        if libsw:
            for k, v in libsw['libs'].items():
                cur = [it for it in v['items'] if it.get('recent') and it.get('status') not in ('level', 'zone')]
                if cur:
                    L.append(f"- {k}: " + '; '.join(_lib_item(it) for it in cur))
    L += ['', 'Description only: every pattern, from the lab and from each library, appears about as often in random prices as in real '
          'ones (reports/patterns/rates.csv, lib_rates.csv); none is a tested forecast. Trend states describe the last window.']
    return '\n'.join(L)


def _lib_item(it):
    s = it['name'] + (f" [{it['status']}]" if it.get('status') else '')
    if it.get('level') is not None:
        s += (f" {it['level_label']}" if it.get('level_label') else '') + f" {_p(it['level'])}"
    if it.get('low') is not None:
        s += f" {_p(it['low'])}-{_p(it['high'])}"
    if it.get('end') and it.get('status') not in ('level', 'zone'):
        s += f" ({it['end']}" + (f"; on {it['signals']} bars of the window" if it.get('signals') else '') + ')'   # trendlib: state, not event, when high
    return s


def crop_for_slides(out, sym):
    """Each chart cut to its plot area (the findings text under it dropped), 2200 px wide at most, for the presentation:
    OUTDIR/slides/<chart>.png. The cut is the first run of 30 empty rows below the middle of the picture."""
    from PIL import Image
    import numpy as np
    dst = Path(out) / 'slides'; dst.mkdir(exist_ok=True); made = []
    for f in sorted(glob.glob(str(Path(out) / f'{sym}_*.png'))):
        im = Image.open(f).convert('RGB'); a = np.asarray(im).astype(int); H, W, _ = a.shape
        busy = (np.abs(a - a[5, 5]).max(axis=2) > 18).sum(axis=1)
        cut, run = H, 0
        for y in range(H // 2, H):
            run = run + 1 if busy[y] < 3 else 0
            if run >= 30:
                cut = y - run + 12; break
        c = im.crop((0, 0, W, cut)); c.thumbnail((2200, 2200))
        p = dst / Path(f).name; c.save(p, optimize=True); made.append(p.name)
    return made


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('sym'); ap.add_argument('out', nargs='?'); ap.add_argument('--asof')
    ap.add_argument('--bars', type=int, default=160); ap.add_argument('--weekly-bars', type=int, default=104)
    ap.add_argument('--no-weekly', action='store_true'); ap.add_argument('--libs')
    a = ap.parse_args(); sym = a.sym.upper()
    out = Path(a.out or ROOT / 'reports' / 'runs' / f"{sym}_{a.asof or time.strftime('%Y-%m-%d')}"); out.mkdir(parents=True, exist_ok=True)
    asof = ['--asof', a.asof] if a.asof else []
    libs = ['--libs', a.libs] if a.libs else []
    log, R = [], dict(symbol=sym, asof_asked=a.asof, outdir=str(out))
    try:
        from engine import trend_states as TS
        R['trend_states'] = json.loads(json.dumps(TS.classify(sym, a.asof), default=str))
    except SystemExit as e:
        log.append(dict(cmd='trend_states', ok=False, err=str(e)))
    except Exception as e:                                   # one part failing must not stop the rest
        log.append(dict(cmd='trend_states', ok=False, err=f'{type(e).__name__}: {e}'[:300]))
    if not a.asof:
        _run(['tools/trendline_chart.py', sym, str(a.bars), str(out)], log)
    else:                                                    # the trendlines chart has no as-of: hand it the bars cut at the date (D-336)
        try:
            from engine import patterns as P
            cut = P._load(sym)
            cut = cut[cut.date <= a.asof][['date', 'o', 'h', 'l', 'c', 'v']]
            f = out / f'{sym}_bars_to_{a.asof}.csv'; cut.to_csv(f, index=False)
            _run(['tools/trendline_chart.py', sym, str(a.bars), str(out), '--csv', str(f)], log)
        except Exception as e:
            log.append(dict(cmd='trendline_chart (as of)', ok=False, err=f'{type(e).__name__}: {e}'[:300]))
    _run(['tools/pattern_chart.py', sym, str(a.bars), str(out)] + asof, log)
    _run(['tools/pattern_libs_chart.py', sym, str(a.bars), str(out)] + asof + libs, log)
    if not a.no_weekly:
        _run(['tools/pattern_chart.py', sym, str(a.weekly_bars), str(out), '--tf', 'weekly'] + asof, log)
        _run(['tools/pattern_libs_chart.py', sym, str(a.weekly_bars), str(out), '--tf', 'weekly'] + asof + libs, log)
    R['lab_daily'] = _latest(str(out / f'{sym}_patterns_2*.json'))
    R['lab_weekly'] = _latest(str(out / f'{sym}_patterns_weekly_*.json'))
    R['libs_daily'] = _latest(str(out / f'{sym}_libs_2*.json'))
    R['libs_weekly'] = _latest(str(out / f'{sym}_libs_weekly_*.json'))
    R['trendlines_chart'] = _latest(str(out / f'{sym}_trendlines_*.json'))
    close = (R['lab_daily'] or R['libs_daily'] or {}).get('close')
    R['agreement_daily'] = agreement(R['libs_daily']); R['agreement_weekly'] = agreement(R['libs_weekly'])
    R['price_map'] = price_map(close, R['lab_daily'], R['libs_daily']) if close else []
    R['confluence'] = confluence(R['price_map'], (R['lab_daily'] or {}).get('atr14') or (R['libs_daily'] or {}).get('atr'), close) if close else []
    try:                                                     # the last five sessions' candles, from the same daily bars
        from engine import patterns as P
        bars = P._load(sym)
        if a.asof:
            bars = bars[bars['date'].astype(str) <= a.asof]
        R['last_sessions'] = last_sessions(bars, R['lab_daily'], R['libs_daily'])
    except Exception as e:
        log.append(dict(cmd='last_sessions', ok=False, err=f'{type(e).__name__}: {e}'[:300]))
    R['charts'] = sorted(str(Path(p).name) for p in glob.glob(str(out / f'{sym}_*.png')))
    try:
        R['slide_images'] = crop_for_slides(out, sym)
    except Exception as e:
        log.append(dict(cmd='crop_for_slides', ok=False, err=f'{type(e).__name__}: {e}'[:300]))
    R['log'] = log
    day = (R['lab_daily'] or R['libs_daily'] or {}).get('asof') or a.asof or time.strftime('%Y-%m-%d')
    md = reading(sym, R)
    (out / f'{sym}_run_{day}.json').write_text(json.dumps(R, indent=1, default=str))
    (out / f'{sym}_run_{day}.md').write_text(md)
    print(md); print()
    for x in log:
        print(('ok    ' if x['ok'] else 'FAILED') + f" {x.get('seconds', '')}s {x['cmd']}" + ('' if x['ok'] else f"  -> {x['err']}"))
    print(f'outputs: {out}')


if __name__ == '__main__':
    main()

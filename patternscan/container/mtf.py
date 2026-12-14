"""Chart Pattern Scan, multi-time-frame (AQA v795; Albert, 13 Dec 2026: "the most important thing is having multi-time frame
analysis ... a 30-minute chart with its respective analysis. 1 hour, 4 hours, 1 day, 1 week, 1 month, and 1 year charts").

    python mtf.py SYM OUTDIR

For each of seven bar sizes it runs the research lab's own chart toolkit (lab/, copied verbatim from quant-research-lab
602e9cf2 apart from the two chart tools' axis labels, see tools/_ps_axis.py) on that time frame's bars:
  - the lab's pattern scan with its trendlines (tools/pattern_chart.py, engine/patterns.py)
  - the ten outside pattern libraries (tools/pattern_libs_chart.py, engine/pattern_libs.py; stock_pattern left out, GPL-3.0)
  - the trend state, direction and path against the stock's own random paths (engine/trend_states.py)
  - the price map, where levels coincide, where sources agree and the last bars (tools/stock_run.py's own functions)

Bars (Alpaca SIP, AQA's Algo Trader Plus key, GET only, prices adjusted for splits, spin-offs and dividends as the lab does):
  30-minute = regular-session 30-minute bars (09:30-16:00 ET, early closes from the market calendar; the lab's rule: clock hour
              bars mix in pre-market); 1-hour = two 30-minute bars from 09:30 (the last, 15:30, is half an hour); 4-hour = 09:30-13:30
              and 13:30 to the close; daily = daily bars; weekly = weeks ending Friday (the lab's to_weekly); monthly = calendar
              months; yearly = calendar years (history from 2016, so about ten candles).
The engines see one stand-in calendar date per bar (1901-01-01 onward), so intraday, monthly and yearly bars run through them
unchanged; every date in their results is then put back to the real bar's label ('2026-12-12 15:30', '2026-12-12', '2026-12',
'2026'). The last bar of a time frame may still be forming; it is shown and marked, and left out of the trend state (the lab
uses completed bars only). Trend-state windows for 30-minute, 1-hour, 4-hour and yearly bars are AQA's choice, not calibrated.
Description only: nothing here is a tested forecast.
"""
import glob, json, os, re, subprocess, sys, time
import datetime as dt
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import pandas as pd
import requests

LAB = Path(__file__).resolve().parent / 'lab'
sys.path.insert(0, str(LAB)); sys.path.insert(0, str(LAB / 'tools'))
from engine import trend_states as TS        # noqa: E402
import stock_run as SR                        # noqa: E402  (price_map, confluence, last_sessions, agreement, crop_for_slides)

LIBS = 'smc,harmonic_dj,taew,neurotrader,trendln,pytrendline,candlekit,wave_alpha,stumpy,trendlib'
ET = 'America/New_York'
DATA = 'https://data.alpaca.markets'
STANDIN0 = dt.date(1901, 1, 1)
# key, label, bars shown, trend window, nearby windows (D / W / M: the lab's own). Intraday windows from the lab's EXP-0322
# (D-398, 14 Dec 2026): no window had forecast value (0 of 6), so readable windows: 30m one session, 1h one week, 4h two weeks.
TFS = [
    ('30m', '30-minute', 160, 13, (7, 10, 13, 20, 26)),
    ('1h', '1-hour', 160, 35, (21, 28, 35, 49, 70)),
    ('4h', '4-hour', 160, 20, (10, 15, 20, 30, 40)),
    ('1D', 'daily', 160, None, TS.NEIGHBOURS['D']),
    ('1W', 'weekly', 104, None, TS.NEIGHBOURS['W']),
    ('1M', 'monthly', 120, None, TS.NEIGHBOURS['M']),
    ('1Y', 'yearly', 40, 4, (3, 4, 5, 6)),
]

# EXP-0322 part A: the random-path baseline for each intraday frame. 'slot' keeps the window's time-of-day make-up (the overnight
# gap and the opening bar sit where they really are); 'iid' is the lab's baseline (engine/trend_states.py).
BASELINE = {'30m': 'slot', '1h': 'slot', '4h': 'iid'}
SLOT_MIN = {'30m': 30, '1h': 60, '4h': 240}

def _headers():
    kid, sec = os.environ.get('APCA_DATA_KEY_ID'), os.environ.get('APCA_DATA_SECRET_KEY')
    if not kid or not sec:
        p = Path.home() / '.config/alpaca/paper.env'
        if p.exists():
            for line in p.read_text().splitlines():
                if '=' in line and not line.strip().startswith('#'):
                    k, v = line.split('=', 1); os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))
        kid, sec = os.environ.get('APCA_DATA_KEY_ID'), os.environ.get('APCA_DATA_SECRET_KEY')
    if not kid or not sec:
        sys.exit('No Alpaca key')
    return {'APCA-API-KEY-ID': kid, 'APCA-API-SECRET-KEY': sec}


def fetch(sym, timeframe, start, adjustment='all'):
    """Every bar from start to now (pages followed to the end)."""
    H, rows, tok = _headers(), [], None
    for _ in range(400):
        p = dict(timeframe=timeframe, start=start, adjustment=adjustment, feed='sip', limit=10000)
        if tok:
            p['page_token'] = tok
        for k in range(4):
            r = requests.get(f'{DATA}/v2/stocks/{sym}/bars', headers=H, params=p, timeout=60)
            if r.status_code in (429, 500, 502, 503, 504) and k < 3:
                time.sleep(1.5 * (k + 1)); continue
            break
        r.raise_for_status(); j = r.json()
        rows += j.get('bars') or []; tok = j.get('next_page_token')
        if not tok:
            break
    else:
        raise RuntimeError(f'{timeframe} bars for {sym}: too many pages')
    if not rows:
        return pd.DataFrame(columns=['t', 'o', 'h', 'l', 'c', 'v'])
    b = pd.DataFrame(rows)
    b['t'] = pd.to_datetime(b.t, utc=True).dt.tz_convert(ET)
    return b[['t', 'o', 'h', 'l', 'c', 'v']].drop_duplicates('t').sort_values('t').reset_index(drop=True)


def _agg(df, key, label, last_session):
    g = df.groupby(key, sort=True)
    out = pd.DataFrame({'date': g[label].first(), 'o': g.o.first(), 'h': g.h.max(), 'l': g.l.min(), 'c': g.c.last(), 'v': g.v.sum(),
                        'last_session': g[last_session].last(), 'end': g['end'].last()})
    return out.reset_index(drop=True)


def frames(sym, now):
    """The seven bar sets: date (real label), o, h, l, c, v, last_session (YYYY-MM-DD), end (when the bar is complete, ET)."""
    cal = {c['date']: c for c in TS.calendar_full(start='2015-12-01', end=(now + pd.Timedelta(days=400)).strftime('%Y-%m-%d'))}
    out = {}
    # intraday: regular-session 30-minute bars, ~14 months
    m = fetch(sym, '30Min', (now - pd.Timedelta(days=430)).strftime('%Y-%m-%d'))
    if len(m):
        m['day'] = m.t.dt.strftime('%Y-%m-%d')
        op = pd.to_datetime(m.day + ' ' + m.day.map(lambda d: cal.get(d, {}).get('open', '09:30'))).dt.tz_localize(ET)
        cl = pd.to_datetime(m.day + ' ' + m.day.map(lambda d: cal.get(d, {}).get('close', '16:00'))).dt.tz_localize(ET)
        m = m[m.day.isin(cal.keys()) & (m.t >= op) & (m.t < cl)].copy()
        m['open'] = op[m.index]; m['close'] = cl[m.index]
        m['date'] = m.t.dt.strftime('%Y-%m-%d %H:%M')
        m['mins'] = ((m.t - m.open).dt.total_seconds() // 60).astype(int)
        m['end'] = np.minimum(m.t + pd.Timedelta(minutes=30), m.close)
        # trend states read split-adjusted closes (as the lab's engine/trend_states.py and EXP-0322); the charts use adjustment=all
        try:
            ms = fetch(sym, '30Min', (now - pd.Timedelta(days=430)).strftime('%Y-%m-%d'), adjustment='split')
            m['cs'] = m.t.map(dict(zip(ms.t, ms.c.astype(float)))).astype(float)
        except Exception:
            m['cs'] = np.nan
        out['30m'] = m[['date', 'o', 'h', 'l', 'c', 'v', 'day', 'end']].rename(columns={'day': 'last_session'}).reset_index(drop=True)
        out['30m']['slot'] = (m.mins // 30).to_numpy(); out['30m']['cs'] = m.cs.to_numpy()
        for key, w in (('1h', 60), ('4h', 240)):
            hx = m.assign(k=m.day + '|' + (m.mins // w).astype(str))
            hx['end'] = np.minimum(hx.open + pd.to_timedelta((hx.mins // w + 1) * w, unit='m'), hx.close)
            f = _agg(hx, 'k', 'date', 'day')
            g = hx.groupby('k', sort=True)
            f['slot'] = (g.mins.first() // w).to_numpy(); f['cs'] = g.cs.last().to_numpy()
            out[key] = f
    # daily and up
    d = fetch(sym, '1Day', '2016-01-01')
    if not len(d):
        raise RuntimeError(f'no daily bars for {sym} (unknown, too new, or not traded on a US exchange)')
    d['date'] = d.t.dt.strftime('%Y-%m-%d')
    d = d[d.date.isin(cal.keys()) | (d.date <= now.strftime('%Y-%m-%d'))].copy()
    d['end'] = pd.to_datetime(d.date + ' ' + d.date.map(lambda x: cal.get(x, {}).get('close', '16:00'))).dt.tz_localize(ET)
    d['last_session'] = d.date
    out['1D'] = d[['date', 'o', 'h', 'l', 'c', 'v', 'last_session', 'end']].reset_index(drop=True)
    # trend states use split-adjusted closes, as the lab's engine/trend_states.py does (its patterns use adjustment=all)
    ds = fetch(sym, '1Day', '2016-01-01', adjustment='split')
    ds['date'] = ds.t.dt.strftime('%Y-%m-%d')
    out['_split'] = dict(zip(ds.date, ds.c.astype(float)))
    sessions = pd.to_datetime(pd.Series(sorted(cal.keys())))
    for k, per, fmt in (('1W', 'W-FRI', None), ('1M', 'M', '%Y-%m'), ('1Y', 'Y', '%Y')):
        dd = d.assign(p=pd.to_datetime(d.date).dt.to_period(per))
        # a period is complete at the close of its last trading session
        last_in = sessions.groupby(sessions.dt.to_period(per)).max()
        dd['pend'] = dd.p.map(lambda q: last_in.get(q))
        dd['end'] = pd.to_datetime(dd.pend.dt.strftime('%Y-%m-%d') + ' ' + dd.pend.dt.strftime('%Y-%m-%d').map(
            lambda x: cal.get(x, {}).get('close', '16:00'))).dt.tz_localize(ET)
        lab = dd.date if k == '1W' else dd.p.dt.strftime(fmt)
        dd['lab'] = lab
        g = dd.groupby('p', sort=True)
        f = pd.DataFrame({'date': g.date.last() if k == '1W' else g.lab.first(), 'o': g.o.first(), 'h': g.h.max(), 'l': g.l.min(),
                          'c': g.c.last(), 'v': g.v.sum(), 'last_session': g.date.last(), 'end': g.end.last()}).reset_index(drop=True)
        out[k] = f
    return out


DATE_RE = re.compile(r'\b19\d\d-\d\d-\d\d\b')


def unmask(obj, dm):
    """Every stand-in date in the engines' results back to the real bar label (in values and inside text)."""
    if isinstance(obj, str):
        if obj in dm:
            return dm[obj]
        return DATE_RE.sub(lambda m_: dm.get(m_.group(0), m_.group(0)), obj) if '19' in obj else obj
    if isinstance(obj, list):
        return [unmask(x, dm) for x in obj]
    if isinstance(obj, tuple):
        return [unmask(x, dm) for x in obj]
    if isinstance(obj, dict):
        return {k: unmask(v, dm) for k, v in obj.items()}
    return obj


def _run(args, env, log, cwd=LAB):
    t0 = time.time()
    r = subprocess.run([sys.executable] + args, cwd=cwd, env=env, capture_output=True, text=True, timeout=240)
    log.append(dict(cmd=' '.join(Path(a).name if '/' in a else a for a in args), seconds=round(time.time() - t0, 1), ok=r.returncode == 0,
                    err=None if r.returncode == 0 else (r.stderr.strip().splitlines() or ['?'])[-1][:300]))
    return r.returncode == 0


def _latest(pattern):
    f = sorted(glob.glob(pattern), key=os.path.getmtime)
    return json.load(open(f[-1])) if f else None


MIN_ENGINE_BARS = 60          # fewer bars than this (the yearly frame: ~11 since 2016): a plain candle chart, no pattern engines


def plain_chart(sym, label, b, path, partial):
    """Candles in the lab charts' colours, each labelled with its % change; for frames too short for the pattern engines."""
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    BG, GRID, TXT, UP, DN = '#22262f', '#343a46', '#c9ced8', '#2fbf71', '#f0525a'
    fig, ax = plt.subplots(figsize=(8.8, 5.4), dpi=250, facecolor=BG)
    ax.set_facecolor(BG)
    for sp in ax.spines.values():
        sp.set_color(GRID)
    n = len(b)
    for i, r in b.iterrows():
        col = UP if r.c >= r.o else DN
        ax.plot([i, i], [r.l, r.h], color=col, lw=1.2, zorder=2)
        ax.add_patch(matplotlib.patches.Rectangle((i - 0.32, min(r.o, r.c)), 0.64, max(abs(r.c - r.o), 1e-9), color=col, zorder=3,
                                                  fill=True, alpha=0.55 if (partial and i == n - 1) else 1))
        if i > 0:
            ch = 100 * (r.c / b.c.iloc[i - 1] - 1)
            ax.text(i, r.h, f'{ch:+.0f}%', color=col, fontsize=7.5, ha='center', va='bottom')
    ax.set_xticks(range(n)); ax.set_xticklabels([str(x) + (' (so far)' if partial and i == n - 1 else '') for i, x in enumerate(b.date)],
                                                 color=TXT, fontsize=7.5, rotation=0)
    ax.tick_params(colors=TXT, labelsize=7.5); ax.yaxis.tick_right(); ax.grid(color=GRID, lw=0.5, ls=':')
    lo, hi = float(b.l.min()), float(b.h.max()); ax.set_ylim(lo - 0.05 * (hi - lo), hi + 0.12 * (hi - lo)); ax.set_xlim(-0.7, n - 0.3)
    ax.axhline(float(b.c.iloc[-1]), color='#f2c94c', lw=0.8, ls='--')
    fig.text(0.04, 0.95, f'{sym} {label}: {b.date.iloc[0]} to {b.date.iloc[-1]}', color='white', fontsize=12, weight='bold')
    fig.text(0.04, 0.905, f'C {b.c.iloc[-1]:.2f}   high {hi:.2f} ({b.date.iloc[int(b.h.idxmax())]})   low {lo:.2f} ({b.date.iloc[int(b.l.idxmin())]})'
             '   history from 2016: too few candles for the pattern engines', color=TXT, fontsize=7.5)
    fig.subplots_adjust(left=0.03, right=0.92, top=0.86, bottom=0.08)
    fig.savefig(path, dpi=250, facecolor=BG); plt.close(fig)


def one_frame(sym, k, label, show, bars, out, log):
    d = out / k; d.mkdir(parents=True, exist_ok=True)
    b = bars.reset_index(drop=True)
    if len(b) < MIN_ENGINE_BARS:
        (d / 'slides').mkdir(exist_ok=True)
        f = d / 'slides' / f'{sym}_plain.png'
        now = pd.Timestamp.now(tz=ET)
        plain_chart(sym, label, b, f, bool(b.end.iloc[-1] > now))
        rows = [dict(date=str(r.date), o=float(r.o), h=float(r.h), l=float(r.l), c=float(r.c),
                     chg_pct=round(100 * (r.c / b.c.iloc[i - 1] - 1), 2) if i else None) for i, r in b.iterrows()]
        hi, lo, c = float(b.h.max()), float(b.l.min()), float(b.c.iloc[-1])
        res = dict(lab=None, libs=None, agreement=[], price_map=[], confluence=[], last_bars=rows[-6:], all_bars=rows,
                   range=dict(high=hi, high_at=str(b.date.iloc[int(b.h.idxmax())]), low=lo, low_at=str(b.date.iloc[int(b.l.idxmin())]),
                              from_high_pct=round(100 * (c / hi - 1), 2), from_low_pct=round(100 * (c / lo - 1), 2),
                              position_pct=round(100 * (c - lo) / (hi - lo), 1) if hi > lo else None),
                   note=f'{len(b)} candles (history from 2016): too few for the pattern engines, which need {MIN_ENGINE_BARS}+')
        return res, {'lab': str(f)}
    standin = [(STANDIN0 + dt.timedelta(days=i)).isoformat() for i in range(len(b))]
    dm = dict(zip(standin, b.date.astype(str)))
    (d / 'map.json').write_text(json.dumps(dm))
    feed = b[['o', 'h', 'l', 'c', 'v']].copy(); feed.insert(0, 'date', standin)
    feed.to_csv(d / 'bars.csv', index=False)
    env = dict(os.environ, PS_DATEMAP=str(d / 'map.json'), PS_TF_LABEL=label, MPLBACKEND='Agg')
    n = min(show, len(b))
    flog = []
    _run(['tools/pattern_chart.py', sym, str(n), str(d), '--csv', str(d / 'bars.csv')], env, flog)
    _run(['tools/pattern_libs_chart.py', sym, str(n), str(d), '--csv', str(d / 'bars.csv'), '--libs', LIBS], env, flog)
    for x in flog:
        x['tf'] = k
    log.extend(flog)
    lab = _latest(str(d / f'{sym}_patterns_*.json'))
    libs = _latest(str(d / f'{sym}_libs_*.json'))
    try:
        SR.crop_for_slides(d, sym)
    except Exception as e:
        log.append(dict(tf=k, cmd='crop', ok=False, err=f'{type(e).__name__}: {e}'[:200]))
    feed_l = feed.copy()
    close = float(b.c.iloc[-1])
    atr = (lab or {}).get('atr14') or (libs or {}).get('atr')
    pm = SR.price_map(close, lab, libs) if (lab or libs) else []
    res = dict(lab=lab, libs=libs, agreement=SR.agreement(libs), price_map=pm,
               confluence=SR.confluence(pm, atr, close), last_bars=SR.last_sessions(feed_l, lab, libs))
    res = unmask(res, dm)
    img = {}
    for f in glob.glob(str(d / 'slides' / f'{sym}_*.png')):
        kind = 'libs' if '_libs_' in Path(f).name else 'lab'
        img[kind] = f
    return res, img


SLOTS_IN = {'30m': 13, '1h': 7, '4h': 2}


def _slot_noise(r, rs, S, N, start, seed=268):
    """EXP-0322 slot baseline: N driftless returns whose j-th comes from slot (start + j) mod S (slot means removed)."""
    rng = np.random.default_rng(seed + 1000 * start); s = np.empty((TS.NULL_DRAWS, N))
    pools = {q: r[rs == q] - r[rs == q].mean() for q in range(S)}
    for j in range(N):
        p = pools[(start + j) % S]; s[:, j] = p[rng.integers(0, len(p), TS.NULL_DRAWS)]
    return np.abs(s.sum(1)) / np.abs(s).sum(1), s.sum(1)


def _readings_slot(c, slots, N, S, cache):
    """The lab's two readings (D-324) with slot-respecting noise: thresholds depend on the window's starting slot."""
    lc = np.log(c.to_numpy(float)); r = np.diff(lc); rs = slots[1:]
    er, net = TS.er_series(lc, N)
    start = np.roll(slots, N - 1)                                  # slot of the window's first return
    th = {}
    for q in range(S):
        if (N, q) not in cache:
            cache[(N, q)] = _slot_noise(r, rs, S, N, q)
        e0, n0 = cache[(N, q)]
        th[q] = (np.quantile(e0, TS.Q_LO), np.quantile(e0, TS.Q_HI), np.quantile(n0, TS.Q_LO), np.quantile(n0, TS.Q_HI))
    T = np.array([th[int(q)] for q in start])
    ok = np.isfinite(er) & np.isfinite(net)
    path = np.where(~ok, 'n/a', np.where(er >= T[:, 1], 'smooth', np.where(er <= T[:, 0], 'choppy', 'normal')))
    drc = np.where(~ok, 'n/a', np.where(net >= T[:, 3], 'UP', np.where(net <= T[:, 2], 'DOWN', 'FLAT')))
    ers = np.where(~ok, 'n/a', np.where(path == 'smooth', np.where(net > 0, 'TREND UP', 'TREND DOWN'),
                                         np.where(path == 'choppy', 'MEAN-REVERTING', 'NEUTRAL')))
    L = pd.Series(lc); mm = L.rolling(N).mean().to_numpy(); sd = L.rolling(N).std(ddof=0).to_numpy()
    with np.errstate(invalid='ignore', divide='ignore'):
        z = np.where(sd > 0, (lc - mm) / sd, 0.0)
    F = pd.DataFrame({'c': c.to_numpy(float), 'er': er, 'net': net, 'z': z, 'er_state': ers, 'path': path, 'direction': drc},
                     index=c.index)
    F['state'] = np.where(ok, F.direction + ', ' + F.path, 'n/a')
    q = int(start[-1]); e0, n0 = cache[(N, q)]
    return F, e0, n0, dict(er_lo=th[q][0], er_hi=th[q][1], net_lo=th[q][2], net_hi=th[q][3])


def _without_largest_slot(c, slots, N, S):
    """(direction, path) of the last window with its largest bar return removed; noise of the remaining N-1 slots."""
    lc = np.log(c.to_numpy(float)); r = np.diff(lc); rs = slots[1:]
    w = r[-N:]; ws = rs[-N:]; i = int(np.argmax(np.abs(w))); rest = np.delete(w, i); keep = np.delete(ws, i)
    net = float(rest.sum()); er = abs(net) / float(np.abs(rest).sum())
    rng = np.random.default_rng(268); s = np.empty((TS.NULL_DRAWS, N - 1))
    pools = {q: r[rs == q] - r[rs == q].mean() for q in range(S)}
    for j, q in enumerate(keep):
        p = pools[int(q)]; s[:, j] = p[rng.integers(0, len(p), TS.NULL_DRAWS)]
    e0 = np.abs(s.sum(1)) / np.abs(s).sum(1); n0 = s.sum(1)
    path = 'smooth' if er >= np.quantile(e0, TS.Q_HI) else ('choppy' if er <= np.quantile(e0, TS.Q_LO) else 'normal')
    d = 'UP' if net >= np.quantile(n0, TS.Q_HI) else ('DOWN' if net <= np.quantile(n0, TS.Q_LO) else 'FLAT')
    return d, path


def one_slot(c, slots, N, tf):
    """TS._one with the EXP-0322 slot baseline: the same fields, words and confidence rule."""
    S = SLOTS_IN[tf]; cache = {}
    F, er0, net0, th = _readings_slot(c, slots, N, S, cache); row = F.iloc[-1]
    er_pct = float(100 * (er0 <= row.er).mean()); net_pct = float(100 * (net0 <= row.net).mean())
    near = [_readings_slot(c, slots, n, S, {})[0].iloc[-1] for n in TS.NEIGHBOURS[tf] if len(c) > n + 2]
    st_d = float(np.mean([x.direction == row.direction for x in near])) if near else np.nan
    st_p = float(np.mean([x.path == row.path for x in near])) if near else np.nan
    wd, wp = _without_largest_slot(c, slots, N, S)
    cd, md = TS._word(row.direction, net_pct, st_d, wd == row.direction, 'UP', 'DOWN')
    cp, mp = TS._word(row.path, er_pct, st_p, wp == row.path, 'smooth', 'choppy')
    pc = lambda x: float(100 * (np.exp(x) - 1))
    spell = int((F.state[::-1] == row.state).cumprod().sum())
    return dict(bar_date=c.index[-1], window_start=c.index[-N - 1] if len(c) > N else None, state=row.state, bars_in_state=spell,
                direction=dict(label=row.direction, net_move_pct=pc(row.net), noise_percentile=net_pct, up_if_at_least_pct=pc(th['net_hi']),
                               down_if_at_most_pct=pc(th['net_lo']), confidence=cd, margin_pct_points=md, same_nearby_windows=st_d,
                               holds_without_biggest_bar=bool(wd == row.direction)),
                path=dict(label=row.path, er=float(row.er), noise_percentile=er_pct, smooth_if_er_at_least=th['er_hi'],
                          choppy_if_er_at_most=th['er_lo'], confidence=cp, margin_pct_points=mp, same_nearby_windows=st_p,
                          holds_without_biggest_bar=bool(wp == row.path)),
                er_state=TS.DISPLAY[row.er_state], net_move_pct=pc(row.net), er=float(row.er), er_noise_percentile=er_pct,
                threshold_low=th['er_lo'], threshold_high=th['er_hi'], z_from_window_mean=float(row.z))


def trend(k, win, nb, bars, now, split=None):
    done = bars[bars.end <= now]
    closes = done.c.to_numpy(float)
    if split and k in ('1D', '1W', '1M', '1Y'):            # the close of each bar's last session, split-adjusted only
        closes = np.array([split.get(x, np.nan) for x in done.last_session.astype(str)])
        if np.isnan(closes).any():
            closes = done.c.to_numpy(float)
    if k in BASELINE and 'cs' in done and done.cs.notna().all():
        closes = done.cs.to_numpy(float)
    c = pd.Series(closes, index=done.date.astype(str).to_numpy())
    N = win
    if N is None:
        N = TS.DEFAULT_N[k[1]]                  # the lab's windows: daily 20, weekly 13, monthly 6
    TS.NEIGHBOURS[k] = tuple(nb)
    if len(c) < N + 3:
        return dict(timeframe=k, window_bars=N, state='n/a', note=f'only {len(c)} completed bars (needs {N + 3})')
    if BASELINE.get(k) == 'slot':
        info = one_slot(c, done.slot.to_numpy(int), N, k)
    else:
        info = TS._one(c, N, k)
    info = json.loads(json.dumps(info, default=lambda o: o.item() if hasattr(o, 'item') else str(o)))
    info.update(timeframe=k, window_bars=N, completed_bars=int(len(c)), baseline=BASELINE.get(k, 'iid'))
    return info


def main():
    sym, out = sys.argv[1].upper(), Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    t0 = time.time(); now = pd.Timestamp.now(tz=ET)
    log = []
    F = frames(sym, now)
    R = dict(symbol=sym, made_at=now.isoformat(), engine='mtf v1', frames=[])
    imgs = {}
    jobs = [(k, label, show, win, nb) for k, label, show, win, nb in TFS if k in F and len(F[k]) >= 2]
    workers = max(1, min(int(os.environ.get('PS_WORKERS', os.cpu_count() or 1)), 4))
    with ThreadPoolExecutor(workers) as ex:
        futs = {k: ex.submit(one_frame, sym, k, label, show, F[k], out, log) for k, label, show, win, nb in jobs}
        for k, label, show, win, nb in jobs:
            b = F[k]
            try:
                res, img = futs[k].result()
            except Exception as e:
                log.append(dict(tf=k, cmd='frame', ok=False, err=f'{type(e).__name__}: {e}'[:300])); res, img = {}, {}
            try:
                ts = trend(k, win, nb, b, now, F.get('_split'))
            except Exception as e:
                ts = dict(timeframe=k, state='n/a', note=f'{type(e).__name__}: {e}'[:200])
            last = b.iloc[-1]
            fr = dict(key=k, label=label, bars=int(len(b)), shown=int(min(show, len(b))), first=str(b.date.iloc[max(0, len(b) - show)]),
                      last=str(last.date), close=float(last.c), last_partial=bool(last.end > now),
                      chg_pct=round(100 * (float(last.c) / float(b.c.iloc[-2]) - 1), 2) if len(b) > 1 else None,
                      trend=ts, **res)
            R['frames'].append(fr)
            for kind, f in img.items():
                imgs[f'{k}_{kind}'] = f
    R['log'] = log
    R['seconds'] = round(time.time() - t0, 1)
    (out / 'mtf.json').write_text(json.dumps(R, default=str))
    (out / 'images.json').write_text(json.dumps(imgs))
    print(json.dumps(dict(seconds=R['seconds'], frames=[f['key'] for f in R['frames']], images=sorted(imgs),
                          failed=[x for x in log if not x['ok']])))


if __name__ == '__main__':
    main()

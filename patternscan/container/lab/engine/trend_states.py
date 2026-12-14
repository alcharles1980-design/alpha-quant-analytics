"""Trend / momentum and mean-reverting states on daily, weekly and monthly bars (Albert, 5 Dec 2026 20:18 ET; EXP-0268; D-324).

Each window gets two readings, both judged against driftless random paths built from the stock's own moves (all its returns to
the date, average removed, drawn at random with replacement, 20,000 paths):
  DIRECTION = where the window ended: UP when the net move is at or above the 80th percentile of where the random paths end,
              DOWN at or below the 20th, FLAT in between (so a big move counts even when the swings along the way were wide);
  PATH      = how direct the route was, by the Kaufman efficiency ratio (ER = |net move| / total path, 0 to 1): smooth at or
              above the random paths' 80th percentile of ER, choppy at or below the 20th, normal in between.
The state is 'DIRECTION, path' (e.g. 'UP, choppy'). The EXP-0268 label from ER alone (TREND UP / TREND DOWN / RANGE (choppy) /
NEUTRAL) is kept as er_state: it called big moves made with wide swings NEUTRAL (about 1 window in 6 for AMZN, 2016-26), which
is why the direction reading was added (Albert, 5 Dec 2026 21:51 ET; D-324). Each timeframe uses its own completed bars (weekly
= last daily close of each calendar week, monthly = of each calendar month). These are descriptions of the last window: EXP-0268
found no forecast value for the ER states (see CAL_FILE); the two-reading states have not been tested for forecast value.

    python -m engine.trend_states classify AMZN [YYYY-MM-DD] [--json]     current states (daily, weekly, monthly)
    python -m engine.trend_states history AMZN D|W|M [N_BARS]              recent states of one timeframe
Market data: Alpaca SIP daily bars (AQA's Algo Trader Plus key, GET only, never printed). Research tool; no orders."""
import os, sys, json, time, argparse
from pathlib import Path
import numpy as np, pandas as pd, requests

ROOT = Path(__file__).resolve().parents[1]
CAL_FILE = ROOT / 'engine' / 'trend_states_cal.json'
DATA, TRADE = 'https://data.alpaca.markets', 'https://paper-api.alpaca.markets'
TF_NAMES = {'D': 'daily', 'W': 'weekly', 'M': 'monthly'}
DEFAULT_N = {'D': 20, 'W': 13, 'M': 6}          # replaced by the calibrated windows in CAL_FILE when present
Q_LO, Q_HI, NULL_DRAWS = 0.20, 0.80, 20_000


def _headers():
    e = {}
    p = Path(os.path.expanduser('~/.config/alpaca/paper.env'))
    if p.exists():
        for line in p.read_text().splitlines():
            if '=' in line and not line.strip().startswith('#'):
                k, v = line.split('=', 1); e[k.strip()] = v.strip().strip('"').strip("'")
    e.update({k: v for k, v in os.environ.items() if k.startswith('APCA_')})
    kid = e.get('APCA_DATA_KEY_ID') or e.get('APCA_API_KEY_ID'); sec = e.get('APCA_DATA_SECRET_KEY') or e.get('APCA_API_SECRET_KEY')
    if not kid or not sec:
        sys.exit('No Alpaca key (~/.config/alpaca/paper.env); see docs/RESOURCES.md')
    return {'APCA-API-KEY-ID': kid, 'APCA-API-SECRET-KEY': sec}


def _get(base, path, params, item=None):
    H = _headers(); out, p = [], dict(params)
    while True:
        for k in range(8):
            try:
                r = requests.get(base + path, headers=H, params=p, timeout=60)
            except requests.RequestException:
                time.sleep(1.5 * (k + 1)); continue
            if r.status_code in (429, 500, 502, 503, 504):
                time.sleep(1.5 * (k + 1)); continue
            break
        r.raise_for_status(); j = r.json()
        if item is None:
            return j
        out.append(j.get(item) or {})
        tok = j.get('next_page_token')
        if not tok:
            return out
        p['page_token'] = tok


def fetch_daily(sym, start='2016-01-01', end=None):
    """Split-adjusted SIP daily bars (regular-session OHLC), one row per session: date, o, h, l, c, v."""
    end = end or pd.Timestamp.now(tz='America/New_York').strftime('%Y-%m-%d')
    rows = []
    for page in _get(DATA, '/v2/stocks/bars', {'symbols': sym, 'timeframe': '1Day', 'start': start,
                                               'end': (pd.Timestamp(end) + pd.Timedelta(days=1)).strftime('%Y-%m-%d'),
                                               'adjustment': 'split', 'feed': 'sip', 'limit': 10000}, 'bars'):
        for b in page.get(sym, []):
            rows.append((b['t'][:10], b['o'], b['h'], b['l'], b['c'], b['v']))
    D = pd.DataFrame(rows, columns=['date', 'o', 'h', 'l', 'c', 'v']).drop_duplicates('date')
    return D[D.date <= end].sort_values('date').reset_index(drop=True)


def calendar_full(start='2015-12-01', end='2027-12-31'):
    """Market calendar rows: date, open, close (early closes included)."""
    return [dict(date=c['date'], open=c['open'], close=c['close']) for c in _get(TRADE, '/v2/calendar', {'start': start, 'end': end})]


def calendar(start='2015-12-01', end='2027-12-31'):
    return [c['date'] for c in calendar_full(start, end)]


def last_complete_session(cal_full, now=None):
    """The latest session whose close has passed (a session still trading is not complete)."""
    now = now or pd.Timestamp.now(tz='America/New_York')
    done = [c['date'] for c in cal_full if pd.Timestamp(f"{c['date']} {c['close']}", tz='America/New_York') <= now]
    return done[-1]


def bars(daily, tf, sessions=None, asof=None, include_partial=False):
    """Closes of one timeframe, completed bars only. D = sessions; W / M = last session of each calendar week / month.
    A week or month is complete when asof (default: the last daily row) is its last trading session (needs `sessions`, the
    market calendar); without a calendar the last week / month in the data is treated as complete only if asof is its last
    row and the next calendar day starts a new period (Friday, or the month's last weekday)."""
    d = daily[['date', 'c']].copy(); d['dt'] = pd.to_datetime(d.date)
    asof = asof or d.date.iloc[-1]
    d = d[d.date <= asof]
    if tf == 'D':
        return d.set_index('date').c
    key = d.dt.dt.to_period('W-FRI') if tf == 'W' else d.dt.dt.to_period('M')
    g = d.groupby(key).agg(date=('date', 'last'), c=('c', 'last'))
    last_key = g.index[-1]
    if sessions is not None:
        s = pd.Series(pd.to_datetime([x for x in sessions]))
        sk = s.dt.to_period('W-FRI') if tf == 'W' else s.dt.to_period('M')
        period_last = s[sk == last_key].max().strftime('%Y-%m-%d')
        complete = asof >= period_last
    else:
        nxt = pd.Timestamp(asof) + pd.Timedelta(days=1)
        nk = nxt.to_period('W-FRI') if tf == 'W' else nxt.to_period('M')
        complete = nk != last_key
    if not complete and not include_partial:
        g = g.iloc[:-1]
    out = g.set_index('date').c
    out.attrs['last_complete'] = bool(complete)
    return out


def er_series(logc, N):
    """Kaufman ER and net move over the N bars ending at each bar (NaN until N bars of history)."""
    r = np.diff(logc, prepend=np.nan)
    net = logc - np.roll(logc, N); net[:N] = np.nan
    path = pd.Series(np.abs(r)).rolling(N).sum().to_numpy().copy(); path[:N] = np.nan
    with np.errstate(invalid='ignore', divide='ignore'):
        er = np.abs(net) / path
    return er, net


def null_er(returns, N, draws=NULL_DRAWS, seed=268, demean=False):
    """ER of N returns drawn at random with replacement from `returns` (prices in random order). demean=True removes the
    average return first, so a 'trend' must beat driftless noise (the classifier's setting since the EXP-0268 review;
    the registered EXP-0268 tests used demean=False)."""
    x = np.asarray(returns, float); x = x[np.isfinite(x)]
    if demean:
        x = x - x.mean()
    rng = np.random.default_rng(seed); s = x[rng.integers(0, len(x), (draws, N))]
    return np.abs(s.sum(1)) / np.abs(s).sum(1)


def null_net(returns, N, draws=NULL_DRAWS, seed=268):
    """Net log move of N returns drawn at random with replacement from `returns`, average removed: where a driftless random path
    made of the stock's own moves ends. Same draws as null_er(..., demean=True) with the same seed (D-324)."""
    x = np.asarray(returns, float); x = x[np.isfinite(x)]; x = x - x.mean()
    rng = np.random.default_rng(seed)
    return x[rng.integers(0, len(x), (draws, N))].sum(1)


def null_thresholds(returns, N, draws=NULL_DRAWS, seed=268, demean=False):
    """ER quantiles (20th, 80th) under random order."""
    er = null_er(returns, N, draws, seed, demean)
    return float(np.quantile(er, Q_LO)), float(np.quantile(er, Q_HI))


def states(closes, N, q_lo, q_hi):
    """Per bar: ER, NET, z (distance from the window mean in standard deviations of log price) and the state."""
    logc = np.log(closes.to_numpy(float))
    er, net = er_series(logc, N)
    L = pd.Series(logc)
    m = L.rolling(N).mean().to_numpy(); sd = L.rolling(N).std(ddof=0).to_numpy()
    with np.errstate(invalid='ignore', divide='ignore'):
        z = np.where(sd > 0, (logc - m) / sd, 0.0)
    st = np.where(~np.isfinite(er), 'n/a', np.where(er >= q_hi, np.where(net > 0, 'TREND UP', 'TREND DOWN'),
                                                     np.where(er <= q_lo, 'MEAN-REVERTING', 'NEUTRAL')))
    return pd.DataFrame({'c': closes.to_numpy(float), 'er': er, 'net': net, 'z': z, 'state': st}, index=closes.index)


DISPLAY = {'MEAN-REVERTING': 'RANGE (choppy)', 'TREND UP': 'TREND UP', 'TREND DOWN': 'TREND DOWN', 'NEUTRAL': 'NEUTRAL', 'n/a': 'n/a'}
NEIGHBOURS = {'D': (10, 15, 20, 30, 40, 60), 'W': (6, 9, 13, 18, 26), 'M': (6, 9, 12, 18, 24)}
UNIT = {'D': 'session', 'W': 'week', 'M': 'month'}
MARKET = 'QQQ'


def load_cal(sym):
    if CAL_FILE.exists():
        return json.loads(CAL_FILE.read_text()).get(sym.upper())
    return None


def _state(closes, N):
    """State of the last bar with drift-free noise thresholds from all returns of `closes`; also the noise ER sample."""
    r = np.diff(np.log(closes.to_numpy(float)))
    er0 = null_er(r, N, demean=True); q_lo, q_hi = float(np.quantile(er0, Q_LO)), float(np.quantile(er0, Q_HI))
    S = states(closes, N, q_lo, q_hi)
    return S, er0, q_lo, q_hi


def _without_largest(closes, N):
    """State of the last window with its largest absolute bar return removed (N-1 returns, drift-free N-1 thresholds)."""
    r = np.diff(np.log(closes.to_numpy(float)))
    w = r[-N:]; k = int(np.argmax(np.abs(w))); rest = np.delete(w, k)
    er = abs(rest.sum()) / np.abs(rest).sum()
    q_lo, q_hi = null_thresholds(r, N - 1, demean=True)
    return ('TREND UP' if rest.sum() > 0 else 'TREND DOWN') if er >= q_hi else ('MEAN-REVERTING' if er <= q_lo else 'NEUTRAL')


def _confidence(state, pct, stable, survives):
    margin = pct - 80 if state.startswith('TREND') else (20 - pct if state == 'MEAN-REVERTING' else min(pct - 20, 80 - pct))
    if stable < 0.5 or not survives:
        word = 'fragile'
    elif stable >= 0.67 and margin >= 5:
        word = 'firm'
    else:
        word = 'moderate'
    return word, float(margin)


PATH_WORD = {'TREND UP': 'smooth', 'TREND DOWN': 'smooth', 'NEUTRAL': 'normal', 'MEAN-REVERTING': 'choppy', 'n/a': 'n/a'}


def _readings(closes, N):
    """Per bar the two readings (D-324): direction (UP / DOWN / FLAT: the net move against where driftless random paths of the
    stock's own moves end) and path (smooth / normal / choppy: the ER against the same paths); state = 'DIRECTION, path';
    er_state = the EXP-0268 ER label. Thresholds from all returns of `closes`. Returns (frame, er noise, net noise, thresholds)."""
    S, er0, q_lo, q_hi = _state(closes, N)
    r = np.diff(np.log(closes.to_numpy(float))); net0 = null_net(r, N)
    n_lo, n_hi = float(np.quantile(net0, Q_LO)), float(np.quantile(net0, Q_HI))
    S = S.rename(columns={'state': 'er_state'})
    ok = np.isfinite(S.er.to_numpy(float)) & np.isfinite(S.net.to_numpy(float))
    S['path'] = np.where(ok, S.er_state.map(PATH_WORD), 'n/a')
    S['direction'] = np.where(~ok, 'n/a', np.where(S.net >= n_hi, 'UP', np.where(S.net <= n_lo, 'DOWN', 'FLAT')))
    S['state'] = np.where(ok, S.direction + ', ' + S.path, 'n/a')
    return S, er0, net0, dict(er_lo=q_lo, er_hi=q_hi, net_lo=n_lo, net_hi=n_hi)


def _without_largest2(closes, N):
    """(direction, path) of the last window with its largest absolute bar return removed (N-1 returns, N-1 thresholds)."""
    r = np.diff(np.log(closes.to_numpy(float)))
    w = r[-N:]; k = int(np.argmax(np.abs(w))); rest = np.delete(w, k)
    net = float(rest.sum()); er = abs(net) / float(np.abs(rest).sum())
    er0 = null_er(r, N - 1, demean=True); net0 = null_net(r, N - 1)
    path = 'smooth' if er >= np.quantile(er0, Q_HI) else ('choppy' if er <= np.quantile(er0, Q_LO) else 'normal')
    d = 'UP' if net >= np.quantile(net0, Q_HI) else ('DOWN' if net <= np.quantile(net0, Q_LO) else 'FLAT')
    return d, path


def _word(label, pct, stable, survives, hi, lo):
    """Confidence of one reading: margin (percentile points from the nearest cut-off), agreement of nearby windows and whether
    it holds without the biggest bar; the same rule as the EXP-0268 confidence word."""
    margin = pct - 100 * Q_HI if label == hi else (100 * Q_LO - pct if label == lo else min(pct - 100 * Q_LO, 100 * Q_HI - pct))
    if stable < 0.5 or not survives:
        return 'fragile', float(margin)
    return ('firm' if stable >= 0.67 and margin >= 5 else 'moderate'), float(margin)


def _one(c, N, tf):
    S, er0, net0, th = _readings(c, N); row = S.iloc[-1]
    er_pct = float(100 * (er0 <= row.er).mean()); net_pct = float(100 * (net0 <= row.net).mean())
    near = [_readings(c, n)[0].iloc[-1] for n in NEIGHBOURS[tf] if len(c) > n + 2]
    st_d = float(np.mean([x.direction == row.direction for x in near])) if near else np.nan
    st_p = float(np.mean([x.path == row.path for x in near])) if near else np.nan
    wd, wp = _without_largest2(c, N)
    cd, md = _word(row.direction, net_pct, st_d, wd == row.direction, 'UP', 'DOWN')
    cp, mp = _word(row.path, er_pct, st_p, wp == row.path, 'smooth', 'choppy')
    pc = lambda x: float(100 * (np.exp(x) - 1))
    spell = int((S.state[::-1] == row.state).cumprod().sum())
    return dict(bar_date=c.index[-1], window_start=c.index[-N - 1] if len(c) > N else None, state=row.state, bars_in_state=spell,
                direction=dict(label=row.direction, net_move_pct=pc(row.net), noise_percentile=net_pct, up_if_at_least_pct=pc(th['net_hi']),
                               down_if_at_most_pct=pc(th['net_lo']), confidence=cd, margin_pct_points=md, same_nearby_windows=st_d,
                               holds_without_biggest_bar=bool(wd == row.direction)),
                path=dict(label=row.path, er=float(row.er), noise_percentile=er_pct, smooth_if_er_at_least=th['er_hi'],
                          choppy_if_er_at_most=th['er_lo'], confidence=cp, margin_pct_points=mp, same_nearby_windows=st_p,
                          holds_without_biggest_bar=bool(wp == row.path)),
                er_state=DISPLAY[row.er_state], net_move_pct=pc(row.net), er=float(row.er), er_noise_percentile=er_pct,
                threshold_low=th['er_lo'], threshold_high=th['er_hi'], z_from_window_mean=float(row.z))


def classify(sym, asof=None, now=None):
    """Current state on each timeframe: completed bars only (a session still trading is left out; weeks and months count once
    their last session has closed), thresholds from drift-free noise on all returns up to the date; plus a provisional
    'so far' state for an unfinished session / week / month, the market's (QQQ) state and AMZN's state against QQQ."""
    sym = sym.upper(); cal = load_cal(sym) or {}
    cal_full = calendar_full(); sessions = [c['date'] for c in cal_full]
    live = asof is None
    if live:
        asof = last_complete_session(cal_full, now)
    today = (now or pd.Timestamp.now(tz='America/New_York')).strftime('%Y-%m-%d') if live else asof
    d_all = fetch_daily(sym, end=today); m_all = fetch_daily(MARKET, end=today)
    d = d_all[d_all.date <= asof]; m = m_all[m_all.date <= asof]
    out = dict(symbol=sym, asof=asof, last_close=float(d.c.iloc[-1]), market=MARKET,
               session_in_progress=bool(live and (d_all.date > asof).any()), timeframes={})
    for tf in ('D', 'W', 'M'):
        N = int(cal.get(tf, {}).get('N', DEFAULT_N[tf]))
        c = bars(d, tf, sessions, asof); mc = bars(m, tf, sessions, asof)
        info = dict(timeframe=TF_NAMES[tf], window_bars=N, **_one(c, N, tf))
        mk = _readings(mc, N)[0].iloc[-1]
        info['market_state'] = mk.state; info['market_net_move_pct'] = float(100 * (np.exp(mk.net) - 1))
        j = c.index.intersection(mc.index); rel = (c.loc[j] / mc.loc[j])
        vs = _readings(rel, N)[0].iloc[-1]
        info['vs_market_state'] = vs.state; info['vs_market_net_move_pct'] = float(100 * (np.exp(vs.net) - 1))
        # provisional: the bar still forming (today's session, this week, this month)
        cp = bars(d_all, tf, sessions, today, include_partial=True)
        if cp.index[-1] != c.index[-1]:
            p = _one(cp, N, tf)
            info['so_far'] = dict(through=d_all.date.iloc[-1], state=p['state'], net_move_pct=p['net_move_pct'],
                                  direction_percentile=p['direction']['noise_percentile'], direction_confidence=p['direction']['confidence'],
                                  path_percentile=p['path']['noise_percentile'], path_confidence=p['path']['confidence'])
        if cal.get(tf):
            # measured for the EXP-0268 ER label only; the two-reading states have no outcome history (not tested)
            info['what_followed_er_state'] = cal[tf].get('states', {}).get(next(k for k, v in DISPLAY.items() if v == info['er_state']))
            info['evidence'] = cal[tf].get('note')
        info['use'] = 'description of the last window, not a forecast'
        out['timeframes'][tf] = info
    return out


def _fmt(o):
    L = [f"{o['symbol']} trend states at the {o['asof']} close (last {o['last_close']:.2f})" +
         (" - a session is still trading: its bar is shown as 'so far' only" if o['session_in_progress'] else '')]
    for tf, t in o['timeframes'].items():
        u = UNIT[tf] + ('s' if t['bars_in_state'] != 1 else '')
        d_, p_ = t['direction'], t['path']
        hold = lambda r: 'holds' if r['holds_without_biggest_bar'] else 'does not hold'
        L.append(f"- {t['timeframe'].capitalize()} (last {t['window_bars']} {UNIT[tf]}s to {t['bar_date']}): {t['state']} for {t['bars_in_state']} {u}")
        L.append(f"    Direction {d_['label']}, {d_['confidence']}: moved {d_['net_move_pct']:+.1f}%, further up than {d_['noise_percentile']:.0f}% of driftless "
                 f"random paths (UP from {d_['up_if_at_least_pct']:+.1f}%, DOWN from {d_['down_if_at_most_pct']:+.1f}%; same on {d_['same_nearby_windows']:.0%} "
                 f"of nearby windows; {hold(d_)} without the biggest {UNIT[tf]})")
        L.append(f"    Path {p_['label']}, {p_['confidence']}: ER {p_['er']:.3f}, more direct than {p_['noise_percentile']:.0f}% of the random paths "
                 f"(smooth from {p_['smooth_if_er_at_least']:.3f}, choppy up to {p_['choppy_if_er_at_most']:.3f}; same on {p_['same_nearby_windows']:.0%} "
                 f"of nearby windows; {hold(p_)} without the biggest {UNIT[tf]})")
        L.append(f"    {o['market']}: {t['market_state']} ({t['market_net_move_pct']:+.1f}%); {o['symbol']} vs {o['market']}: {t['vs_market_state']} "
                 f"({t['vs_market_net_move_pct']:+.1f}%)")
        if 'so_far' in t:
            s_ = t['so_far']
            L.append(f"    So far (to {s_['through']}, unfinished {UNIT[tf]}): {s_['state']}, {s_['net_move_pct']:+.1f}% over the window")
        if t.get('what_followed_er_state'):
            L.append(f"    EXP-0268 label from ER alone: {t['er_state']}. {t['what_followed_er_state']}")
        if t.get('evidence'):
            L.append(f"    {t['evidence']}")
    L.append('These are descriptions of the last window, not forecasts.')
    return '\n'.join(L)


def main():
    ap = argparse.ArgumentParser(); sub = ap.add_subparsers(dest='cmd', required=True)
    a = sub.add_parser('classify'); a.add_argument('sym'); a.add_argument('date', nargs='?'); a.add_argument('--json', action='store_true')
    b = sub.add_parser('history'); b.add_argument('sym'); b.add_argument('tf', choices=['D', 'W', 'M']); b.add_argument('n', nargs='?', type=int, default=20)
    x = ap.parse_args()
    if x.cmd == 'classify':
        o = classify(x.sym, x.date)
        print(json.dumps(o, indent=1, default=str) if x.json else _fmt(o))
    else:
        sym = x.sym.upper(); cal = load_cal(sym) or {}; cal_full = calendar_full()
        asof = last_complete_session(cal_full); daily = fetch_daily(sym, end=asof)
        c = bars(daily, x.tf, [r['date'] for r in cal_full], asof); N = int(cal.get(x.tf, {}).get('N', DEFAULT_N[x.tf]))
        S = _readings(c, N)[0]; S['er_state'] = S.er_state.map(DISPLAY); S['net_pct'] = 100 * (np.exp(S.net) - 1)
        print(f'(thresholds from all returns to {asof}: in sample for older bars)')
        print(S[['c', 'net_pct', 'direction', 'er', 'path', 'state', 'er_state']].tail(x.n).round(3).to_string())


if __name__ == '__main__':
    main()

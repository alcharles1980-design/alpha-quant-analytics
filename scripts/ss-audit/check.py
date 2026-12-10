"""Audit of Stock Selection (v754): an independent recompute of every column from the column definitions, compared field by field
with the page's own row values (cap.js dump). Python's own reads: segmented_lists, Alpaca daily bars (split,spin-off, fetched here),
wholeday_ranges (the TABLE, not the rpc), wholeday_usual_cache, cached_regime_labels, market_universe_full, yahoo_ratings,
tipranks_cache, cached_earnings, earnings_crosscheck, rpc chop_read (v762: the page's choppiness fields from the lab's stored snapshot). Time-dependent live inputs (snapshot, latest trades / quotes, calendar) are the
page's own payloads of the pull its rows were built from. Keys in memory only; Alpaca GET only.
python3 check.py cap.json [--control]   (--control: plant errors in a copy of the page values; each must be reported)"""
import json, re, sys, math, statistics, collections, datetime as dt, requests
from zoneinfo import ZoneInfo
ET = ZoneInfo('America/New_York'); UTC = dt.timezone.utc
D = json.load(open(sys.argv[1])); CONTROL = '--control' in sys.argv
P = D['rows']; NOW_MS = D['liveAt']; NOW = dt.datetime.fromtimestamp(NOW_MS / 1000, UTC); NOW_ET = NOW.astimezone(ET)
TODAY = NOW_ET.date().isoformat()
from lib import APP, ROOT; src = open(APP).read()
SBU = re.search(r"var SB_URL='([^']+)'", src).group(1); SBK = re.search(r"var SB_KEY='([^']+)'", src).group(1)
H_ = {'apikey': SBK, 'Authorization': 'Bearer ' + SBK}
kv = {x['key']: x['value'] for x in requests.post(SBU + '/rest/v1/rpc/get_app_client_keys', headers={**H_, 'Content-Type': 'application/json'}, json={}).json()}
AH = {'APCA-API-KEY-ID': kv['alpaca_key'], 'APCA-API-SECRET-KEY': kv['alpaca_secret']}
def rest(path, params=None):
    out, a = [], 0
    while True:
        r = requests.get(SBU + '/rest/v1/' + path, headers={**H_, 'Range-Unit': 'items', 'Range': f'{a}-{a + 999}'}, params=params, timeout=90)
        r.raise_for_status(); j = r.json(); out += j
        if len(j) < 1000: return out
        a += 1000
def ts(s): return dt.datetime.fromisoformat(s.replace('Z', '+00:00')) if s else None
def ms(s): return ts(s).timestamp() * 1000 if s else None
def etd(s): return ts(s).astimezone(ET).date().isoformat()
def etmin(t): e = t.astimezone(ET); return e.hour * 60 + e.minute
def ddays(a, b): return (dt.date.fromisoformat(a) - dt.date.fromisoformat(b)).days
def add(d, n): return (dt.date.fromisoformat(d) + dt.timedelta(days=n)).isoformat()
def mean(x): return sum(x) / len(x) if x else None

# ---------------- the lists ----------------
INV_T = {'SOXS', 'SQQQ', 'RWM', 'PSQ', 'QID', 'NVD', 'SPDN'}
INV = re.compile(r'(^|[^a-z])(bear|inverse|ultrashort|proshares short|ultrapro short|\d+x short|short (qqq|s&p|russell|dow))([^a-z]|$)', re.I)
# v773: bond funds are left out too (the page's SS_BOND_T / SS_BOND, cycles/exclusions.py BOND_NAME)
BOND_T = {'AGG', 'BIL', 'BND', 'EMB', 'GOVT', 'HYG', 'IEF', 'LQD', 'MUB', 'SGOV', 'TLT', 'USHY', 'VCIT', 'VTEB'}
BOND = re.compile(r'(^|[^a-z])(i?bonds?|treasur(y|ies)|t-?bills?|munis?|municipal|tax-exempt|fixed income|floating rate|mortgage-backed|mbs|tips|inflation-protected|short maturity|ultra-short|(short|low|limited|intermediate|extended) duration|money market|clo|senior loan|bank loan|high yield)([^a-z]|$)', re.I)
def bondfund(x): n = x['name'] or ''; return x['ticker'] in BOND_T or (x.get('asset_type') in ('ETF', 'ETV', 'ETN', 'ETS') and bool(BOND.search(n)) and not re.search('equity', n, re.I) and not INV.search(n))
LS = rest('segmented_lists', {'select': 'list,list_order,rank_in_list,ticker,name,asset_type,adv20_notional,avg20_trades,snapshot_date', 'order': 'list_order,rank_in_list'})
band = {}; base = {}
for x in LS:
    if x['ticker'] in INV_T or INV.search(x['name'] or '') or bondfund(x): continue
    band[x['ticker']] = min(band.get(x['ticker'], 9), x['list_order'])
    base.setdefault(x['ticker'], x)
# v757: the page's own lists (cap.js OWN_OTHER / OWN_SHORT play the table): a name off the lists is worked out like a list name, with
# its name and type from market_universe_full, band 'Other' (in Other) or 'Not on a list', and no list snapshot figures
OWN = D.get('own') or {}
EXTRA = sorted({t for k in ('other', 'shortlist') for t in OWN.get(k, []) if t not in band})
if EXTRA:
    MX = {x['ticker']: x for x in rest('market_universe_full', {'select': 'ticker,name,type', 'ticker': 'in.(' + ','.join('"%s"' % x for x in EXTRA) + ')'})}
    for t in EXTRA:
        m = MX.get(t) or {}
        base[t] = {'name': m.get('name'), 'asset_type': m.get('type'), 'adv20_notional': None, 'avg20_trades': None, 'xBand': 'Other' if t in OWN.get('other', []) else 'Not on a list'}
TK = sorted(band) + EXTRA
LABEL = {1: '$10bn+', 2: '$5bn–10bn', 3: '$1bn–5bn', 4: '$500m–1bn'}
print('lists: snapshot', LS[0]['snapshot_date'], '| names', len(TK), '(of them off the lists: ' + (','.join(EXTRA) or 'none') + ') | page rows', len(P), '| bands', collections.Counter(band.values()))

# ---------------- daily bars, fetched here ----------------
END = TODAY if NOW_ET.hour < 20 else add(TODAY, 1)
end_iso = (dt.datetime.fromisoformat(END + 'T00:00:00').replace(tzinfo=ET) - dt.timedelta(minutes=1)).astimezone(UTC).strftime('%Y-%m-%dT%H:%M:%SZ')
start = add(END, -430)
RAW = collections.defaultdict(list)
for i in range(0, len(TK), 40):
    tok = None
    while True:
        p = dict(symbols=','.join(TK[i:i + 40]), timeframe='1Day', start=start + 'T00:00:00Z', end=end_iso, adjustment='split,spin-off', feed='sip', limit=10000)
        if tok: p['page_token'] = tok
        j = requests.get('https://data.alpaca.markets/v2/stocks/bars', headers=AH, params=p, timeout=120).json()
        for s, bl in (j.get('bars') or {}).items(): RAW[s] += bl
        tok = j.get('next_page_token')
        if not tok: break
HH = {}
for t in TK:
    bars = sorted((b for b in RAW.get(t, []) if etd(b['t']) < END), key=lambda b: b['t'])
    vs = sorted(b.get('v') or 0 for b in bars); med = vs[len(vs) // 2] if vs else 0; k0 = 0
    while k0 < len(bars) and med > 0 and (bars[k0].get('v') or 0) < 0.05 * med: k0 += 1
    bars = bars[k0:]
    HH[t] = {'d': [etd(b['t']) for b in bars], 'o': [b['o'] for b in bars], 'h': [b['h'] for b in bars], 'l': [b['l'] for b in bars], 'c': [b['c'] for b in bars],
             'v': [b.get('v') or 0 for b in bars], 'dv': [(b.get('v') or 0) * (b.get('vw') or b['c']) for b in bars], 'n': [b.get('n') or 0 for b in bars]}
# the page's own history against this one (the loader: pagination, ordering, the END filter, the leading-bar rule)
hd = 0
for t in TK:
    a, b = HH[t], D['hist'].get(t)
    if not b or a['d'] != b['d'] or any(abs(x - y) > 1e-9 * max(1, abs(x)) for k in ('o', 'h', 'l', 'c', 'v', 'dv', 'n') for x, y in zip(a[k], b[k])): hd += 1; print('  HIST DIFF', t, len(a['d']), b and len(b['d']))
print('history: names', len(TK), 'sessions', sum(len(HH[t]['d']) for t in TK), '| differs from the page', hd)

# ---------------- live inputs: the page's own payloads of the pull its rows came from ----------------
snaps, btr, bq, CAL = {}, {}, {}, {}
for x in sorted(D['rec'], key=lambda x: x['at']):
    if x['status'] != 200: continue
    j = json.loads(x['body']); path = x['path']
    if path.startswith('/v2/stocks/snapshots'): snaps.update(j.get('snapshots', j) if isinstance(j, dict) else {})
    elif path.startswith('/v2/stocks/trades/latest'): btr.update(j.get('trades') or {})
    elif path.startswith('/v2/stocks/quotes/latest'): bq.update(j.get('quotes') or {})
    elif path.startswith('/v2/calendar'):
        for c in j: CAL[c['date']] = c['close']
print('live payloads: snapshots', len(snaps), 'boats trades', len(btr), 'boats quotes', len(bq), 'calendar days', len(CAL))

# ---------------- other tables ----------------
WR = collections.defaultdict(list)
for x in rest('wholeday_ranges', {'select': 'ticker,session_date,c,wd_h,wd_l,raw_h,raw_l,wd_h_src,wd_l_src,wd_h_at,wd_l_at,pc', 'session_date': 'gte.' + add(TODAY, -45), 'order': 'ticker,session_date'}):
    WR[x['ticker']].append(x)
UC = rest('wholeday_usual_cache', {'select': '*', 'order': 'refreshed_at.desc'})
U = {}
if UC:
    lastref = UC[0]['refreshed_at']
    for x in UC:
        if x['refreshed_at'] == lastref: U[x['ticker']] = x
G = {x['ticker']: x for x in rest('cached_regime_labels', {'select': '*'})}
inl = lambda a: '(' + ','.join('"%s"' % x for x in a) + ')'
M = {}
for i in range(0, len(TK), 100): M.update({x['ticker']: x for x in rest('market_universe_full', {'select': 'ticker,type,market_cap,shares_outstanding,shares_as_of,updated_at', 'ticker': 'in.' + inl(TK[i:i + 100])})})
QS = TK + [t.replace('.', '-') for t in TK if '.' in t]
Y = {}
for i in range(0, len(QS), 100):
    for x in rest('yahoo_ratings', {'select': 'ticker,reco_key,reco_mean,strong_buy,buy,hold,sell,strong_sell,num_analysts,target_mean,target_low,target_high,fetched_at,earn_next_start,earn_next_est,earn_call_at,q_earn_ts', 'ticker': 'in.' + inl(QS[i:i + 100])}):
        Y[x['ticker'].replace('-', '.')] = x
TR = {}
for i in range(0, len(QS), 10):
    r = requests.get(SBU + '/rest/v1/tipranks_cache', headers=H_, params={'select': 'ticker,fetched_at,cons:data->consensuses,pt:data->ptConsensus', 'ticker': 'in.' + inl(QS[i:i + 10])}, timeout=60)
    r.raise_for_status()
    for x in r.json(): TR[x['ticker'].replace('-', '.')] = x
E = {}
for i in range(0, len(QS), 100): E.update({x['ticker']: x for x in rest('cached_earnings', {'select': '*', 'ticker': 'in.' + inl(QS[i:i + 100])})})
X = {}
for i in range(0, len(TK), 100): X.update({x['ticker']: x for x in rest('earnings_crosscheck', {'select': '*', 'ticker': 'in.' + inl(TK[i:i + 100])})})
print('tables: whole-day rows', sum(len(v) for v in WR.values()), '| usual', len(U), '| regime', len(G), '| mu', len(M), '| yahoo', len(Y), '| tipranks', len(TR), '| sec', len(E), '| xcheck', len(X))

FUND = {'ETF', 'ETV', 'ETN', 'ETS'}
def etclose_ms(d):
    hhmm = CAL.get(d, '16:00'); return dt.datetime.fromisoformat(d + 'T' + hhmm + ':00').replace(tzinfo=ET).timestamp() * 1000

# ---------------- choppiness (v762): rpc chop_read, the lab's snapshot per name ----------------
CPJ = requests.post(SBU + '/rest/v1/rpc/chop_read', headers={**H_, 'Content-Type': 'application/json'}, json={}, timeout=60).json()
CPR = {a[0]: a for a in (CPJ.get('rows') or [])}
def chop_expect(t, R):
    """Last session = the last finished one (today once complete, else the snapshot's yesterday); Previous day = the one before it;
    Current session = today (so far or complete), or the latest session when there is no session today; windows and across days as
    stored; Usual = the medians."""
    a = CPR.get(t); r = a[5] if a else None
    if not r: return
    T, Y, Pv = r['today'], r['yesterday'], r.get('aqa_prev')
    def put(k, o):
        if not o: return
        R[k] = o.get('chop'); R[k + 'E'] = o.get('eff'); R[k + 'O'] = o.get('ovl'); R[k + 'Ep'] = o.get('eff_pct'); R[k + 'Op'] = o.get('ovl_pct')
    done = T['status'] == 'complete'
    put('cpls', T if done else Y); R['cpLsDate'] = T['date'] if done else Y['date']
    pv = Y if done else Pv
    if pv: put('cpprev', pv); R['cpPrevDate'] = pv['date']
    if T['status'] == 'no session today': put('cpcs', Y); R['cpCsDate'] = Y['date']
    else:
        R['cpCsDate'] = T['date']
        if T.get('chop') is not None or T.get('eff') is not None: put('cpcs', T)
    for w in (20, 10, 5, 3):
        o = r['last'].get(str(w))
        if o: put(f'cp{w}', o); put(f'cpa{w}', o.get('across_days'))
    R['cpu'] = r['usual'].get('eff'); R['cpuO'] = r['usual'].get('ovl'); R['cpuN'] = r['usual'].get('sessions')
    # v768: the Overlap and Efficiency columns show the same stored figures (their page ranks are checked by oepage.js)
    for nk, src in (('20', 'cp20'), ('10', 'cp10'), ('5', 'cp5'), ('3', 'cp3'), ('prev', 'cpprev'), ('ls', 'cpls'), ('cs', 'cpcs'), ('a20', 'cpa20'), ('a10', 'cpa10'), ('a5', 'cpa5'), ('a3', 'cpa3')):
        R['ov' + nk] = R.get(src + 'O'); R['ef' + nk] = R.get(src + 'E')
    R['ovu'] = R['cpuO']; R['efu'] = R['cpu']
print('choppiness rows', len(CPR), 'run', (CPJ.get('meta') or {}).get('made'))

# ---------------- the expected row ----------------
def expect(t):
    R = {}; H = HH[t]; nH = len(H['c']); b = base[t]
    R['toplistO'] = band.get(t); R['toplist'] = LABEL[band[t]] if t in band else b['xBand']; R['name'] = b['name']
    R['adv20l'] = float(b['adv20_notional']) if b['adv20_notional'] is not None else None
    R['trades20l'] = float(b['avg20_trades']) if b['avg20_trades'] is not None else None
    sn = snaps.get(t) or {}; dB = sn.get('dailyBar'); pB = sn.get('prevDailyBar')
    dD = etd(dB['t']) if dB and dB.get('t') else None
    if dB and dD in H['d']:
        j = H['d'].index(dD); dB = {'t': dB['t'], 'o': H['o'][j], 'h': H['h'][j], 'l': H['l'][j], 'c': H['c'][j], 'v': H['v'][j], 'n': H['n'][j], 'dv': H['dv'][j]}
    elif dB: dB = dict(dB, dv=(dB.get('v') or 0) * (dB.get('vw') or dB['c']))
    S = list(H['d']); CL = list(H['c'])
    if dB and dD and (not S or dD > S[-1]): S.append(dD); CL.append(dB['c'])
    iD = S.index(dD) if dD in S else len(S) - 1
    prevC = CL[iD - 1] if iD > 0 else (pB['c'] if pB else None)
    # Last: the newer of the SIP latest trade and the Blue Ocean latest trade
    cands = []
    if sn.get('latestTrade') and sn['latestTrade'].get('p', 0) > 0: cands.append((ms(sn['latestTrade']['t']), sn['latestTrade']['p'], 'sip'))
    if btr.get(t) and btr[t].get('p', 0) > 0: cands.append((ms(btr[t]['t']), btr[t]['p'], 'boats'))
    trd = max(cands) if cands else None
    last = trd[1] if trd else (CL[-1] if CL else None)
    R['last'] = last; R['lastFeed'] = trd[2] if trd else None
    # Close: the latest official close before the last trade
    if trd and dD: close = CL[iD] if trd[0] >= etclose_ms(dD) else CL[iD - 1]
    elif not trd: close = CL[-1] if CL else None
    else: close = None
    R['close'] = close
    R['since'] = (last / close - 1) * 100 if trd and close else None
    if dB and prevC and prevC > 0:
        R['dayret'] = (dB['c'] / prevC - 1) * 100; R['open'] = dB['o']; R['hi'] = dB['h']; R['lo'] = dB['l']; R['hlDate'] = dD
        R['gap'] = (dB['o'] / prevC - 1) * 100; R['drange'] = (dB['h'] - dB['l']) / prevC * 100
        R['vol'] = dB['v']; R['dvol'] = dB['dv']; R['ntr'] = dB['n']; R['lsDate'] = dD
    qc = []
    if sn.get('latestQuote'): qc.append((ms(sn['latestQuote']['t']), sn['latestQuote'].get('bp', 0), sn['latestQuote'].get('ap', 0)))
    if bq.get(t): qc.append((ms(bq[t]['t']), bq[t].get('bp', 0), bq[t].get('ap', 0)))
    qc = [x for x in qc if x[1] > 0 or x[2] > 0]
    # v765 (Nasdaq 23/5): from 21:00 ET (the tape's feed, i.e. not 20:00-20:59 ET) the page shows the best of the SIP NBBO and Blue Ocean's
    # book when both are under 2 minutes old; otherwise the newest quote
    sq = sn.get('latestQuote') if sn else None; oq = bq.get(t)
    sipHour = NOW_ET >= dt.datetime(2026, 12, 6, 21, tzinfo=ET) and NOW_ET.hour != 20
    if qc and sq and oq and sipHour and NOW_MS - ms(sq['t']) < 120000 and NOW_MS - ms(oq['t']) < 120000:
        bb = max(sq.get('bp', 0) or 0, oq.get('bp', 0) or 0); aa = min([x for x in (sq.get('ap', 0), oq.get('ap', 0)) if x and x > 0] or [0])
        qc = [(max(ms(sq['t']), ms(oq['t'])), bb, aa)]
    if qc:
        q = max(qc); R['bid'] = q[1] if q[1] > 0 else None; R['ask'] = q[2] if q[2] > 0 else None
        R['spread'] = (q[2] - q[1]) / ((q[2] + q[1]) / 2) * 100 if q[1] > 0 and q[2] > 0 else None
    kT = iD if (dB and prevC and prevC > 0) else nH - 1
    kP = kT - 1
    for N in (252, 126, 63, 20, 5, 3):
        a = max(0, nH - N); hv = max(H['h'][a:]); lv = min(H['l'][a:])
        R[f'hi{N}'] = hv; R[f'lo{N}'] = lv
        R[f'hi{N}D'] = H['d'][a + H['h'][a:].index(hv)]; R[f'lo{N}D'] = H['d'][a + H['l'][a:].index(lv)]
        R[f'hl{N}N'] = nH - a if nH - a < N else None
        R[f'rg{N}W'] = (hv / lv - 1) * 100
    if 0 <= kP < nH: R['hip'] = H['h'][kP]; R['lop'] = H['l'][kP]; R['hlpDate'] = H['d'][kP]; R['rgpW'] = (R['hip'] / R['lop'] - 1) * 100
    if R.get('hi') is not None: R['rgtW'] = (R['hi'] / R['lo'] - 1) * 100
    ab = nab = 0
    for N in (3, 5, 10, 20, 50, 100, 200):
        m = mean(H['c'][-N:]) if nH >= N else None
        R[f'ma{N}'] = m; R[f'vs{N}'] = (last / m - 1) * 100 if m and last is not None else None
        if N >= 20 and m and last is not None: nab += 1; ab += last > m
    R['above'] = ab if nab == 4 else None
    iE = iD
    for N in (252, 126, 84, 63, 21, 20, 10, 5, 3): R[f'r{N}'] = (CL[iE] / CL[iE - N] - 1) * 100 if iE - N >= 0 else None
    R['rls'] = (CL[iE] / CL[iE - 1] - 1) * 100 if iE >= 1 else None; R['rlsDate'] = S[iE] if iE >= 1 else None
    R['rprev'] = (CL[iE - 1] / CL[iE - 2] - 1) * 100 if iE >= 2 else None; R['rprevDate'] = S[iE - 1] if iE >= 2 else None
    w = H['c'][-252:]; pk = max(w); lo = min(w)
    R['peak'] = pk; R['peakDate'] = H['d'][nH - len(w) + w.index(pk)]; R['prange'] = (pk / lo - 1) * 100
    R['frompeak'] = (last / pk - 1) * 100; R['fromlow'] = (last / lo - 1) * 100; R['rpos'] = (last - lo) / (pk - lo) * 100 if pk > lo else None
    if nH >= 20: R['adv20'] = mean(H['dv'][-20:]); R['tr20'] = mean(H['n'][-20:])
    if nH >= 5: R['adv5'] = mean(H['dv'][-5:]); R['tc5'] = mean(H['n'][-5:])
    if nH >= 3: R['adv3'] = mean(H['dv'][-3:]); R['tc3'] = mean(H['n'][-3:])
    if 0 <= kP < nH: R['dvprev'] = H['dv'][kP]; R['dvprevDate'] = H['d'][kP]; R['tcprev'] = H['n'][kP]; R['tcprevDate'] = H['d'][kP]
    R['rvol'] = R['dvol'] / R['adv20'] if R.get('dvol') is not None and R.get('adv20') else None
    R['rtc'] = R['ntr'] / R['tr20'] if R.get('ntr') is not None and R.get('tr20') else None
    # market cap
    m = M.get(t); fund = b['asset_type'] in FUND
    if m:
        sh = float(m['shares_outstanding']) if m.get('shares_outstanding') is not None else None
        if sh and sh > 0 and last and last > 0 and m.get('shares_as_of'):
            R['mcap'] = sh * last; R['mcapOld'] = m['shares_as_of'] < add(TODAY, -10)
        elif not fund and m.get('market_cap') and float(m['market_cap']) > 0: R['mcap'] = float(m['market_cap']); R['mcapOld'] = True
        else: R['mcap'] = None
    # ---- whole day: two ways. 'raw' = the definition on the stored prices (row's own basis: wd_h, wd_l, the row's pc);
    # 'pg' = the page's method (scaled to the adjusted history, previous adjusted close, never inside the adjusted daily bar)
    wt = {}
    for x in WR.get(t, []):
        if x['session_date'] not in H['d']: continue
        i = H['d'].index(x['session_date'])
        if i < 1: continue
        c = float(x['c']); f = H['c'][i] / c; pc = H['c'][i - 1]
        hh = max(float(x['wd_h']) * f, H['h'][i]); ll = min(float(x['wd_l']) * f, H['l'][i])
        tr = max(hh, pc) - min(ll, pc)
        rawpc = float(x['pc']) if x.get('pc') is not None else None
        trr = (max(float(x['wd_h']), rawpc) - min(float(x['wd_l']), rawpc)) / rawpc * 100 if rawpc else None
        wt[i] = dict(tr=tr, pc=pc, ch=hh - pc, trp=tr / pc * 100, trr=trr, x=x)
    if wt and nH > 1:
        iL = max(wt); nW = 0; j = iL
        while j >= 0 and j in wt: nW += 1; j -= 1
        for N in (20, 14, 5, 3):
            if nW >= N:
                a = mean([wt[j]['tr'] for j in range(iL - N + 1, iL + 1)]); R[f'watr{N}d'] = a; R[f'watr{N}'] = a / H['c'][iL] * 100
            else: R[f'watr{N}'] = R[f'watr{N}d'] = None
        R['wtrd'] = wt[iL]['tr']; R['wtr'] = wt[iL]['trp']; R['wtrDate'] = H['d'][iL]; R['wtr_raw'] = wt[iL]['trr']
        if iL - 1 in wt: R['wtrprevd'] = wt[iL - 1]['tr']; R['wtrprev'] = wt[iL - 1]['trp']; R['wtrprevDate'] = H['d'][iL - 1]
        if R.get('watr20'): R['wrtr'] = R['wtr'] / R['watr20']
        for N in (20, 5, 3):
            if nW >= N: R[f'wch{N}'] = mean([wt[j]['ch'] / wt[j]['pc'] * 100 for j in range(iL - N + 1, iL + 1)]); R[f'wch{N}d'] = mean([wt[j]['ch'] for j in range(iL - N + 1, iL + 1)])
            else: R[f'wch{N}'] = R[f'wch{N}d'] = None
        R['wchd'] = wt[iL]['ch']; R['wch'] = wt[iL]['ch'] / wt[iL]['pc'] * 100
        if iL - 1 in wt: R['wchprevd'] = wt[iL - 1]['ch']; R['wchprev'] = wt[iL - 1]['ch'] / wt[iL - 1]['pc'] * 100
        R['wrch'] = R['wch'] / R['wch20'] if R.get('wch20') else None
        # current session: a stored row for it wins
        wcsd = D['wdl']['d'] if D.get('wdl') else None
        if wcsd and wcsd in H['d'] and H['d'].index(wcsd) in wt: R['wcs'] = wt[H['d'].index(wcsd)]['trp']
    # usual day and the regime multiples
    u = U.get(t); g = G.get(t)
    if u and u.get('usual') is not None and int(u['n']) >= 60:
        R['wusual'] = float(u['usual']); R['wuShort'] = int(u['n']) < 252
        if R.get('wtr') is not None: R['wrx1'] = R['wtr'] / R['wusual']
        if g and g.get('label') and wt:
            asof = g['asof']; k = min(int(g.get('days_in_label') or 0), 20)
            if asof in H['d']: A = H['d'].index(asof)
            elif asof > H['d'][-1]: A = nH
            else: A = None
            if A is not None:
                ss = [wt[j]['trp'] for j in range(max(0, A - k + 1), min(A, nH - 1) + 1) if j in wt]
                R['wrxl'] = mean(ss) / R['wusual'] if ss else None
    if g and g.get('label'):
        R['reg'] = g['label']; R['regd'] = g.get('days_in_label'); R['regs'] = g.get('shift'); R['rego'] = 100 * float(g['p_down5']) if g.get('p_down5') is not None else None
    # analysts
    lp = last if last and last > 0 else None
    dist = lambda x: (x / lp - 1) * 100 if x and x > 0 and lp else None
    y = Y.get(t)
    YK = {'strong_buy': 'Strong Buy', 'buy': 'Buy', 'hold': 'Hold', 'underperform': 'Underperform', 'sell': 'Sell', 'strong_sell': 'Strong Sell'}
    if y:
        cnt = {k: int(y.get(k) or 0) for k in ('strong_buy', 'buy', 'hold', 'sell', 'strong_sell')}; n = sum(cnt.values()) or None
        R['yr'] = YK.get(y.get('reco_key')) or ('fund' if fund else None); R['yan'] = n
        if n:
            R['yab'] = cnt['strong_buy'] + cnt['buy']; R['yah'] = cnt['hold']; R['yas'] = cnt['sell'] + cnt['strong_sell']
            for k in ('yab', 'yah', 'yas'): R[k + 'W'] = 100 * R[k] / n
        fl = lambda v: float(v) if v is not None else None
        R['ytg'] = fl(y.get('target_mean')); R['yup'] = dist(fl(y.get('target_mean'))); R['yalo'] = dist(fl(y.get('target_low'))); R['yahi'] = dist(fl(y.get('target_high')))
    elif fund: R['yr'] = 'fund'
    tr_ = TR.get(t); TK5 = {5: 'Strong Buy', 4: 'Moderate Buy', 3: 'Hold', 2: 'Moderate Sell', 1: 'Strong Sell'}
    if tr_ and (NOW_MS - ms(tr_['fetched_at'])) / 864e5 <= 14:
        cs = sorted([c for c in (tr_.get('cons') or []) if c and c.get('bench') == 1 and c.get('period') == 3], key=lambda c: (-(c.get('isLatest') or 0), (c.get('mStars') or 9)))
        c = cs[0] if cs else {}; pts = [x for x in (tr_.get('pt') or []) if x and x.get('bench') == 1 and x.get('period') == 3]; pt = pts[0] if pts else {}
        nb, nh, ns = int(c.get('nB') or 0), int(c.get('nH') or 0), int(c.get('nS') or 0); n = nb + nh + ns or None
        # v758: with no ratings over the 3 months TipRanks still sends rating 3 (a placeholder Hold): no consensus then
        R['trr'] = (TK5.get(c.get('rating')) if n else None) or ('fund' if fund else None); R['tpn'] = n
        if n: R['tpb'], R['tph'], R['tps'] = nb, nh, ns; R['tpbW'], R['tphW'], R['tpsW'] = 100 * nb / n, 100 * nh / n, 100 * ns / n
        R['trt'] = pt.get('priceTarget'); R['trup'] = dist(pt.get('priceTarget')); R['tplo'] = dist(pt.get('low')); R['tphi'] = dist(pt.get('high'))
    elif fund: R['trr'] = 'fund'
    return R

# ---------------- earnings (ssearn rules in Python, v748 + the v749 announcement and verdicts) ----------------
def sess_of(t): m = etmin(t); return 'before open' if m < 570 else ('after close' if m >= 960 else None)
def clock(e): return f"{(e.hour % 12) or 12}:{e.minute:02d} {'am' if e.hour < 12 else 'pm'}"
def rel(at, filed):
    a = ts(at)
    if not a: return None
    e = a.astimezone(ET); fd = filed or None
    if e.hour * 60 + e.minute >= 1050 or (fd and fd > e.date().isoformat()): return (fd or add(e.date().isoformat(), 1), 'before open', a.timestamp() * 1000)
    s = sess_of(a); return (e.date().isoformat(), s or 'filed ' + clock(e), a.timestamp() * 1000)
def earn(t):
    e = E.get(t) or E.get(t.replace('.', '-')) or {}; y = Y.get(t) or {}
    q = ts(y.get('q_earn_ts')); c = ts(y.get('earn_call_at')); n = ts(y.get('earn_next_start'))
    yq = q.astimezone(ET) if q and q < NOW else None
    yc = c.astimezone(ET) if c and c < NOW and (NOW - c).total_seconds() < 120 * 86400 else None
    YL = yq.date().isoformat() if yq else (yc.date().isoformat() if yc else None)
    nd = n.astimezone(ET).date().isoformat() if n else None
    last = None
    Rr = rel(e.get('rep_at'), e.get('rep_filed')) if e.get('filer') == 'us' else None
    if e.get('filer') == 'us' and (e.get('last_at') or (Rr and e.get('rep_period'))):
        L = rel(e.get('last_at'), e.get('last_filed')); Pp = rel(e.get('prev_at'), e.get('prev_filed'))
        if Rr and e.get('rep_period') and (not L or e['rep_period'] > L[0]): last = (Rr[0], Rr[1], 'sec-report', Rr[2])
        elif yq and 1 <= ddays(L[0], yq.date().isoformat()) <= 4: last = (yq.date().isoformat(), 'weekend' if yq.date().weekday() >= 5 else sess_of(q), 'yahoo-early', q.timestamp() * 1000)
        elif Pp and YL and -4 <= ddays(YL, Pp[0]) <= 1 and ddays(L[0], YL) > 4 and n and n >= NOW and ddays(nd, L[0]) > 7: last = (Pp[0], Pp[1], 'sec-prev', Pp[2])
        elif Pp and nd and nd >= TODAY and 8 <= ddays(nd, L[0]) <= 45 and 50 <= ddays(nd, Pp[0]) <= 130: last = (Pp[0], Pp[1], 'sec-prev', Pp[2])
        else: last = (L[0], L[1], 'sec', L[2])
    elif e.get('filer') == 'us': last = None
    elif yq: last = (yq.date().isoformat(), 'weekend' if yq.date().weekday() >= 5 else sess_of(q), 'yahoo', q.timestamp() * 1000)
    elif yc: last = (yc.date().isoformat(), 'call ' + clock(yc), 'yahoo-call', c.timestamp() * 1000)
    nxt = None
    if nd and not (last and ddays(nd, last[0]) <= 1): nxt = (nd, sess_of(n), y.get('earn_next_est') is True, False)
    x = X.get(t) or {}
    A = None
    if x.get('ann_date') and x.get('ann_at'):
        at = ms(x['ann_at'])
        if at <= NOW_MS and not (last and (at <= last[3] or ddays(x['ann_date'], last[0]) < 7)) and ddays(x['ann_date'], TODAY) >= -3: A = x
    if not nxt and A: nxt = (A['ann_date'], A.get('ann_sess'), False, True)
    # verdicts
    V = {}
    if last:
        Pd = last[0]; st = []
        if e.get('filer') == 'us':
            best = None
            for a_, f_ in (('last_at', 'last_filed'), ('prev_at', 'prev_filed'), ('rep_at', 'rep_filed')):
                if not e.get(a_): continue
                ee = ts(e[a_]).astimezone(ET); dd_ = (e.get(f_) or add(ee.date().isoformat(), 1)) if (ee.hour * 60 + ee.minute >= 1050 or (e.get(f_) and e[f_] > ee.date().isoformat())) else ee.date().isoformat()
                k = ddays(dd_, Pd)
                if best is None or abs(k) < abs(best): best = k
            st.append('none' if best is None else ('same' if best == 0 else ('near' if -1 <= best <= 4 else 'differ')))
        elif e.get('filer') == 'foreign': st.append('na')
        else: st.append('none')
        if not y or not YL: st.append('none')
        else: k = ddays(YL, Pd); st.append('same' if k == 0 else ('near' if -4 <= k <= 1 else ('newer' if k >= 2 else 'older')))
        if not x.get('checked_at'): st.append('na')
        elif x.get('fh_start') and Pd < x['fh_start']: st.append('na')
        elif x.get('fh_last'): k = ddays(x['fh_last'], Pd); st.append('same' if k == 0 else ('near' if abs(k) == 1 else ('newer' if k >= 2 else 'missing')))
        else: st.append('missing')
        nn = sum(s in ('same', 'near') for s in st)
        V['last'] = ('differ' if 'newer' in st else ('agree' if nn >= 2 else 'single'), nn)
    if nxt:
        N = nxt[0]; dN = ddays(N, TODAY); st = []
        ag = lambda k: 'same' if k == 0 else ('near' if abs(k) == 1 and dN > 21 else 'differ')
        co = None
        if A: co = 'same' if A['ann_date'] == N else 'differ'; st.append(co)
        yN = etd(y['earn_next_start']) if y.get('earn_next_start') else None
        st.append('none' if (not yN or (last and ddays(yN, last[0]) <= 1)) else ag(ddays(yN, N)))
        fs = 'na' if not x.get('checked_at') else (ag(ddays(x['fh_next'], N)) if x.get('fh_next') else 'none'); st.append(fs)
        nn = sum(s in ('same', 'near') for s in st)
        V['next'] = ('differ' if co == 'differ' else ('announced' if co == 'same' else ('differ' if fs == 'differ' else ('agree' if nn >= 2 else 'single'))), nn)
    return last, nxt, V

# ---------------- compare ----------------
NUM = ['last', 'close', 'since', 'dayret', 'open', 'hi', 'lo', 'gap', 'drange', 'vol', 'dvol', 'ntr', 'bid', 'ask', 'spread', 'hip', 'lop', 'above',
       'adv20', 'adv5', 'adv3', 'dvprev', 'tr20', 'tc5', 'tc3', 'tcprev', 'rvol', 'rtc', 'mcap', 'peak', 'prange', 'frompeak', 'fromlow', 'rpos', 'adv20l', 'trades20l',
       'watr20', 'watr14', 'watr5', 'watr3', 'watr20d', 'watr14d', 'watr5d', 'watr3d', 'wtr', 'wtrd', 'wtrprev', 'wtrprevd', 'wrtr', 'wch20', 'wch5', 'wch3', 'wch20d', 'wch5d', 'wch3d',
       'wch', 'wchd', 'wchprev', 'wchprevd', 'wrch',
       'wusual', 'wrx1', 'wrxl', 'regd', 'rego', 'yan', 'yab', 'yah', 'yas', 'yabW', 'yahW', 'yasW', 'ytg', 'yup', 'yalo', 'yahi',
       'tpn', 'tpb', 'tph', 'tps', 'tpbW', 'tphW', 'tpsW', 'trt', 'trup', 'tplo', 'tphi', 'rgpW', 'rgtW']
for N in (252, 126, 63, 20, 5, 3): NUM += [f'hi{N}', f'lo{N}', f'hl{N}N', f'rg{N}W']
for N in (3, 5, 10, 20, 50, 100, 200): NUM += [f'ma{N}', f'vs{N}']
for N in (252, 126, 84, 63, 21, 20, 10, 5, 3): NUM += [f'r{N}']
NUM += ['rls', 'rprev', 'wcs']
for k in ['cpls', 'cpprev', 'cpcs'] + [f'cp{w}' for w in (20, 10, 5, 3)] + [f'cpa{w}' for w in (20, 10, 5, 3)]: NUM += [k, k + 'E', k + 'O', k + 'Ep', k + 'Op']   # v762
NUM += ['cpu', 'cpuO', 'cpuN']
NUM += [p + k for p in ('ov', 'ef') for k in ('20', '10', '5', '3', 'prev', 'ls', 'cs', 'u', 'a20', 'a10', 'a5', 'a3')]   # v768
TXT = ['toplist', 'toplistO', 'name', 'lastFeed', 'hlDate', 'lsDate', 'hlpDate', 'dvprevDate', 'tcprevDate', 'rlsDate', 'rprevDate', 'peakDate', 'wtrDate', 'wtrprevDate', 'cpLsDate', 'cpPrevDate', 'cpCsDate',
       'reg', 'regs', 'yr', 'trr', 'mcapOld', 'wuShort'] + [f'{a}{N}D' for N in (252, 126, 63, 20, 5, 3) for a in ('hi', 'lo')]
PP = json.loads(json.dumps(P))
if CONTROL:   # planted errors: each must be reported
    PP['NVDA']['watr20'] *= 1.0001; PP['AAPL']['r20'] += 0.01; PP['MSFT']['hi252D'] = '2026-01-02'; PP['SPY']['since'] = -PP['SPY']['since']
    PP['TSLA']['ma200'] *= 1.001; PP['AMD']['yup'] += 0.1; PP['PLTR']['reg'] = 'normal' if PP['PLTR'].get('reg') != 'normal' else 'elevated'; PP['F']['mcap'] *= 1.01
    for k in ('cp20', 'cplsE', 'ov20', 'efls'):   # v762, v768
        if PP['NVDA'].get(k) is not None: PP['NVDA'][k] += 1
mis = collections.Counter(); ex = collections.defaultdict(list); n = 0
def same(a, b):
    if a is None or b is None: return a is None and b is None
    if isinstance(a, bool) or isinstance(b, bool): return bool(a) == bool(b)
    if isinstance(a, (int, float)) and isinstance(b, (int, float)): return abs(a - b) <= 1e-9 * max(1.0, abs(a), abs(b))
    return a == b
EXPECT = {}
for t in TK:
    if t not in PP: mis['missing row'] += 1; ex['missing row'].append(t); continue
    R = expect(t); chop_expect(t, R); EXPECT[t] = R; p = PP[t]
    for k in NUM + TXT:
        a, b = p.get(k), R.get(k)
        if k in ('mcapOld', 'wuShort') and a is None and b is False: continue
        if k.startswith('hl') and k.endswith('N') and a is None and b is None: continue
        n += 1
        if not same(a, b): mis[k] += 1; ex[k].append((t, a, b))
    la, nx, V = earn(t)
    if base[t]['asset_type'] in FUND:
        n += 1
        if not (p.get('elastFund') and p.get('enextFund')): mis['earn fund'] += 1; ex['earn fund'].append(t)
        continue
    for k, a, b in (('elastD', p.get('elastD'), la and la[0]), ('elastS', p.get('elastS'), la and la[1]), ('elastHow', p.get('elastHow'), la and la[2]),
                    ('enextD', p.get('enextD'), nx and nx[0]), ('enextS', p.get('enextS'), nx and nx[1]), ('enextEst', bool(p.get('enextEst')), bool(nx and nx[2])),
                    ('enextAnn', bool(p.get('enextAnn')), bool(nx and nx[3])),
                    ('elastCk', (p.get('elastCk') or {}).get('v'), V.get('last', (None,))[0]), ('elastCkN', (p.get('elastCk') or {}).get('n'), V.get('last', (None, None))[1]),
                    ('enextCk', (p.get('enextCk') or {}).get('v'), V.get('next', (None,))[0]), ('enextCkN', (p.get('enextCk') or {}).get('n'), V.get('next', (None, None))[1])):
        n += 1
        if a != b and not (a is None and b is None): mis[k] += 1; ex[k].append((t, a, b))
print(f'\ncompared {n} values on {len(TK)} names; mismatches {sum(mis.values())}')
for k, c in mis.most_common():
    print(f'  {k}: {c}  e.g. {ex[k][:4]}')
# the whole-day true range: the page's method against the definition on the stored prices (row's own basis)
dif = sorted(((abs(R['wtr'] - R['wtr_raw']) / R['wtr_raw'], t, R['wtr'], R['wtr_raw']) for t, R in EXPECT.items() if R.get('wtr') is not None and R.get('wtr_raw')), reverse=True)
print('whole-day last session TR, page method vs stored-price definition: worst', [(t, round(a, 4), round(b, 4), f'{d:.2e}') for d, t, a, b in dif[:5]], '| over 1e-6:', sum(d > 1e-6 for d, *_ in dif))
json.dump({k: v for k, v in EXPECT.items()}, open('expect.json', 'w'), default=str)

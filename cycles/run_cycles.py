"""Driver for the AQA page "Stocks By Cycles Returns % List" (1 Nov 2026). Runs the kit's own scripts and publishes the reports.

  python3 run_cycles.py nightly [--day YYYY-MM-DD]     previous-day ranking + rolling 5- and 22-session rankings (needs a finished 52-week run;
                                                       builds one first if none is on disk)
  python3 run_cycles.py weekly52 [--end-week MONDAY]   lists for the last completed session, analyst snapshot, 52-week report
  python3 run_cycles.py full                            weekly52 then nightly (the Friday-night run)
  python3 run_cycles.py backfill --day D1,D2,...        re-rank past sessions on the current lists and 52-week run, replacing their reports
  python3 run_cycles.py lists                           publish the latest lists on disk to adv_tier_lists (GitHub Actions only: OIDC)
  python3 run_cycles.py beta [--day YYYY-MM-DD]         Beta return (beta_rank.py) for every Stock Selection name, the last two bot days,
                                                       published to beta_returns (GitHub Actions only: OIDC); the nightly run does it too
  python3 run_cycles.py beta --day D1,D2,...            the same for these finished bot days (re-runs stored days after a settings change)
  python3 run_cycles.py beta --day D1,... --names A,B    only these names (ops.tracked_fill_beta: the 20 newest bot days of names just added)
  python3 run_cycles.py beta_live [--day YYYY-MM-DD]    Beta current day (beta_live.py): the bot day in progress so far, to beta_live
                                                       (.github/workflows/beta-live.yml, hourly while a bot day is in progress; v771)

Environment: SUPABASE_URL + SUPABASE_KEY (the app's project; also used as the analyst source), POLYGON_API_KEY, ADV_KIT_DATA.
Alpaca keys are read from the app (rpc get_app_client_keys, AQA's Algo Trader Plus account) into this process's environment only;
they are never printed or written anywhere. Reports are rendered by consist_report.write_outputs (the segmented list format, every name
in every list) and upserted into public.cached_cycles_reports (kind = day | roll5 | roll22 | w52), newest KEEP per kind kept.
The weekly run also publishes the four lists to the app's adv_tier_lists (Edge Function adv-lists-publish, authenticated by this job's
GitHub OIDC token), so public.segmented_lists and every page and report that reads it follow the weekly lists (AQA, 25 Nov 2026).
Inverse ETFs and bond funds are left out of the lists and of every report (exclusions.py).
Since 9 Dec 2026 (v767) the nightly run (and mode=beta on its own) also computes Beta return for Stock Selection: the cycles bot simulator,
unchanged, with increment 0.5%, profit taker 1.5% and $500 a level over the 8 pm -> 8 pm ET bot day (beta_rank.py), published through the
Edge Function beta-publish (this job's OIDC token, audience aqa-beta) and read back with the app's key."""
import os, sys, glob, json, time, shutil, argparse, subprocess, datetime as dt
import requests, pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
KEEP = 15            # reports kept per kind in the database (~0.3 MB of text each)
ROLL_N = 5           # nightly overnight re-pull window, sessions
ROLLS = [(5, 'roll5'), (22, 'roll22')]   # rolling rankings published nightly: (sessions, report kind); 22 = 'last 4 weeks' (v702)


def sb_headers():
    k = os.environ['SUPABASE_KEY']
    return {'apikey': k, 'Authorization': f'Bearer {k}', 'Content-Type': 'application/json'}


def load_keys():
    """Alpaca keys from the app (same path as nrs-refresh.js); analyst source = the app's own project."""
    url = os.environ['SUPABASE_URL']
    if not os.environ.get('APCA_API_KEY_ID'):
        r = requests.post(f'{url}/rest/v1/rpc/get_app_client_keys', headers=sb_headers(), data='{}', timeout=30); r.raise_for_status()
        kv = {x['key']: x['value'] for x in r.json()}
        if not kv.get('alpaca_key') or not kv.get('alpaca_secret'): sys.exit('alpaca_key / alpaca_secret not returned by get_app_client_keys')
        os.environ['APCA_API_KEY_ID'] = kv['alpaca_key']; os.environ['APCA_API_SECRET_KEY'] = kv['alpaca_secret']
    os.environ.setdefault('SB_URL', url); os.environ.setdefault('SB_PUBLISHABLE_KEY', os.environ['SUPABASE_KEY'])
    print('keys loaded (alpaca from app_config, not printed)', flush=True)


STATUS_ID = None


def status(st, msg, pct=0):
    """pipeline_status row (mode 'cycles'), so a failed night is visible in the app like every other pipeline job."""
    global STATUS_ID
    try:
        url = os.environ['SUPABASE_URL']; h = dict(sb_headers(), Prefer='return=representation')
        body = dict(mode='cycles', ticker='ALL', status=st, message=msg[:500], progress_pct=pct, run_id=os.environ.get('GITHUB_RUN_ID'),
                    updated_at=pd.Timestamp.now(tz='UTC').isoformat())
        if STATUS_ID is None:
            r = requests.post(f'{url}/rest/v1/pipeline_status', headers=h, json=body, timeout=30)
            if r.ok and r.json(): STATUS_ID = r.json()[0]['id']
            else: print('status write refused:', r.status_code, r.text[:200], flush=True)
        else:   # v771: read the answer (a refused last write left a finished run 'running', 10 Dec); try twice
            for k in range(2):
                r = requests.patch(f'{url}/rest/v1/pipeline_status?id=eq.{STATUS_ID}', headers=h, json=body, timeout=30)
                if r.ok: break
                print('status write refused:', r.status_code, r.text[:200], flush=True); time.sleep(3)
    except Exception as e:
        print('status write failed:', e, flush=True)
    print(f'[{st}] {msg}', flush=True)


def run(args):
    print('$', ' '.join(args), flush=True)
    subprocess.run([sys.executable] + args, cwd=HERE, check=True)


def last_done(day=None, start=None):
    """The latest completed session (20:00 ET passed) on or before `day`, and the one before it. The list covers the 20 calendar days
    before `day`, or from `start` when that is earlier (16 Dec 2026: a 20-bot-day catch-up spans ~28 calendar days and was refused)."""
    import scan_orig as S
    now = pd.Timestamp.now(tz='America/New_York')
    end = pd.Timestamp(day).date() if day else now.date()
    a = end - dt.timedelta(days=20)
    if start: a = min(a, pd.Timestamp(start).date())
    cal = [str(d) for d in S.cal(a, end)]
    done = [d for d in cal if pd.Timestamp(d).tz_localize('America/New_York') + pd.Timedelta(hours=20) <= now]
    return done[-1], done[-2], done


def refresh_overnight(sessions, syms):
    """Re-pull the overnight (BOATS) files for these sessions from scratch. A night pulled while it was still trading stays cut short
    otherwise: the reference outputs of 1 Nov 2026 had the night before Fri 30 Oct ending at 21:28 ET for 275 names and missing for 24
    (found 1 Nov 2026 by matching them to full re-pulls)."""
    import config as C, consist_report as CR
    req = CR.boats_requested()
    for d in sessions:
        p = f'{C.BOATS}/{d}.parquet'
        if os.path.exists(p): os.remove(p)
        req.pop(d, None)
    CR.boats_mark(req, [], [])                                   # save the manifest without those nights
    CR.clean_forget(C.BOATS, sessions)                           # pulled again from scratch: clean them again (strays.py)
    CR.ensure_overnight(syms, sessions)


def prefill(days, syms, workers=6):
    """First run on an empty store: pull the minute files the kit would pull one by one, in parallel by day. Overnight bars go through
    consist_report.ensure_overnight, which pulls every (night, name) not yet requested in runs of 20 sessions."""
    import config as C, consist_report as CR
    from concurrent.futures import ThreadPoolExecutor
    if C.OFFLINE: return
    todo = [d for d in days if not os.path.exists(f'{C.M1}/{d}.parquet')]
    if todo:
        print(f'prefill minutes: {len(todo)} sessions x {len(syms)} names', flush=True)
        with ThreadPoolExecutor(workers) as ex: list(ex.map(lambda d: CR.ensure_minutes(syms, [d]), todo))
    CR.ensure_overnight(syms, days)


def newest_run():
    import config as C
    runs = sorted(glob.glob(f'{C.REPORTS}/out_*_official'), key=lambda p: json.load(open(f'{p}/meta.json'))['tag'] if os.path.exists(f'{p}/meta.json') else '')
    runs = [r for r in runs if os.path.exists(f'{r}/stats.parquet') and os.path.exists(f'{r}/meta.json')]
    return runs[-1] if runs else None


EXCL = None


def drop_excluded(members, snap):
    """Leave inverse ETFs and bond funds out of a run's lists. Runs built before 25 Nov 2026 (inverse) or 10 Dec 2026 (bond funds) still have them in members.json; their names come from the
    snapshot file of the same lists."""
    global EXCL
    import config as C, exclusions as EX
    if EXCL is None: EXCL = EX.table()
    p = f'{C.UNIVERSE}/adv_snapshot_{snap}.parquet'
    allsyms = sorted(set().union(*members.values()))
    F = pd.read_parquet(p, columns=['ticker', 'name', 'asset_type']) if os.path.exists(p) else pd.DataFrame(dict(ticker=allsyms, name=None, asset_type=None))
    ex = set(EX.excluded(F[F.ticker.isin(allsyms)], EXCL)) | (set(allsyms) & EXCL)
    if ex: print('left out of the reports (inverse ETFs, bond funds):', ', '.join(sorted(ex)), flush=True)
    return {k: v - ex for k, v in members.items()}


def members_of(RUN):
    m = json.load(open(f'{RUN}/meta.json'))
    return drop_excluded({k: set(v) for k, v in json.load(open(f'{RUN}/members.json')).items()}, m['snap'])


def load_run(RUN):
    import consist_report as CR
    R = pd.read_parquet(f'{RUN}/weekly_results.parquet'); ST = pd.read_parquet(f'{RUN}/stats.parquet')
    members = members_of(RUN)
    weeks = sorted(R.week.unique()); W = len(weeks)
    syms = sorted(set().union(*members.values()))
    cnt = pd.read_parquet(f'{RUN}/weeks_on_list.parquet'); cnt = cnt.reindex(sorted(set(cnt.index) | set(syms))).fillna(0).astype(int)
    m = json.load(open(f'{RUN}/meta.json'))
    return R, ST.reindex(syms), members, weeks, W, cnt, m


def render(RUN, kind, day=None):
    """Segmented-list report with every name (top_all) into <reports>/page/<kind>/; returns (chat md path, workbook path)."""
    import config as C, consist_report as CR
    R, ST, members, weeks, W, cnt, m = load_run(RUN)
    dest = f'{C.REPORTS}/page/{kind}'; os.makedirs(dest, exist_ok=True)
    if kind == 'w52':
        for f in ('meta.json', 'momentum.parquet'):           # write_outputs reads these from OUT; render into dest, keep RUN's chat file intact
            if os.path.exists(f'{RUN}/{f}'): shutil.copy(f'{RUN}/{f}', dest)
        out, chat = CR.write_outputs(dest, m['tag'], weeks, W, cnt, R, ST, m['last_date'], m['cont'], members, m['mode'], m['snap'], top_all=True)
    else:
        day = dict(day, dest=dest)
        out, chat = CR.write_outputs(RUN, m['tag'], weeks, W, cnt, R, ST, m['last_date'], m['cont'], members, m['mode'], m['snap'], day=day, top_all=True)
    return chat, out, m, weeks


def publish(kind, chat, m, weeks, period_start, period_end, extra=None):
    """Upsert one report (the full markdown) into cached_cycles_reports, then keep the newest KEEP of that kind."""
    url = os.environ['SUPABASE_URL']; md = open(chat).read()
    title = md.split('\n', 1)[0].lstrip('# ').strip()
    end_fri = (pd.Timestamp(weeks[-1]) + pd.Timedelta(days=4)).strftime('%Y-%m-%d')
    row = dict(kind=kind, period_start=period_start, period_end=period_end, snap=m['snap'], look_start=weeks[0], look_end=end_fri,
               price_date=str(m['last_date']), title=title, md=md, generated_at=pd.Timestamp.now(tz='UTC').isoformat(),
               meta=dict(extra or {}, md_bytes=len(md.encode()), run_tag=m['tag'], github_run=os.environ.get('GITHUB_RUN_ID')))
    h = dict(sb_headers(), Prefer='resolution=merge-duplicates,return=minimal')
    # the upsert is idempotent, so a server error or a timeout (the public key's 3 s statement limit, 57014: the nightly roll5 publish of
    # 9 Dec 2026 hit it at 02:15 UTC and the run stopped) is tried again twice, 10 s and 30 s later; a refusal (4xx) is not
    for i, wait in enumerate((10, 30, None)):
        try:
            r = requests.post(f'{url}/rest/v1/cached_cycles_reports?on_conflict=kind,period_end', headers=h, json=row, timeout=120)
            if r.ok or r.status_code < 500 or wait is None: break
            why = f'HTTP {r.status_code} {r.text[:120]}'
        except requests.RequestException as ex:
            if wait is None: raise
            why = repr(ex)[:160]
        print(f'publish {kind} {period_end}: {why}; trying again in {wait} s', flush=True); time.sleep(wait)
    if not r.ok: raise RuntimeError(f'publish {kind} {period_end}: HTTP {r.status_code} {r.text[:200]}')
    # read back: the stored text must be the text rendered
    g = requests.get(f'{url}/rest/v1/cached_cycles_reports', headers=sb_headers(), timeout=60,
                     params={'kind': f'eq.{kind}', 'period_end': f'eq.{period_end}', 'select': 'md'}).json()
    if not g or g[0]['md'] != md: raise RuntimeError(f'publish {kind} {period_end}: read-back mismatch')
    old = requests.get(f'{url}/rest/v1/cached_cycles_reports', headers=sb_headers(), timeout=60,
                       params={'kind': f'eq.{kind}', 'select': 'id', 'order': 'period_end.desc', 'offset': str(KEEP), 'limit': '100'}).json()
    if old:
        requests.delete(f'{url}/rest/v1/cached_cycles_reports', headers=sb_headers(), timeout=60,
                        params={'id': f'in.({",".join(str(x["id"]) for x in old)})'})
    print(f'published {kind} {period_start}..{period_end}: {len(md):,} chars, verified; pruned {len(old)}', flush=True)


def list_returns(df, members):
    out = {}
    for k, v in members.items():
        x = df.reindex(sorted(v))
        out[k] = dict(r5=float(x.profit5.sum() / x.cap5.sum()) if x.cap5.sum() > 0 else None,
                      rbest=float(x.profit_best.sum() / x.cap_best.sum()) if x.cap_best.sum() > 0 else None)
    return out


LIST_ERR = None
LISTS_FN = 'adv-lists-publish'                                # Supabase Edge Function; checks this job's GitHub OIDC token
OIDC_AUD = 'aqa-adv-lists'
LIST_COLS = ['list_name', 'threshold_usd', 'rank_in_list', 'ticker', 'name', 'asset_type', 'adv20_notional', 'median20_notional', 'avg20_trades',
             'median20_trades', 'avg20_trade_size_usd', 'last_close', 'market_cap', 'window_start', 'window_end']


def oidc_token(aud):
    """GitHub Actions OIDC token for this run (needs permissions: id-token: write). Never printed."""
    u, t = os.environ.get('ACTIONS_ID_TOKEN_REQUEST_URL'), os.environ.get('ACTIONS_ID_TOKEN_REQUEST_TOKEN')
    if not u or not t: raise RuntimeError('no GitHub OIDC token: lists are published only from the cycles workflow (permissions: id-token: write)')
    r = requests.get(u, params={'audience': aud}, headers={'Authorization': f'bearer {t}'}, timeout=30); r.raise_for_status()
    return r.json()['value']


def list_payload(snap):
    import config as C, numpy as np
    rows = []
    for k in ('10bn', '5bn', '1bn', '500m'):
        L = pd.read_csv(f'{C.UNIVERSE}/adv_over_{k}_{snap}.csv')[LIST_COLS]
        L = L.astype(object).where(L.notna(), None)
        rows += [dict(r, universes=['US_ALL']) for r in L.to_dict('records')]
    for r in rows:
        for c in ('rank_in_list',): r[c] = int(r[c])
    return dict(snapshot_date=snap, rows=rows)


def publish_lists(snap, dry_run=False):
    """Publish the four lists of this snapshot to adv_tier_lists (added once; a re-run with identical names changes nothing, different
    names for a stored date are refused), then read segmented_lists back with the app's key: it must show this snapshot with these names."""
    url = os.environ['SUPABASE_URL']; body = dict(list_payload(snap), dry_run=dry_run)
    h = dict(sb_headers(), **{'x-github-oidc': oidc_token(OIDC_AUD)})
    r = requests.post(f'{url}/functions/v1/{LISTS_FN}', headers=h, json=body, timeout=120)
    if not r.ok: raise RuntimeError(f'HTTP {r.status_code} {r.text[:300]}')
    res = r.json(); print('lists published:', json.dumps(res), flush=True)
    if dry_run: return res
    want = {}
    for x in body['rows']: want.setdefault(x['list_name'], set()).add(x['ticker'])
    got = {}; off = 0
    while True:                                                # Range pages: the REST cap is 1,000 rows (CLAUDE.md 5.1b)
        g = requests.get(f'{url}/rest/v1/segmented_lists', headers=dict(sb_headers(), **{'Range-Unit': 'items', 'Range': f'{off}-{off + 999}'}),
                         params={'select': 'list,ticker,snapshot_date'}, timeout=60)
        g.raise_for_status(); page = g.json()
        for x in page:
            if x['snapshot_date'] != snap: raise RuntimeError(f'segmented_lists shows snapshot {x["snapshot_date"]}, not {snap}')
            got.setdefault(x['list'], set()).add(x['ticker'])
        if len(page) < 1000: break
        off += 1000
    LN = {'ADV_OVER_10BN': '$10bn', 'ADV_OVER_5BN': '$5bn', 'ADV_OVER_1BN': '$1bn', 'ADV_OVER_500M': '$500m'}
    for k, v in want.items():
        if got.get(LN[k]) != v: raise RuntimeError(f'segmented_lists {LN[k]}: {len(got.get(LN[k], ()))} names read back, {len(v)} published')
    print('segmented_lists read back:', {k: len(v) for k, v in got.items()}, flush=True)
    return res


BETA_ERR = None
BETA_FN = 'beta-publish'                                    # Supabase Edge Function; checks this job's GitHub OIDC token
BETA_AUD = 'aqa-beta'
BETA_NUM = ['net', 'ret', 'cycles', 'profit', 'fees', 'exposure', 'peak', 'open_lots', 'open_cost', 'unreal', 'first_px', 'last_px', 'low_px', 'high_px',
            'opt_pt', 'opt_net', 'opt_cyc', 'opt_exp']                      # v775: the optimal profit taker
BETA_SEL = 'opt_why,sw_net,sw_cyc,' + ','.join(BETA_NUM)


def beta_row_diff(x, a):
    """The first field where a stored Beta row differs from the one sent (numbers to 1e-9 relative; v775 the sweep arrays element by
    element), or None."""
    near = lambda v, w: (v is None) == (w is None) and (v is None or abs(float(v) - float(w)) <= 1e-9 * max(1.0, abs(float(v))))
    for k in BETA_NUM:
        if not near(x.get(k), a.get(k)): return k
    if x.get('opt_why') != a.get('opt_why'): return 'opt_why'
    for k in ('sw_net', 'sw_cyc'):
        v, w = x.get(k), a.get(k)
        if (v is None) != (w is None) or (v is not None and (len(v) != len(w) or not all(near(p, q) for p, q in zip(v, w)))): return k
    return None


def beta_payload(meta, rows):
    out = []
    for r in rows:
        x = dict(r)
        for a, b in (('first', 'first_px'), ('last', 'last_px'), ('low', 'low_px'), ('high', 'high_px')):
            if a in x: x[b] = x.pop(a)
        out.append(x)
    return dict(meta=meta, rows=out)


def beta(day_arg=None, names_arg=None):
    """Beta return for every Stock Selection name, published and read back. day_arg = one day (the last two finished bot days ending
    on it; the nightly run and mode=beta) or several comma-separated finished bot days (mode=beta --day D1,D2,...: re-run stored days,
    e.g. after a settings change; v769). names_arg = comma-separated names instead of every page name (v771: ops.tracked_fill_beta fills
    the 20 newest bot days for names just added, so their Beta return windows are complete)."""
    import beta_rank as BR
    days = [x.strip() for x in (day_arg or '').split(',') if x.strip()]
    if len(days) > 1:
        done = last_done(max(days), min(days))[2]; sessions = sorted(set(days))
        if not set(sessions) <= set(done): raise RuntimeError(f'beta: {sorted(set(sessions) - set(done))} are not finished bot days')
    else:
        sessions = last_done(days[0] if days else None)[2][-2:]
    names = [x.strip().upper() for x in names_arg.split(',') if x.strip()] if names_arg else BR.page_names()
    if len(names) * len(sessions) > 3000: raise RuntimeError(f'beta: {len(names)} names x {len(sessions)} bot days is over the writer\'s 3,000 rows a call')
    status('running', f'Beta return {", ".join(sessions)}: {len(names)} names', 92)
    meta, rows = BR.compute(sessions, names)
    body = beta_payload(meta, rows); url = os.environ['SUPABASE_URL']
    r = requests.post(f'{url}/functions/v1/{BETA_FN}', headers=dict(sb_headers(), **{'x-github-oidc': oidc_token(BETA_AUD)}), json=body, timeout=180)
    if not r.ok: raise RuntimeError(f'beta-publish HTTP {r.status_code} {r.text[:300]}')
    print('beta published:', r.text[:300], flush=True)
    # read back from the table with the app's key, by the writer's own rule: a row sent with an error keeps figures stored before for that
    # day; then the page's read (beta_read) must show the two newest stored days
    got, off = {}, 0
    while True:
        g = requests.get(f'{url}/rest/v1/beta_returns', headers=dict(sb_headers(), **{'Range-Unit': 'items', 'Range': f'{off}-{off + 999}'}),
                         params={'select': 'sym,session,err,' + BETA_SEL, 'session': f'in.({",".join(sessions)})'}, timeout=60)
        g.raise_for_status(); pg = g.json(); got.update({(a['sym'], a['session']): a for a in pg})
        if len(pg) < 1000: break
        off += 1000
    bad = []
    for x in body['rows']:
        a = got.get((x['sym'], x['session']))
        if a is None: bad.append(f'{x["sym"]} {x["session"]} missing'); continue
        if x.get('err'):
            if a['err'] != x['err'] and a['cycles'] is None: bad.append(f'{x["sym"]} {x["session"]} err')
            continue
        k = beta_row_diff(x, a)
        if k: bad.append(f'{x["sym"]} {x["session"]} {k}')
    if bad: raise RuntimeError(f'beta read-back: {len(bad)} rows differ: {", ".join(bad[:8])}')
    rb = requests.post(f'{url}/rest/v1/rpc/beta_read', headers=sb_headers(), data='{}', timeout=60); rb.raise_for_status(); rb = rb.json()
    newest = [str(x) for x in (rb.get('sessions') or [])]
    if sessions[-1] >= (newest[-1] if newest else '') and newest != sessions[-2:]:
        raise RuntimeError(f'beta_read shows bot days {newest}, not {sessions[-2:]}')
    print(f'beta read back: {len(body["rows"])} rows equal ({meta["counts"]["with_figures"]} with figures); the page reads {newest}', flush=True)
    return meta


def beta_live(day_arg=None):
    """Beta current day (v771): the bot day in progress so far (beta_live.py) for every Stock Selection name, published to beta_live through
    beta-publish (live=true) and read back by the writer's own rule. Writes no pipeline_status row (it runs every hour; a failure shows
    as the run's own error and in data_freshness, source beta_live)."""
    import beta_live as BL, beta_rank as BR
    now = pd.Timestamp.now(tz='UTC')
    D = pd.Timestamp(day_arg) if day_arg else BL.bot_day(now)
    if D is None: print('no bot day in progress at', now.tz_convert('America/New_York'), flush=True); return None
    if BL.bot_day(now) != D:
        # a run dispatched at 19:26 that GitHub starts after 20:00 finishes its own bot day (to 20:00, = the finished day) rather than fail;
        # runs are one at a time (concurrency group beta-live), so the next bot day's run still publishes after it
        end = (D + pd.Timedelta(hours=20)).tz_localize('America/New_York').tz_convert('UTC')
        if not (end <= now < end + pd.Timedelta(hours=2)):
            raise RuntimeError(f'beta_live: the bot day of {D:%Y-%m-%d} is not in progress at {now.tz_convert("America/New_York")}')
        now = end + pd.Timedelta(seconds=30)
    names = BR.page_names()
    meta, rows = BL.compute(D, names, now)
    body = dict(beta_payload(meta, rows), live=True); url = os.environ['SUPABASE_URL']
    r = requests.post(f'{url}/functions/v1/{BETA_FN}', headers=dict(sb_headers(), **{'x-github-oidc': oidc_token(BETA_AUD)}), json=body, timeout=180)
    if not r.ok: raise RuntimeError(f'beta-publish (live) HTTP {r.status_code} {r.text[:300]}')
    print('beta live published:', r.text[:300], flush=True)
    got, off = {}, 0
    while True:
        g = requests.get(f'{url}/rest/v1/beta_live', headers=dict(sb_headers(), **{'Range-Unit': 'items', 'Range': f'{off}-{off + 999}'}),
                         params={'select': 'sym,session,upto,err,run_made,' + BETA_SEL}, timeout=60)
        g.raise_for_status(); pg = g.json(); got.update({a['sym']: a for a in pg})
        if len(pg) < 1000: break
        off += 1000
    bad = []; day = f'{D:%Y-%m-%d}'
    for x in body['rows']:
        a = got.get(x['sym'])
        if a is None: bad.append(f'{x["sym"]} missing'); continue
        if x.get('err'):                     # the writer keeps figures of the same bot day for a name this run could not read
            if a['err'] != x['err'] and not (a['session'] == day and a['cycles'] is not None): bad.append(f'{x["sym"]} err')
            continue
        if a['session'] != day: bad.append(f'{x["sym"]} session {a["session"]}'); continue
        k = beta_row_diff(x, a)
        if k: bad.append(f'{x["sym"]} {k}')
    if bad: raise RuntimeError(f'beta live read-back: {len(bad)} rows differ: {", ".join(bad[:8])}')
    print(f'beta live read back: {len(body["rows"])} rows ({meta["counts"]["with_figures"]} with bars) for the bot day of {day} to {meta["counts"]["upto"]}', flush=True)
    return meta


def weekly52(end_week=None):
    global LIST_ERR
    import config as C
    day, prev, done = last_done()
    status('running', f'52-week run: lists for {day}', 5)
    run(['build_lists.py', day])
    try:
        if os.environ.get('ADV_LISTS', 'publish') == 'skip': print('lists not published (ADV_LISTS=skip)', flush=True)
        else: publish_lists(day)
    except Exception as e:                                     # the reports still run; the job ends in error (main) so it is seen
        LIST_ERR = f'lists {day} not published to adv_tier_lists: {e}'; print(LIST_ERR, flush=True)
    run(['analyst_snapshot.py', '--snap', day])
    syms = sorted(set(pd.read_csv(f'{C.UNIVERSE}/adv_over_500m_{day}.csv').ticker))
    import scan_orig as S
    look = [str(d) for d in S.cal(pd.Timestamp(day).date() - dt.timedelta(days=7 * 53), pd.Timestamp(day).date())]
    status('running', f'52-week run: bars for {len(look)} sessions', 10)
    prefill(look, syms)
    refresh_overnight(done[-7:], syms)                         # the last week's nights complete, whatever an earlier run cached
    status('running', f'52-week run: simulating (lists {day})', 20)
    run(['consist_report.py', '--weeks', '52'] + (['--end-week', end_week] if end_week else []))
    open(f'{C.REPORTS}/.built_weekly52', 'w').write(day)        # tells the workflow to save the refreshed bar store
    RUN = newest_run()
    chat, out, m, weeks = render(RUN, 'w52')
    publish('w52', chat, m, weeks, weeks[0], m['last_date'])
    # keep the bar store to the look-back (+ the days before the first Monday that the rankings read)
    keep_from = (pd.Timestamp(weeks[0]) - pd.Timedelta(days=10)).strftime('%Y-%m-%d')
    n = 0
    for d in (C.M1, C.BOATS):
        for p in glob.glob(f'{d}/*.parquet'):
            if os.path.basename(p)[:10] < keep_from: os.remove(p); n += 1
    import consist_report as CR
    req = CR.boats_requested(); CR.boats_mark({k: v for k, v in req.items() if k >= keep_from}, [], [])   # the manifest follows the files
    for p in sorted(glob.glob(f'{C.REPORTS}/out_*_official'))[:-2]: shutil.rmtree(p, ignore_errors=True)
    print('pruned bar files before', keep_from, ':', n, flush=True)


def nightly(day_arg=None, refresh=True, final=True):
    import config as C
    RUN = newest_run()
    if RUN is None:
        print('no finished 52-week run on disk: building one first', flush=True)
        weekly52(); RUN = newest_run()
    m = json.load(open(f'{RUN}/meta.json')); snap = m['snap']
    day, prev, done = last_done(day_arg)
    syms = sorted(set(pd.read_csv(f'{C.UNIVERSE}/adv_over_500m_{snap}.csv').ticker))
    sess = done[-(ROLL_N + 1):]                                # prior session + the 5-session window
    status('running', f'nightly {day}: bars', 10)
    if refresh: refresh_overnight(sess[1:], syms)              # older nights are complete; roll_rank fills any gap via the manifest
    run(['day_rank.py', day, prev, snap])
    import consist_report as CR
    D = pd.read_parquet(f'{C.REPORTS}/day_rank/day_rank_{day}.parquet')
    chat, out, m, weeks = render(RUN, 'day', dict(df=D, date=day, prev=prev))
    publish('day', chat, m, weeks, day, day, dict(lists=list_returns(D, members_of(RUN))))
    for i, (n, kind) in enumerate(ROLLS):
        status('running', f'nightly {day}: rolling {n} sessions', 40 + 25 * i)
        run(['roll_rank.py', day, snap, str(n)])
        Rr = pd.read_parquet(f'{C.REPORTS}/day_rank/roll{n}_rank_{day}.parquet')
        a = Rr.attrs or {}
        if not a.get('days') or len(a['days']) != n or a['days'][-1] != day:
            raise RuntimeError(f'roll{n} parquet for {day} has days {a.get("days")}')
        chat, out, m, weeks = render(RUN, kind, dict(df=Rr, kind='roll', start=a['days'][0], date=day, prev=a['prev'], n=n))
        publish(kind, chat, m, weeks, a['days'][0], day, dict(lists=list_returns(Rr, members_of(RUN))))
    if final:
        global BETA_ERR
        try: beta(day)
        except Exception as e: BETA_ERR = f'Beta return for {day} not published: {e}'; print(BETA_ERR, flush=True)
        status('complete', f'nightly {day}: day + rolling {"/".join(str(n) for n, _ in ROLLS)} sessions published '
                           f'(lists {snap}, 52-week run {m["tag"]})' + ('; Beta return FAILED' if BETA_ERR else '; Beta return published'), 100)


if __name__ == '__main__':
    ap = argparse.ArgumentParser(); ap.add_argument('mode', choices=['nightly', 'weekly52', 'full', 'backfill', 'lists', 'beta', 'beta_live'])
    ap.add_argument('--day'); ap.add_argument('--end-week'); ap.add_argument('--names'); a = ap.parse_args()
    load_keys()
    if a.mode == 'beta_live':                # v771: hourly, no pipeline_status row (see beta_live)
        beta_live(a.day); sys.exit(0)
    import config as C
    for mk in ('.built_weekly52', '.bars_changed'):           # markers that tell the workflow to save the bar store (this run's only)
        if os.path.exists(f'{C.REPORTS}/{mk}'): os.remove(f'{C.REPORTS}/{mk}')
    try:
        if a.mode in ('weekly52', 'full'): weekly52(a.end_week)
        if a.mode in ('nightly', 'full'): nightly(a.day)
        if a.mode == 'weekly52': status('complete', '52-week run published', 100)
        if a.mode == 'backfill':
            days = [d.strip() for d in (a.day or '').split(',') if d.strip()]
            if not days: raise RuntimeError('backfill needs --day D1,D2,...')
            for i, d in enumerate(days):
                status('running', f'backfill {d} ({i + 1} of {len(days)})', int(100 * i / len(days)))
                nightly(d, refresh=False, final=False)
            status('complete', f'backfill: {len(days)} sessions re-ranked on the current lists ({days[0]} .. {days[-1]})', 100)
        if a.mode == 'lists':
            snap = sorted(glob.glob(f'{C.UNIVERSE}/adv_over_500m_*.csv'))[-1].split('_')[-1][:-4]
            status('running', f'publishing the lists of {snap}', 50)
            publish_lists(snap)
            status('complete', f'lists {snap} published to adv_tier_lists', 100)
        if a.mode == 'beta':
            bm = beta(a.day, a.names)
            status('complete', f'Beta return published: {", ".join(bm["sessions"])}, {bm["counts"]["with_figures"]} of {bm["counts"]["rows"]} rows with figures', 100)
        if LIST_ERR: raise RuntimeError(LIST_ERR)
        if BETA_ERR: raise RuntimeError(BETA_ERR)
    except Exception as e:
        status('error', f'{a.mode} failed: {e}', 0)
        raise

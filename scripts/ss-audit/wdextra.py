"""v757: the page's whole day for names off the lists (no stored rows, so the page works it out from the tape) against the night job's own
code (wholeday.compute_session) for the same session, once that session has finished (after 8 pm ET, or before 4 am for the session
before). python3 wdextra.py cap.json   (a cap.js capture with OWN_OTHER / OWN_SHORT names off the lists). Keys in memory only."""
import os, sys, re, json
from lib import APP, ROOT
sys.path.insert(0, os.path.join(ROOT, 'wholeday'))
src = open(APP).read()
os.environ['SUPABASE_URL'] = re.search(r"var SB_URL='([^']+)'", src).group(1); os.environ['SUPABASE_KEY'] = re.search(r"var SB_KEY='([^']+)'", src).group(1)
os.environ['WHOLEDAY_LOCAL'] = '1'
import wholeday as WD
WD.load_keys()
page = json.load(open(sys.argv[1])); L = page['wdl']; d = L['d']
if L.get('prog'): sys.exit('the session %s is still trading in this capture: use wdlive.py for a session in progress' % d)
tks = sorted(t for t, r in page['rows'].items() if r.get('wcsLive'))
cal = {}
for x in page.get('rec', []):
    if x['path'].startswith('/v2/calendar') and x['status'] == 200:
        for c in json.loads(x['body']): cal[c['date']] = c['close']
rows, info = WD.compute_session(d, cal.get(d, '16:00'), tks, with_path=False)
bad = 0
for r in sorted(rows, key=lambda r: r['ticker']):
    t = r['ticker']; pc = r['pc']; tr = (max(r['wd_h'], pc) - min(r['wd_l'], pc)) / pc * 100; p = page['rows'][t]['wcs']
    good = p is not None and abs(tr - p) <= 1e-6 * max(1, abs(tr)); bad += not good
    print(('ok  ' if good else 'DIFF'), t, 'night job', round(tr, 6), 'page', p if p is None else round(p, 6), '| high', r['wd_h'], r['wd_h_src'], '| low', r['wd_l'], r['wd_l_src'], '| pc', pc)
ctl = sum(abs((max(r['raw_h'], r['pc']) - min(r['raw_l'], r['pc'])) / r['pc'] * 100 - (page['rows'][r['ticker']]['wcs'] or 0)) > 1e-6 for r in rows)
print(json.dumps({'session': d, 'names_worked_out_live': len(tks), 'compared': len(rows), 'mismatches': bad, 'control_raw_extremes_flag': ctl}))

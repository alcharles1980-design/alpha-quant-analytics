"""Shared bits of the Stock Selection audit suite (scripts/ss-audit): the repo root, the newest app source (build.js picks the
highest app_vN.jsx), and the app's public Supabase URL / anon key read from it (public by design; never print it)."""
import os, re, glob
ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
_apps = sorted(glob.glob(os.path.join(ROOT, 'app_v*.jsx')), key=lambda p: int(re.search(r'app_v(\d+)\.jsx$', p).group(1)))
if not _apps:
    raise SystemExit('no app_vN.jsx in ' + ROOT)
APP = _apps[-1]

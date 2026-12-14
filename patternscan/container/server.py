"""Chart Pattern Scan: the container's HTTP server (AQA v794).

Runs the research lab's chart scan (lab/tools/stock_run.py, copied verbatim; see ../README.md) for one ticker and hands back the
result. The Worker in front (../worker.js) owns the cache, the daily limit and the key; this server keeps no state beyond a run in
progress and its result for a few minutes.

  GET  /ping                    -> 200 "ok"
  POST /run      {sym, key_id, secret}   start a scan (or say it is already running / done)
  GET  /status?sym=SYM          -> {state: idle|running|done|error, ...}; 'done' carries the result
  GET  /jobs                    -> [{sym, state, day, age_s}]: every job held (the Worker collects finished ones before sleeping)
  POST /ack?sym=SYM             forget a finished job once the Worker has stored it

The Alpaca key arrives with each /run request (the Worker reads AQA's own Algo Trader Plus key); it is passed to the scan in the
environment of its subprocess only and never written or logged. Data calls are GETs to data.alpaca.markets and the paper API's
market calendar; nothing places orders.
"""
import base64, glob, io, json, os, re, shutil, subprocess, sys, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse, parse_qs

LAB = Path(__file__).resolve().parent / 'lab'
WORK = Path('/tmp/scans')
# the eleven outside libraries less stock-pattern (GPL-3.0: the lab keeps it private; AQA's repository is public)
LIBS = 'smc,harmonic_dj,taew,neurotrader,trendln,pytrendline,candlekit,wave_alpha,stumpy,trendlib'
TIMEOUT_S = 300
KEEP_S = 900
SYM_RE = re.compile(r'^[A-Z]{1,5}(\.[A-Z])?$')
JOBS, LOCK = {}, threading.Lock()
SLOTS = threading.Semaphore(2)          # at most two scans at once in one instance


def _webp(path, width=1800, q=82):
    from PIL import Image
    im = Image.open(path).convert('RGB')
    if im.width > width:
        im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    b = io.BytesIO(); im.save(b, 'WEBP', quality=q, method=4)
    return base64.b64encode(b.getvalue()).decode(), im.width, im.height


def _run(sym, key_id, secret):
    out = WORK / sym
    shutil.rmtree(out, ignore_errors=True); out.mkdir(parents=True)
    env = {k: v for k, v in os.environ.items() if not k.startswith('APCA_')}
    env.update(APCA_DATA_KEY_ID=key_id, APCA_DATA_SECRET_KEY=secret, MPLBACKEND='Agg', HOME='/tmp')
    t0 = time.time()
    with SLOTS:
        JOBS[sym]['phase'] = 'scanning'
        try:
            p = subprocess.run([sys.executable, 'tools/stock_run.py', sym, str(out), '--libs', LIBS], cwd=LAB, env=env,
                               capture_output=True, text=True, timeout=TIMEOUT_S)
            rc, err = p.returncode, (p.stderr or '').strip().splitlines()[-1:] or ['']
        except subprocess.TimeoutExpired:
            rc, err = -1, [f'the scan took longer than {TIMEOUT_S} s']
    secs = round(time.time() - t0, 1)
    runs = sorted(glob.glob(str(out / f'{sym}_run_*.json')))
    if not runs:
        msg = err[0][:300] if err else 'no output'
        if 'No Alpaca key' in msg or '401' in msg or '403' in msg:
            msg = 'Alpaca refused the data request (key)'
        elif 'list index out of range' in msg or 'IndexError' in msg or 'KeyError' in msg or 'empty' in msg.lower():
            msg = f'no daily bars for {sym} (unknown or not traded on a US exchange)'
        return dict(state='error', error=msg, seconds=secs)
    R = json.load(open(runs[-1]))
    md = open(runs[-1][:-5] + '.md').read()
    if not R.get('lab_daily') and not R.get('libs_daily'):
        return dict(state='error', error=f'no daily bars for {sym} (unknown, too new, or not traded on a US exchange)', seconds=secs)
    imgs = {}
    for f in sorted(glob.glob(str(out / 'slides' / f'{sym}_*.png'))):
        name = Path(f).stem
        kind = ('trendlines' if '_trendlines_' in name else 'patterns_weekly' if '_patterns_weekly_' in name else
                'patterns' if '_patterns_' in name else 'libs_weekly' if '_libs_weekly_' in name else 'libs' if '_libs_' in name else name)
        b64, w, h = _webp(f)
        imgs[kind] = dict(b64=b64, w=w, h=h)
    R.pop('outdir', None)
    for k in ('charts', 'slide_images'):
        R.pop(k, None)
    return dict(state='done', seconds=secs, rc=rc, result=dict(run=R, md=md), images=imgs)


def _start(sym, key_id, secret, day=None):
    with LOCK:
        j = JOBS.get(sym)
        if j and (j['state'] == 'running' or (j['state'] in ('done', 'error') and time.time() - j['t'] < 30)):
            return j
        JOBS[sym] = dict(state='running', phase='queued', t=time.time(), day=day)

    def go():
        try:
            res = _run(sym, key_id, secret)
        except Exception as e:                       # never leave a job 'running'
            res = dict(state='error', error=f'{type(e).__name__}: {e}'[:300])
        with LOCK:
            JOBS[sym] = dict(res, t=time.time(), day=day)
    threading.Thread(target=go, daemon=True).start()
    return JOBS[sym]


def _gc():
    with LOCK:
        for s in [s for s, j in JOBS.items() if j['state'] != 'running' and time.time() - j['t'] > KEEP_S]:
            JOBS.pop(s, None)


class H(BaseHTTPRequestHandler):
    def _send(self, code, obj):
        b = (obj if isinstance(obj, str) else json.dumps(obj)).encode()
        self.send_response(code); self.send_header('Content-Type', 'application/json' if not isinstance(obj, str) else 'text/plain')
        self.send_header('Content-Length', str(len(b))); self.end_headers(); self.wfile.write(b)

    def log_message(self, *a):                      # quiet: no request lines (they carry nothing secret, but keep logs small)
        pass

    def do_GET(self):
        u = urlparse(self.path)
        if u.path in ('/ping', '/'):
            return self._send(200, 'ok')
        if u.path == '/status':
            _gc()
            sym = (parse_qs(u.query).get('sym') or [''])[0].upper()
            j = JOBS.get(sym)
            if not j:
                return self._send(200, dict(state='idle'))
            out = {k: v for k, v in j.items() if k != 't'}
            out['age_s'] = round(time.time() - j['t'], 1)
            return self._send(200, out)
        if u.path == '/jobs':
            _gc()
            with LOCK:
                return self._send(200, [dict(sym=k, state=j['state'], day=j.get('day'), age_s=round(time.time() - j['t'], 1))
                                        for k, j in JOBS.items()])
        self._send(404, dict(error='not found'))

    def do_POST(self):
        u = urlparse(self.path)
        if u.path == '/ack':
            sym = (parse_qs(u.query).get('sym') or [''])[0].upper()
            with LOCK:
                if JOBS.get(sym, {}).get('state') in ('done', 'error'):
                    JOBS.pop(sym, None)
            return self._send(200, dict(ok=True))
        if u.path != '/run':
            return self._send(404, dict(error='not found'))
        try:
            n = int(self.headers.get('Content-Length') or 0)
            body = json.loads(self.rfile.read(n) or b'{}')
        except Exception:
            return self._send(400, dict(error='bad body'))
        sym = str(body.get('sym') or '').upper()
        if not SYM_RE.match(sym):
            return self._send(400, dict(error='bad ticker'))
        if not body.get('key_id') or not body.get('secret'):
            return self._send(400, dict(error='no key'))
        day = body.get('day') if re.match(r'^\d{4}-\d{2}-\d{2}$', str(body.get('day') or '')) else None
        j = _start(sym, body['key_id'], body['secret'], day)
        self._send(202, dict(state=j['state'], phase=j.get('phase')))


def _bye(signum, frame):
    # This server is the container's PID 1, and Linux ignores SIGTERM for PID 1 unless the program handles it, so without this
    # the Worker's stop() never stopped the container: it stayed up, billed on its 6 GiB, all day (found 13 Dec 2026).
    os._exit(0)


if __name__ == '__main__':
    import signal
    signal.signal(signal.SIGTERM, _bye)
    signal.signal(signal.SIGINT, _bye)
    WORK.mkdir(parents=True, exist_ok=True)
    ThreadingHTTPServer(('0.0.0.0', 8080), H).serve_forever()

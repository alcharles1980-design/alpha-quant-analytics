"""AQA shim for the lab's lab.data.alpaca.get (the same retries and return shape; read-only GET; keys from the environment, see
momentum/data.py). No order code."""
import time

import requests

from momentum.data import headers

DATA = "https://data.alpaca.markets"
TRADE = "https://paper-api.alpaca.markets"
_SESSION = None


def session():
    global _SESSION
    if _SESSION is None:
        _SESSION = requests.Session()
    return _SESSION


def get(path, params=None, kind="data", tries=6, timeout=60):
    """GET with retries. Returns (status, json_or_None, elapsed_seconds, n_bytes). Never raises on HTTP errors."""
    base = DATA if kind == "data" else TRADE
    url = base + path
    last = (None, None, 0.0, 0)
    for a in range(tries):
        t0 = time.perf_counter()
        try:
            r = session().get(url, headers=headers(), params=params, timeout=timeout)
            el = time.perf_counter() - t0
            if r.status_code == 200:
                return 200, r.json(), el, len(r.content)
            last = (r.status_code, None, el, len(r.content))
            if r.status_code in (400, 401, 403, 404, 422):
                return last
            if r.status_code == 429:
                time.sleep(3 + 3 * a)
                continue
        except requests.RequestException as ex:  # network hiccup
            last = (f"EXC:{type(ex).__name__}", None, time.perf_counter() - t0, 0)
        time.sleep(1 + 2 * a)
    return last

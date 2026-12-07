"""AQA shim for the lab's lab.data.alpaca (choplab): get() and paged() verbatim from quant-research-lab (657ba0c9), with the key from
the environment (APCA_DATA_KEY_ID / APCA_DATA_SECRET_KEY, set by choplab/run.py from the app's own key, rpc get_app_client_keys: AQA's
Algo Trader Plus key; the lab reads ~/.config/alpaca/paper.env). Never printed. Read-only GET; no order code."""
from __future__ import annotations

import os
import time

import requests

DATA = "https://data.alpaca.markets"
TRADE = "https://paper-api.alpaca.markets"
_SESSION = None


def _headers(kind: str) -> dict:
    return {"APCA-API-KEY-ID": os.environ["APCA_DATA_KEY_ID"], "APCA-API-SECRET-KEY": os.environ["APCA_DATA_SECRET_KEY"]}


def session() -> requests.Session:
    global _SESSION
    if _SESSION is None:
        _SESSION = requests.Session()
    return _SESSION


def get(path: str, params: dict | None = None, kind: str = "data", tries: int = 6, timeout: int = 60):
    """GET with retries. Returns (status, json_or_None, elapsed_seconds, n_bytes). Never raises on HTTP errors."""
    base = DATA if kind == "data" else TRADE
    url = base + path
    last = (None, None, 0.0, 0)
    for a in range(tries):
        t0 = time.perf_counter()
        try:
            r = session().get(url, headers=_headers(kind), params=params, timeout=timeout)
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


def paged(path: str, params: dict, item_key: str, kind: str = "data", max_pages: int = 100000):
    """Yield (page_json, items) over next_page_token pagination."""
    p = dict(params)
    for _ in range(max_pages):
        st, j, el, nb = get(path, p, kind)
        if st != 200:
            raise RuntimeError(f"Alpaca GET {path} failed: status={st}")
        items = j.get(item_key) or []
        yield j, items, el, nb
        tok = j.get("next_page_token")
        if not tok:
            return
        p["page_token"] = tok

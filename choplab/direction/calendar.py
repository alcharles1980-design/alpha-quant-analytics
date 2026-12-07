"""AQA shim for the lab's direction/calendar.py (choplab): only sessions(), which engine/choppiness.py uses. from_records and _hhmm are
verbatim copies of the lab's (quant-research-lab direction/calendar.py at 657ba0c9); sessions() reads Alpaca's market calendar
(/v2/calendar, the trading API, GET) instead of the lab's file calendar_2015-12_2026-12.json, which stops at the end of 2026."""
from __future__ import annotations

from functools import lru_cache

import pandas as pd

ET = 'America/New_York'


def _hhmm(s: str) -> str:
    s = s.replace(':', '')
    return f'{s[:2]}:{s[2:]}'


def from_records(recs) -> pd.DataFrame:
    rows = []
    for r in recs:
        d = pd.Timestamp(r['date'])
        at = lambda hm: pd.Timestamp(f"{r['date']} {_hhmm(hm)}").tz_localize(ET)
        rows.append(dict(d=d, pre=at(r.get('session_open', '0400')), open=at(r['open']), close=at(r['close']),
                         post=at(r.get('session_close', '2000'))))
    S = pd.DataFrame(rows).sort_values('d').reset_index(drop=True)
    S['early'] = S.close.dt.hour * 60 + S.close.dt.minute < 16 * 60
    return S


@lru_cache(maxsize=1)
def sessions(path: str | None = None) -> pd.DataFrame:
    from lab.data import alpaca as A
    end = (pd.Timestamp.now(tz=ET) + pd.Timedelta(days=400)).strftime('%Y-%m-%d')
    st, j, _, _ = A.get('/v2/calendar', {'start': '2015-12-01', 'end': end}, kind='trade')
    if st != 200 or not j:
        raise RuntimeError(f'Alpaca calendar: status {st}')
    return from_records(j)

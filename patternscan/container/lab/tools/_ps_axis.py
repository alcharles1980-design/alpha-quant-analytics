"""AQA addition (Chart Pattern Scan, v795; not in the lab): real bar times for charts drawn from stand-in dates.

mtf.py hands every engine one stand-in calendar date per bar (so intraday, monthly and yearly bars run through the lab's engines
unchanged) and writes PS_DATEMAP, a JSON file {stand-in date: real bar label}. The two chart tools call ticks() and real() only
when PS_DATEMAP is set; without it they draw exactly as the lab's code does.
"""
import json, os
import pandas as pd

_MAP = None


def active():
    return bool(os.environ.get('PS_DATEMAP'))


def _map():
    global _MAP
    if _MAP is None:
        _MAP = json.load(open(os.environ['PS_DATEMAP']))
    return _MAP


def real(d):
    """The real label of a stand-in date ('2026-12-12 15:30', '2026-12-12', '2026-12', '2026')."""
    return _map().get(str(d), str(d))


def label():
    return os.environ.get('PS_TF_LABEL', '')


def ticks(dates, most=9):
    """(positions, labels) for the x axis: a tick where the day / month / year of the real bar changes, at the coarsest unit
    that still gives a few ticks, thinned to at most `most`."""
    lab = [real(d) for d in dates]
    intraday = any(' ' in x for x in lab)
    dt = pd.to_datetime([x if len(x) > 7 else (x + '-01' if len(x) == 7 else x + '-01-01') for x in lab])
    span_days = (dt[-1] - dt[0]).days if len(dt) > 1 else 0
    if intraday and span_days <= 45:
        key, fmt = dt.strftime('%Y-%m-%d'), '%-d %b'
    elif span_days <= 1200:
        key, fmt = dt.strftime('%Y-%m'), '%b %y' if span_days > 330 else '%b'
    else:
        key, fmt = dt.strftime('%Y'), '%Y'
    pos = [i for i in range(1, len(dt)) if key[i] != key[i - 1]]
    if len(pos) > most:
        step = -(-len(pos) // most)
        pos = pos[::step]
    return pos, [dt[i].strftime(fmt) for i in pos]

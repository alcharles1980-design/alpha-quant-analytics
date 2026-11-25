"""Inverse ETFs are left out of every ADV list and every report built on them (Albert's standing rule; applied to the kit by AQA
on 25 Nov 2026). Two sources, either one excludes a name:
  1. public.adv_list_exclusions in the app's database (read with the app's key; the table has a read policy). If it cannot be read the
     caller stops: a list built without it could carry an inverse fund.
  2. A name rule for funds (ETF / ETN / ETV / ETS only, so no company is caught by a word in its name): Bear, Inverse, UltraShort,
     ProShares Short, UltraPro Short, "2x Short" and the like, "Short QQQ / S&P / Russell / Dow". The same rule as the app's
     Stock Selection page (SS_INV). "Short-Term" or "Ultra-Short" bond funds do not match it.
"""
import os, re
import requests

FUNDS = {'ETF', 'ETN', 'ETV', 'ETS'}
INV_NAME = re.compile(r'(^|[^a-z])(bear|inverse|ultrashort|proshares short|ultrapro short|\d+(\.\d+)?x short|short (qqq|s&p|russell|dow))([^a-z]|$)', re.I)


def table():
    """Tickers in public.adv_list_exclusions."""
    url = os.environ.get('SUPABASE_URL') or os.environ.get('SB_URL')
    key = os.environ.get('SUPABASE_KEY') or os.environ.get('SB_PUBLISHABLE_KEY')
    if not url or not key: raise RuntimeError('exclusions: SUPABASE_URL / SUPABASE_KEY not set, cannot read adv_list_exclusions')
    r = requests.get(f'{url}/rest/v1/adv_list_exclusions', params={'select': 'ticker'}, timeout=30,
                     headers={'apikey': key, 'Authorization': f'Bearer {key}'})
    r.raise_for_status()
    t = {x['ticker'] for x in r.json()}
    if not t: raise RuntimeError('exclusions: adv_list_exclusions returned no rows (expected at least the 5 inverse ETFs)')
    return t


def by_name(name, asset_type):
    return asset_type in FUNDS and isinstance(name, str) and bool(INV_NAME.search(name))


def excluded(frame, tickers=None):
    """frame: DataFrame with columns ticker, name, asset_type. Returns {ticker: reason} for every name to leave out."""
    tab = table() if tickers is None else set(tickers)
    out = {}
    for t, n, a in zip(frame.ticker, frame.name, frame.asset_type):
        if t in tab: out[t] = 'adv_list_exclusions'
        elif by_name(n, a): out[t] = f'inverse fund by name: {n}'
    return out

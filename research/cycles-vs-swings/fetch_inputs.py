"""Pull the two inputs with the app's public key: the cycles bot's day reports (cached_cycles_reports) and the whole-day rows
(wholeday_ranges, every name and session). Writes reports.json and wholeday.json here."""
import json, re, requests
src = open('../../' + sorted(__import__('glob').glob('../../app_v*.jsx'), key=lambda p: int(re.search(r'v(\d+)', p).group(1)))[-1].split('/')[-1]).read()
U = re.search(r"var SB_URL='([^']+)'", src).group(1); K = re.search(r"var SB_KEY='([^']+)'", src).group(1)
H = {'apikey': K, 'Authorization': 'Bearer ' + K, 'Range-Unit': 'items'}
def pages(path):
    out, i = [], 0
    while True:
        r = requests.get(U + '/rest/v1/' + path, headers={**H, 'Range': f'{i}-{i + 999}'}, timeout=60); r.raise_for_status(); b = r.json(); out += b
        if len(b) < 1000: return out
        i += 1000
rep = pages('cached_cycles_reports?select=kind,period_start,period_end,md&kind=in.(day,roll22)&order=period_end')
wd = pages('wholeday_ranges?select=*&order=ticker,session_date')
json.dump(rep, open('reports.json', 'w')); json.dump(wd, open('wholeday.json', 'w'))
json.dump(pages('cached_cycles_reports?select=kind,period_start,period_end,md&kind=eq.roll5&order=period_end'), open('reports_roll5.json', 'w'))
print(len(rep), 'reports;', len(wd), 'whole-day rows;', len({x['session_date'] for x in wd}), 'sessions')

"""Research backfill of whole-day (4 am-8 pm) ranges with the night job's own code (wholeday/wholeday.py compute_session,
3 trades or $100k). Local only: rows go to a JSONL file, nothing is written to the database. Resumable."""
import os, sys, re, json
sys.path.insert(0, '/home/claude/alpha-quant-analytics/wholeday')
src = open('/home/claude/alpha-quant-analytics/app_v739.jsx').read()
os.environ['SUPABASE_URL'] = re.search(r"var SB_URL='([^']+)'", src).group(1)
os.environ['SUPABASE_KEY'] = re.search(r"var SB_KEY='([^']+)'", src).group(1)
os.environ['WHOLEDAY_LOCAL'] = '1'
import wholeday as wd
OUT = sys.argv[1]; START, END = sys.argv[2], sys.argv[3]
wd.load_keys()
tickers = wd.universe()
cal = [(c['date'], c['close']) for c in wd.aget(f'{wd.TRADING}/calendar', dict(start=START, end=END))]
done = set()
if os.path.exists(OUT):
    for line in open(OUT):
        done.add(json.loads(line)['session'])
print('names', len(tickers), 'sessions', len(cal), cal[0], cal[-1], 'already done', len(done), flush=True)
with open(OUT, 'a') as f:
    for d, close in cal:
        if d in done: continue
        rows, info = wd.compute_session(d, close, tickers)
        f.write(json.dumps(dict(session=d, close=close, info=info, rows=rows), default=str) + '\n'); f.flush()
print('DONE', wd.STATS, flush=True)

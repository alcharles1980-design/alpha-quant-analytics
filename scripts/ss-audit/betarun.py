"""Run Beta return locally (cycles/beta_rank.py, no publish) into a JSON file for betacheck.py.

  SUPABASE_URL=... SUPABASE_KEY=<anon key> ADV_KIT_DATA=<data folder> python3 betarun.py OUT.json DAY [DAY ...] [--names=A,B]

The Alpaca keys are read from the app (rpc get_app_client_keys, via cycles/run_cycles.load_keys) into this process only, never printed.
Bars missing from ADV_KIT_DATA are pulled (minutes 04:00-20:00 and the night before each bot day, with the 23/5 feed rule and the 00:00
ET minute built from the tape when Alpaca's bar is late: cycles/pull_boats.py)."""
import os, sys, runpy
HERE = os.path.dirname(os.path.abspath(__file__)); CYC = os.path.abspath(os.path.join(HERE, '..', '..', 'cycles'))
sys.path.insert(0, CYC)
import run_cycles as RC
RC.load_keys()
os.environ['BETA_OUT'] = sys.argv[1]
sys.argv = ['beta_rank.py'] + sys.argv[2:]
runpy.run_path(os.path.join(CYC, 'beta_rank.py'), run_name='__main__')

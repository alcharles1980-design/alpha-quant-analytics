"""Run a command with AQA's Polygon key (from the app source) in the environment only; never printed or stored."""
import os, re, sys, glob, subprocess
src = open(sorted(glob.glob('/home/claude/alpha-quant-analytics/app_v*.jsx'), key=lambda p: int(re.search(r'v(\d+)', p).group(1)))[-1]).read()
k = re.findall(r"['\"](Nhwwc_[A-Za-z0-9_]{10,})['\"]", src)[0]
sys.exit(subprocess.run(sys.argv[1:], env=dict(os.environ, POLYGON_API_KEY=k)).returncode)

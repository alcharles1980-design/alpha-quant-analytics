"""Build-time warm-up: import the lab code and the ten libraries, and run stumpy once so numba's cache is filled."""
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), 'lab'))
os.chdir(os.path.join(os.path.dirname(__file__), 'lab'))
import numpy as np, talib  # noqa: F401
from engine import patterns, pattern_libs, trendlines, trend_states  # noqa: F401
from vendor.patterns import stumpy, trendlib, candlekit, taew, trendln, pytrendline  # noqa: F401
from vendor.patterns.smc import smc  # noqa: F401
x = np.cumsum(np.random.default_rng(0).normal(size=600))
stumpy.stump(x, 20)
print('warm ok')

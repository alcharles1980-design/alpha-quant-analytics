"""Build-time warm-up: import the lab code and the ten libraries, and run stumpy once so numba's cache is filled."""
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), 'lab'))
os.chdir(os.path.join(os.path.dirname(__file__), 'lab'))
import numpy as np, talib  # noqa: F401
from engine import patterns, pattern_libs, trendlines, trend_states  # noqa: F401
from vendor.patterns import stumpy, trendlib, candlekit, taew, trendln, pytrendline  # noqa: F401
from vendor.patterns.smc import smc  # noqa: F401
# every module the adapters in engine/pattern_libs.py import, so a missing package fails the build, not a scan
from vendor.patterns.harmonic_dj import HarmonicDetector  # noqa: F401
from vendor.patterns.neurotrader import head_shoulders, flags_pennants, harmonic_patterns, directional_change, mp_support_resist  # noqa: F401
from vendor.patterns.wave_alpha.domain import Bar, Interval  # noqa: F401
from vendor.patterns.wave_alpha.pivots.multi_degree import detect_multi_degree  # noqa: F401
from vendor.patterns.wave_alpha.elliott.enumerator import enumerate_counts  # noqa: F401
import mplfinance  # noqa: F401
x = np.cumsum(np.random.default_rng(0).normal(size=600))
stumpy.stump(x, 20)
print('warm ok')

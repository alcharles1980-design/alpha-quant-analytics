from .structs import TrendlineTypes, CandlestickData
def plot(*a, **k):  # AQA lab: bokeh is imported only when plotting
    from .plot import plot as _plot
    return _plot(*a, **k)
from .detect import get_pivots, detect
__all__ = ['TrendlineTypes', 'CandlestickData', 'get_pivots', 'detect', 'plot']
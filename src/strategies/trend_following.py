"""Bounded MA trend/slope and prior-channel breakout strategies."""
import pandas as pd
from .common import FoldStrategy, signal_frame


class Strategy(FoldStrategy):
    family = 'trend_following'
    methods = ('ma_crossover', 'ma_slope', 'price_breakout')
    default_method = 'ma_crossover'

    def generate_signals(self, features, *, history=None):
        f = self.checked_query(features, history)
        p = self.parameters
        close = f.price_close
        if p['method'] == 'ma_crossover':
            score = close.rolling(p['fast_ma']).mean() / close.rolling(p['slow_ma']).mean() - 1
        elif p['method'] == 'ma_slope':
            score = close.rolling(p['slow_ma']).mean().pct_change(p['fast_ma'], fill_method=None)
        else:
            upper = f.price_high.shift(1).rolling(p['breakout_lookback']).max()
            lower = f.price_low.shift(1).rolling(p['breakout_lookback']).min()
            score = pd.Series(0., index=f.index).mask(close > upper, 1.).mask(close < lower, -1.)
        return signal_frame(features, score.reindex(features.index))

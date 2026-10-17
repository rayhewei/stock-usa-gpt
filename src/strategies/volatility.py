"""Bounded volatility rules; returning inside the trigger yields NEUTRAL."""
import numpy as np
import pandas as pd
from .common import FoldStrategy, signal_frame


class Strategy(FoldStrategy):
    family = 'volatility'
    methods = ('bollinger_breakout', 'atr_expansion', 'volatility_squeeze')
    default_method = 'bollinger_breakout'

    def generate_signals(self, features, *, history=None):
        f = self.checked_query(features, history)
        p = self.parameters
        c = f.price_close
        mean = c.rolling(p['bollinger_period']).mean()
        sd = c.rolling(p['bollinger_period']).std(ddof=0)
        z = (c - mean) / sd.replace(0, np.nan)
        if p['method'] == 'atr_expansion':
            tr = pd.concat([f.price_high - f.price_low, (f.price_high - c.shift()).abs(),
                            (f.price_low - c.shift()).abs()], axis=1).max(axis=1)
            atr = tr.rolling(p['atr_period']).mean()
            score = c.pct_change(fill_method=None).where(tr > p['atr_multiplier'] * atr.shift(1), 0.)
        else:
            trigger = z.abs() >= p['atr_multiplier']
            if p['method'] == 'volatility_squeeze':
                width = sd / mean
                trigger &= width.shift(1) < width.shift(1).rolling(p['bollinger_period']).median()
            score = z.where(trigger, 0.)
        return signal_frame(features, score.reindex(features.index))

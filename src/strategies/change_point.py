"""Two-sided causal CUSUM; training moments are frozen per development fold."""
import numpy as np
import pandas as pd
from .common import signal_frame
from .extension_common import ExtensionStrategy


class Strategy(ExtensionStrategy):
    family = 'change_point'

    def _fit(self, targets, label_end):
        returns = self.history.price_close.pct_change(fill_method=None).dropna()
        if len(returns) < 20 or returns.std(ddof=0) <= 0:
            raise ValueError('CUSUM requires at least 20 variable training returns')
        self.mean = float(returns.mean())
        self.scale = float(returns.std(ddof=0))
        self.fit_index = returns.index

    def generate_signals(self, features, *, history=None):
        combined = self.checked_query(features, history)
        returns = combined.price_close.pct_change(fill_method=None)
        up = down = 0.
        state = remaining = 0
        scores = pd.Series(0., index=combined.index)
        # Replay from the same fitted boundary, including any embargo observations.
        for date, value in returns.loc[returns.index > self.training_end].items():
            z = (value-self.mean)/self.scale
            up = max(0., up+z-self.parameters['drift'])
            down = min(0., down+z+self.parameters['drift'])
            remaining = max(0, remaining-1)
            if max(up, -down) >= self.parameters['threshold']:
                state = 1 if up > -down else -1
                remaining = self.parameters['holding_sessions']
                up = down = 0.
            scores.loc[date] = state if remaining else 0
        return signal_frame(features, scores.reindex(features.index))

"""Volatility-normalized trailing log momentum; no position-sizing override."""
import numpy as np
from .common import signal_frame
from .extension_common import ExtensionStrategy


class Strategy(ExtensionStrategy):
    family = 'volatility_normalized'

    def generate_signals(self, features, *, history=None):
        combined = self.checked_query(features, history)
        window = self.parameters['lookback']
        returns = np.log(combined.price_close).diff()
        scale = returns.rolling(window).std(ddof=0)*np.sqrt(window)
        score = (returns.rolling(window).sum()/scale.where(scale > 0)).replace([np.inf, -np.inf], np.nan)
        return signal_frame(features, score.reindex(features.index), self.parameters['score_threshold'])

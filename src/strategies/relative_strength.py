"""Stock versus SPY and XLB compounded trailing returns; both must agree."""
import numpy as np
from .common import signal_frame
from .extension_common import ExtensionStrategy, momentum


class Strategy(ExtensionStrategy):
    family = 'relative_strength'

    def generate_signals(self, features, *, history=None):
        combined = self.checked_query(features, history)
        window = self.parameters['lookback']
        own = momentum(combined, window)
        excess = []
        for name in ('spy_return_1', 'xlb_return_1'):
            if name not in combined:
                raise ValueError('Both approved SPY and XLB return series required')
            returns = combined[name]
            if ((returns.dropna() <= -1) | ~np.isfinite(returns.dropna())).any():
                raise ValueError('Invalid benchmark return')
            benchmark = (1+returns).rolling(window).apply(np.prod, raw=True)-1
            excess.append(own-benchmark)
        threshold = self.parameters['minimum_excess_return']
        score = own*0
        score.loc[(own > 0) & (excess[0] > threshold) & (excess[1] > threshold)] = 1
        score.loc[(own < 0) & (excess[0] < -threshold) & (excess[1] < -threshold)] = -1
        return signal_frame(features, score.reindex(features.index))

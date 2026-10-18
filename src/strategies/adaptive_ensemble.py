"""Training-learned expert weights conditional on causal volatility regime.

Weights remain frozen during validation. Adaptation selects the training-derived
weight row; it does not learn from validation outcomes or claim trading P&L.
"""
import numpy as np
import pandas as pd
from .common import signal_frame
from .extension_common import ExtensionStrategy, experts


class Strategy(ExtensionStrategy):
    family = 'adaptive_ensemble'
    constants = {'expert_count': 3, 'regime_window': 20}

    def _fit(self, targets, label_end):
        ret = self.history.price_close.pct_change(fill_method=None)
        vol = ret.rolling(20).std()
        if vol.notna().sum() < 20:
            raise ValueError('Insufficient volatility-regime training observations')
        self.volatility_boundary = float(vol.median())
        signals = experts(self.history, self.parameters['lookback'])
        # At row t, only forecast from t-1 and realized return at t are scored.
        reward = np.roll(signals, 1, axis=0)*ret.to_numpy()[:, None]
        reward[0] = np.nan
        regime = (vol.shift(1) > self.volatility_boundary).astype(int)
        self.weights = np.zeros((2, 3))
        for r in (0, 1):
            valid = (regime.to_numpy() == r) & np.isfinite(reward).all(axis=1) & vol.shift(1).notna().to_numpy()
            utility = reward[valid].mean(axis=0) if valid.any() else np.zeros(3)
            utility = utility/self.parameters['temperature']
            weight = np.exp(utility-utility.max())
            self.weights[r] = weight/weight.sum()
        self.fit_index = vol.dropna().index

    def generate_signals(self, features, *, history=None):
        combined = self.checked_query(features, history)
        volatility = combined.price_close.pct_change(fill_method=None).rolling(20).std()
        regimes = (volatility > self.volatility_boundary).astype(int).to_numpy()
        values = (experts(combined, self.parameters['lookback'])*self.weights[regimes]).sum(axis=1)
        score = pd.Series(values, index=combined.index).where(volatility.notna(), 0.)
        return signal_frame(features, score.reindex(features.index), self.parameters['agreement_threshold'])

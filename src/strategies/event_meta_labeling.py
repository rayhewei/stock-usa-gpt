"""Supervised correctness gate for causal price-momentum events (not news labels)."""
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from .common import signal_frame
from .extension_common import ExtensionStrategy, momentum


class Strategy(ExtensionStrategy):
    family = 'event_meta_labeling'
    requires_targets = True
    constants = {'estimators': 100, 'n_jobs': 1, 'primary_event': 'nonzero trailing momentum'}

    def _fit(self, targets, label_end):
        if targets is None:
            raise ValueError('Purged fold-local directional targets and label_end required')
        x, y = self.training_matrix(targets, label_end)
        primary = np.sign(momentum(self.history, self.parameters['lookback'])).reindex(self.fit_index).to_numpy()
        event = np.isfinite(primary) & (primary != 0)
        correct = (primary[event] == y[event]).astype(int)
        if len(correct) < 8 or len(np.unique(correct)) < 2:
            raise ValueError('Insufficient price events with both correct and incorrect outcomes')
        self.model = RandomForestClassifier(n_estimators=100, max_depth=self.parameters['max_depth'],
                                            random_state=self.seed, n_jobs=1).fit(x[event], correct)
        self.event_fit_index = self.fit_index[event]

    def generate_signals(self, features, *, history=None):
        combined = self.checked_query(features, history)
        primary = np.sign(momentum(combined, self.parameters['lookback'])).reindex(features.index).fillna(0)
        score = pd.Series(0., index=features.index)
        x, valid = self.query_matrix(features)
        if x is not None:
            correct = list(self.model.classes_).index(1)
            accepted = self.model.predict_proba(x)[:, correct] >= self.parameters['probability_threshold']
            score.loc[valid] = primary.loc[valid].to_numpy()*accepted
        return signal_frame(features, score)

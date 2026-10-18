"""Fold-local classifier with explicit confidence and top-two margin abstention.

Probabilities are model outputs, not asserted calibrated success probabilities.
"""
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from .common import signal_frame
from .extension_common import ExtensionStrategy


class Strategy(ExtensionStrategy):
    family = 'selective_prediction'
    requires_targets = True
    constants = {'estimators': 100, 'n_jobs': 1}

    def _fit(self, targets, label_end):
        if targets is None:
            raise ValueError('Purged fold-local targets and label_end required')
        x, y = self.training_matrix(targets, label_end)
        if len(np.unique(y)) < 2:
            raise ValueError('At least two training classes required')
        self.model = RandomForestClassifier(n_estimators=100, max_depth=self.parameters['max_depth'],
                                            random_state=self.seed, n_jobs=1).fit(x, y)

    def generate_signals(self, features, *, history=None):
        self.checked_query(features, history)
        x, valid = self.query_matrix(features)
        score = pd.Series(0., index=features.index)
        if x is not None:
            probabilities = self.model.predict_proba(x)
            ordered = np.sort(probabilities, axis=1)
            margin = ordered[:, -1]-ordered[:, -2]
            accept = ((ordered[:, -1] >= self.parameters['probability_threshold']) &
                      (margin >= self.parameters['minimum_margin']) & (margin > 0))
            score.loc[valid] = self.model.classes_[probabilities.argmax(axis=1)]*accept
        return signal_frame(features, score)

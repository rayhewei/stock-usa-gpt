"""Fold-local RF/gradient-boosting classifiers with bounded confidence gates."""
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier, GradientBoostingClassifier
from .common import FoldStrategy


class Strategy(FoldStrategy):
    family = 'machine_learning'
    methods = ('random_forest', 'gradient_boosting')
    default_method = 'random_forest'
    constants = {'estimators': 100, 'n_jobs': 1}

    def __init__(self, parameters=None, **kwargs):
        super().__init__(parameters, **kwargs)
        self.methods = tuple(self.config['families'][self.family]['models'])
        if self.parameters['method'] not in self.methods:
            raise ValueError('Model is not enabled by configuration')

    def _fit(self, targets, label_end):
        if targets is None:
            raise ValueError('Fold-local training labels and label_end are required')
        x, y = self.training_matrix(targets, label_end)
        if len(np.unique(y)) < 2:
            raise ValueError('At least two training classes required')
        args = {'n_estimators': self.constants['estimators'], 'max_depth': self.parameters['max_depth'], 'random_state': self.seed}
        self.model = (RandomForestClassifier(**args, n_jobs=1) if self.parameters['method'] == 'random_forest'
                      else GradientBoostingClassifier(**args))
        self.model.fit(x, y)

    def generate_signals(self, features, *, history=None):
        self.checked_query(features, history)
        x, valid = self.query_matrix(features)
        result = pd.DataFrame({'state': 'NEUTRAL', 'signal_timestamp': pd.to_datetime(features.signal_timestamp_utc, utc=True)}, index=features.index)
        if x is not None:
            probs = self.model.predict_proba(x)
            classes = self.model.classes_[probs.argmax(axis=1)]
            confident = probs.max(axis=1) >= self.parameters['probability_threshold']
            ties = (probs == probs.max(axis=1)[:, None]).sum(axis=1) > 1
            state = np.select([confident & ~ties & (classes == 1), confident & ~ties & (classes == -1)], ['BULLISH', 'BEARISH'], default='NEUTRAL')
            result.loc[valid, 'state'] = state
        return result

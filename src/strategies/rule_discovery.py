"""Bounded interpretable tree-rule ensemble; no evolutionary/parameter search."""
import numpy as np
import pandas as pd
from sklearn.ensemble import ExtraTreesClassifier
from sklearn.tree import export_text
from .common import FoldStrategy


class Strategy(FoldStrategy):
    family = 'rule_discovery'
    methods = ('tree_rules',)
    default_method = 'tree_rules'

    def _fit(self, targets, label_end):
        if targets is None:
            raise ValueError('Fold-local training labels and label_end required')
        x, y = self.training_matrix(targets, label_end)
        if len(np.unique(y)) < 2:
            raise ValueError('At least two training classes required')
        self.model = ExtraTreesClassifier(n_estimators=self.parameters['population'], max_depth=self.parameters['max_depth'], random_state=self.seed, n_jobs=1).fit(x, y)

    def generate_signals(self, features, *, history=None):
        self.checked_query(features, history)
        x, valid = self.query_matrix(features)
        result = pd.DataFrame({'state': 'NEUTRAL', 'signal_timestamp': pd.to_datetime(features.signal_timestamp_utc, utc=True)}, index=features.index)
        if x is not None:
            probs = self.model.predict_proba(x)
            classes = self.model.classes_[probs.argmax(axis=1)]
            unique = (probs == probs.max(axis=1)[:, None]).sum(axis=1) == 1
            result.loc[valid, 'state'] = np.select([unique & (classes == 1), unique & (classes == -1)], ['BULLISH', 'BEARISH'], default='NEUTRAL')
        return result

    def explain_rules(self, limit=1):
        if not self.fitted or not 1 <= limit <= self.parameters['population']:
            raise ValueError('Fit first and request a valid number of rule trees')
        return [export_text(tree, feature_names=self.selected_columns) for tree in self.model.estimators_[:limit]]

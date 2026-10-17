"""Trailing-training-window KMeans/HMM regimes with causal validation filtering."""
import numpy as np
import pandas as pd
from sklearn.cluster import KMeans
from hmmlearn.hmm import GaussianHMM
from .common import FoldStrategy, signal_frame, filter_hmm


class Strategy(FoldStrategy):
    family = 'market_regime'
    methods = ('clustering', 'hmm')
    default_method = 'clustering'
    constants = {'hmm_iterations': 50, 'kmeans_initializations': 10}

    def _fit(self, targets, label_end):
        if len(self.history) < self.parameters['lookback']:
            raise ValueError('Insufficient history for regime lookback')
        x, _ = self.training_matrix(lookback=self.parameters['lookback'])
        self.return_feature_index = self.selected_columns.index('return_1') if 'return_1' in self.selected_columns else None
        if self.return_feature_index is None:
            raise ValueError('Regimes require nonconstant historical returns')
        if self.parameters['method'] == 'clustering':
            self.model = KMeans(n_clusters=self.parameters['states'], n_init=self.constants['kmeans_initializations'], random_state=self.seed).fit(x)
            centers = self.model.cluster_centers_
        else:
            self.model = GaussianHMM(n_components=self.parameters['states'], covariance_type='diag', n_iter=self.constants['hmm_iterations'], random_state=self.seed).fit(x)
            centers = self.model.means_
        self.state_returns = centers[:, self.return_feature_index] * self.scaler.scale_[self.return_feature_index] + self.scaler.mean_[self.return_feature_index]
        self.training_x = x

    def generate_signals(self, features, *, history=None):
        self.checked_query(features, history)
        x, valid = self.query_matrix(features)
        score = pd.Series(np.nan, index=features.index)
        if x is not None:
            if self.parameters['method'] == 'clustering':
                score.loc[valid] = self.state_returns[self.model.predict(x)]
            else:
                _, alpha = filter_hmm(self.model, self.training_x)
                if history is not None:
                    extra = history.loc[history.index > self.training_end]
                    if len(extra):
                        context, _ = self.query_matrix(extra)
                        if context is not None:
                            _, alpha = filter_hmm(self.model, context, alpha)
                posterior, _ = filter_hmm(self.model, x, alpha)
                score.loc[valid] = posterior @ self.state_returns
        return signal_frame(features, score)

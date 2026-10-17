"""Local pretrained-model adapter, with no downloads or substitute fake model.

A trusted artifact must implement predict_returns(context, horizon=..., random_seed=...) -> scalar
fractional price return. Provenance is an operator attestation, not proof that
a third-party pretraining corpus was free of overlap. Review before research use.
"""
import hashlib
from copy import deepcopy
import json
from pathlib import Path
import joblib
import numpy as np
import pandas as pd
from .common import signal_frame
from .extension_common import ExtensionStrategy


class Strategy(ExtensionStrategy):
    family = 'time_series_foundation'

    def __init__(self, parameters=None, *, model_path=None, provenance_path=None, **kwargs):
        super().__init__(parameters, **kwargs)
        self.model_path = None if model_path is None else Path(model_path)
        self.provenance_path = None if provenance_path is None else Path(provenance_path)

    def _fit(self, targets, label_end):
        if self.model_path is None or self.provenance_path is None:
            raise RuntimeError('No approved local pretrained foundation model supplied')
        provenance = json.loads(self.provenance_path.read_text())
        checksum = hashlib.sha256(self.model_path.read_bytes()).hexdigest()
        if provenance.get('approved') is not True or not provenance.get('source') or provenance.get('model_sha256') != checksum:
            raise ValueError('Unapproved model, missing source or artifact checksum mismatch')
        cutoff = pd.Timestamp(provenance['pretrained_through'])
        if pd.isna(cutoff) or cutoff.tzinfo is None:
            raise ValueError('Timezone-aware pretraining cutoff required')
        if cutoff >= pd.Timestamp(self.history.index[0]).tz_localize('UTC'):
            raise PermissionError('Pretraining overlaps this research history')
        if len(self.history) < self.parameters['context_length']:
            raise ValueError('Insufficient training context for pretrained model')
        # Deserialization is explicitly restricted to operator-approved local files.
        self.model = joblib.load(self.model_path)
        if not callable(getattr(self.model, 'predict_returns', None)):
            raise TypeError('Model must expose predict_returns(context, horizon=...)')
        self.provenance = provenance

    def generate_signals(self, features, *, history=None):
        combined = self.checked_query(features, history)
        score = pd.Series(0., index=features.index)
        length = self.parameters['context_length']
        for date in features.index:
            # One prefix per decision; model never receives later validation rows.
            context = combined.loc[:date, 'price_close'].iloc[-length:].to_numpy(copy=True)
            forecast = np.asarray(deepcopy(self.model).predict_returns(
                context, horizon=self.parameters['horizon'], random_seed=self.seed))
            if forecast.ndim != 0 or not np.isfinite(forecast).item():
                raise ValueError('Foundation model must return one finite fractional return')
            score.loc[date] = float(forecast)
        return signal_frame(features, score, self.parameters['minimum_forecast_return'])

    def metadata(self):
        result = super().metadata()
        result['pretrained_model'] = self.provenance
        result['provenance_independently_verified'] = False
        return result

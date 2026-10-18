"""P0 event-based meta prediction with purged, next-open training labels."""
import hashlib
import numpy as np
import pandas as pd
import yaml
from src.event_labels import price_events, training_event_labels
from src.probability_calibration import ChronologicalCalibratedForest
from .common import ROOT, signal_frame
from .extension_common import ExtensionStrategy


class Strategy(ExtensionStrategy):
    family = 'event_meta_labeling'

    def _fit(self, targets, label_end):
        if targets is not None or label_end is not None:
            raise ValueError('P0 event labels are generated internally from training-only prices')
        from src.advanced_research import shared_features
        self.policy = yaml.safe_load((ROOT/'config/advanced_research.yaml').read_text())
        event = self.policy['events']
        y, ends, self.event_ledger = training_event_labels(self.history, self.rules,
            horizon=event['maximum_label_sessions'], atr_threshold=event['atr_threshold'])
        features = shared_features(self.history, self.parameters['lookback'])
        calibration = self.policy['calibration']
        self.model = ChronologicalCalibratedForest(seed=self.seed, max_depth=self.parameters['max_depth'],
            fraction=calibration['fraction_of_training'], minimum_rows=calibration['minimum_rows']).fit(
                {'stock': features}, {'stock': y.abs()}, {'stock': ends})
        self.fit_index = pd.DatetimeIndex(self.model.audit['stocks']['stock']['estimator_sessions'])

    def generate_signals(self, features, *, history=None):
        from src.advanced_research import shared_features, probability_states, event_holding_states
        combined = self.checked_query(features, history)
        event = self.policy['events']
        x = shared_features(combined, self.parameters['lookback']).loc[features.index]
        primary = price_events(combined, event['atr_threshold']).loc[features.index]
        valid = np.isfinite(x.to_numpy()).all(axis=1)
        accepted = pd.Series(0., index=features.index)
        if valid.any():
            accepted.loc[valid] = probability_states(self.model.predict_proba('stock', x.loc[valid]),
                self.model.classes_, self.parameters, primary.loc[valid].to_numpy())
        states = pd.Series(event_holding_states(primary.to_numpy(), accepted.to_numpy(),
            event['maximum_label_sessions']), index=features.index)
        states.loc[~valid] = 0.
        return signal_frame(features, states)

    def metadata(self):
        result = super().metadata()
        result.update(event_policy=self.policy['events'], calibration_policy=self.policy['calibration'],
            calibration=self.model.audit, event_labels_sha256=hashlib.sha256(self.event_ledger.to_csv(index=False).encode()).hexdigest())
        for name in ('src/event_labels.py','src/probability_calibration.py','src/advanced_research.py'):
            result['source_sha256'][name] = hashlib.sha256((ROOT/name).read_bytes()).hexdigest()
        return result

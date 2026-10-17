"""P0 calibrated abstention variant. Existing selective models remain unchanged."""
import numpy as np
import pandas as pd
from src.probability_calibration import ChronologicalCalibratedForest
from .common import MODEL_COLUMNS, signal_frame
from .extension_common import ExtensionStrategy


class Strategy(ExtensionStrategy):
    family = 'selective_prediction'
    requires_targets = True

    def _fit(self, targets, label_end):
        if targets is None or label_end is None:
            raise ValueError('Purged chronological targets and label_end required')
        import yaml
        from .common import ROOT
        policy = yaml.safe_load((ROOT/'config/advanced_research.yaml').read_text())['calibration']
        self.calibration_policy = policy
        self.model = ChronologicalCalibratedForest(seed=self.seed, max_depth=self.parameters['max_depth'],
            fraction=policy['fraction_of_training'], minimum_rows=policy['minimum_rows']).fit(
                {'stock': self.history[list(MODEL_COLUMNS)]}, {'stock': targets}, {'stock': label_end})
        self.fit_index = pd.DatetimeIndex(self.model.audit['stocks']['stock']['estimator_sessions'])

    def generate_signals(self, features, *, history=None):
        self.checked_query(features, history)
        from src.advanced_research import probability_states
        x = features[list(MODEL_COLUMNS)]
        valid = np.isfinite(x.to_numpy()).all(axis=1)
        score = pd.Series(0., index=features.index)
        if valid.any():
            score.loc[valid] = probability_states(self.model.predict_proba('stock', x.loc[valid]),
                                                  self.model.classes_, self.parameters)
        return signal_frame(features, score)

    def metadata(self):
        result = super().metadata()
        result['calibration'] = self.model.audit
        result['calibration_policy'] = self.calibration_policy
        from .common import ROOT
        import hashlib
        for name in ('src/probability_calibration.py', 'src/advanced_research.py'):
            result['source_sha256'][name] = hashlib.sha256((ROOT/name).read_bytes()).hexdigest()
        return result

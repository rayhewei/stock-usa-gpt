"""Chronological training/calibration separation for single or pooled stocks."""
import numpy as np
import pandas as pd
from scipy.special import logit
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler


class ChronologicalCalibratedForest:
    """No random CV. Every estimator and calibration row belongs to outer training.

    Input dictionaries use synchronized training sessions. Stock adapters fit
    scalers on their own estimator rows and Platt maps on their own calibration
    rows. Universal fitting uses one scaler, forest and pooled calibration map.
    """
    def __init__(self, *, seed=42, max_depth=3, fraction=.25, minimum_rows=12, adapters=False):
        if not 0 < fraction < .5 or minimum_rows < 2:
            raise ValueError('Invalid chronological calibration policy')
        self.seed, self.max_depth = seed, max_depth
        self.fraction, self.minimum_rows, self.adapters = fraction, minimum_rows, adapters

    def fit(self, feature_sets, targets, label_ends):
        symbols = sorted(feature_sets)
        if not symbols or set(symbols) != set(targets) or set(symbols) != set(label_ends):
            raise ValueError('Aligned stock dictionaries required')
        index = feature_sets[symbols[0]].index
        if not index.is_unique or not index.is_monotonic_increasing:
            raise ValueError('Chronological unique training dates required')
        if any(not f.index.equals(index) for f in feature_sets.values()):
            raise ValueError('Cross-stock training dates must be synchronized')
        cutoff = int(len(index)*(1-self.fraction))
        if cutoff < self.minimum_rows or len(index)-cutoff < self.minimum_rows:
            raise ValueError('Insufficient chronological calibration history')
        self.calibration_start = index[cutoff]
        self.columns = list(feature_sets[symbols[0]].columns)
        self.training_end = index[-1]
        fit_rows, calibration_rows = {}, {}
        self.audit = {'calibration_start': str(self.calibration_start), 'training_end': str(self.training_end), 'stocks': {}}
        for symbol in symbols:
            x, y, ends = feature_sets[symbol], targets[symbol], label_ends[symbol]
            if list(x.columns) != self.columns or not y.index.equals(index) or not ends.index.equals(index):
                raise ValueError('Feature/target/end alignment required')
            labeled = y.notna()
            if not y[labeled].isin([-1, 0, 1]).all() or ends[labeled].isna().any() or (ends[labeled] > index[-1]).any() or (ends[labeled].to_numpy() < index[labeled].to_numpy()).any():
                raise PermissionError('Unknown or out-of-training label availability')
            complete = np.isfinite(x.to_numpy(dtype=float)).all(axis=1) & labeled.to_numpy()
            fit_mask = complete & (index < self.calibration_start) & (ends < self.calibration_start).to_numpy()
            cal_mask = complete & (index >= self.calibration_start)
            fit_rows[symbol], calibration_rows[symbol] = x.loc[fit_mask], x.loc[cal_mask]
            if len(fit_rows[symbol]) < self.minimum_rows or len(calibration_rows[symbol]) < self.minimum_rows:
                raise ValueError('Insufficient complete estimator/calibration rows: '+symbol)
            self.audit['stocks'][symbol] = {'estimator_sessions': [str(d) for d in x.index[fit_mask]],
                'calibration_sessions': [str(d) for d in x.index[cal_mask]],
                'estimator_label_end_max': str(ends.loc[fit_mask].max()),
                'calibration_label_end_max': str(ends.loc[cal_mask].max())}
        self.scalers = {}
        if self.adapters:
            for symbol in symbols: self.scalers[symbol] = StandardScaler().fit(fit_rows[symbol])
        else:
            self.scalers['pooled'] = StandardScaler().fit(pd.concat(fit_rows.values()))
        matrix = np.concatenate([self._transform(s, fit_rows[s]) for s in symbols])
        y = np.concatenate([targets[s].reindex(fit_rows[s].index).to_numpy(dtype=int) for s in symbols])
        if len(np.unique(y)) < 2:
            raise ValueError('At least two estimator classes required')
        self.model = RandomForestClassifier(n_estimators=100, max_depth=self.max_depth,
                                            random_state=self.seed, n_jobs=1).fit(matrix, y)
        self.classes_ = self.model.classes_
        probabilities, truths = {}, {}
        for s in symbols:
            probabilities[s] = self.model.predict_proba(self._transform(s, calibration_rows[s]))
            truths[s] = targets[s].reindex(calibration_rows[s].index).to_numpy(dtype=int)
        self.calibrators, self.constant_calibrations = {}, []
        groups = symbols if self.adapters else ['pooled']
        for group in groups:
            p = probabilities[group] if self.adapters else np.concatenate(list(probabilities.values()))
            y = truths[group] if self.adapters else np.concatenate(list(truths.values()))
            self.calibrators[group] = []
            for k, label in enumerate(self.classes_):
                binary = (y == label).astype(int)
                if len(np.unique(binary)) < 2:
                    self.calibrators[group].append(float((binary.sum()+1)/(len(binary)+2)))
                    self.constant_calibrations.append({'group': group, 'class': int(label), 'reason': 'single_class_calibration_sample'})
                else:
                    calibrator = LogisticRegression(random_state=self.seed).fit(
                        logit(np.clip(p[:, k], 1e-6, 1-1e-6))[:, None], binary)
                    self.calibrators[group].append(calibrator)
        self.audit['constant_calibrations'] = self.constant_calibrations
        return self

    def _transform(self, symbol, frame):
        return self.scalers[symbol if self.adapters else 'pooled'].transform(frame)

    def predict_proba(self, symbol, frame):
        if list(frame.columns) != self.columns or not np.isfinite(frame.to_numpy(dtype=float)).all():
            raise ValueError('Finite aligned prediction features required')
        raw = self.model.predict_proba(self._transform(symbol, frame))
        maps = self.calibrators[symbol if self.adapters else 'pooled']
        calibrated = np.column_stack([np.full(len(raw), mapping) if isinstance(mapping, float) else
            mapping.predict_proba(logit(np.clip(raw[:, k], 1e-6, 1-1e-6))[:, None])[:, 1]
            for k, mapping in enumerate(maps)])
        return calibrated/calibrated.sum(axis=1, keepdims=True)

    @property
    def complexity(self):
        return sum(t.tree_.node_count for t in self.model.estimators_) + 2*sum(len(v) for v in self.calibrators.values())

"""Fold-local strategy contract. No search, file-data loader or OOS evaluation."""
from copy import deepcopy
import hashlib
import json
from pathlib import Path
import joblib
import numpy as np
import pandas as pd
import yaml
import exchange_calendars as xcals
from scipy.special import logsumexp
from sklearn.feature_selection import VarianceThreshold
from sklearn.preprocessing import StandardScaler
from src.backtest import load_rules, run_backtest
from src.earnings_filter import aware

ROOT = Path(__file__).resolve().parents[2]
MODEL_COLUMNS = ('return_1', 'momentum_20', 'volatility_20', 'volume_ratio_20',
                 'body_fraction', 'spy_return_1', 'xlb_return_1')


def search_settings():
    return yaml.safe_load((ROOT / 'config/strategy_search.yaml').read_text())


def fingerprint(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, default=str).encode()).hexdigest()


def filter_hmm(model, values, alpha=None):
    """Causal forward probabilities; no validation-sequence smoothing/decoding."""
    variance = np.diagonal(model.covars_, axis1=1, axis2=2)
    if (variance <= 0).any():
        raise ValueError('Invalid HMM covariance')
    log_trans = np.log(np.maximum(model.transmat_, np.finfo(float).tiny))
    results = []
    for row in values:
        prior = (np.log(np.maximum(model.startprob_, np.finfo(float).tiny)) if alpha is None
                 else logsumexp(alpha[:, None] + log_trans, axis=0))
        emission = -.5 * (np.log(2*np.pi*variance) + (row-model.means_)**2/variance).sum(axis=1)
        alpha = prior + emission
        alpha -= logsumexp(alpha)
        results.append(np.exp(alpha))
    return np.asarray(results), alpha


def validate_frame(frame, rules):
    if frame.empty or not isinstance(frame.index, pd.DatetimeIndex):
        raise ValueError('Nonempty dated feature frame required')
    if frame.index.tz is not None or frame.index.has_duplicates or not frame.index.is_monotonic_increasing:
        raise ValueError('Ordered unique exchange-session dates required')
    if not frame.index.equals(frame.index.normalize()):
        raise ValueError('Exchange-session dates must be normalized')
    if any(any(word in str(c).lower() for word in ('label', 'target', 'future')) for c in frame):
        raise ValueError('Future labels must not be included in decision features')
    if 'signal_timestamp_utc' not in frame:
        raise ValueError('After-close signal timestamps required')
    cal = xcals.get_calendar(rules['data']['exchange_calendar'])
    if not frame.index.equals(cal.sessions_in_range(frame.index[0], frame.index[-1])):
        raise ValueError('Missing exchange sessions in feature history')
    price_columns = ['price_close', 'price_high', 'price_low']
    if not set(price_columns).issubset(frame) or not np.isfinite(frame[price_columns].to_numpy(dtype=float)).all() or (frame[price_columns] <= 0).any().any():
        raise ValueError('Finite positive strategy OHLC context required')
    if ((frame.price_high < frame.price_close) | (frame.price_low > frame.price_close)).any():
        raise ValueError('Inconsistent strategy price context')
    for session, timestamp in frame.signal_timestamp_utc.items():
        if not cal.is_session(session) or aware(timestamp) <= cal.session_close(session):
            raise ValueError('Signal must be available strictly after its exchange close')


def signal_frame(features, score, threshold=0.):
    values = np.select([score > threshold, score < -threshold], ['BULLISH', 'BEARISH'], default='NEUTRAL')
    return pd.DataFrame({'state': values,
                         'signal_timestamp': pd.to_datetime(features.signal_timestamp_utc, utc=True)}, index=features.index)


class FoldStrategy:
    family = None
    methods = ()
    default_method = None
    constants = {}

    def __init__(self, parameters=None, *, config=None, rules=None):
        self.config = deepcopy(config if config is not None else search_settings())
        self.rules = deepcopy(rules if rules is not None else load_rules())
        self.seed = self.config['search']['random_seed']
        settings = self.config['families'][self.family]
        self.ranges = {name: value for name, value in settings.items()
                       if isinstance(value, list) and len(value) == 2
                       and all(type(v) in (int, float) for v in value)}
        self.parameters = {name: bounds[0] for name, bounds in self.ranges.items()}
        if self.methods:
            self.parameters['method'] = self.default_method
        supplied = deepcopy(parameters or {})
        if set(supplied) - set(self.parameters):
            raise ValueError('Unknown strategy parameters: ' + str(set(supplied) - set(self.parameters)))
        self.parameters.update(supplied)
        for name, (low, high) in self.ranges.items():
            value = self.parameters[name]
            if type(value) not in (int, float) or not np.isfinite(value) or not low <= value <= high:
                raise ValueError(f'{name} outside [{low}, {high}]')
            if type(low) is int and type(high) is int and type(value) is not int:
                raise ValueError(f'{name} requires an integer')
        if self.methods and self.parameters['method'] not in self.methods:
            raise ValueError('Unsupported family method')
        self.fitted = False
        self.model = None
        self.fit_index = pd.DatetimeIndex([])

    def parameter_ranges(self):
        return {**deepcopy(self.ranges), 'method': list(self.methods), 'fixed_constants': deepcopy(self.constants)}

    def fit(self, training_features, training_targets=None, *, development_end,
            label_end=None, scope='development'):
        if self.fitted:
            raise RuntimeError('Use a new strategy instance for each development fold')
        if scope != 'development':
            raise PermissionError('Only development-fold training is allowed')
        validate_frame(training_features, self.rules)
        self.development_end = pd.Timestamp(development_end)
        if self.development_end.tz is not None:
            raise ValueError('development_end is an exchange-session date')
        if training_features.index[-1] > self.development_end:
            raise PermissionError('Training exceeds development boundary')
        self.history = training_features.copy(deep=True)
        self.training_end = self.history.index[-1]
        self.fit_index = pd.DatetimeIndex([])
        self._fit(training_targets, label_end)
        self.fitted = True
        return self

    def _fit(self, targets, label_end):
        pass  # Rolling-only families do not fit a learned transformation.

    def training_matrix(self, targets=None, label_end=None, lookback=None):
        frame = self.history.iloc[-lookback:] if lookback else self.history
        x = frame[list(MODEL_COLUMNS)].replace([np.inf, -np.inf], np.nan)
        valid = x.notna().all(axis=1)
        if targets is not None:
            if not targets.index.equals(self.history.index) or label_end is None or not label_end.index.equals(targets.index):
                raise ValueError('Labels and label-end timestamps must align to training features')
            ends = pd.to_datetime(label_end)
            labeled = targets.notna()
            if (ends[labeled].isna().any() or (ends[labeled] > self.training_end).any()
                    or (ends[labeled].to_numpy() < targets.index[labeled].to_numpy()).any()):
                raise PermissionError('Training label overlaps validation or has unknown availability')
            if not targets[labeled].isin([-1, 0, 1]).all():
                raise ValueError('Training classes must be -1, 0, 1')
            valid &= targets.reindex(frame.index).notna()
        x = x.loc[valid]
        if len(x) < len(MODEL_COLUMNS) + 1:
            raise ValueError('Insufficient complete training features')
        self.selector = VarianceThreshold().fit(x)
        selected = self.selector.transform(x)
        self.scaler = StandardScaler().fit(selected)
        self.fit_index = x.index.copy()
        self.selected_columns = np.asarray(MODEL_COLUMNS)[self.selector.get_support()].tolist()
        y = targets.reindex(x.index).to_numpy() if targets is not None else None
        return self.scaler.transform(selected), y

    def query_matrix(self, features):
        values = features[list(MODEL_COLUMNS)].replace([np.inf, -np.inf], np.nan)
        valid = values.notna().all(axis=1)
        x = self.scaler.transform(self.selector.transform(values.loc[valid])) if valid.any() else None
        return x, valid

    def checked_query(self, features, history=None):
        if not self.fitted:
            raise RuntimeError('Fit the strategy separately inside a development fold first')
        validate_frame(features, self.rules)
        if features.index[0] <= self.training_end or features.index[-1] > self.development_end:
            raise PermissionError('Decision rows must follow training and remain inside development')
        context = self.history if history is None else history
        validate_frame(context, self.rules)
        if context.index[-1] >= features.index[0] or context.index[0] > self.history.index[0]:
            raise PermissionError('Historical context must cover training and precede decision rows')
        if not self.history.equals(context.reindex(self.history.index)):
            raise ValueError('Historical context differs from the fitted training snapshot')
        combined = pd.concat([context, features])
        calendar = xcals.get_calendar(self.rules['data']['exchange_calendar'])
        if not combined.index.equals(calendar.sessions_in_range(combined.index[0], combined.index[-1])):
            raise ValueError('Supply gap/embargo sessions as historical context; do not skip rolling observations')
        return combined

    def generate_signals(self, features, *, history=None):
        raise NotImplementedError

    def backtest(self, bars, features, earnings, *, history=None):
        # Every fill, earnings restriction, fee, short account and classification is shared.
        return run_backtest(bars, self.generate_signals(features, history=history), earnings, self.rules)

    def metadata(self):
        import inspect
        sources = [Path(inspect.getfile(type(self))), Path(__file__)]
        return {'family': self.family, 'parameters': self.parameters, 'random_seed': self.seed,
                'development_end': str(self.development_end), 'training_end': str(self.training_end),
                'fit_rows': len(self.fit_index), 'preprocessing_fit_end': str(self.fit_index.max()) if len(self.fit_index) else None,
                'config_sha256': fingerprint(self.config), 'research_rules_sha256': fingerprint(self.rules),
                'training_data_sha256': hashlib.sha256(self.history.to_csv().encode()).hexdigest(),
                'implementation_constants': self.constants, 'scope': 'development_only', 'oos_used': False,
                'source_sha256': {str(p.relative_to(ROOT)): hashlib.sha256(p.read_bytes()).hexdigest() for p in sources}}

    def save(self, directory):
        if not self.fitted:
            raise RuntimeError('Cannot save an unfitted strategy')
        path = Path(directory)
        path.mkdir(parents=True, exist_ok=False)
        joblib.dump(self, path / 'strategy.joblib')
        metadata = self.metadata()
        metadata['model_sha256'] = hashlib.sha256((path / 'strategy.joblib').read_bytes()).hexdigest()
        (path / 'parameters.json').write_text(json.dumps(metadata, indent=2), encoding='utf-8')
        return path


def load_strategy(directory):
    """Load only trusted local joblib artifacts; hashes detect accidental modification."""
    path = Path(directory)
    metadata = json.loads((path / 'parameters.json').read_text())
    if hashlib.sha256((path / 'strategy.joblib').read_bytes()).hexdigest() != metadata['model_sha256']:
        raise ValueError('Fitted artifact hash mismatch')
    return joblib.load(path / 'strategy.joblib')


def strategy_features(bars, computed_features, rules=None):
    """Join approved development features with causally forward split-normalized OHLC."""
    rules = load_rules() if rules is None else rules
    if not bars.index.equals(computed_features.index):
        raise ValueError('Bar and feature sessions differ')
    adjustment = bars.attrs.get('adjustment', {})
    if adjustment.get('mode') not in ('raw_with_actions', 'total_return_adjusted'):
        raise ValueError('Documented corporate-action basis required')
    factor = bars.split_ratio.cumprod() if adjustment['mode'] == 'raw_with_actions' else 1.
    result = computed_features.copy()
    for name in ('open', 'high', 'low', 'close'):
        result['price_' + name] = bars[name] * factor
    ready = pd.to_datetime(bars.available_at, utc=True) + pd.Timedelta(nanoseconds=rules['execution']['signal_latency_ns'])
    result['signal_timestamp_utc'] = pd.concat([result.signal_timestamp_utc, ready], axis=1).max(axis=1)
    return result

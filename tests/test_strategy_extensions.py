"""Synthetic engineering tests. Never access market files, OOS or search studies."""
import hashlib
import json
import joblib
import numpy as np
import pandas as pd
import pytest
import yaml
from src.strategies import EXTENSION_FAMILIES, CORE_FAMILIES, strategy_class
from src.strategies.common import ROOT, load_strategy
from src.strategies.extension_common import experts
from tests.test_strategy_modules import fixture_data, training_labels
from tests.backtest_fixtures import events


class SyntheticForecaster:
    """Test double only: not a pretrained model or market-performance claim."""
    def predict_returns(self, context, *, horizon, random_seed):
        assert len(context) >= 32 and random_seed == 42
        return float(context[-1]/context[0]-1)


def kwargs_for(family, tmp_path):
    if family == 'event_aware':
        return {'events': events()}
    if family == 'time_series_foundation':
        path = tmp_path/'synthetic.joblib'
        joblib.dump(SyntheticForecaster(), path)
        provenance = tmp_path/'provenance.json'
        provenance.write_text(json.dumps({'approved': True, 'source': 'SYNTHETIC TEST DOUBLE',
              'pretrained_through': '2000-01-01T00:00:00Z',
              'model_sha256': hashlib.sha256(path.read_bytes()).hexdigest()}))
        return {'model_path': path, 'provenance_path': provenance}
    return {}


def fitted(family, fixture_data, tmp_path, parameters=None, end=280):
    data, frame = fixture_data
    strategy = strategy_class(family)(parameters, **kwargs_for(family, tmp_path))
    y, label_end = training_labels(data, end)
    if not strategy.requires_targets:
        y = label_end = None
    return strategy.fit(frame.iloc[:end], y, label_end=label_end, development_end=frame.index[-1])


@pytest.mark.parametrize('family', EXTENSION_FAMILIES)
def test_prefix_invariance_after_close_and_engine(family, fixture_data, tmp_path):
    data, frame = fixture_data
    strategy = fitted(family, fixture_data, tmp_path)
    query, history = frame.iloc[285:320], frame.iloc[:285]
    actual = strategy.generate_signals(query, history=history)
    pd.testing.assert_frame_equal(actual.iloc[:15], strategy.generate_signals(query.iloc[:15], history=history))
    changed = query.copy()
    changed.loc[changed.index[15:], ['price_close', 'price_high', 'price_low']] *= 3
    pd.testing.assert_frame_equal(actual.iloc[:15], strategy.generate_signals(changed, history=history).iloc[:15])
    assert actual.state.isin(['BULLISH', 'BEARISH', 'NEUTRAL']).all()
    assert (actual.signal_timestamp > data.close_timestamp.reindex(query.index)).all()
    result = strategy.backtest(data.iloc[285:320], query, events(), history=history)
    assert result.metadata['engine_version'] == 'stockgpt-backtest-v1'
    assert not result.metadata['provisional']


@pytest.mark.parametrize('family', EXTENSION_FAMILIES)
def test_reproducibility_persistence_and_fold_isolation(family, fixture_data, tmp_path):
    _, frame = fixture_data
    first = fitted(family, fixture_data, tmp_path)
    second = fitted(family, fixture_data, tmp_path)
    other_fold = fitted(family, fixture_data, tmp_path, end=300)
    query = frame.iloc[280:310]
    before = first.generate_signals(query)
    pd.testing.assert_frame_equal(before, second.generate_signals(query))
    assert first.training_end < other_fold.training_end
    assert first.history is not other_fold.history
    if first.model is not None:
        assert first.model is not other_fold.model
    saved = first.save(tmp_path/family)
    pd.testing.assert_frame_equal(before, load_strategy(saved).generate_signals(query))
    metadata = json.loads((saved/'parameters.json').read_text())
    assert metadata['experimental'] and not metadata['production_approved']
    assert metadata['scope'] == 'development_only' and not metadata['oos_used']
    assert 'src/strategies/extension_common.py' in metadata['source_sha256']
    assert not len(first.fit_index) or first.fit_index.max() <= first.training_end
    with pytest.raises(FileExistsError): first.save(saved)
    with pytest.raises(RuntimeError): first.fit(frame.iloc[:280], development_end=frame.index[-1])


@pytest.mark.parametrize('family', EXTENSION_FAMILIES)
def test_bounds_and_locked_boundary(family, fixture_data, tmp_path):
    _, frame = fixture_data
    cls = strategy_class(family)
    parameters = cls().parameter_ranges()
    name = next(k for k in parameters if k not in ('method', 'fixed_constants'))
    with pytest.raises(ValueError): cls({name: parameters[name][1]+1})
    with pytest.raises(ValueError): cls({'unknown': 1})
    with pytest.raises(PermissionError): cls().fit(frame.iloc[:280], development_end=frame.index[250])
    with pytest.raises(PermissionError): cls().fit(frame.iloc[:280], development_end=frame.index[-1], scope='locked_oos')
    strategy = fitted(family, fixture_data, tmp_path)
    strategy.development_end = frame.index[300]
    with pytest.raises(PermissionError): strategy.generate_signals(frame.iloc[301:310])


@pytest.mark.parametrize('family', ('event_meta_labeling', 'selective_prediction'))
def test_supervised_purge_and_train_only_preprocessing(family, fixture_data, tmp_path):
    data, frame = fixture_data
    cls = strategy_class(family)
    with pytest.raises(ValueError, match='targets'): cls().fit(frame.iloc[:280], development_end=frame.index[-1])
    y, end = training_labels(data, 280)
    end.loc[y.notna()] = frame.index[281]
    with pytest.raises(PermissionError, match='overlaps'): cls().fit(frame.iloc[:280], y, label_end=end, development_end=frame.index[-1])
    strategy = fitted(family, fixture_data, tmp_path)
    scaler = strategy.scaler.mean_.copy()
    strategy.generate_signals(frame.iloc[280:340])
    np.testing.assert_array_equal(strategy.scaler.mean_, scaler)
    assert strategy.fit_index.max() <= frame.index[274]


def test_ensemble_weights_are_frozen_and_training_reward_is_lagged(fixture_data, tmp_path):
    _, frame = fixture_data
    strategy = fitted('adaptive_ensemble', fixture_data, tmp_path)
    weights = strategy.weights.copy()
    strategy.generate_signals(frame.iloc[280:340])
    np.testing.assert_array_equal(weights, strategy.weights)
    np.testing.assert_allclose(weights.sum(axis=1), 1)
    train = frame.iloc[:280]
    ret = train.price_close.pct_change(fill_method=None)
    vol = ret.rolling(20).std()
    reward = np.roll(experts(train, strategy.parameters['lookback']), 1, axis=0)*ret.to_numpy()[:, None]
    for regime in (0, 1):
        valid = ((vol.shift(1) > strategy.volatility_boundary).astype(int).to_numpy() == regime) & vol.shift(1).notna().to_numpy() & np.isfinite(reward).all(axis=1)
        utility = reward[valid].mean(axis=0)/strategy.parameters['temperature']
        expected = np.exp(utility-utility.max())
        np.testing.assert_allclose(weights[regime], expected/expected.sum())


def test_volatility_normalization_known_formula_and_zero_volatility(fixture_data, tmp_path):
    _, frame = fixture_data
    strategy = fitted('volatility_normalized', fixture_data, tmp_path)
    window = strategy.parameters['lookback']
    query = frame.iloc[280:300]
    returns = np.log(frame.iloc[:300].price_close).diff()
    expected = (returns.rolling(window).sum()/(returns.rolling(window).std(ddof=0)*np.sqrt(window))).reindex(query.index)
    states = np.select([expected > strategy.parameters['score_threshold'], expected < -strategy.parameters['score_threshold']], ['BULLISH', 'BEARISH'], 'NEUTRAL')
    np.testing.assert_array_equal(strategy.generate_signals(query).state, states)
    constant = frame.iloc[:300].copy()
    constant.loc[:, ['price_close', 'price_high', 'price_low']] = 100.
    flat = strategy_class('volatility_normalized')().fit(constant.iloc[:280], development_end=constant.index[-1])
    assert flat.generate_signals(constant.iloc[280:]).state.eq('NEUTRAL').all()


def test_relative_strength_requires_both_benchmarks_and_agreement(fixture_data, tmp_path):
    _, frame = fixture_data
    custom = frame.copy()
    # Positive stock return with both flat benchmarks must be bullish.
    custom.loc[:, 'price_close'] = 100*np.exp(np.arange(len(frame))*.001)
    custom['price_high'] = custom.price_close*1.01
    custom['price_low'] = custom.price_close*.99
    custom[['spy_return_1', 'xlb_return_1']] = 0.
    cls = strategy_class('relative_strength')
    strategy = cls().fit(custom.iloc[:280], development_end=custom.index[-1])
    assert strategy.generate_signals(custom.iloc[280:300]).state.eq('BULLISH').all()
    custom['spy_return_1'] = .01
    strategy = cls().fit(custom.iloc[:280], development_end=custom.index[-1])
    assert strategy.generate_signals(custom.iloc[280:300]).state.eq('NEUTRAL').all()
    missing = frame.drop(columns='spy_return_1')
    strategy = cls().fit(missing.iloc[:280], development_end=missing.index[-1])
    with pytest.raises(ValueError, match='SPY'): strategy.generate_signals(missing.iloc[280:300])


@pytest.mark.parametrize('after_hours', [False, True])
def test_event_aware_exact_engine_blackout_and_known_at(fixture_data, after_hours):
    data, frame = fixture_data
    timestamp = data.close_timestamp.iloc[295]+pd.Timedelta(hours=1) if after_hours else data.open_timestamp.iloc[295]-pd.Timedelta(hours=1)
    event = events([['SYNTHETIC', timestamp, data.close_timestamp.iloc[285], 'SYNTHETIC']])
    strategy = strategy_class('event_aware')(events=event).fit(frame.iloc[:280], development_end=frame.index[-1])
    signals = strategy.generate_signals(frame.iloc[280:320])
    for date in signals.index:
        restriction = strategy.event_filter.restrictions(strategy.event_filter.calendar.next_session(date), signals.loc[date, 'signal_timestamp'])
        if any(restriction): assert signals.loc[date, 'state'] == 'NEUTRAL'
    before_known = strategy.generate_signals(frame.iloc[280:285])
    no_events = strategy_class('event_aware')(events=events()).fit(frame.iloc[:280], development_end=frame.index[-1])
    pd.testing.assert_frame_equal(before_known, no_events.generate_signals(frame.iloc[280:285]))


def test_missing_event_coverage_and_model_fail_closed(fixture_data):
    _, frame = fixture_data
    for kwargs, message in [({}, 'calendar'), ({'events': events(verified=False)}, 'coverage')]:
        with pytest.raises(ValueError, match=message):
            strategy_class('event_aware')(**kwargs).fit(frame.iloc[:280], development_end=frame.index[-1])
    with pytest.raises(RuntimeError, match='No approved'):
        strategy_class('time_series_foundation')().fit(frame.iloc[:280], development_end=frame.index[-1])


def test_foundation_model_provenance_and_checksum_required(fixture_data, tmp_path):
    _, frame = fixture_data
    kwargs = kwargs_for('time_series_foundation', tmp_path)
    provenance = json.loads(kwargs['provenance_path'].read_text())
    provenance['pretrained_through'] = '2025-01-01T00:00:00Z'
    kwargs['provenance_path'].write_text(json.dumps(provenance))
    with pytest.raises(PermissionError, match='Pretraining overlaps'):
        strategy_class('time_series_foundation')(**kwargs).fit(frame.iloc[:280], development_end=frame.index[-1])
    provenance['model_sha256'] = 'bad'
    kwargs['provenance_path'].write_text(json.dumps(provenance))
    with pytest.raises(ValueError, match='checksum'):
        strategy_class('time_series_foundation')(**kwargs).fit(frame.iloc[:280], development_end=frame.index[-1])


def test_registry_and_disabled_extension_configuration():
    assert len(CORE_FAMILIES+EXTENSION_FAMILIES) == 14
    configuration = yaml.safe_load((ROOT/'config/strategy_extensions.yaml').read_text())
    assert set(configuration['families']) == set(EXTENSION_FAMILIES)
    assert all(not row['enabled'] for row in configuration['families'].values())
    with pytest.raises(ValueError): strategy_class('untrusted.import')
    for family in CORE_FAMILIES+EXTENSION_FAMILIES:
        assert strategy_class(family).family == family


class FixedProbabilities:
    classes_ = np.array([-1, 0, 1])

    def predict_proba(self, values):
        return np.tile([.35, .05, .60], (len(values), 1))


def test_selective_prediction_confidence_margin_and_missing_features(fixture_data, tmp_path):
    _, frame = fixture_data
    strategy = fitted('selective_prediction', fixture_data, tmp_path,
                      {'probability_threshold': .55, 'minimum_margin': .20})
    strategy.model = FixedProbabilities()
    query = frame.iloc[280:300].copy()
    assert strategy.generate_signals(query).state.eq('BULLISH').all()
    strategy.parameters['minimum_margin'] = .30
    assert strategy.generate_signals(query).state.eq('NEUTRAL').all()
    strategy.parameters['minimum_margin'] = .20
    strategy.parameters['probability_threshold'] = .65
    assert strategy.generate_signals(query).state.eq('NEUTRAL').all()
    strategy.parameters['probability_threshold'] = .55
    query.loc[:, 'volume_ratio_20'] = np.nan
    assert strategy.generate_signals(query).state.eq('NEUTRAL').all()


def test_change_point_causal_detection_hold_exit_and_reversal(fixture_data):
    _, frame = fixture_data
    cls = strategy_class('change_point')
    strategy = cls({'threshold': 2., 'holding_sessions': 2}).fit(
        frame.iloc[:280], development_end=frame.index[-1])
    query = frame.iloc[280:285].copy()
    # Set subsequent returns to training mean so no extra change is detected.
    previous = frame.price_close.iloc[279]
    query['price_close'] = previous*np.cumprod([1.2, 1+strategy.mean, 1+strategy.mean, .7, 1+strategy.mean])
    query['price_high'] = query.price_close*1.01
    query['price_low'] = query.price_close*.99
    assert strategy.generate_signals(query).state.tolist() == ['BULLISH', 'BULLISH', 'NEUTRAL', 'BEARISH', 'BEARISH']


def test_event_meta_gate_has_exact_accept_reject_semantics(fixture_data, tmp_path):
    _, frame = fixture_data
    strategy = fitted('event_meta_labeling', fixture_data, tmp_path)
    class MetaProbabilities:
        classes_ = np.array([0, 1])
        def predict_proba(self, values): return np.tile([.2, .8], (len(values), 1))
    strategy.model = MetaProbabilities()
    query = frame.iloc[280:300]
    primary = frame.price_close.pct_change(strategy.parameters['lookback'], fill_method=None).reindex(query.index)
    expected = np.select([primary > 0, primary < 0], ['BULLISH', 'BEARISH'], 'NEUTRAL')
    np.testing.assert_array_equal(strategy.generate_signals(query).state, expected)
    strategy.parameters['probability_threshold'] = .9
    assert strategy.generate_signals(query).state.eq('NEUTRAL').all()


class InvalidForecaster:
    def predict_returns(self, context, *, horizon, random_seed): return np.nan


def test_foundation_rejects_invalid_forecasts(fixture_data, tmp_path):
    _, frame = fixture_data
    strategy = fitted('time_series_foundation', fixture_data, tmp_path)
    strategy.model = InvalidForecaster()
    with pytest.raises(ValueError, match='finite'):
        strategy.generate_signals(frame.iloc[280:290])

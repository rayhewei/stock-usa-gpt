"""Synthetic unit/integration tests only. No optimization, trial studies or real-data fit."""
import importlib
import json
import numpy as np
import pandas as pd
import pytest
from src.features import build_features
from src.strategies.common import strategy_features, load_strategy, search_settings
from tests.backtest_fixtures import bars, events

FAMILIES = ('trend_following', 'volatility', 'market_regime', 'machine_learning', 'rule_discovery', 'hybrid')
METHODS = [('trend_following', m) for m in ('ma_crossover','ma_slope','price_breakout')]
METHODS += [('volatility', m) for m in ('bollinger_breakout','atr_expansion','volatility_squeeze')]
METHODS += [('market_regime', m) for m in ('clustering','hmm')]
METHODS += [('machine_learning', m) for m in ('random_forest','gradient_boosting')]
METHODS += [('rule_discovery', 'tree_rules'), ('hybrid', None)]


@pytest.fixture(scope='module')
def fixture_data():
    i = np.arange(390)
    d = bars((100+.03*i+5*np.sin(i/9)+np.cos(i/3)).tolist())
    d['close'] = d.open*(1+.002*np.sin(i))
    d['volume'] = 1000+(i%19)*31
    d['adjusted_close'] = d.close
    computed = build_features(d, {'SPY':d, 'XLB':d})
    f = strategy_features(d, computed)
    return d, f


def training_labels(data, end, horizon=5):
    close = data.close.iloc[:end]
    future = close.shift(-horizon)/close-1
    y = pd.Series(np.select([future>.005, future<-.005], [1., -1.], default=0.), index=close.index).where(future.notna())
    label_end = pd.Series(close.index, index=close.index).shift(-horizon)
    return y, label_end


def fit_strategy(family, method, data, f, end=280):
    cls = importlib.import_module('src.strategies.'+family).Strategy
    strategy = cls({'method':method} if method else None)
    y, labels_end = training_labels(data, end)
    if family not in ('machine_learning','rule_discovery'):
        y = labels_end = None
    return strategy.fit(f.iloc[:end], y, label_end=labels_end, development_end=f.index[-1])


@pytest.mark.parametrize('family,method', METHODS)
def test_methods_after_close_prefix_invariant_and_shared_engine(fixture_data, family, method):
    data, f = fixture_data
    strategy = fit_strategy(family, method, data, f)
    query = f.iloc[285:340]
    context = f.iloc[:285]
    actual = strategy.generate_signals(query, history=context)
    prefix = strategy.generate_signals(query.iloc[:25], history=context)
    pd.testing.assert_frame_equal(actual.iloc[:25], prefix)
    assert actual.state.isin(['BULLISH','BEARISH','NEUTRAL']).all()
    assert (actual.signal_timestamp > data.close_timestamp.reindex(query.index)).all()
    result = strategy.backtest(data.iloc[285:340], query, events(), history=context)
    assert result.metadata['engine_version'] == 'stockgpt-backtest-v1'
    assert result.metadata['configuration_sha256']
    assert not result.metadata['provisional']


@pytest.mark.parametrize('family', FAMILIES)
def test_family_storage_repeatability_and_no_oos_scope(fixture_data, family, tmp_path):
    data, f = fixture_data
    cls = importlib.import_module('src.strategies.'+family).Strategy
    method = cls.default_method
    strategy = fit_strategy(family, method, data, f)
    duplicate = fit_strategy(family, method, data, f)
    query = f.iloc[280:310]
    pd.testing.assert_frame_equal(strategy.generate_signals(query), duplicate.generate_signals(query))
    path = strategy.save(tmp_path/family)
    pd.testing.assert_frame_equal(strategy.generate_signals(query), load_strategy(path).generate_signals(query))
    metadata = json.loads((path/'parameters.json').read_text())
    assert metadata['scope']=='development_only' and metadata['oos_used'] is False
    assert metadata['random_seed']==42
    if metadata['fit_rows']:
        assert pd.Timestamp(metadata['preprocessing_fit_end']) <= strategy.training_end
    with pytest.raises(FileExistsError): strategy.save(path)
    with pytest.raises(RuntimeError, match='new strategy instance'): strategy.fit(f.iloc[:280], development_end=f.index[-1])


@pytest.mark.parametrize('family', FAMILIES)
def test_each_new_fold_has_independent_fit_state(fixture_data, family):
    data, f = fixture_data
    cls = importlib.import_module('src.strategies.'+family).Strategy
    first = fit_strategy(family, cls.default_method, data, f, end=260)
    second = fit_strategy(family, cls.default_method, data, f, end=300)
    assert first is not second and first.history.index[-1] < second.history.index[-1]
    if first.model is not None:
        assert first.model is not second.model and first.scaler is not second.scaler


@pytest.mark.parametrize('family', FAMILIES)
def test_oos_training_and_predictions_rejected(fixture_data, family):
    data, f = fixture_data
    cls = importlib.import_module('src.strategies.'+family).Strategy
    with pytest.raises(PermissionError): cls().fit(f.iloc[:280], development_end=f.index[250])
    with pytest.raises(PermissionError): cls().fit(f.iloc[:280], development_end=f.index[-1], scope='locked_oos')
    strategy = fit_strategy(family, cls.default_method, data, f)
    strategy.development_end = f.index[300]
    with pytest.raises(PermissionError): strategy.generate_signals(f.iloc[301:310])


@pytest.mark.parametrize('family', FAMILIES[:-1])
def test_configured_parameter_bounds_enforced(family):
    cls = importlib.import_module('src.strategies.'+family).Strategy
    default = cls()
    for name, (low,high) in default.ranges.items():
        with pytest.raises(ValueError): cls({name:high+1})
    with pytest.raises(ValueError): cls({'unbounded_unknown_parameter':1})


@pytest.mark.parametrize('family', ['machine_learning','rule_discovery'])
def test_labels_must_be_purged_and_preprocessors_use_only_training(fixture_data, family):
    data, f = fixture_data
    cls = importlib.import_module('src.strategies.'+family).Strategy
    y, label_end = training_labels(data, 280)
    label_end.iloc[100] = f.index[290]
    with pytest.raises(PermissionError, match='overlaps'): cls().fit(f.iloc[:280], y, label_end=label_end, development_end=f.index[-1])
    strategy = fit_strategy(family, cls.default_method, data, f)
    means = strategy.scaler.mean_.copy()
    altered = f.iloc[285:320].copy()
    altered['return_1'] *= 100
    strategy.generate_signals(altered, history=f.iloc[:285])
    np.testing.assert_array_equal(means, strategy.scaler.mean_)


def test_explicit_exit_reversal_and_non_retrospective_target_states(fixture_data):
    from src.strategies.trend_following import Strategy
    data, f = fixture_data
    strategy = Strategy().fit(f.iloc[:280], development_end=f.index[-1])
    query = f.iloc[280:]
    signals = strategy.generate_signals(query)
    result = strategy.backtest(data.iloc[280:], query, events())
    assert len(result.trades) > 0
    for _, trade in result.trades.iterrows():
        assert trade.entry_timestamp > trade.entry_signal_timestamp
        if trade.classification != 'OPEN':
            session = result.signals.loc[result.signals.session == trade.exit_timestamp.tz_convert('America/New_York').tz_localize(None).normalize()]
            assert len(session)==1 and session.processed_prior_state.iloc[0] != trade.side


def test_rule_discovery_exports_learned_rules(fixture_data):
    data, f = fixture_data
    strategy = fit_strategy('rule_discovery','tree_rules',data,f)
    assert len(strategy.explain_rules(2))==2
    assert all(isinstance(rule,str) and rule for rule in strategy.explain_rules(2))


def test_model_storage_detects_tampering(fixture_data, tmp_path):
    data,f = fixture_data
    strategy = fit_strategy('machine_learning','random_forest',data,f)
    path = strategy.save(tmp_path/'model')
    (path/'strategy.joblib').write_bytes(b'corrupted unit-test artifact')
    with pytest.raises(ValueError, match='hash mismatch'): load_strategy(path)


def test_embargo_price_context_required_but_not_fitted(fixture_data):
    data, f = fixture_data
    strategy = fit_strategy('market_regime','clustering',data,f)
    fit_end = strategy.fit_index.max()
    with pytest.raises(ValueError, match='gap/embargo'): strategy.generate_signals(f.iloc[285:310])
    strategy.generate_signals(f.iloc[285:310], history=f.iloc[:285])
    assert strategy.fit_index.max() == fit_end < f.index[280]

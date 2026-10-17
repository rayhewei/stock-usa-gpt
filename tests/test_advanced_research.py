"""P0 synthetic engineering tests; no market files or OOS are accessed."""
from copy import deepcopy
import json
import joblib
import numpy as np
import pandas as pd
import pytest
from src import advanced_research as advanced
from src import event_labels
from src.features import build_features
from src.strategies.common import strategy_features, MODEL_COLUMNS, load_strategy
from src.probability_calibration import ChronologicalCalibratedForest
from tests.backtest_fixtures import bars, events


@pytest.fixture(scope='module')
def research_inputs():
    policy, sharing, config, rules = advanced.settings()
    sharing = deepcopy(sharing)
    sharing['symbols'] = ['AA', 'AAL']
    policy = deepcopy(policy)
    policy['calibration']['minimum_rows'] = 4
    i = np.arange(390)
    data = bars((100+30*np.sin(i/7)+.015*i).tolist())
    data['adjusted_close'] = data.close
    data['volume'] = 1000+(i % 17)*20
    frame = strategy_features(data, build_features(data, {'SPY': data, 'XLB': data}))
    manifest = dict(total_session_count=650, development_end=str(frame.index[-1]),
        locked_oos_start=str(frame.index[-1]+pd.Timedelta(days=1)), synthetic=True)
    datasets = {s: dict(bars=data.copy(deep=True), features=frame.copy(deep=True), earnings=events(),
                        manifest=deepcopy(manifest)) for s in sharing['symbols']}
    return datasets, policy, sharing, config, rules


def test_shared_feature_definitions_are_causal_and_dimensionless(research_inputs):
    datasets, _, sharing, _, _ = research_inputs
    frame = datasets['AA']['features']
    actual = advanced.shared_features(frame)
    assert list(actual.columns) == sharing['shared_features']
    pd.testing.assert_frame_equal(actual.iloc[:200], advanced.shared_features(frame.iloc[:200]))
    scaled = frame.copy()
    scaled[['price_close', 'price_open', 'price_high', 'price_low']] *= 5
    pd.testing.assert_frame_equal(actual, advanced.shared_features(scaled), atol=1e-10, rtol=1e-10)
    assert actual.atr_percent.equals(frame.atr_fraction)


def test_exact_synchronized_fold_indices_dates_and_original_boundaries(research_inputs):
    datasets, policy, sharing, config, rules = research_inputs
    common, folds, audit = advanced.synchronized_plan(datasets, rules, config)
    assert [(tr.start, tr.stop, va.start, va.stop) for tr, va in folds] == [(0,190,195,260), (0,255,260,325), (0,320,325,390)]
    assert len(audit) == 3
    frame = datasets['AA']['features']
    for assignment, (train, val) in zip(audit, folds):
        assert assignment['training'][-1]['session'] == str(frame.index[train.stop-1])
        assert assignment['validation'][0]['signal_timestamp'] == str(frame.signal_timestamp_utc.iloc[val.start])
        assert [r['position'] for r in assignment['gap']] == list(range(train.stop, val.start))
        assert all(r['position'] < val.start for r in assignment['training'])
    broken = deepcopy(datasets)
    broken['AAL']['manifest']['development_end'] = str(common[-2])
    with pytest.raises(PermissionError): advanced.synchronized_plan(broken, rules, config)


def test_intersection_does_not_resplit_or_use_any_stocks_oos(research_inputs):
    datasets, policy, sharing, config, rules = research_inputs
    shortened = deepcopy(datasets)
    for name in ('bars', 'features'):
        shortened['AAL'][name] = shortened['AAL'][name].iloc[:360]
    shortened['AAL']['manifest'].update(total_session_count=600,
        development_end=str(shortened['AAL']['features'].index[-1]),
        locked_oos_start=str(datasets['AA']['features'].index[360]))
    common, folds, _ = advanced.synchronized_plan(shortened, rules, config)
    assert len(common) == 360  # NOT 60% of the already-development intersection.
    assert common[-1] < pd.Timestamp(shortened['AAL']['manifest']['locked_oos_start'])


def test_cross_stock_late_training_availability_is_rejected(research_inputs):
    datasets, _, _, config, rules = research_inputs
    broken = deepcopy(datasets)
    f = broken['AAL']['features']
    f.loc[f.index[189], 'signal_timestamp_utc'] = f.signal_timestamp_utc.iloc[195]+pd.Timedelta(seconds=1)
    with pytest.raises(PermissionError, match='availability'):
        advanced.synchronized_plan(broken, rules, config)


@pytest.mark.parametrize('side,expected', [(1, 1), (-1, -1)])
def test_event_labels_use_next_open_and_directional_barriers(research_inputs, monkeypatch, side, expected):
    datasets, _, _, _, rules = research_inputs
    frame = datasets['AA']['features'].iloc[:12].copy()
    frame[['price_open','price_close']] = 100.
    frame['price_high'], frame['price_low'] = 101., 99.
    if side == 1: frame.loc[frame.index[1], 'price_high'] = 116.
    else: frame.loc[frame.index[1], 'price_low'] = 86.
    monkeypatch.setattr(event_labels, 'price_events', lambda f, threshold: pd.Series([side]+[0.]*(len(f)-1), index=f.index))
    target, ends, ledger = event_labels.training_event_labels(frame, rules, horizon=5)
    assert target.iloc[0] == expected
    assert ends.iloc[0] == frame.index[1]
    assert ledger.entry_session.iloc[0] == str(frame.index[1])
    assert target.iloc[1:].isna().all()


def test_ambiguous_event_bar_is_failure_and_tail_is_not_shortened(research_inputs, monkeypatch):
    datasets, _, _, _, rules = research_inputs
    frame = datasets['AA']['features'].iloc[:12].copy()
    frame[['price_open','price_close']] = 100.
    frame['price_high'], frame['price_low'] = 101., 99.
    frame.loc[frame.index[1], ['price_high','price_low']] = [120., 80.]
    monkeypatch.setattr(event_labels, 'price_events', lambda f, threshold: pd.Series([1.]+[0.]*(len(f)-2)+[-1.], index=f.index))
    target, ends, ledger = event_labels.training_event_labels(frame, rules, horizon=5)
    assert target.iloc[0] == 0 and ledger.ambiguous.iloc[0]
    assert pd.isna(target.iloc[-1]) and pd.isna(ends.iloc[-1])
    assert ledger.status.iloc[-1] == 'CENSORED'


def test_event_labels_never_read_prices_past_the_supplied_training(research_inputs):
    datasets, _, _, _, rules = research_inputs
    frame = datasets['AA']['features']
    before = event_labels.training_event_labels(frame.iloc[:200], rules)
    changed = frame.copy()
    changed.loc[changed.index[200:], 'price_close'] *= 10
    after = event_labels.training_event_labels(changed.iloc[:200], rules)
    for a, b in zip(before, after):
        if isinstance(a, pd.Series): pd.testing.assert_series_equal(a, b)
        else: pd.testing.assert_frame_equal(a, b)
    pd.testing.assert_series_equal(event_labels.price_events(frame).iloc[:200], event_labels.price_events(frame.iloc[:200]))


def calibration_data(research_inputs):
    datasets, _, _, _, _ = research_inputs
    features, targets, ends = {}, {}, {}
    for symbol, data in datasets.items():
        f = data['features'].iloc[:280]
        features[symbol] = advanced.shared_features(f)
        targets[symbol], ends[symbol] = advanced.directional_labels(f, 10)
    return features, targets, ends


@pytest.mark.parametrize('adapters', [False, True])
def test_calibration_purges_boundary_and_fits_all_preprocessing_inside_training(research_inputs, adapters):
    features, targets, ends = calibration_data(research_inputs)
    model = ChronologicalCalibratedForest(adapters=adapters).fit(features, targets, ends)
    for symbol, audit in model.audit['stocks'].items():
        assert pd.Timestamp(audit['estimator_label_end_max']) < model.calibration_start
        assert pd.Timestamp(audit['calibration_label_end_max']) <= model.training_end
        assert max(pd.to_datetime(audit['estimator_sessions'])) < min(pd.to_datetime(audit['calibration_sessions']))
    key = 'AA' if adapters else 'pooled'
    expected = pd.concat([features[s].loc[pd.to_datetime(a['estimator_sessions'])] for s, a in model.audit['stocks'].items() if not adapters or s == 'AA'])
    np.testing.assert_allclose(model.scalers[key].mean_, expected.mean().to_numpy())
    mean = model.scalers[key].mean_.copy()
    finite = features['AA'].dropna().iloc[-20:]
    before = model.predict_proba('AA', finite)
    np.testing.assert_allclose(before.sum(axis=1), 1.)
    assert (before >= 0).all() and (before <= 1).all()
    np.testing.assert_array_equal(model.scalers[key].mean_, mean)
    other = ChronologicalCalibratedForest(adapters=adapters).fit(features, targets, ends)
    np.testing.assert_array_equal(before, other.predict_proba('AA', finite))


def test_unsynchronized_training_and_future_label_ends_are_rejected(research_inputs):
    features, targets, ends = calibration_data(research_inputs)
    broken = deepcopy(features)
    broken['AAL'] = broken['AAL'].iloc[1:]
    with pytest.raises(ValueError, match='synchronized'):
        ChronologicalCalibratedForest().fit(broken, targets, ends)
    ends['AA'].loc[targets['AA'].notna()] = features['AA'].index[-1]+pd.Timedelta(days=1)
    with pytest.raises(PermissionError, match='availability'):
        ChronologicalCalibratedForest().fit(features, targets, ends)


def test_confidence_margin_abstention_and_meta_failure_confidence():
    p = np.array([[.05,.1,.85], [.4,.2,.4], [.15,.25,.6]])
    parameters = {'probability_threshold': .65, 'minimum_margin': .2}
    np.testing.assert_array_equal(advanced.probability_states(p, np.array([-1,0,1]), parameters), [1,0,0])
    binary = np.array([[.95,.05], [.1,.9]])
    np.testing.assert_array_equal(advanced.probability_states(binary, np.array([0,1]), parameters, np.array([1,-1])), [0,-1])


def test_event_exits_are_predeclared_not_selected_at_future_profitable_prices():
    actual = advanced.event_holding_states([1,0,0,0,-1,0,1,0], [1,0,0,0,-1,0,0,0], 3)
    np.testing.assert_array_equal(actual, [1,1,1,0,-1,-1,0,0])


def test_calibrated_module_replay_persistence_and_no_validation_refit(research_inputs, tmp_path):
    from src.strategies.calibrated_prediction import Strategy
    datasets, _, _, _, _ = research_inputs
    f = datasets['AA']['features']
    y, end = advanced.directional_labels(f.iloc[:280], 10)
    strategy = Strategy().fit(f.iloc[:280], y, label_end=end, development_end=f.index[-1])
    result = strategy.generate_signals(f.iloc[280:310])
    pd.testing.assert_frame_equal(result.iloc[:15], strategy.generate_signals(f.iloc[280:295]))
    audit = deepcopy(strategy.model.audit)
    path = strategy.save(tmp_path/'model')
    pd.testing.assert_frame_equal(result, load_strategy(path).generate_signals(f.iloc[280:310]))
    assert audit == strategy.model.audit


def test_public_p0_event_variant_has_causal_signals_purged_labels_and_persistence(research_inputs, tmp_path):
    from src.strategies import p0_strategy_class
    datasets, _, _, _, _ = research_inputs
    f = datasets['AA']['features']
    strategy = p0_strategy_class('event_meta_labeling')().fit(f.iloc[:280], development_end=f.index[-1])
    query = f.iloc[280:310]
    signals = strategy.generate_signals(query)
    pd.testing.assert_frame_equal(signals.iloc[:15], strategy.generate_signals(query.iloc[:15]))
    path = strategy.save(tmp_path/'event')
    pd.testing.assert_frame_equal(signals, load_strategy(path).generate_signals(query))
    assert strategy.event_ledger.status.eq('CENSORED').any()
    assert pd.Timestamp(strategy.model.audit['stocks']['stock']['calibration_label_end_max']) <= strategy.training_end
    assert p0_strategy_class('selective_prediction').__module__.endswith('calibrated_prediction')
    assert p0_strategy_class('change_point').__module__.endswith('change_point')
    with pytest.raises(ValueError): p0_strategy_class('time_series_foundation')


def test_all_architectures_use_same_folds_and_save_actual_ledgers(research_inputs, tmp_path):
    datasets, policy, sharing, config, rules = research_inputs
    folder = tmp_path/'comparison'
    report = advanced.compare(datasets, folder, policy=policy, sharing=sharing, config=config, rules=rules)
    assert report['status'] == 'COMPLETE'
    assert report['evidence'] == 'SYNTHETIC_ENGINEERING_ONLY'
    assert report['total_attempted_models'] == 9
    assert report['oos_rows_loaded'] == 0 and report['architecture_preference'] == 'NOT_ESTABLISHED'
    assert all(a['status'] == 'COMPLETE' for a in report['attempts']), [(a['family'], a.get('error')) for a in report['attempts']]
    assert len(pd.read_csv(folder/'comparison.csv')) == 18
    for architecture in advanced.ARCHITECTURES:
        for trial in range(3):
            for fold in range(3):
                output = folder/architecture/f'trial_{trial:03d}'/f'fold_{fold}'
                assert (output/'AA_trades.csv').is_file() and (output/'AAL_signals.csv').is_file()
                models = joblib.load(output/'development_models.joblib')
                if trial != 1:
                    assert (models['AA'] is models['AAL']) == (architecture != 'stock_specific')
                pd.testing.assert_index_equal(pd.read_csv(output/'AA_signals.csv', index_col=0).index,
                                              pd.read_csv(output/'AAL_signals.csv', index_col=0).index)
    for selection in report['selected'].values():
        assert selection['frozen'] is False and selection['oos_evaluated'] is False
    with pytest.raises(FileExistsError): advanced.compare(datasets, folder, policy=policy, sharing=sharing, config=config, rules=rules)


def test_failed_models_and_zero_trade_rejections_are_preserved(research_inputs, tmp_path, monkeypatch):
    datasets, policy, sharing, config, rules = research_inputs
    def failed(*args, **kwargs): raise ValueError('SYNTHETIC forced model failure')
    monkeypatch.setattr(ChronologicalCalibratedForest, 'fit', failed)
    report = advanced.compare(datasets, tmp_path/'failed', policy=policy, sharing=sharing, config=config, rules=rules)
    failures = [a for a in report['attempts'] if a['status'] == 'FAILED']
    assert len(failures) == 6 and all('forced model failure' in a['error'] for a in failures)
    for attempt in failures:
        artifact = tmp_path/'failed'/attempt['architecture']/f"trial_{attempt['candidate']:03d}"/'walk_forward_report.json'
        assert json.loads(artifact.read_text())['status'] == 'FAILED'
    metric = dict(completed_trades=0, success_rate=0., average_directional_return=0., mean_net_return=0., max_drawdown=0.,
        fold_instability=0., complexity=1, folds_with_completed_trades=0, positive_validation_folds=0,
        market_regimes_covered=0, market_regime_coverage=0., unknown_regime_completed_trades=0)
    assert 'zero_completed_trades' in advanced.selection_gate(metric, config)


def test_preflight_reports_missing_stocks_without_loading_any_prices(tmp_path, monkeypatch):
    settings = advanced.settings()
    monkeypatch.setattr(advanced, 'ROOT', tmp_path)
    monkeypatch.setattr(advanced, 'settings', lambda: settings)
    def forbidden(*args, **kwargs): raise AssertionError('Must not load prices')
    monkeypatch.setattr(pd, 'read_parquet', forbidden)
    report = advanced.preflight(tmp_path/'report')
    assert report['status'] == 'BLOCKED' and report['market_rows_loaded'] == 0
    assert len(report['symbols']) == 5
    assert len(list((tmp_path/'report/candidates').glob('*.json'))) == 5
    assert json.loads((tmp_path/'report/walk_forward_report.json').read_text())['folds'] == []


def test_full_test_gate_rejects_stale_or_partial_evidence(tmp_path):
    from scripts.run_advanced_research import verify_tests
    path = tmp_path/'report.json'
    path.write_text(json.dumps({'status': 'PASS', 'full_suite': False, 'exit_code': 0}))
    with pytest.raises(PermissionError): verify_tests(path)
    path.write_text(json.dumps({'status': 'PASS', 'full_suite': True, 'exit_code': 0, 'source_sha256': {'stale': 'old'}}))
    with pytest.raises(PermissionError): verify_tests(path)

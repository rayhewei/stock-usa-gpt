"""Synthetic engineering studies only; no actual stock research or OOS loading."""
from copy import deepcopy
import json
import optuna
import pandas as pd
import pytest
from src import strategy_search as search
from src.backtest import load_rules
from tests.test_strategy_modules import fixture_data


def config_for(*families, trials=2):
    c = search.load_search_config()
    c['search']['trials_per_family'] = trials
    for name, settings in c['families'].items(): settings['enabled'] = name in families
    return c


def metrics(**updates):
    m = dict(completed_trades=10,success_rate=.3,average_directional_return=.04,
             mean_net_return=.1,max_drawdown=.03,fold_instability=.02,complexity=10,
             folds_with_completed_trades=3,positive_validation_folds=3,
             market_regimes_covered=2,market_regime_coverage=1.,unknown_regime_completed_trades=0,
             eligible=True,rejection_reasons=[])
    m.update(updates)
    return m


def test_configuration_and_oos_rejection(tmp_path):
    c = search.load_search_config()
    c['output']['expose_locked_oos'] = True
    import yaml
    p = tmp_path/'bad.yaml'
    p.write_text(yaml.safe_dump(c))
    with pytest.raises(PermissionError): search.load_search_config(p)


@pytest.mark.parametrize('family',search.FAMILIES)
def test_bounded_spaces_construct_valid_strategies(family):
    c = search.load_search_config()
    study = optuna.create_study(sampler=optuna.samplers.TPESampler(seed=42))
    trial = study.ask()
    params = search.sample_parameters(trial,family,c)
    import importlib
    strategy = importlib.import_module('src.strategies.'+family).Strategy(params,config=c)
    assert strategy.parameters


def test_resuming_does_not_duplicate_completed_trials(tmp_path):
    c = config_for('trend_following')
    calls = []
    def evaluate(f,p,d): calls.append(p); return metrics()
    a = search.execute_studies(c,load_rules(),tmp_path,{'symbol':'AA'},evaluate)
    b = search.execute_studies(c,load_rules(),tmp_path,{'symbol':'AA'},evaluate)
    assert a == b and len(calls)==2
    assert len(list((tmp_path/'trend_following').glob('trial_*/experiment.json')))==2
    assert (tmp_path/'studies.sqlite3').exists()


def test_interruption_recovery_and_deterministic_continuation(tmp_path):
    c = config_for('trend_following',trials=3)
    interrupted = tmp_path/'interrupted'
    calls = []
    def terminate(f,p,d):
        calls.append(p)
        if len(calls)==2: raise KeyboardInterrupt('simulate killed job')
        return metrics()
    with pytest.raises(KeyboardInterrupt): search.execute_studies(c,load_rules(),interrupted,{'symbol':'AA'},terminate)
    result = search.execute_studies(c,load_rules(),interrupted,{'symbol':'AA'},lambda *args:metrics())
    rows = json.loads((interrupted/'all_trials.json').read_text())
    assert result['attempted']==3
    assert [r['status'] for r in rows]==['COMPLETE','FAIL','COMPLETE']
    assert 'Interrupted' in rows[1]['error']
    # Uninterrupted run with the same second-trial failure must sample identically.
    count = [0]
    def failure(f,p,d):
        count[0]+=1
        if count[0]==2: raise ValueError('expected failure')
        return metrics()
    other = tmp_path/'other'
    search.execute_studies(c,load_rules(),other,{'symbol':'AA'},failure)
    clean = json.loads((other/'all_trials.json').read_text())
    assert [r['parameters'] for r in clean]==[r['parameters'] for r in rows]


def test_failures_zero_trades_and_pruning_are_preserved(tmp_path):
    c = config_for('trend_following',trials=3)
    count = [0]
    def evaluate(*args):
        count[0]+=1
        if count[0]==1: raise ValueError('invalid data')
        if count[0]==2: return metrics(completed_trades=0)
        return metrics(mean_net_return=-.1)
    result = search.execute_studies(c,load_rules(),tmp_path,{'symbol':'AA'},evaluate)
    rows = json.loads((tmp_path/'all_trials.json').read_text())
    assert [r['status'] for r in rows]==['FAIL','FAIL','PRUNED']
    assert 'invalid data' in rows[0]['error'] and 'Zero' in rows[1]['error']
    assert result['best_per_family']['trend_following'] is None


def test_changed_resume_contract_rejected(tmp_path):
    c = config_for('trend_following',trials=1)
    search.execute_studies(c,load_rules(),tmp_path,{'symbol':'AA'},lambda *args:metrics())
    c['search']['random_seed']+=1
    with pytest.raises(ValueError,match='contract changed'):
        search.execute_studies(c,load_rules(),tmp_path,{'symbol':'AA'},lambda *args:pytest.fail('executed'))


def test_global_research_limit_and_fairness(tmp_path):
    c = config_for(*search.FAMILIES,trials=3)
    r = load_rules()
    r['development']['maximum_trials'] = 7
    result = search.execute_studies(c,r,tmp_path,{'symbol':'AA'},lambda *args:metrics())
    rows = json.loads((tmp_path/'all_trials.json').read_text())
    assert result['attempted']==7 and set(r['family'] for r in rows)==set(search.FAMILIES)


def test_approval_gate_precedes_market_data_access(tmp_path,monkeypatch):
    monkeypatch.setattr(search,'load_approved_development',lambda *args:pytest.fail('data opened'))
    with pytest.raises(PermissionError): search.run_search(output_dir=tmp_path)
    assert not (tmp_path/'studies.sqlite3').exists()


def test_invalid_approved_input_stops_before_creating_studies(tmp_path,monkeypatch):
    monkeypatch.setattr(search,'require_execution',lambda *args,**kwargs:None)
    monkeypatch.setattr(search,'load_approved_development',lambda *args:(pd.DataFrame(),pd.DataFrame(),pd.DataFrame(),{}))
    with pytest.raises(ValueError,match='Missing required'):
        search.run_search(manifest_path=tmp_path/'manifest.json',output_dir=tmp_path)
    assert not (tmp_path/'studies.sqlite3').exists()


def test_score_penalizes_risk_instability_complexity_and_small_samples():
    c = search.load_search_config()
    score = search.robustness_score(metrics(),c)
    for key,value in [('mean_net_return',.01),('success_rate',0),('average_directional_return',0),
                      ('max_drawdown',.2),('fold_instability',.2),('complexity',1000),('completed_trades',5),('market_regime_coverage',.8)]:
        assert search.robustness_score(metrics(**{key:value}),c)<score
    with pytest.raises(ValueError): search.robustness_score(metrics(completed_trades=0),c)


def test_train_labels_purged_and_folds_development_only(fixture_data):
    bars,f = fixture_data
    c,r = search.load_search_config(),load_rules()
    for train,query in search.walk_forward_folds(len(f),c,r):
        y,ends = search.training_labels(f.iloc[train])
        assert y.iloc[-search.LABEL_HORIZON:].isna().all()
        assert ends.dropna().max()<f.index[query.start]
        assert query.stop<=len(f) and query.start-train.stop==r['development']['embargo_sessions']


@pytest.mark.parametrize('family',search.FAMILIES)
def test_each_family_fixed_candidate_shared_engine_walk_forward(fixture_data,tmp_path,family):
    bars,f = fixture_data
    c,r = search.load_search_config(),load_rules()
    strategy = __import__('importlib').import_module('src.strategies.'+family).Strategy(config=c)
    # Fixed minimum parameters, never optimized against these fixture results.
    params = strategy.parameters
    try:
        m = search.evaluate_candidate(family,params,bars,f,__import__('tests.backtest_fixtures',fromlist=['events']).events(),r,c,
                                      development_end=f.index[-1],artifact_dir=tmp_path,total_session_count=650)
    except ValueError as exc:
        assert str(exc)=='Zero completed trades'
        m = json.loads((tmp_path/'evaluation.json').read_text())
    assert len(m['fold_metrics'])==3
    assert len(list(tmp_path.glob('fold_*/model/parameters.json')))==3
    assert len(list(tmp_path.glob('fold_*/trades.csv')))==3


def test_oos_boundary_rejected_before_backtest(fixture_data,tmp_path):
    bars,f = fixture_data
    with pytest.raises(PermissionError):
        search.evaluate_candidate('trend_following',{},bars,f,None,load_rules(),search.load_search_config(),
                                  development_end=f.index[-2],artifact_dir=tmp_path,total_session_count=650)


def test_exclusive_lock_rejects_concurrent_runner(tmp_path):
    with search.exclusive_run(tmp_path):
        with pytest.raises(OSError):
            with search.exclusive_run(tmp_path): pytest.fail('duplicate ownership')


def test_earnings_oos_manifest_rejected_before_data_read(tmp_path,monkeypatch):
    p = tmp_path/'manifest.json'
    p.write_text(json.dumps({'status':'PASS','symbol':'AA','scope':'locked_oos'}))
    monkeypatch.setattr(pd,'read_parquet',lambda *args:pytest.fail('Opened locked data'))
    with pytest.raises(PermissionError): search.load_approved_development(p,'AA')


def test_expired_runtime_terminates_worker():
    import multiprocessing
    before = {p.pid for p in multiprocessing.active_children()}
    with pytest.raises(TimeoutError): search.bounded_evaluation(.001)
    assert {p.pid for p in multiprocessing.active_children()}==before


def test_persistent_history_determinism_after_tpe_startup(tmp_path):
    c = config_for('trend_following',trials=13)
    calls = [0]
    def interrupt(*args):
        calls[0]+=1
        if calls[0]==12: raise KeyboardInterrupt()
        return metrics()
    with pytest.raises(KeyboardInterrupt): search.execute_studies(c,load_rules(),tmp_path/'a',{'symbol':'AA'},interrupt)
    search.execute_studies(c,load_rules(),tmp_path/'a',{'symbol':'AA'},lambda *args:metrics())
    calls[0]=0
    def fail(*args):
        calls[0]+=1
        if calls[0]==12: raise ValueError('expected')
        return metrics()
    search.execute_studies(c,load_rules(),tmp_path/'b',{'symbol':'AA'},fail)
    a = json.loads((tmp_path/'a/all_trials.json').read_text())
    b = json.loads((tmp_path/'b/all_trials.json').read_text())
    assert [r['parameters'] for r in a]==[r['parameters'] for r in b]

"""Configuration, isolation and causal-family checks; no actual-market search."""
import copy
import importlib
import pytest
import yaml
from pathlib import Path
from src.strategy_search_legacy import FAMILIES,load_search_config as _load_legacy_config,run_search as _run_legacy_search

# This older framework has a different schema; current family modules are tested
# against the live config in test_strategy_modules.py. Do not rewrite user YAML.
LEGACY_CONFIG = Path(__file__).parent/'fixtures/strategy_search_legacy.yaml'


def load_search_config(path=LEGACY_CONFIG):
    return _load_legacy_config(path)


def run_search(config_path=LEGACY_CONFIG,**kwargs):
    return _run_legacy_search(config_path,**kwargs)


def test_legacy_configuration_preserved_without_approval_bypass(tmp_path):
    config=load_search_config()
    assert config['search']['initial_symbol']=='AA'
    assert config['search']['seed']==42
    assert config['search']['max_trials_per_family']==100
    assert config['search']['max_runtime_minutes_per_family']==30
    assert config['search']['walk_forward_folds']==4
    assert all(f['enabled'] for f in config['families'].values())
    # A clean checkout has no private legacy lock artifacts; its earlier
    # contamination guard must block just as firmly as the local approval guard.
    with pytest.raises(PermissionError,match='approved|contamination'):
        run_search(output_dir=tmp_path/'blocked')


@pytest.mark.parametrize('field,value',[
    ('families',{'unknown':{}}),('use_development_only',False),('locked_oos_access',True),('max_trials_per_family',0)])
def test_unsafe_or_malformed_configuration_rejected(tmp_path,field,value):
    config = copy.deepcopy(load_search_config())
    if field=='families': config[field]=value
    else: config['search'][field]=value
    path = tmp_path/'search.yaml'
    path.write_text(yaml.safe_dump(config))
    with pytest.raises(ValueError): load_search_config(path)


def test_no_enabled_families_blocks_execution(tmp_path):
    config = copy.deepcopy(load_search_config())
    for family in config['families'].values(): family['enabled']=False
    path = tmp_path/'search.yaml'
    path.write_text(yaml.safe_dump(config))
    with pytest.raises(PermissionError,match='disabled'): run_search(path)


@pytest.mark.parametrize('family',sorted(FAMILIES))
def test_family_common_interface(family):
    module = importlib.import_module('src.strategy_families.'+family)
    assert module.FAMILY == family
    assert module.build_candidate({})=={'family':family,'parameters':{}}
    assert callable(module.generate_signals)


import numpy as np
import pandas as pd
from src.features import build_features
from src.strategy_search_legacy import evaluate_candidate,walk_forward_folds,model_targets,sample_parameters
from tests.backtest_fixtures import bars,events,rules_zero_cost


@pytest.fixture(scope='module')
def synthetic_development():
    # Explicit synthetic engineering inputs, not actual prices or discovery evidence.
    i=np.arange(430)
    data=bars((100+.04*i+4*np.sin(i/7)+np.cos(i/3)).tolist())
    data['volume']=1000+(i%17)*37
    data['adjusted_close']=data.close
    f=build_features(data,{'SPY':data,'XLB':data})
    for target,source in [('price_close','close'),('price_high','high'),('price_low','low')]: f[target]=data[source]
    return data,f


def parameters_for(family,method):
    config=load_search_config()
    import optuna
    fixed={'method':method,'target_horizon':5}
    from src.strategy_search_legacy import PARAMETERS
    for name in PARAMETERS[family]: fixed[name]=config['framework']['spaces'][name][0]
    return sample_parameters(optuna.trial.FixedTrial(fixed),family,config)


METHODS=[(family,method) for family,item in load_search_config()['families'].items() for method in item['methods']]


@pytest.mark.parametrize('family,method',METHODS)
def test_every_method_is_causal_and_learned_fits_stay_in_training(synthetic_development,family,method):
    data,features=synthetic_development
    train=features.iloc[:280]; query=features.iloc[285:340]
    targets=model_targets(data.iloc[:280],5)
    module=importlib.import_module('src.strategy_families.'+family)
    params=parameters_for(family,method)
    kwargs={'training_features':train,'training_targets':targets,'history_features':features.iloc[:285],'seed':42}
    full=module.generate_signals(query,params,**kwargs)
    prefix=module.generate_signals(query.iloc[:30],params,**kwargs)
    assert full.index.equals(query.index)
    assert full.isin(['BULLISH','BEARISH','NEUTRAL']).all()
    assert np.array_equal(full.iloc[:30],prefix)
    assert all(date in train.index for date in full.attrs['fit_index'])


@pytest.mark.parametrize('family',sorted(FAMILIES))
def test_each_family_uses_real_engine_for_fixed_synthetic_candidate(synthetic_development,family):
    data,features=synthetic_development
    config=copy.deepcopy(load_search_config())
    config['framework']['minimum_train_sessions']=260
    method=config['families'][family]['methods'][0]
    result=evaluate_candidate(family,parameters_for(family,method),data,features,events(),rules_zero_cost(),config)
    assert len(result['fold_metrics'])==4
    assert result['development_trade_count']==sum(result[k] for k in ('SUCCESS','PARTIAL','FAILURE'))
    assert np.isfinite(result['score'])
    for fold in result['fold_metrics']:
        assert pd.Timestamp(fold['training_end'])<pd.Timestamp(fold['validation_start'])


def test_targets_never_cross_training_boundary(synthetic_development):
    data,_=synthetic_development
    target=model_targets(data.iloc[:280],5)
    assert target.iloc[-5:].isna().all()
    changed=data.copy(); changed.loc[changed.index[280:],'close']*=10
    pd.testing.assert_series_equal(target,model_targets(changed.iloc[:280],5))


def test_blocked_run_never_reads_price_files_or_freezes_candidate(tmp_path,monkeypatch):
    def forbidden(*args,**kwargs): raise AssertionError('Price data read before approval')
    monkeypatch.setattr(pd,'read_parquet',forbidden)
    with pytest.raises(PermissionError):run_search(output_dir=tmp_path/'blocked')
    import json
    assert json.loads((tmp_path/'blocked/AA_best_candidate.json').read_text())['candidate'] is None
    assert pd.read_csv(tmp_path/'blocked/AA_all_trials.csv').empty


def test_oos_or_unapproved_manifest_rejected_before_data_read(tmp_path,monkeypatch):
    from src.strategy_search_legacy import load_approved_development
    import json
    path=tmp_path/'manifest.json'
    path.write_text(json.dumps({'status':'PASS','scope':'locked_oos','symbol':'AA'}))
    monkeypatch.setattr(pd,'read_parquet',lambda *args,**kwargs:pytest.fail('OOS file was opened'))
    with pytest.raises(PermissionError):load_approved_development(path,'AA')


def test_family_budget_expiry_is_enforced_without_starting_a_trial():
    from src.strategy_search_legacy import bounded_evaluation
    with pytest.raises(TimeoutError):bounded_evaluation(0)


def test_expired_worker_is_terminated():
    import multiprocessing,time
    from src.strategy_search_legacy import bounded_evaluation
    before={p.pid for p in multiprocessing.active_children()}
    with pytest.raises(TimeoutError):bounded_evaluation(.001)
    assert {p.pid for p in multiprocessing.active_children()}==before


def test_symbolic_evolution_stays_within_declared_tree_bound():
    from src.strategy_families.symbolic import random_tree,mutate,nodes
    rng=np.random.default_rng(42)
    for _ in range(100):
        tree=mutate(random_tree(rng,3),rng,3)
        assert nodes(tree)<=15


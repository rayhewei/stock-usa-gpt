import copy
from pathlib import Path
import pytest
from research.governance import load_configuration, require_execution, require_permission
from research.__main__ import develop, evaluate


def test_six_roles_and_sources_exist():
    cfg = load_configuration()
    assert set(cfg['roles']) == {'data','features','strategy','backtest','validation','monitoring'}
    assert cfg['workflow'].index('backtest_engine_tests') < cfg['workflow'].index('strategy')
    for role in cfg['roles'].values():
        assert Path(role['definition']).is_file()
        assert role['inputs'] and role['outputs'] and role['gate']


@pytest.mark.parametrize('stage',['strategy','validation','monitoring'])
def test_pending_configuration_blocks_execution(stage):
    cfg = copy.deepcopy(load_configuration())
    cfg['configuration_approval'] = 'pending'
    with pytest.raises(PermissionError,match='approval'):
        require_execution(stage,cfg)


def test_legacy_entrypoints_block_before_reading_market_data(tmp_path):
    with pytest.raises(PermissionError): develop({},tmp_path/'not_present',tmp_path)
    with pytest.raises(PermissionError): evaluate({},tmp_path)
    assert not list(tmp_path.iterdir())


@pytest.mark.parametrize('role,tool',[
    ('data','optuna'),('strategy','locked_oos_dataset'),('validation','optuna'),
    ('monitoring','ml_libraries'),('strategy','slack_dm'),('data','brokerage')])
def test_forbidden_tools_denied(role,tool):
    with pytest.raises(PermissionError): require_permission(role,tool)


def test_permitted_tools_declared():
    require_permission('data','market_data_provider')
    require_permission('monitoring','slack_dm')


def test_approval_alone_cannot_bypass_split_or_data_gate():
    cfg = copy.deepcopy(load_configuration())
    cfg['configuration_approval'] = 'approved'
    cfg['gates']['configuration'] = 'PASS'
    with pytest.raises(PermissionError,match='contamination'): require_execution('strategy',cfg)
    cfg['split']['migration_status'] = 'approved_clean_holdout'
    with pytest.raises(PermissionError,match='data'): require_execution('strategy',cfg)


def test_aal_clean_split_is_independent_of_aa_contamination():
    cfg = copy.deepcopy(load_configuration())
    cfg['configuration_approval']='approved'
    cfg['gates']['configuration']='PASS'
    cfg['symbol_gates']={'AAL':{'migration_status':'approved_clean_holdout','gates':{'data':'PASS','features':'PASS','backtest_engine_tests':'PASS'}}}
    require_execution('strategy',cfg,symbol='AAL')
    with pytest.raises(PermissionError,match='contamination'):
        require_execution('strategy',cfg,symbol='AA')
    cfg['symbol_gates']['AAL']['gates']['data']='NOT_PASSED'
    with pytest.raises(PermissionError,match='data'):
        require_execution('strategy',cfg,symbol='AAL')


def test_unreviewed_aal_split_does_not_inherit_clean_aa_split():
    cfg = copy.deepcopy(load_configuration())
    cfg['configuration_approval']='approved';cfg['gates']['configuration']='PASS'
    cfg['split']['migration_status']='approved_clean_holdout'
    cfg['symbol_gates']={'AAL':{'migration_status':'pending_review'}}
    with pytest.raises(PermissionError,match='contamination'):
        require_execution('strategy',cfg,symbol='AAL')

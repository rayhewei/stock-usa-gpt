"""Two-stage engineering tests with explicitly synthetic bars and mock handoffs."""
from copy import deepcopy
import hashlib
import json
from pathlib import Path
import numpy as np
import pandas as pd
import pytest
from src.backtest import run_backtest
from src.features import build_features
from src.strategies.common import strategy_features, fingerprint
from src.strategy_program import Strategy, feature, constant, binary, validate_program
from src.two_stage_data import (configuration, normalize_configuration, partition_plan, engine_hashes,
    read_manifest, load_partition, claim_selection)
from src.pattern_discovery import discover, specification
from src import two_stage_research as runner
from src.two_stage_validation import audit_ledger, validate_winner
from src.strategy_search import load_search_config
from tests.backtest_fixtures import bars,events,signals


@pytest.fixture(scope='module')
def fixture():
    policy,rules = configuration()
    config = load_search_config()
    config['search']['random_seed'] = rules['development']['random_seed']
    i = np.arange(650)
    d = bars((100+25*np.sin(i/9)+.025*i).tolist(),start='2020-01-02')
    d['adjusted_close'] = d.close
    d['volume'] = 1000+(i % 23)*31
    f = strategy_features(d,build_features(d,{'SPY':d,'XLB':d}))
    return d,f,policy,rules,config


def test_user_files_parse_and_stricter_outer_rules_win(fixture):
    d,f,policy,rules,config = fixture
    assert policy['selection']['fraction_of_development'] == .25
    assert {s:policy[s]['maximum_trials'] for s in ('stage1','stage2')} == rules['development']['two_stage_maximum_evaluations']
    assert len(policy['compatibility_warnings']) == 2
    assert len(policy['stage1']['families']) == 6
    prompt = Path('agents/TWO_STAGE_AGENT_PROMPT.md').read_text()
    for heading in ('Stage 1','Stage 2','Competition and validation','Roles','Per-stock deliverables'): assert heading in prompt
    assert policy['program']['maximum_holding_sessions'] == 120


def test_configuration_audit_writes_actual_file_hashes_without_modification(tmp_path):
    from src.two_stage_configuration import validate_configuration
    report = validate_configuration(tmp_path/'audit')
    assert report['status'] == 'PASS_WITH_WARNINGS' and report['entrypoint_exists']
    assert report['market_rows_loaded'] == 0
    for name,record in report['files'].items():
        assert record['sha256'] == hashlib.sha256(Path(name).read_bytes()).hexdigest()


def test_duplicate_yaml_keys_are_rejected():
    import yaml
    from src.two_stage_data import UniqueKeyLoader
    with pytest.raises(ValueError,match='Duplicate'):
        yaml.load('research: 1\nresearch: 2\n',Loader=UniqueKeyLoader)


@pytest.mark.parametrize('field,value', [('development_fraction',.7),('walk_forward_folds_in_discovery',4),('selection_result_visible_to_generators',True)])
def test_conflicting_or_leaky_configuration_is_rejected(fixture,field,value):
    _,_,policy,rules,_ = fixture
    raw = deepcopy(policy['source_configuration'])
    raw['splits'][field] = value
    with pytest.raises((ValueError,PermissionError)): normalize_configuration(raw,rules)


def test_exact_nested_partition_preserves_original_oos(fixture):
    _,_,policy,rules,_ = fixture
    plan = partition_plan(650,policy,rules)
    assert plan == dict(research_count=287,gap_count=5,selection_count=98,development_count=390,
                        selection_position=292,oos_position=390,total_session_count=650)


def make_manifest(tmp_path,fixture):
    d,f,policy,rules,config = fixture
    plan = partition_plan(len(d),policy,rules)
    dates = f.index[:plan['development_count']]
    root = tmp_path/'workspace'
    parent = root/'data/two_stage/AA'
    artifacts = {}
    for partition,selection in [('research',slice(0,plan['research_count'])),('selection',slice(plan['selection_position'],plan['development_count']))]:
        folder = parent/partition
        folder.mkdir(parents=True)
        frames = dict(bars=d.iloc[selection],features=f.iloc[selection],earnings=events())
        if partition == 'selection': frames['context_features'] = f.iloc[:plan['selection_position']]
        artifacts[partition] = {}
        for name,frame in frames.items():
            file = folder/(name+'.parquet')
            frame.to_parquet(file)
            artifacts[partition][name] = dict(path=file.relative_to(root).as_posix(),sha256=hashlib.sha256(file.read_bytes()).hexdigest())
    manifest = dict(status='PASS',symbol='AA',scope='two_stage_development',clean_split_approved=True,
        selection_clean_approved=True,selection_previously_used=False,earnings_point_in_time_verified=True,
        total_session_count=len(d),engine_sha256=engine_hashes(),partition_plan=plan,
        development_start=str(dates[0].date()),development_end=str(dates[-1].date()),locked_oos_start=str(f.index[390].date()),
        selection_start=str(f.index[292].date()),research_end=str(f.index[286].date()),artifacts=artifacts,
        evidence='SYNTHETIC_ENGINEERING_ONLY')
    (parent/'manifest.json').write_text(json.dumps(manifest))
    return root,manifest,plan,dates


def test_sealed_manifest_and_capability_separate_research_from_selection(fixture,tmp_path,monkeypatch):
    root,manifest,plan,dates = make_manifest(tmp_path,fixture)
    _,_,policy,rules,_ = fixture
    approved,checked,dates = read_manifest('AA',policy,rules,root=root)
    loaded = load_partition('AA',approved,checked,dates,'research',rules,root=root)
    assert len(loaded['bars']) == 287 and loaded['features'].index[-1] < pd.Timestamp(manifest['selection_start'])
    with pytest.raises(PermissionError): load_partition('AA',manifest,plan,dates,'selection',rules,root=root)
    with pytest.raises(PermissionError): load_partition('AA',manifest,plan,dates,'oos',rules,root=root)
    broken = deepcopy(manifest)
    broken['artifacts']['research']['bars']['path'] = manifest['artifacts']['selection']['bars']['path']
    with pytest.raises(PermissionError,match='escape'): load_partition('AA',broken,plan,dates,'research',rules,root=root)
    manifest['selection_previously_used'] = True
    (root/'data/two_stage/AA/manifest.json').write_text(json.dumps(manifest))
    with pytest.raises(PermissionError,match='provenance'): read_manifest('AA',policy,rules,root=root)


def test_selection_consumed_once_across_output_directories(tmp_path):
    finalists = [{'model_sha256':'SYNTHETIC_TEST'}]
    receipt = claim_selection('AA',finalists,root=tmp_path)
    assert receipt.is_file()
    with pytest.raises(FileExistsError): claim_selection('AA',[{'different':'candidate'}],root=tmp_path)
    with pytest.raises(PermissionError): claim_selection('AAL',[],root=tmp_path)


def test_selection_competition_runs_only_unchanged_frozen_finalist_on_reserved_dates(fixture,tmp_path):
    d,f,policy,rules,config = fixture
    root,manifest,plan,dates = make_manifest(tmp_path,fixture)
    research = load_partition('AA',manifest,plan,dates,'research',rules,root=root)
    spec = dict(kind='program',program=specification(binary('gt',feature('momentum_20'),constant(0)),horizon=20))
    measured = runner.evaluate_research(spec,research,policy,rules,config,tmp_path/'research_metrics')
    # Override eligibility solely to exercise the frozen handoff rejection path.
    # All selected-period performance below is actually calculated by the engine.
    trial = dict(trial=0,specification=spec,metrics={**measured,'eligible':True})
    record = runner.freeze_finalist('stage2',trial,research,manifest,dates,policy,rules,config,tmp_path/'run')
    with pytest.raises(PermissionError):
        load_partition('AA',manifest,plan,dates,'selection',rules,root=root,finalists=[record])
    claim_selection('AA',[record],root=root)
    selection = load_partition('AA',manifest,plan,dates,'selection',rules,root=root,finalists=[record])
    report = runner.selection_competition('AA',[record],selection,policy,rules,config,tmp_path/'run')
    assert report['status'] in ('FROZEN_WINNER','NO_QUALIFIED_CANDIDATE')
    assert report['oos_evaluated'] is False
    ledger = pd.read_csv(tmp_path/'run/competition/stage2/trades.csv')
    assert len(ledger) == report['competition'][0]['metrics']['completed_trades']+report['competition'][0]['metrics']['OPEN']
    assert hashlib.sha256((Path(record['model_directory'])/'strategy.joblib').read_bytes()).hexdigest() == record['model_sha256']


@pytest.mark.parametrize('expression', [
    {'op':'exec','source':'arbitrary code'}, {'op':'feature','name':'future_return'},
    {'op':'lag','args':[feature('return_1')],'window':-1},
    {'op':'mean','args':[feature('return_1')],'window':0},
    {'op':'constant','value':float('inf')}])
def test_generated_program_rejects_unsafe_code_and_lookahead(fixture,expression):
    _,_,policy,_,_ = fixture
    with pytest.raises(ValueError): validate_program(specification(expression),policy['program'])


def test_program_complexity_exit_neutral_and_prefix_causality(fixture):
    d,f,policy,rules,config = fixture
    program = dict(schema_version=1,bullish=binary('gt',feature('momentum_20'),constant(0)),
        bearish=binary('lt',feature('momentum_20'),constant(0)),exit=constant(0),mode='target',maximum_holding_sessions=120)
    strategy = Strategy(program,policy=policy['program'],config=config,rules=rules).fit(f.iloc[:280],development_end=f.index[389])
    query = f.iloc[280:340]
    full = strategy.generate_signals(query)
    pd.testing.assert_frame_equal(full.iloc[:20],strategy.generate_signals(query.iloc[:20]))
    changed = query.copy()
    changed.loc[changed.index[20:],['price_open','price_close','price_high','price_low']] *= 3
    pd.testing.assert_frame_equal(full.iloc[:20],strategy.generate_signals(changed).iloc[:20])
    assert {'BULLISH','BEARISH'}.issubset(set(full.state))
    with pytest.raises(PermissionError): strategy.generate_signals(f.iloc[390:400],history=f.iloc[:390])
    broken = deepcopy(program)
    broken['engine_override'] = 'forbidden'
    with pytest.raises(ValueError): validate_program(broken,policy['program'])
    with pytest.raises(ValueError): validate_program(program,{**policy['program'],'maximum_nodes':2})


def test_zero_division_and_conflicting_entries_produce_neutral(fixture):
    _,f,policy,rules,config = fixture
    for expression in (binary('divide',feature('return_1'),constant(0)),constant(1)):
        program = specification(expression)
        if expression == constant(1): program['bearish'] = constant(1)
        strategy = Strategy(program,policy=policy['program'],rules=rules,config=config).fit(f.iloc[:280],development_end=f.index[389])
        assert strategy.generate_signals(f.iloc[280:300]).state.eq('NEUTRAL').all()


def test_probabilistic_generated_model_fits_only_matured_training_labels(fixture):
    _,f,policy,rules,config = fixture
    program = specification(binary('gt',{'op':'probability','horizon':5},constant(.25)))
    strategy = Strategy(program,policy=policy['program'],rules=rules,config=config).fit(f.iloc[:280],development_end=f.index[389])
    assert strategy.fit_index.max() <= f.index[274]
    mean = strategy.scaler.mean_.copy()
    result = strategy.generate_signals(f.iloc[280:330])
    pd.testing.assert_frame_equal(result.iloc[:10],strategy.generate_signals(f.iloc[280:290]))
    np.testing.assert_array_equal(mean,strategy.scaler.mean_)


def test_discovery_catalog_is_quantified_reproducible_and_has_actual_matrix_profile(fixture):
    _,f,policy,rules,config = fixture
    prefix = f.iloc[:260]
    catalog = discover(prefix,policy,rules,config)
    assert catalog['scope'] == 'initial_research_training_prefix_only'
    assert catalog['methods']['matrix_profile_motifs'] == 'EXECUTED'
    assert catalog['methods']['llm_hypotheses'] == 'OPTIONAL_NOT_CONNECTED'
    assert catalog['catalog_sha256'] == discover(prefix.copy(),policy,rules,config)['catalog_sha256']
    for row in catalog['patterns']:
        if row.get('program'):
            assert row['outcome_distribution']['n'] == len(row['event_outcomes'])
            assert row['matched_control_distribution']['n'] == len(row['control_outcomes'])
            assert all(pd.Timestamp(d) <= prefix.index[-1] for d in row['event_sessions'])
            validate_program(row['program'],policy['program'])
    assert len(catalog['patterns']) <= policy['stage2']['maximum_patterns']


def test_llm_response_requires_catalog_provenance_and_is_not_trusted_for_statistics(fixture,tmp_path):
    _,f,policy,rules,config = fixture
    prefix = f.iloc[:260]
    catalog = discover(prefix,policy,rules,config)
    response = dict(catalog_sha256=catalog['catalog_sha256'],provider='SYNTHETIC_TEST_DOUBLE',
        model='NO_ACTUAL_LLM_CALL',created_at='2026-10-17T00:00:00Z',proposals=[dict(
            observation='SYNTHETIC proposal for interface test',hypothesis='Falsifiable hypothetical next-open exposure',
            falsifier='Research gates reject',program=specification(binary('gt',feature('return_1'),constant(.001))))])
    file = tmp_path/'llm.json'
    file.write_text(json.dumps(response))
    compiled = discover(prefix,policy,rules,config,llm_response=file)
    assert compiled['methods']['llm_hypotheses'] == 'ACTUAL_RESPONSE_COMPILED_AND_MEASURED'
    assert compiled['patterns'][-1]['outcome_distribution']['n'] == len(compiled['patterns'][-1]['event_outcomes'])
    response['catalog_sha256'] = 'wrong'
    file.write_text(json.dumps(response))
    with pytest.raises(PermissionError): discover(prefix,policy,rules,config,llm_response=file)


def test_research_evaluation_runs_shared_engine_and_saves_failure_analysis(fixture,tmp_path):
    d,f,policy,rules,config = fixture
    spec = dict(kind='program',program=specification(binary('gt',feature('momentum_20'),constant(0)),horizon=20))
    data = dict(bars=d.iloc[:390],features=f.iloc[:390],earnings=events())
    output = tmp_path/'trial'
    metrics = runner.evaluate_research(spec,data,policy,rules,config,output)
    assert metrics['locked_oos_qualification'] == 'NOT_EVALUATED'
    assert (output/'regime_performance.json').is_file() and (output/'unsuccessful_signals.csv').is_file()
    report = json.loads((output/'walk_forward_report.json').read_text())
    assert len(report['folds']) == 3 and report['selection_rows_loaded'] == 0
    for fold in range(3): assert (output/f'fold_{fold}'/'trades.csv').is_file()


def test_calibration_diagnostics_evaluate_labels_without_refitting(fixture):
    d,f,policy,rules,config = fixture
    from src.strategies.calibrated_prediction import Strategy as Calibrated
    targets,ends = runner.training_labels(f.iloc[:280])
    model = Calibrated(config=config,rules=rules).fit(f.iloc[:280],targets,label_end=ends,development_end=f.index[389])
    audit = deepcopy(model.model.audit)
    diagnostics = runner.calibration_diagnostics(model,f.iloc[280:340],f.iloc[:280],rules)
    assert diagnostics['status'] == 'EVALUATED_ON_HELD_OUT_PERIOD'
    assert diagnostics['n'] == 55 and diagnostics['model_refit'] is False
    assert model.model.audit == audit


def test_engineering_acceptance_is_not_emitted_for_blocked_or_pending_runs(tmp_path):
    from src.two_stage_pipeline import engineering_acceptance
    report = dict(stage1='NOT_RUN',stage2='NOT_RUN',status='BLOCKED')
    engineering_acceptance('AA',report,tmp_path,{'source_sha256':{}})
    assert not (tmp_path/'engineering_acceptance.json').exists()


def competition_row(stage,*,net=.1,score=.3,eligible=True,complexity=10):
    return dict(stage=stage,metrics=dict(mean_net_return=net,score=score,eligible=eligible,
        success_rate=.5,completed_trades=10,max_drawdown=.1,fold_instability=.01,
        signal_coverage=.4,complexity=complexity))


@pytest.mark.parametrize('net,score,expected',[(.1,.8,'stage1'),(.2,.3,'stage1'),(.2,.4,'stage2'),(.05,.9,'stage1')])
def test_invention_requires_incremental_net_and_complexity_penalized_score(fixture,net,score,expected):
    _,_,policy,_,_ = fixture
    baseline = competition_row('stage1')
    invention = competition_row('stage2',net=net,score=score,complexity=100)
    winner,assessment = runner.choose_competition_winner([baseline,invention],policy)
    assert winner['stage'] == expected
    assert assessment[0]['independent_oos_evidence'] is False
    assert assessment[0]['stage2_minus_stage1']['complexity'] == 90


def test_no_baseline_cannot_establish_invention_increment(fixture):
    _,_,policy,_,_ = fixture
    winner,assessment = runner.choose_competition_winner([competition_row('stage2')],policy)
    assert winner is None and assessment[0]['reasons'] == ['no_executed_stage1_baseline']


def test_rejected_baseline_remains_comparator_but_cannot_win(fixture):
    _,_,policy,_,_ = fixture
    baseline = competition_row('stage1',eligible=False,net=-.1,score=None)
    invention = competition_row('stage2',net=.1)
    winner,assessment = runner.choose_competition_winner([baseline,invention],policy)
    assert winner is invention and assessment[0]['status'] == 'DEVELOPMENT_INCREMENT_SUPPORTED'


def test_cross_stock_transfer_is_not_implicitly_permitted(fixture,tmp_path):
    _,_,policy,rules,config = fixture
    with pytest.raises(PermissionError,match='Cross-stock'):
        runner.selection_competition('AA',[{'symbol':'AAL'}],{},policy,rules,config,tmp_path)


def test_persistent_trials_do_not_repeat_completed_ids(fixture,tmp_path,monkeypatch):
    d,f,policy,rules,config = fixture
    local = deepcopy(policy)
    local['stage1'].update(maximum_trials=1,families=['trend_following'])
    calls = []
    def fake(spec,data,policy,rules,config,destination):
        calls.append(spec)
        return dict(eligible=False,score=None,completed_trades=0,regime_metrics={})
    monkeypatch.setattr(runner,'evaluate_research',fake)
    data = dict(bars=d.iloc[:390],features=f.iloc[:390],earnings=events())
    for _ in range(2): runner.stage_trials('stage1',data,local,rules,config,tmp_path/'study',bounded=False)
    assert len(calls) == 1
    assert len(json.loads((tmp_path/'study/all_trials.json').read_text())) == 1


def test_failed_trials_are_preserved_with_reason(fixture,tmp_path,monkeypatch):
    d,f,policy,rules,config = fixture
    local = deepcopy(policy)
    local['stage1'].update(maximum_trials=1,families=['trend_following'])
    def fail(*args): raise ValueError('SYNTHETIC deliberate invalid strategy')
    monkeypatch.setattr(runner,'evaluate_research',fail)
    winner,history = runner.stage_trials('stage1',dict(bars=d,features=f,earnings=events()),local,rules,config,tmp_path/'failed',bounded=False)
    assert winner is None and history[0]['state'] == 'FAIL' and 'deliberate' in history[0]['failure']
    assert (tmp_path/'failed/trial_0000/failure.json').is_file()


def test_actual_aa_gates_are_not_bypassed_by_new_runner(tmp_path,monkeypatch):
    def forbidden(*args,**kwargs): raise AssertionError('Blocked research must not read prices')
    monkeypatch.setattr(pd,'read_parquet',forbidden)
    report = runner.run('AA',tmp_path/'blocked',root=tmp_path)
    assert report['status'] == 'BLOCKED' and report['oos_rows_loaded'] == 0 and report['selection_rows_loaded'] == 0
    assert 'approved clean two-stage dataset unavailable' in report['error']
    for name in ('winner','independent_oos_validation','stage2_pattern_catalog'):
        assert json.loads((tmp_path/'blocked'/(name+'.json')).read_text())['status'] == 'NOT_RUN'


def test_dataset_scoped_gate_accepts_distinct_clean_cohort_and_keeps_role_gates(fixture,tmp_path):
    from research.governance import require_execution,load_configuration
    root,manifest,_,_=make_manifest(tmp_path,fixture)
    (root/'locks').mkdir()
    lock=root/'locks/AA.json'
    config=dict(active_symbol='AA',start='2017-01-01',oos_start='2018-01-01',end_exclusive='2019-01-01')
    lock.write_text(json.dumps(dict(config=config)))
    roles=deepcopy(load_configuration())
    roles['symbol_gates']['AA']={'migration_status':'blocked_previously_used_observations',
        'gates':dict(data='PASS',features='PASS',backtest_engine_tests='PASS')}
    # The actual synthetic manifest is checked. The old global flag is not a
    # permanent prohibition on this later, separately approved dataset.
    require_execution('strategy',roles,symbol='AA',dataset_scope='two_stage',data_root=root)
    roles['symbol_gates']['AA']['gates']['data']='NOT_PASSED'
    with pytest.raises(PermissionError,match='data=PASS'):
        require_execution('strategy',roles,symbol='AA',dataset_scope='two_stage',data_root=root)
    roles['symbol_gates']['AA']['gates']['data']='PASS'
    config['end_exclusive']='2021-01-01'
    lock.write_text(json.dumps(dict(config=config)))
    with pytest.raises(PermissionError,match='quarantined'):
        require_execution('strategy',roles,symbol='AA',dataset_scope='two_stage',data_root=root)
    with pytest.raises(PermissionError,match='contamination'):
        require_execution('strategy',roles,symbol='AA')


@pytest.mark.parametrize('side',['BULLISH','BEARISH'])
def test_independent_accounting_handles_fees_borrow_splits_dividends_and_open(side):
    from src.backtest import load_rules
    rules = load_rules()
    data = bars([100.,105.,110.,55.,57.,58.])
    data.loc[data.index[3],'split_ratio'] = 2.
    data.loc[data.index[4],'dividend'] = .3
    for states in ([side]*6,[side,side,side,side,'NEUTRAL','NEUTRAL']):
        signal = signals(data,states)
        result = run_backtest(data,signal,events(),rules)
        assert audit_ledger(result,data,signal,rules)['status'] == 'PASS'
        result.trades.loc[0,'entry_fee'] += 1
        with pytest.raises(ValueError,match='mismatch'): audit_ledger(result,data,signal,rules)


def test_independent_oos_evaluation_consumes_once_and_never_fits(fixture,tmp_path):
    d,f,policy,rules,config = fixture
    root,manifest,plan,dates = make_manifest(tmp_path,fixture)
    research = load_partition('AA',manifest,plan,dates,'research',rules,root=root)
    # Synthetic handoff fixture tests execution/accounting, NOT candidate merit.
    trial = dict(trial=0,specification=dict(kind='program',program=specification(
        binary('gt',feature('momentum_20'),constant(0)),horizon=20)),metrics={'eligible':True})
    record = runner.freeze_finalist('stage2',trial,research,manifest,dates,policy,rules,config,tmp_path/'run')
    # Explicit synthetic coverage of the preserved legacy OOS evaluator.
    # Bayesian prospective-only winners are separately tested as rejected here.
    record['validation_mode']='legacy_locked_oos'
    winner = dict(status='FROZEN_WINNER',symbol='AA',winner={'finalist':record},evidence='SYNTHETIC_ENGINEERING_ONLY')
    (tmp_path/'run/frozen_finalists.json').write_text(json.dumps([record]))
    claim_selection('AA',[record],root=root)
    file = tmp_path/'winner.json'
    file.write_text(json.dumps(winner))
    locked = root/'data/locked_oos/AA'
    locked.mkdir(parents=True)
    artifacts = {}
    for name,frame in dict(bars=d.iloc[390:],features=f.iloc[390:],earnings=events(),context_features=f.iloc[:390]).items():
        path = locked/(name+'.parquet')
        frame.to_parquet(path)
        artifacts[name] = dict(path=path.relative_to(root).as_posix(),sha256=hashlib.sha256(path.read_bytes()).hexdigest())
    (locked/'manifest.json').write_text(json.dumps(dict(status='PASS',scope='locked_oos',clean_oos_approved=True,symbol='AA',artifacts=artifacts)))
    report = validate_winner(file,tmp_path/'validation',root=root)
    assert report['status'] == 'PASS',report
    assert report['training_or_tuning_executed'] is False and report['oos_evaluated']
    assert report['qualification'] in ('HISTORICAL_QUALIFIED','NOT_QUALIFIED')
    assert (tmp_path/'validation/open_positions.csv').is_file()
    again = validate_winner(file,tmp_path/'repeat',root=root)
    assert again['status'] == 'FAIL' and 'FileExistsError' in again['error']
    assert hashlib.sha256((Path(record['model_directory'])/'strategy.joblib').read_bytes()).hexdigest() == record['model_sha256']

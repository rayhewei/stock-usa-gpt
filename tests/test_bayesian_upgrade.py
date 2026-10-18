"""Synthetic contracts and engine checks; never report these as market results."""
from copy import deepcopy
from concurrent.futures import ThreadPoolExecutor
import hashlib,json
from pathlib import Path
import pandas as pd
import pytest
import optuna
from src.bayesian_research import settings,limits,optimize_stage
from src.bayesian_spaces import canonical,automatic_space,validate_space,structure_key,sample_program,sampler
from src.research_budget import ResearchBudget,BudgetExceeded
from src.strategy_program import feature,constant,binary
from src.pattern_discovery import specification
from src.two_stage_data import configuration
from src import two_stage_research as runner
from src import prospective_validation as prospective
from tests.test_two_stage_research import fixture,make_manifest
from tests.backtest_fixtures import events
import time


def small_policy(policy,stage1=4,stage2=6):
    p=deepcopy(policy);p['stage1'].update(maximum_trials=stage1,families=['trend_following'],max_trials_per_family=stage1)
    p['stage2'].update(maximum_trials=stage2,max_trials_per_invented_strategy=stage2,maximum_refinements_per_hypothesis=0)
    return p


def hypothetical_program():return specification(binary('gt',feature('momentum_20'),constant(0)),horizon=20)


def synthetic_metrics():
    return dict(eligible=True,score=.2,completed_trades=12,SUCCESS=1,PARTIAL=2,FAILURE=9,OPEN=1,
        mean_net_return=.1,max_drawdown=.05,fold_instability=.01,complexity=9,signal_coverage=.5,
        success_rate=1/12,regime_metrics={},rejection_reasons=[])


def small_data():
    frame=pd.DataFrame({'momentum_20':[.01,.02,.03]},index=pd.date_range('2020-01-01',periods=3))
    frame.attrs['evidence']='SYNTHETIC BO harness only'
    return dict(features=frame,bars=frame.copy(),earnings=events())


def optimize(tmp_path,policy,rules,config,*,stage='stage2',patterns=None,evaluator=None,research_agent=None):
    evaluator=evaluator or (lambda *args:synthetic_metrics())
    if patterns is not None:patterns=[dict(observation='SYNTHETIC harness observation',hypothesis='SYNTHETIC falsifiable hypothesis',falsifier='Reject on failed research gates',**row) for row in patterns]
    return optimize_stage(stage,small_data(),policy,rules,config,tmp_path,patterns=patterns,evaluate=evaluator,
        bounded_evaluate=None,source_snapshot=lambda:{'fixture':'SYNTHETIC'},bounded=False,research_agent=research_agent)


def test_authorized_stage_budgets_and_legacy_cap(fixture):
    _,_,p,r,_=fixture
    assert p['stage1']['maximum_trials']==400 and p['stage2']['maximum_trials']==1200
    assert r['development']['maximum_trials']==20
    assert settings(p)['max_api_calls_per_stock']==0 and settings(p)['max_cost_usd_per_stock']==0
    assert limits(p)['runtime_seconds']['per_stock']==480*60


@pytest.mark.parametrize('field,value',[('startup_trials',0),('constant_relative_radius',float('nan')),('max_api_calls_per_stock',-1),('max_cost_usd_per_stock',float('inf')),('minimum_signal_coverage',0),('future_evaluation','historical_oos')])
def test_bad_budget_and_evidence_settings_fail_closed(fixture,field,value):
    p=deepcopy(fixture[2]);p['execution']['bayesian'][field]=value
    with pytest.raises((ValueError,PermissionError)):settings(p)


def test_zero_threshold_tunable_and_neutral_not_tunable(fixture):
    p=fixture[2];program=canonical(hypothetical_program());space=automatic_space(program,p['program'],settings(p))
    validate_space(program,space,p['program'],settings(p))
    assert any(b['path'][-1]=='value' and b['low']<0<b['high'] for b in space.values())
    assert not any(b['path'] in (['bearish','value'],['exit','value']) for b in space.values())


def test_conditional_space_and_identical_structures(fixture):
    p=fixture[2];bo=settings(p);one=canonical(hypothetical_program());space=automatic_space(one,p['program'],bo)
    values={name:(b['choices'][0] if b['type']=='categorical' else b['low']) for name,b in space.items()}
    trial=optuna.trial.FixedTrial(values);result=sample_program(trial,one,space,p['program'])
    assert result['mode']=='target' and 'holding' not in trial.params
    two=deepcopy(one);two['bullish']['op']='gt';two['bullish']['args'].reverse()
    other=canonical(two);assert structure_key(one,space)==structure_key(other,automatic_space(other,p['program'],bo))


@pytest.mark.parametrize('mutation',['future_path','negative_window','forward_condition'])
def test_unsafe_parameter_spaces_rejected(fixture,mutation):
    p=fixture[2];program=hypothetical_program();space={'x':dict(path=['maximum_holding_sessions'],type='int',low=1,high=5)}
    if mutation=='future_path':space['x']['path']=['bullish','args',0,'name']
    elif mutation=='negative_window':space['x']['low']=-1
    else:space['x']['when']={'parameter':'later','equals':'event'}
    with pytest.raises((ValueError,KeyError,TypeError)):validate_space(program,space,p['program'],settings(p))


def test_gp_and_multiobjective_require_justification_and_suitable_spaces(fixture,monkeypatch):
    p=deepcopy(fixture[2]);bo=settings(p);bo.update(optimizer='gp',gp_justification='Small smooth continuous threshold study')
    with pytest.raises(ValueError):sampler(bo,42,{'x':dict(type='int',low=1,high=2)})
    monkeypatch.setattr('src.bayesian_spaces.importlib.util.find_spec',lambda name:None)
    with pytest.raises(ImportError,match='torch'):sampler(bo,42,{'x':dict(type='float',low=.1,high=.2)})
    p['execution']['bayesian'].update(multi_objective=True,multi_objective_justification=None)
    with pytest.raises(ValueError,match='justification'):settings(p)


def test_atomic_evaluation_reservations_and_spend_persist(fixture,tmp_path):
    policy=small_policy(fixture[2],stage1=3);caps=limits(policy);caps.update(max_api_calls=2,max_cost_usd=.10)
    budget=ResearchBudget(tmp_path/'ledger.sqlite3',caps)
    def reserve(i):
        try:return budget.reserve_evaluation('stage1',str(i))
        except BudgetExceeded:return False
    with ThreadPoolExecutor(max_workers=6) as pool:assert sum(pool.map(reserve,range(12)))==3
    budget.reserve_api('api0',.05);budget.reserve_api('api1',.05)
    with pytest.raises(BudgetExceeded):ResearchBudget(budget.path,caps).reserve_api('api2',0)
    with pytest.raises(PermissionError):budget.reserve_api('unknown',None)
    with pytest.raises(PermissionError):ResearchBudget(budget.path,{**caps,'max_api_calls':20})


def test_runtime_is_cumulative_not_reset_by_reopening(fixture,tmp_path,monkeypatch):
    caps=limits(small_policy(fixture[2]));caps['runtime_seconds']=dict(stage1=10,stage2=10,per_stock=12)
    clock=[1000.];monkeypatch.setattr('src.research_budget.time.time',lambda:clock[0])
    budget=ResearchBudget(tmp_path/'time.sqlite3',caps);budget.start_clock('stage1');clock[0]+=8;budget.stop_clock('stage1')
    assert ResearchBudget(budget.path,caps).remaining_seconds('stage2')==4
    budget.start_clock('stage2');clock[0]+=5
    assert budget.remaining_seconds('stage2')==0


def test_stage2_really_optimizes_parameters_deduplicates_and_resumes(fixture,tmp_path):
    _,_,policy,rules,config=fixture;p=small_policy(policy);calls=[]
    patterns=[dict(id='one',program=hypothetical_program()),dict(id='equivalent',program=hypothetical_program())]
    def evaluate(spec,*args):calls.append(spec);return synthetic_metrics()
    best,history=optimize(tmp_path/'stage2',p,rules,config,patterns=patterns,evaluator=evaluate)
    assert len(history)==len(calls)==6 and best is not None
    assert len({r['structure_id'] for r in history})==1
    assert len({json.dumps(r['parameters'],sort_keys=True) for r in history})>1
    assert all(r['parameters'] and r['optimization_values'] for r in history)
    optimize(tmp_path/'stage2',p,rules,config,patterns=patterns,evaluator=evaluate)
    assert len(calls)==6
    registry=json.loads((tmp_path/'stage2/strategy_registry.json').read_text())
    assert registry['rejections'][0]['status']=='DUPLICATE_STRUCTURE'


def test_failed_and_invalid_hypotheses_have_diagnostics(fixture,tmp_path):
    _,_,policy,rules,config=fixture;p=small_policy(policy,stage2=2)
    bad=deepcopy(hypothetical_program());bad['bullish']={'op':'__import__','name':'os'}
    def fail(*args):raise ValueError('SYNTHETIC deliberate trial failure')
    best,history=optimize(tmp_path/'stage2',p,rules,config,patterns=[dict(id='bad',program=bad),dict(id='safe',program=hypothetical_program())],evaluator=fail)
    assert best is None and all(r['state']=='FAIL' and 'deliberate' in r['failure'] for r in history)
    assert (tmp_path/'stage2/trial_0000/failure.json').is_file()
    assert json.loads((tmp_path/'stage2/strategy_registry.json').read_text())['rejections'][0]['status']=='REJECTED_SPECIFICATION'


def test_feedback_reaches_agent_and_can_invent_new_structure(fixture,tmp_path):
    _,_,policy,rules,config=fixture;p=small_policy(policy,stage2=6)
    p['stage2']['maximum_refinements_per_hypothesis']=1;p['execution']['bayesian']['trials_before_agent_feedback']=2;seen=[]
    def agent(feedback):
        seen.append(feedback)
        child=deepcopy(feedback['program']);child['exit']=binary('gt',feature('atr_fraction'),constant(.08))
        return [dict(program=child,observation='SYNTHETIC research diagnostics',hypothesis='Explicit volatility exit improves risk',falsifier='Reject on failed development gates')]
    _,history=optimize(tmp_path/'stage2',p,rules,config,patterns=[dict(id='novel',program=hypothetical_program())],research_agent=agent)
    assert seen and seen[0]['oos_rows_loaded']==seen[0]['selection_rows_loaded']==0 and seen[0]['trials']
    assert len({row['structure_id'] for row in history})==2
    assert list((tmp_path/'stage2').glob('agent_response_*.json'))


def test_stage1_has_separate_bayesian_studies_and_trial_cap(fixture,tmp_path):
    _,_,policy,rules,config=fixture;p=small_policy(policy,stage1=5);p['stage1']['families']=['trend_following','volatility']
    _,history=optimize(tmp_path/'stage1',p,rules,config,stage='stage1')
    assert len(history)==5 and len({r['study'] for r in history})==2
    assert all(row['parameters'] for row in history)


def test_global_stock_ledger_cannot_reset_with_new_output_directory(fixture,tmp_path):
    _,_,policy,rules,config=fixture;p=small_policy(policy,stage1=2);p['execution']['budget_path']=str(tmp_path/'stock_budget.sqlite3')
    _,first=optimize(tmp_path/'run1',p,rules,config,stage='stage1');_,second=optimize(tmp_path/'run2',p,rules,config,stage='stage1')
    assert len(first)==2 and second==[]


def test_rejected_zero_trade_results_teach_optimizer_but_cannot_win(fixture,tmp_path):
    _,_,policy,rules,config=fixture;p=small_policy(policy,stage2=2)
    def zero(*args):return dict(synthetic_metrics(),completed_trades=0,signal_coverage=0)
    best,history=optimize(tmp_path/'stage2',p,rules,config,patterns=[dict(id='sparse',program=hypothetical_program())],evaluator=zero)
    assert best is None and all(not r['metrics']['eligible'] and r['optimization_values'][0]<0 for r in history)


def test_justified_multiobjective_writes_pareto_front(fixture,tmp_path):
    _,_,policy,rules,config=fixture;p=small_policy(policy,stage2=2)
    p['execution']['bayesian'].update(multi_objective=True,multi_objective_justification='Report competing net return and risk objectives separately')
    best,history=optimize(tmp_path/'stage2',p,rules,config,patterns=[dict(id='pareto',program=hypothetical_program())])
    assert best and len(history[0]['optimization_values'])==4 and (tmp_path/'stage2/pareto_front.json').is_file()


def test_selection_and_future_columns_cannot_enter_optimizer(fixture,tmp_path):
    _,_,policy,rules,config=fixture;data=small_data();data['oos_results']={'SUCCESS':100}
    with pytest.raises(PermissionError):optimize_stage('stage1',data,small_policy(policy),rules,config,tmp_path,patterns=None,evaluate=None,bounded_evaluate=None,source_snapshot=lambda:{},bounded=False)


def test_generated_parameters_use_actual_existing_backtest_engine(fixture,tmp_path):
    d,f,policy,rules,config=fixture;p=small_policy(policy,stage2=1)
    _,history=runner.stage_trials('stage2',dict(bars=d.iloc[:287],features=f.iloc[:287],earnings=events()),p,rules,config,tmp_path/'engine',patterns=[dict(id='SYNTHETIC_ENGINE_CHECK',program=hypothetical_program(),observation='SYNTHETIC prefix fixture',hypothesis='SYNTHETIC momentum condition',falsifier='Reject on failed research gates')],bounded=False)
    assert len(history)==1 and history[0]['metrics'] is not None
    assert (tmp_path/'engine/trial_0000/evaluation/walk_forward_report.json').is_file()
    assert len(list((tmp_path/'engine').rglob('trades.csv')))==3


def prospective_fixture(tmp_path,fixture):
    d,f,policy,rules,config=fixture;root,manifest,plan,dates=make_manifest(tmp_path,fixture)
    research=dict(bars=d.iloc[:287],features=f.iloc[:287],earnings=events())
    trial=dict(trial=0,specification=dict(kind='program',program=hypothetical_program()),metrics={'eligible':True})
    record=runner.freeze_finalist('stage2',trial,research,manifest,dates,policy,rules,config,tmp_path/'run')
    first=d.index[390];registration=d.open_timestamp.iloc[390]-pd.Timedelta(hours=1)
    record['frozen_at']=(registration-pd.Timedelta(hours=1)).isoformat() # Explicit synthetic clock fixture.
    winner=tmp_path/'winner.json';winner.write_text(json.dumps(dict(status='FROZEN_WINNER',symbol='AA',winner={'finalist':record})))
    folder=tmp_path/'new_prospective';prospective.register(winner,folder,str(first.date()),now=registration)
    artifacts={};newbars=d.iloc[390:400].copy();newfeatures=f.iloc[390:400].copy()
    newbars['available_at']=newbars.close_timestamp+pd.Timedelta(hours=1)
    newfeatures['signal_timestamp_utc']=newbars.available_at+pd.Timedelta(nanoseconds=1)
    for name,frame in dict(bars=newbars,features=newfeatures,earnings=events(),context_features=f.iloc[:390]).items():
        file=folder/(name+'.parquet');frame.to_parquet(file);artifacts[name]=dict(path=file.name,sha256=prospective.sha(file))
    receipts=[]
    for day,row in newbars.iterrows():
        file=folder/(str(day.date())+'.json')
        file.write_text(json.dumps(dict(chart=dict(result=[dict(timestamp=[int(row.open_timestamp.timestamp())],indicators=dict(quote=[{c:[row[c]] for c in ('open','high','low','close','volume')}]))]))))
        receipts.append(dict(session=str(day.date()),observed_at=(row.close_timestamp+pd.Timedelta(hours=1)).isoformat(),path=file.name,sha256=prospective.sha(file),provider='yahoo_chart'))
    m=dict(status='PASS',scope='new_prospective_evaluation',symbol='AA',point_in_time_approved=True,artifacts=artifacts,capture_receipts=receipts)
    (folder/'manifest.json').write_text(json.dumps(m))
    return folder,newbars.close_timestamp.iloc[-1]+pd.Timedelta(hours=2),winner


def test_prospective_uses_genuinely_new_captures_without_fitting(fixture,tmp_path,monkeypatch):
    folder,now,winner=prospective_fixture(tmp_path,fixture)
    from src.strategy_program import Strategy
    monkeypatch.setattr(Strategy,'fit',lambda *a,**kw:pytest.fail('Prospective validation must never fit'))
    report=prospective.evaluate(folder,tmp_path/'evaluation',now=now)
    assert report['status']=='PASS',report
    assert report['prospective_evaluated'] and not report['training_or_tuning_executed'] and not report['monitoring_approved']
    assert prospective.evaluate(folder,tmp_path/'repeat',now=now)['status']=='FAIL'


@pytest.mark.parametrize('bad',['backfilled_capture','capture_after_declared_signal','changed_raw_bar','old_registration','changed_winner'])
def test_prospective_tampering_and_historical_reuse_fail(fixture,tmp_path,bad):
    folder,now,winner=prospective_fixture(tmp_path,fixture);path=folder/'manifest.json';m=json.loads(path.read_text())
    if bad=='backfilled_capture':m['capture_receipts'][0]['observed_at']=now.isoformat();path.write_text(json.dumps(m))
    elif bad=='capture_after_declared_signal':
        m['capture_receipts'][0]['observed_at']=(pd.Timestamp(m['capture_receipts'][0]['observed_at'])+pd.Timedelta(hours=1)).isoformat();path.write_text(json.dumps(m))
    elif bad=='changed_raw_bar':(folder/m['capture_receipts'][0]['path']).write_text('{}')
    elif bad=='old_registration':
        p=folder/'prospective_plan.json';plan=json.loads(p.read_text());plan['registered_at']=now.isoformat();p.write_text(json.dumps(plan))
    else:winner.write_text('{}')
    assert prospective.evaluate(folder,tmp_path/'rejected',now=now)['status']=='FAIL'


def test_new_bayesian_winner_cannot_reuse_legacy_oos(fixture,tmp_path):
    folder,now,winner=prospective_fixture(tmp_path,fixture)
    from src.two_stage_validation import validate_winner
    report=validate_winner(winner,tmp_path/'legacy_attempt')
    assert report['status']=='FAIL' and 'new prospective data' in report['error'] and not report['oos_evaluated']


def slow_synthetic_agent(feedback):
    time.sleep(2)
    return []


def test_agent_worker_is_terminated_at_runtime_cap():
    from src.bayesian_research import bounded_agent
    before=time.monotonic()
    with pytest.raises(TimeoutError):bounded_agent(.05,slow_synthetic_agent,{})
    assert time.monotonic()-before<2


def test_resume_recovers_orphan_without_reexecuting_completed_trial(fixture,tmp_path):
    _,_,policy,rules,config=fixture;p=small_policy(policy,stage1=3);calls=[]
    def evaluator(*args):
        calls.append(1)
        if len(calls)==1:raise KeyboardInterrupt('SYNTHETIC abrupt stop')
        return synthetic_metrics()
    with pytest.raises(KeyboardInterrupt):optimize(tmp_path/'study',p,rules,config,stage='stage1',evaluator=evaluator)
    _,history=optimize(tmp_path/'study',p,rules,config,stage='stage1',evaluator=evaluator)
    assert len(calls)==3 and len(history)==3
    assert history[0]['state']=='FAIL' and 'Interrupted' in history[0]['failure']
    assert {r['trial'] for r in history}=={0,1,2}


def test_changed_catalog_cannot_resume_existing_trials(fixture,tmp_path):
    _,_,policy,rules,config=fixture;p=small_policy(policy,stage2=1)
    optimize(tmp_path/'study',p,rules,config,patterns=[dict(id='one',program=hypothetical_program())])
    changed=deepcopy(hypothetical_program());changed['maximum_holding_sessions']=10
    with pytest.raises(PermissionError,match='resume changed'):optimize(tmp_path/'study',p,rules,config,patterns=[dict(id='one',program=changed)])


def test_optimizer_refuses_future_label_columns(fixture,tmp_path):
    _,_,policy,rules,config=fixture;data=small_data();data['features']['future_return']=.5
    with pytest.raises(PermissionError):optimize_stage('stage1',data,small_policy(policy),rules,config,tmp_path,patterns=None,evaluate=None,bounded_evaluate=None,source_snapshot=lambda:{},bounded=False)


def test_master_default_is_two_stage_and_never_legacy_historical(fixture,tmp_path,monkeypatch):
    import sys
    from src import two_stage_pipeline as pipeline,historical_research
    monkeypatch.setattr(pipeline,'verify_tests',lambda p:None)
    monkeypatch.setattr(pipeline,'ROOT',tmp_path)
    monkeypatch.setattr(historical_research,'run_research',lambda *a:pytest.fail('Legacy route selected'))
    monkeypatch.setattr(pipeline,'run',lambda *a,**kw:dict(status='BLOCKED',stage1='NOT_RUN',stage2='NOT_RUN'))
    report=tmp_path/'SYNTHETIC_TEST_REPORT.json';report.write_text('{}')
    monkeypatch.setattr(sys,'argv',['master','--symbol','AA','--test-report',str(report)])
    assert pipeline.main()==2


def test_new_mode_cannot_automatically_evaluate_old_oos(fixture,monkeypatch):
    import sys
    from src import two_stage_pipeline as pipeline
    monkeypatch.setattr(pipeline,'verify_tests',lambda p:None)
    monkeypatch.setattr(pipeline,'run',lambda *a,**kw:pytest.fail('Research must not start under an invalid validation command'))
    monkeypatch.setattr(sys,'argv',['master','--symbol','AA','--test-report','SYNTHETIC_TEST_REPORT','--validate'])
    with pytest.raises(SystemExit):pipeline.main()


def test_both_stages_execute_real_synthetic_walk_forward_and_freeze_or_reject(fixture,tmp_path,monkeypatch):
    _,_,policy,rules,config=fixture;root,manifest,plan,dates=make_manifest(tmp_path,fixture)
    local=small_policy(policy,stage1=2,stage2=2)
    monkeypatch.setattr(runner,'configuration',lambda:(deepcopy(local),rules))
    # The explicitly synthetic Data fixture substitutes for market-data approval.
    # All feature discovery, TPE, fitting and deterministic backtests remain real.
    monkeypatch.setattr(runner,'require_execution',lambda *a,**kw:None)
    folder=tmp_path/'two_stage_acceptance'
    report=runner.run('AA',folder,root=root,bounded=False)
    assert report['stage1']==report['stage2']=='COMPLETE',report
    assert report['stage1_attempts']==2 and report['stage2_attempts']==2
    assert report['status'] in ('FROZEN_WINNER','NO_QUALIFIED_CANDIDATE') and report['oos_rows_loaded']==0
    assert len(list(folder.rglob('walk_forward_report.json')))==4
    assert not report['monitoring_activated'] and report['brokerage_orders']==0

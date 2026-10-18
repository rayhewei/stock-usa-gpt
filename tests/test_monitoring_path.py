"""Synthetic engineering evidence, never market performance or data approval."""
import hashlib
import json
from pathlib import Path
from unittest.mock import Mock
import exchange_calendars as xc
import pandas as pd
import pytest
import requests
import yaml
from src.github_archive import GitHubArchive
from src.monitor_daily import transitions,run,infer
from src.monitoring_feed import load_feed
from src.monitoring_state import State
from src.prospective_collection import collect,latest_completed,partition_plan
from src.slack_delivery import send
from src.strategy_registry import prepare_promotion,approve_promotion,load_approved

ROOT=Path(__file__).resolve().parents[1]
CAL=xc.get_calendar('XNYS')


def test_calendar_holiday_and_incomplete_session():
    assert latest_completed(CAL,'2026-07-03T23:00:00Z')==pd.Timestamp('2026-07-02')
    assert latest_completed(CAL,'2026-10-19T19:00:00Z')==pd.Timestamp('2026-10-16')
    assert latest_completed(CAL,'2026-10-19T23:00:00Z')==pd.Timestamp('2026-10-19')


@pytest.mark.parametrize('old,new,kinds',[
    ('NEUTRAL','BULLISH',['BULLISH_ENTRY']),('NEUTRAL','BEARISH',['BEARISH_ENTRY']),
    ('BULLISH','NEUTRAL',['TREND_EXIT']),('BEARISH','NEUTRAL',['TREND_EXIT']),
    ('BULLISH','BEARISH',['TREND_EXIT','BEARISH_ENTRY']),
    ('BEARISH','BULLISH',['TREND_EXIT','BULLISH_ENTRY']),('BULLISH','BULLISH',[])])
def test_transitions(old,new,kinds):
    events=transitions({'session':'2026-10-16','state':old},new,pd.Timestamp('2026-10-19'),'abc','AA',CAL)
    assert [e['category'] for e in events]==kinds
    assert all(e['earliest_execution_session']=='2026-10-20' for e in events)


def test_bootstrap_and_same_day_are_quiet():
    day=pd.Timestamp('2026-10-19')
    assert not transitions(None,'BULLISH',day,'v','AA',CAL)
    assert not transitions({'session':str(day.date()),'state':'BULLISH'},'BULLISH',day,'v','AA',CAL)
    with pytest.raises(ValueError,match='Same-session'):
        transitions({'session':str(day.date()),'state':'NEUTRAL'},'BULLISH',day,'v','AA',CAL)


def test_gap_fails_without_advancing_state():
    with pytest.raises(ValueError,match='gap'):
        transitions({'session':'2026-10-15','state':'BULLISH'},'BEARISH',pd.Timestamp('2026-10-19'),'v','AA',CAL)


def test_outbox_restart_ambiguity_and_dedup(tmp_path):
    path=tmp_path/'state.db'
    state=State(path)
    event={'category':'MATERIAL_FAILURE','symbol':'AA','detail':'missing'}
    state.record(event,event=event);state.record(event,event=event)
    assert len(state.events())==1
    assert len(state.claim('first'))==1
    state.close()
    state=State(path)
    assert state.claim('restart')==[]
    assert state.events()[0]['status']=='UNCERTAIN'
    state.close()


def test_outbox_retry_and_receipt(tmp_path):
    state=State(tmp_path/'state.db');state.record({},event={'symbol':'AA'})
    item=state.claim('a')[0];state.receipt(item['id'],'RETRYABLE',{})
    assert state.claim('b')[0]['id']==item['id']
    state.receipt(item['id'],'SENT',{'ts':'actual-receipt'})
    assert not state.claim('c')
    state.close()


def test_dry_run_blocks_unapproved_without_fetch_or_send(tmp_path):
    config=yaml.safe_load((ROOT/'config/monitoring.yaml').read_text())
    config['state_path']=str(tmp_path/'live.db')
    registry=Mock(side_effect=PermissionError('No approved frozen strategy'))
    fetch=Mock();deliver=Mock()
    report,folder=run(config,tmp_path/'reports',now='2026-10-17T12:00:00Z',
        registry_loader=registry,feed_loader=fetch,deliver=deliver)
    assert report['status']=='BLOCKED' and len(report['symbols'])==5
    assert (folder/'daily_report.json').exists() and (folder/'monitoring_ledger.jsonl').exists()
    assert not Path(config['state_path']).exists()
    fetch.assert_not_called();deliver.assert_not_called()


def test_disabled_monitoring_cannot_execute(tmp_path):
    config=yaml.safe_load((ROOT/'config/monitoring.yaml').read_text())
    with pytest.raises(PermissionError,match='activation'):
        run(config,tmp_path,now='2026-10-17T12:00:00Z',dry_run=False)


def test_collection_waits_without_network(tmp_path):
    config=yaml.safe_load((ROOT/'config/prospective_collection.yaml').read_text())
    get=Mock()
    folder,report=collect(config,tmp_path,now='2026-10-17T12:00:00Z',get=get)
    assert report['status']=='WAITING_FOR_FIRST_PROSPECTIVE_SESSION'
    assert report['research_approved'] is False
    assert (folder/'collection_report.json').exists()
    get.assert_not_called()


def test_future_cohort_uses_existing_split_rules():
    config=yaml.safe_load((ROOT/'config/prospective_collection.yaml').read_text())
    rules=yaml.safe_load((ROOT/'config/research_rules.yaml').read_text())
    two=yaml.safe_load((ROOT/'config/two_stage_research.yaml').read_text())
    plan=partition_plan(config,rules,two)
    assert (plan['research_count'],plan['selection_count'],plan['oos_count'])==(225,75,200)
    assert plan['collection_start']=='2026-10-19' and plan['status']=='PROPOSED_NOT_APPROVED'
    assert pd.Timestamp(plan['development_end'])<pd.Timestamp(plan['oos_start'])


def test_collection_saves_failed_provider_response(tmp_path):
    config=yaml.safe_load((ROOT/'config/prospective_collection.yaml').read_text())
    config.update(symbols=['AA'],benchmark_symbols=[])
    response=Mock(content=b'{"chart":{"result":null}}',status_code=200)
    folder,report=collect(config,tmp_path,now='2026-10-19T23:00:00Z',get=Mock(return_value=response))
    assert report['status']=='FAIL' and (folder/'AA.response').read_bytes()==response.content
    assert report['artifacts'][0]['sha256']==hashlib.sha256(response.content).hexdigest()


def test_qualified_winner_required_before_promotion(tmp_path):
    winner=tmp_path/'winner.json';validation=tmp_path/'validation.json'
    winner.write_text('{"status":"NO_QUALIFIED_CANDIDATE"}');validation.write_text('{"status":"PASS"}')
    with pytest.raises(PermissionError): prepare_promotion(winner,validation,tmp_path/'package')
    assert not (tmp_path/'package').exists()


def test_unapproved_registry_is_rejected_before_deserialization(tmp_path):
    (tmp_path/'AA.json').write_text('{"symbol":"AA","approved":false}')
    with pytest.raises(PermissionError): load_approved('AA',tmp_path)


def test_slack_timeout_is_uncertain_no_retry():
    post=Mock(side_effect=requests.Timeout())
    status,_=send({'category':'MATERIAL_FAILURE','symbol':'AA','code':'X','detail':'x','data_status':'FAIL'},'id','secret','D123',post=post)
    assert status=='UNCERTAIN' and post.call_count==1


def test_slack_missing_credentials_does_not_send():
    post=Mock()
    status,_=send({},'id',None,None,post=post)
    assert status=='RETRYABLE';post.assert_not_called()


def test_immutable_archive_refuses_overwrite():
    archive=GitHubArchive('owner/repo','archive','secret',session=Mock())
    archive.read=Mock(return_value=(b'original','sha'));archive.write=Mock()
    with pytest.raises(FileExistsError): archive.append('raw.json',b'changed')
    archive.append('raw.json',b'original');archive.write.assert_not_called()


def test_private_archive_branch_uses_its_own_parent_commit():
    archive=GitHubArchive('owner/private-data','observations','secret',session=Mock())
    archive.request=Mock(side_effect=[None,{'default_branch':'main'},{'object':{'sha':'archive-parent'}},{'ref':'refs/heads/observations'}])
    archive.ensure_branch()
    assert archive.request.call_args.kwargs['json']['sha']=='archive-parent'


@pytest.fixture
def inference_fixture():
    import numpy as np
    from src.features import build_features
    from src.strategies.common import strategy_features
    from src.strategies.trend_following import Strategy
    from tests.backtest_fixtures import bars,events
    values=(100+np.arange(300)*.1+np.sin(np.arange(300)/8)).tolist()
    data=bars(values)
    data['adjusted_close']=data.close
    features=strategy_features(data,build_features(data,{'SPY':data,'XLB':data}))
    model=Strategy().fit(features.iloc[:250],development_end=features.index[260])
    return model,dict(bars=data,features=features,earnings=events())


def test_frozen_inference_does_not_fit_or_change_scope(inference_fixture):
    model,frames=inference_fixture
    latest=frames['features'].index[-1]
    end=model.development_end
    history_hash=hashlib.sha256(model.history.to_csv().encode()).hexdigest()
    model.fit=Mock(side_effect=AssertionError('No refit permitted'))
    state,blackout=infer(model,frames,latest,CAL.session_close(latest)+pd.Timedelta(minutes=10),CAL)
    assert state in ('BULLISH','BEARISH','NEUTRAL') and blackout is False
    assert model.development_end==end
    assert hashlib.sha256(model.history.to_csv().encode()).hexdigest()==history_hash
    model.fit.assert_not_called()


def test_frozen_inference_earnings_blackout_and_late_run(inference_fixture):
    from tests.backtest_fixtures import events
    model,frames=inference_fixture
    latest=frames['features'].index[-1]
    applicable=CAL.next_session(CAL.next_session(latest))
    announcement=CAL.session_open(applicable)-pd.Timedelta(hours=1)
    frames['earnings']=events([['notice',announcement,CAL.session_close(CAL.previous_session(latest)),'SYNTHETIC advance notice']])
    state,blackout=infer(model,frames,latest,CAL.session_close(latest)+pd.Timedelta(minutes=10),CAL)
    assert state=='NEUTRAL' and blackout is True
    with pytest.raises(ValueError,match='already passed'):
        infer(model,frames,latest,CAL.session_open(CAL.next_session(latest)),CAL)


def test_feed_hash_availability_and_quality_gates(tmp_path,inference_fixture):
    model,frames=inference_fixture
    folder=tmp_path/'AA';folder.mkdir()
    latest=frames['bars'].index[-1]
    now=CAL.session_close(latest)+pd.Timedelta(minutes=10)
    manifest=dict(symbol='AA',status='PASS',point_in_time_approved=True,
        independent_adjustments_verified=True,sources={'fixture':'SYNTHETIC'},retrieved_at=now.isoformat(),
        adjustment=frames['bars'].attrs['adjustment'],earnings_coverage_verified=True,
        earnings_coverage_through=str((latest+pd.Timedelta(days=20)).date()),artifacts={})
    for name,frame in frames.items():
        file=folder/(name+'.parquet');frame.to_parquet(file)
        manifest['artifacts'][name]={'path':file.name,'sha256':hashlib.sha256(file.read_bytes()).hexdigest()}
    config=dict(local_root=str(tmp_path),maximum_age_hours=6)
    path=folder/'manifest.json';path.write_text(json.dumps(manifest))
    loaded,_=load_feed('AA',config,model.rules,now,latest)
    assert loaded['features'].index[-1]==latest
    with pytest.raises(ValueError,match='stale'):
        load_feed('AA',config,model.rules,now+pd.Timedelta(hours=7),latest)
    manifest['point_in_time_approved']=False;path.write_text(json.dumps(manifest))
    with pytest.raises(PermissionError): load_feed('AA',config,model.rules,now,latest)
    manifest['point_in_time_approved']=True
    manifest['artifacts']['bars']['sha256']='wrong';path.write_text(json.dumps(manifest))
    with pytest.raises(ValueError,match='checksum'): load_feed('AA',config,model.rules,now,latest)


def test_persist_claim_before_delivery_or_stop_on_archive_failure(tmp_path,inference_fixture):
    model,frames=inference_fixture
    config=yaml.safe_load((ROOT/'config/monitoring.yaml').read_text())
    config.update(enabled=True,symbols=['AA'],state_path=str(tmp_path/'state.db'))
    model_loader=Mock(return_value=(model,{'version':'synthetic-test-version'}))
    feed=Mock(return_value=(frames,{}))
    latest=frames['features'].index[-1]
    now=CAL.session_close(latest)+pd.Timedelta(minutes=10)
    persist=Mock(side_effect=RuntimeError('Persistence failed'))
    deliver=Mock()
    with pytest.raises(RuntimeError,match='Persistence failed'):
        run(config,tmp_path/'reports',dry_run=False,now=now,persist=persist,
            registry_loader=model_loader,feed_loader=feed,deliver=deliver)
    deliver.assert_not_called()

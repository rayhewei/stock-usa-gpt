"""Approved frozen inference only; durable state precedes any external notification."""
import argparse
from datetime import datetime,timezone
import json
import os
from pathlib import Path
import uuid
import exchange_calendars as xc
import pandas as pd
import yaml
from src.backtest import load_rules
from src.earnings_filter import EarningsFilter
from src.github_archive import from_environment
from src.monitoring_feed import load_feed
from src.monitoring_state import State
from src.prospective_collection import latest_completed
from src.slack_delivery import send
from src.strategy_registry import load_approved


def transitions(previous,state,session,version,symbol,calendar):
    if state not in ('BULLISH','BEARISH','NEUTRAL'): raise ValueError('Invalid strategy state')
    if previous is None: return []  # Establish state without inventing a new trend.
    old=pd.Timestamp(previous['session'])
    if old==session:
        if previous['state']!=state: raise ValueError('Same-session state changed; revised data require review')
        return []
    if old!=calendar.previous_session(session): raise ValueError('Monitoring session gap; explicit resynchronization required')
    if previous['state']==state: return []
    common=dict(symbol=symbol,signal=state,signal_date=str(session.date()),strategy_version=version,
        earliest_execution_session=str(calendar.next_session(session).date()),data_status='PASS')
    events=[]
    if previous['state']!='NEUTRAL': events.append(dict(common,category='TREND_EXIT'))
    if state!='NEUTRAL': events.append(dict(common,category=state+'_ENTRY'))
    return events


def infer(model,frames,latest,now,calendar):
    features=frames['features']
    context=features.loc[:model.training_end]
    query=features.loc[features.index>model.training_end]
    if query.empty: raise ValueError('No post-training inference observations')
    original=model.development_end
    try:
        model.development_end=latest  # In-memory evaluation scope only; no fit or file update.
        signals=model.generate_signals(query,history=context)
        prefix=model.generate_signals(query.iloc[:-1],history=context) if len(query)>1 else None
        if prefix is not None: pd.testing.assert_frame_equal(signals.iloc[:-1],prefix)
    finally: model.development_end=original
    decision=pd.Timestamp(signals.iloc[-1].signal_timestamp)
    if decision>now or decision<=calendar.session_close(latest): raise ValueError('Invalid after-close signal timestamp')
    if now>=calendar.session_open(calendar.next_session(latest)):
        raise ValueError('Next-session open already passed; signal cannot execute on time')
    earnings=EarningsFilter(frames['earnings'],calendar,model.rules,
        pd.DatetimeIndex([latest,calendar.next_session(latest)]),strict=True)
    blocked,exit_required=earnings.restrictions(calendar.next_session(latest),now)
    state=str(signals.iloc[-1].state)
    return ('NEUTRAL' if blocked or exit_required else state),blocked or exit_required


def run(config,output,*,dry_run=True,now=None,persist=None,registry_loader=load_approved,
        feed_loader=load_feed,deliver=send):
    now=pd.Timestamp(now or datetime.now(timezone.utc))
    folder=Path(output)/now.strftime('%Y%m%dT%H%M%S%fZ')
    folder.mkdir(parents=True,exist_ok=False)
    if not dry_run and config.get('enabled') is not True:
        raise PermissionError('Monitoring activation requires explicit configuration approval')
    calendar=xc.get_calendar(load_rules()['data']['exchange_calendar'])
    latest=latest_completed(calendar,now)
    # Dry runs read a copied DB and never consume delivery receipts or advance live state.
    state_path=Path(config['state_path'])
    if dry_run:
        import shutil
        temporary=folder/'dry_run_state.sqlite3'
        if state_path.exists(): shutil.copyfile(state_path,temporary)
        state_path=temporary
    state=State(state_path)
    results=[]
    try:
        for symbol in config['symbols']:
            try:
                model,manifest=registry_loader(symbol,config['approved_registry'])
                frames,source=feed_loader(symbol,config['feed'],model.rules,now,latest)
                target,blackout=infer(model,frames,latest,now,calendar)
                version=manifest['version']
                previous=state.previous(symbol,version)
                events=transitions(previous,target,latest,version,symbol,calendar)
                row=dict(symbol=symbol,status='PASS',state=target,session=str(latest.date()),
                    strategy_version=version,earnings_blackout=blackout,
                    baseline_established=previous is None,events=events)
                state.record(row,update=(symbol,version,str(latest.date()),target))
                for event in events: state.record(event,event=event)
            except Exception as error:
                row=dict(symbol=symbol,status='BLOCKED',code=type(error).__name__,detail=str(error))
                # Stable identity suppresses unchanged failure alerts across sessions.
                event=dict(row,category='MATERIAL_FAILURE',data_status='FAIL')
                state.record(row,event=event)
            results.append(row)
        if not dry_run:
            if persist: persist()
            claimed=state.claim(uuid.uuid4().hex)
            if persist: persist()  # Claims must survive runner loss BEFORE sending.
            for event in claimed:
                if config['slack'].get('transport')=='chatgpt_connector':
                    status,receipt='RETRYABLE',{'reason':'ChatGPT connector relay required; no unattended bridge configured'}
                else:
                    raise PermissionError('Slack transport must be explicitly implemented and approved')
                state.receipt(event['id'],status,receipt)
                if persist: persist()
        report=dict(status='PASS' if all(r['status']=='PASS' for r in results) else 'BLOCKED',
            dry_run=dry_run,session=str(latest.date()),observed_at=now.isoformat(),symbols=results,
            notifications=state.events(),real_trades=False)
        report['delivery_status']='DRY_RUN' if dry_run else ('PENDING_OR_UNCERTAIN' if any(e['status']!='SENT' for e in report['notifications']) else 'COMPLETE_OR_NOT_NEEDED')
        (folder/'daily_report.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
        with (folder/'monitoring_ledger.jsonl').open('w',encoding='utf-8') as stream:
            for row in state.connection.execute('SELECT payload FROM ledger ORDER BY id'): stream.write(row[0]+'\n')
        return report,folder
    finally: state.close()


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--config',default='config/monitoring.yaml')
    parser.add_argument('--output',default='reports/daily_monitoring')
    parser.add_argument('--execute',action='store_true')
    parser.add_argument('--github-state',action='store_true')
    args=parser.parse_args()
    config=yaml.safe_load(Path(args.config).read_text())
    persist=None
    if args.execute and os.environ.get('STOCKGPT_MONITORING_ENABLED')=='true':
        config['enabled']=True  # Explicit repository activation; never set by discovery.
    if args.github_state and args.execute:
        if config['enabled'] is not True: raise PermissionError('Monitoring is disabled')
        archive=from_environment(config['github_state']['branch'])
        archive.ensure_branch(os.environ['GITHUB_SHA'])
        path=config['github_state']['path']
        content,digest=archive.read(path)
        local=Path(config['state_path']);local.parent.mkdir(parents=True,exist_ok=True)
        if content is not None: local.write_bytes(content)
        elif local.exists(): raise ValueError('Remote state missing; refusing local/remote divergence')
        def persist():
            nonlocal digest
            digest=archive.write(path,local.read_bytes(),expected_sha=digest)
    report,folder=run(config,args.output,dry_run=not args.execute,persist=persist)
    print(json.dumps({'status':report['status'],'dry_run':report['dry_run'],'report':str(folder/'daily_report.json')}))
    return 0 if report['status']=='PASS' else 2


if __name__=='__main__': raise SystemExit(main())

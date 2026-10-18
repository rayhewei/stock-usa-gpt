"""Independent frozen-model evaluation on preregistered, newly collected bars."""
import argparse,hashlib,json,math
from datetime import datetime,timezone
from pathlib import Path
import pandas as pd
import exchange_calendars as xc
from src.backtest import load_rules,run_backtest,validate_data
from src.strategies.common import ROOT,load_strategy,validate_frame,fingerprint
from src.two_stage_validation import audit_ledger,source_hashes
from src.research_provenance import environment_versions


def sha(path):return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def stamp(value):
    result=pd.Timestamp(value)
    if pd.isna(result) or result.tzinfo is None:raise ValueError('Explicit timezone required')
    return result.tz_convert('UTC')


def frozen_record(winner_path):
    winner=json.loads(Path(winner_path).read_text());record=winner.get('winner',{}).get('finalist')
    if winner.get('status')!='FROZEN_WINNER' or not record or record.get('validation_mode')!='prospective_only':raise PermissionError('Frozen prospective-only selected winner required')
    if record['source_sha256']!=source_hashes() or record['rules_sha256']!=fingerprint(load_rules()) or record['environment']!=environment_versions():raise PermissionError('Frozen source, rules or environment changed')
    if sha(Path(record['model_directory'])/'strategy.joblib')!=record['model_sha256']:raise PermissionError('Frozen model hash mismatch')
    return winner,record


def register(winner_path,folder,first_session,*,now=None):
    now=stamp(now or datetime.now(timezone.utc));winner,record=frozen_record(winner_path)
    calendar=xc.get_calendar(load_rules()['data']['exchange_calendar'])
    first=calendar.session_open(pd.Timestamp(first_session))
    if not stamp(record['frozen_at'])<=now<first:raise PermissionError('Register after freezing and before the first prospective session opens')
    folder=Path(folder);folder.mkdir(parents=True,exist_ok=True)
    plan=dict(schema_version=1,symbol=winner['symbol'],registered_at=now.isoformat(),first_session=str(pd.Timestamp(first_session).date()),
        first_session_open=first.isoformat(),winner_path=str(Path(winner_path).resolve()),winner_sha256=sha(winner_path),model_sha256=record['model_sha256'],
        scope='new_prospective_evaluation',monitoring_approved=False,selection_or_oos_reuse=False)
    with (folder/'prospective_plan.json').open('x',encoding='utf-8') as stream:json.dump(plan,stream,indent=2)
    return plan


def verify_captures(manifest,folder,bars,plan,now,calendar):
    receipts=manifest.get('capture_receipts',[])
    if len(receipts)!=len(bars) or len({r['session'] for r in receipts})!=len(bars):raise PermissionError('One contemporaneous raw capture per prospective session required')
    for row in receipts:
        day=pd.Timestamp(row['session'])
        if day not in bars.index:raise PermissionError('Capture session mismatch')
        observed=stamp(row['observed_at'])
        if not calendar.session_close(day)<=observed<calendar.session_open(calendar.next_session(day)) or not stamp(plan['registered_at'])<observed<=now:
            raise PermissionError('Capture must be observed after its close and before the next open; retrospective backfill is forbidden')
        if stamp(bars.loc[day,'available_at'])<observed:
            raise PermissionError('Bar availability cannot predate its actual prospective capture')
        file=(folder/row['path']).resolve()
        if not file.is_relative_to(folder.resolve()) or sha(file)!=row['sha256']:raise PermissionError('Capture path/hash mismatch')
        if row.get('provider')!='yahoo_chart':raise PermissionError('Prospective capture provider adapter not implemented')
        raw=json.loads(file.read_bytes())['chart']['result'][0]
        dates=pd.to_datetime(raw['timestamp'],unit='s',utc=True).tz_convert('America/New_York').normalize().tz_localize(None)
        matches=[i for i,d in enumerate(dates) if d==day]
        if len(matches)!=1:raise PermissionError('Raw provider capture lacks unique requested session')
        ix=matches[0];quotes=raw['indicators']['quote'][0]
        for col in ('open','high','low','close','volume'):
            if not math.isclose(float(quotes[col][ix]),float(bars.loc[day,col]),rel_tol=1e-8,abs_tol=1e-7):raise PermissionError('Captured raw OHLCV differs from evaluation bars')


def evaluate(folder,output,*,now=None):
    folder=Path(folder).resolve();output=Path(output);output.mkdir(parents=True,exist_ok=False)
    report=dict(status='NOT_RUN',prospective_evaluated=False,training_or_tuning_executed=False,monitoring_approved=False)
    try:
        now=stamp(now or datetime.now(timezone.utc));plan=json.loads((folder/'prospective_plan.json').read_text())
        if sha(plan['winner_path'])!=plan['winner_sha256']:raise PermissionError('Preregistered winner changed')
        winner,record=frozen_record(plan['winner_path'])
        if winner['symbol']!=plan['symbol'] or record['model_sha256']!=plan['model_sha256']:raise PermissionError('Preregistered identity mismatch')
        if not stamp(record['frozen_at'])<=stamp(plan['registered_at'])<stamp(plan['first_session_open']):raise PermissionError('Prospective registration predates freezing or follows observation')
        manifest=json.loads((folder/'manifest.json').read_text())
        if manifest.get('status')!='PASS' or manifest.get('scope')!='new_prospective_evaluation' or manifest.get('symbol')!=plan['symbol'] or manifest.get('point_in_time_approved') is not True:
            raise PermissionError('Independent Data-role prospective approval required')
        # Consume before opening any evaluation prices, including failed attempts.
        with (folder/'evaluation_consumed.json').open('x',encoding='utf-8') as stream:json.dump(dict(model_sha256=record['model_sha256'],consumed_at=now.isoformat()),stream)
        frames={}
        for name in ('bars','features','earnings','context_features'):
            item=manifest['artifacts'][name];path=(folder/item['path']).resolve()
            if not path.is_relative_to(folder) or sha(path)!=item['sha256']:raise PermissionError('Prospective artifact path/hash mismatch')
            frames[name]=pd.read_parquet(path)
        bars,features,context=(frames[k] for k in ('bars','features','context_features'))
        rules=load_rules();calendar=xc.get_calendar(rules['data']['exchange_calendar'])
        validate_data(bars,rules);validate_frame(features,rules);validate_frame(context,rules)
        if bars.empty or not bars.index.equals(features.index) or str(bars.index[0].date())!=plan['first_session']:raise PermissionError('Prospective date alignment mismatch')
        if stamp(plan['first_session_open'])!=bars.open_timestamp.iloc[0] or bars.open_timestamp.iloc[0]<=stamp(plan['registered_at']) or bars.close_timestamp.iloc[-1]>now:
            raise PermissionError('Evaluation data must be genuinely after preregistration and already completed')
        if context.empty or context.index.max()>=bars.index.min() or context.signal_timestamp_utc.max()>=bars.open_timestamp.iloc[0]:raise PermissionError('Future information in warmup context')
        if not (features.signal_timestamp_utc>bars.available_at).all():raise PermissionError('Feature signal timestamps must follow actual bar availability')
        verify_captures(manifest,folder,bars,plan,now,calendar)
        model=load_strategy(record['model_directory']);model.development_end=features.index[-1]
        signals=model.generate_signals(features,history=context)
        pd.testing.assert_frame_equal(signals.iloc[:2],model.generate_signals(features.iloc[:2],history=context))
        result=run_backtest(bars,signals,frames['earnings'],rules)
        if result.metadata['provisional']:raise PermissionError('Provisional prospective evaluation cannot qualify')
        independent=audit_ledger(result,bars,signals,rules)
        result.trades.to_csv(output/'trades.csv',index=False);signals.to_csv(output/'signals.csv');result.equity.to_csv(output/'equity.csv')
        completed=result.summary['completed_trades'];success=int(result.trades.classification.eq('SUCCESS').sum())
        if sha(Path(record['model_directory'])/'strategy.joblib')!=record['model_sha256']:raise PermissionError('Frozen model changed during prospective evaluation')
        report.update(status='PASS',prospective_evaluated=True,performance=result.summary,independent_reconciliation=independent,
            qualification='HISTORICAL_QUALIFIED' if completed>0 and success==completed else 'NOT_QUALIFIED',
            evidence='LOW_EVIDENCE' if completed<rules['validation']['low_evidence_below_completed_trades'] else 'SAMPLE_THRESHOLD_MET',
            model_sha256=record['model_sha256'],first_session=str(bars.index[0].date()),last_session=str(bars.index[-1].date()))
    except Exception as error:report.update(status='FAIL',error=f'{type(error).__name__}: {error}')
    finally:(output/'prospective_validation.json').write_text(json.dumps(report,indent=2,default=str),encoding='utf-8')
    return report


def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--folder',type=Path,required=True)
    parser.add_argument('--register-winner',type=Path);parser.add_argument('--first-session');parser.add_argument('--output',type=Path)
    args=parser.parse_args()
    if args.register_winner:
        if not args.first_session:parser.error('--first-session is required for registration')
        print(json.dumps(register(args.register_winner,args.folder,args.first_session),indent=2));return 0
    if not args.output:parser.error('--output is required for independent evaluation')
    result=evaluate(args.folder,args.output);print(json.dumps(result,indent=2));return 0 if result['status']=='PASS' else 2


if __name__=='__main__':raise SystemExit(main())

"""Fixed baseline on development only. Synthetic data must be explicitly requested."""
import argparse
import hashlib
import json
import subprocess
import sys
import traceback
from datetime import datetime,timezone
from pathlib import Path
import numpy as np
import pandas as pd
import exchange_calendars as xcals

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from src.backtest import load_rules,development_view,run_backtest,VERSION
from src.strategies.baseline_ma import baseline_ma


def synthetic_inputs(rules):
    """Deterministic engineered prices/events, not actual AA prices or earnings."""
    cal=xcals.get_calendar(rules['data']['exchange_calendar'])
    sessions=cal.sessions_in_range('2024-01-02','2024-12-31')[:120]
    i=np.arange(len(sessions))
    prices=100+0.3*i+8*np.sin(i/6)
    prices=np.where(i>=50,prices/2,prices)
    data=pd.DataFrame({'open':prices,'high':prices*1.01,'low':prices*.99,'close':prices,
                       'volume':1000.,'split_ratio':np.where(i==50,2.,1.),'dividend':np.where(i==55,.25,0.),
                       'open_timestamp':[cal.session_open(s) for s in sessions],
                       'close_timestamp':[cal.session_close(s) for s in sessions],
                       'available_at':[cal.session_close(s) for s in sessions]},index=sessions)
    data.attrs['adjustment']={'mode':'raw_with_actions','source':'SYNTHETIC ENGINE VALIDATION ONLY'}
    earnings=pd.DataFrame([{'event_id':'synthetic-announcement',
        'announcement_timestamp':cal.session_close(sessions[40])+pd.Timedelta(minutes=30),
        'known_at':cal.session_close(sessions[20]),'source':'SYNTHETIC ENGINE VALIDATION ONLY'}])
    earnings.attrs['coverage_verified']=True
    return data,earnings


def run(args):
    rules=load_rules(args.rules)
    if args.synthetic:
        data,earnings=synthetic_inputs(rules)
        label='SYNTHETIC ENGINE VALIDATION — NOT AA MARKET PERFORMANCE'
    else:
        if args.data_report is None or args.earnings is None: raise ValueError('Actual runs require --data-report and --earnings; otherwise explicitly use --synthetic')
        report=json.loads(args.data_report.read_text())
        if report.get('symbol')!='AA' or report.get('status')!='PASS' or report.get('dataset_approved') is not True:
            raise PermissionError('Actual baseline blocked: Data Agent approval required')
        item=report['datasets']['AA']; path=(ROOT/item['parquet']).resolve()
        if not path.is_relative_to(ROOT/'data/processed'): raise PermissionError('Unexpected approved data path')
        if hashlib.sha256(path.read_bytes()).hexdigest()!=item['parquet_sha256']: raise ValueError('Approved data hash mismatch')
        if report.get('split_migration_status')!='approved_clean_holdout': raise PermissionError('Clean 60/40 split review required; legacy overlap is not fresh OOS')
        data=pd.read_parquet(path); earnings=pd.read_parquet(args.earnings)
        label='ACTUAL DATA DEVELOPMENT BASELINE — NOT OOS VALIDATION'
    dev,split=development_view(data,rules)
    signals=baseline_ma(dev,rules)
    result=run_backtest(dev,signals,earnings,rules,provisional=args.provisional)
    result.trades.to_csv(args.output/'trades.csv',index=False)
    result.equity.to_csv(args.output/'equity.csv',index=False)
    result.signals.to_csv(args.output/'signal_history.csv',index=False)
    (args.output/'performance.json').write_text(json.dumps({'data_label':label,**result.summary},indent=2,allow_nan=False))
    git=subprocess.run(['git','rev-parse','HEAD'],cwd=ROOT,capture_output=True,text=True)
    sources={str(p.relative_to(ROOT)):hashlib.sha256(p.read_bytes()).hexdigest() for p in
             [ROOT/'src/backtest.py',ROOT/'src/earnings_filter.py',ROOT/'src/performance.py',ROOT/'src/strategies/baseline_ma.py',ROOT/'scripts/run_baseline.py']}
    provenance={'data_label':label,'engine_version':VERSION,'git_revision':git.stdout.strip() if git.returncode==0 else None,
                'source_sha256':sources,'rules_path':str(args.rules.resolve()),
                'rules_file_sha256':hashlib.sha256(args.rules.read_bytes()).hexdigest(),
                'input_sha256':hashlib.sha256(data.to_csv().encode()).hexdigest(),
                'earnings_sha256':hashlib.sha256(earnings.to_csv().encode()).hexdigest(),
                'split':split,'engine':result.metadata,'strategy':'fixed MA5/MA20; no optimization',
                'oos_performance_evaluated':False,'synthetic':args.synthetic,'python_version':sys.version,
                'requirements_sha256':hashlib.sha256((ROOT/'requirements.txt').read_bytes()).hexdigest()}
    (args.output/'provenance.json').write_text(json.dumps(provenance,indent=2))
    (args.output/'configuration.json').write_text(json.dumps(rules,indent=2))
    (args.output/'execution.log').write_text('Completed fixed baseline on first 60% only.\n'+label+'\nNo OOS evaluation, parameter search, Slack messages, GitHub writes or brokerage orders.\n')
    print(json.dumps({'output':str(args.output),'label':label,'development_rows':len(dev),
                      'locked_oos_rows':split['locked_oos_rows'],'trades':len(result.trades),'provisional':result.metadata['provisional']},indent=2))


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--rules',type=Path,default=ROOT/'config/research_rules.yaml')
    parser.add_argument('--synthetic',action='store_true')
    parser.add_argument('--data-report',type=Path)
    parser.add_argument('--earnings',type=Path)
    parser.add_argument('--provisional',action='store_true')
    parser.add_argument('--output',type=Path)
    args=parser.parse_args()
    if args.output is None: args.output=ROOT/'reports/backtest'/datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
    args.output.mkdir(parents=True,exist_ok=False)
    try: run(args)
    except Exception:
        (args.output/'execution.log').write_text(traceback.format_exc())
        raise


if __name__=='__main__': main()

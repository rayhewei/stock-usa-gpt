"""Run an authorized symbol trend-only experiment; preserve blocked attempts truthfully."""
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import sys
import traceback
import pandas as pd
import yaml

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from src.strategy_search import load_search_config,run_search,write_json
from src.backtest import load_rules


def run_experiment(root=ROOT, *, symbol="AA"):
    root = Path(root)
    rules_path = root/'config/research_rules.yaml'
    rules_hash = hashlib.sha256(rules_path.read_bytes()).hexdigest()
    rules = load_rules(rules_path)
    config = load_search_config(root/'config/strategy_search.yaml')
    config['search'].update(symbols=[symbol],first_symbol=symbol,trials_per_family=30,
                            random_seed=42,max_runtime_minutes_per_family=30)
    config['development']['walk_forward_splits'] = 3
    for name,settings in config['families'].items(): settings['enabled'] = name=='trend_following'
    config['output'].update(expose_locked_oos=False,freeze_final_candidate=False)
    stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
    output = root/f'reports/{symbol}'
    archive = output/'experiments'/stamp
    archive.mkdir(parents=True,exist_ok=False)
    config_path = archive/'strategy_search.yaml'
    config_path.write_text(yaml.safe_dump(config,sort_keys=False),encoding='utf-8')
    historical=symbol=='AA' and (root/'config/historical_research.yaml').is_file()
    manifest = root/f'data/{"historical_development" if historical else "development"}/{symbol}/manifest.json'
    roles_path = root/'config/roles.yaml'
    governance = yaml.safe_load(roles_path.read_text()) if roles_path.exists() else {}
    quality_path = root/f'reports/{symbol}_data_quality.json'
    quality = json.loads(quality_path.read_text()) if quality_path.exists() else {}
    if historical and manifest.exists():
        header=json.loads(manifest.read_text());quality_path=root/header['quality_report']['path']
        quality=json.loads(quality_path.read_text())
    report = dict(status='NOT_STARTED',symbol=symbol,family='trend_following',attempted=0,best_candidate=None,
                  requested_maximum_trials=30,effective_maximum_trials=min(30,rules['development']['maximum_trials']),
                  seed=42,walk_forward_folds=3,maximum_runtime_minutes=30,
                  research_rules_sha256=rules_hash,experiment_dir=str(archive),configuration=str(config_path),
                  preflight=dict(data_status=quality.get('status'),dataset_approved=quality.get('dataset_approved'),
                      critical_data_failures=quality.get('critical_failures',[]),development_manifest_exists=manifest.exists(),
                      recorded_configuration_approval=governance.get('configuration_approval'),
                      recorded_gates={**governance.get('gates',{}),**governance.get('symbol_gates',{}).get(symbol,{}).get('gates',{})},split_status=governance.get('symbol_gates',{}).get(symbol,{}).get('migration_status',governance.get('split',{}).get('migration_status'))),
                  oos_evaluated=False,scope='historical_development_only' if historical else 'development_only',
                  clean_oos_eligible=False if historical else None)
    trials,folds,candidate = [],[],None
    try:
        # This call executes the existing strict gates before reading market data.
        result = run_search(config_path,symbol=symbol,manifest_path=manifest,output_dir=archive/'study',
            dataset_scope='historical_development' if historical else None)
        report.update(status=result['status'],attempted=result['attempted'])
        trials = json.loads((archive/'study/all_trials.json').read_text())
        for trial in trials:
            for fold in trial.get('metrics',{}).get('fold_metrics',[]):
                folds.append(dict(trial=trial['trial'],family='trend_following',**fold))
        selected = result['best_per_family']['trend_following']
        if selected is not None:
            winner = next(t for t in trials if t['trial']==selected['trial'])
            candidate = dict(status='DEVELOPMENT_CANDIDATE_NOT_OOS_VALIDATED',symbol=symbol,family='trend_following',
                             **selected,metrics=winner['metrics'],seed=42,
                             contract=str(archive/'study/contract.json'),oos_evaluated=False,
                             selection_reason='Passed every development eligibility gate, then achieved the highest robustness score within trend_following.')
            report['best_candidate'] = candidate
        else: report['status'] = 'NO_VALID_CANDIDATE'
    except Exception as exc:
        # Engine may have durable partial trials if interrupted by a normal error.
        saved = archive/'study/all_trials.json'
        if saved.exists(): trials = json.loads(saved.read_text())
        report.update(status='BLOCKED' if not trials else 'FAILED',attempted=len(trials),error=f'{type(exc).__name__}: {exc}')
        (archive/'execution.log').write_text(traceback.format_exc(),encoding='utf-8')
    if hashlib.sha256(rules_path.read_bytes()).hexdigest()!=rules_hash:
        raise RuntimeError('research_rules.yaml changed during experiment')
    report['research_rules_unchanged'] = True
    frame = pd.json_normalize(trials) if trials else pd.DataFrame(columns=['family','trial','status','parameters','value','error'])
    for name in frame:
        frame[name] = frame[name].map(lambda v:json.dumps(v,sort_keys=True) if isinstance(v,(dict,list)) else v)
    frame.to_csv(archive/'trend_following_trials.csv',index=False)
    pd.DataFrame(folds).reindex(columns=list(dict.fromkeys(['trial','family','fold','training_end','validation_start','validation_end',
        'completed_trades','SUCCESS','PARTIAL','FAILURE','OPEN','net_portfolio_return','max_drawdown']+[k for f in folds for k in f]))).to_csv(archive/'trend_following_walk_forward.csv',index=False)
    write_json(archive/'trend_following_summary.json',report)
    candidate_record = candidate or dict(status=report['status'],symbol=symbol,family='trend_following',candidate=None,
                                        reason=report.get('error','No candidate passed the development gates'),attempted=len(trials),oos_evaluated=False)
    write_json(archive/f'{symbol}_trend_following.json',candidate_record)
    paths = [(archive/name,output/name) for name in ('trend_following_trials.csv','trend_following_summary.json','trend_following_walk_forward.csv')]
    paths.append((archive/f'{symbol}_trend_following.json',root/f'strategies/candidates/{symbol}_trend_following.json'))
    for source,target in paths:
        target.parent.mkdir(parents=True,exist_ok=True)
        if target.exists(): (archive/('previous_'+target.name)).write_bytes(target.read_bytes())
        target.write_bytes(source.read_bytes())
    return report


if __name__=='__main__':
    import argparse
    parser=argparse.ArgumentParser()
    parser.add_argument("--symbol",default="AA",choices=["AA","AAL"])
    result = run_experiment(symbol=parser.parse_args().symbol)
    print(json.dumps(result,indent=2))
    sys.exit(0 if result['status'] in ('DEVELOPMENT_COMPLETE','NO_VALID_CANDIDATE') else 2)

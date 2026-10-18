"""Development-only multi-family search. Approved isolated inputs are mandatory."""
from pathlib import Path
import importlib
import hashlib
import json
import math
import time
import traceback
import multiprocessing
import queue
import uuid
from datetime import datetime,timezone
import joblib
import numpy as np
import pandas as pd
import optuna
import yaml
from research.governance import require_execution
from src.backtest import load_rules,validate_data,run_backtest
from src.strategy_families.common import MODEL_COLUMNS,validate_features

ROOT = Path(__file__).resolve().parents[1]
FAMILIES = frozenset(('trend_following','volatility','market_regime','machine_learning','symbolic','hybrid'))


def load_search_config(path=ROOT/'config/strategy_search.yaml'):
    config = yaml.safe_load(Path(path).read_text(encoding='utf-8'))
    if not isinstance(config,dict) or not isinstance(config.get('search'),dict):
        raise ValueError('Invalid strategy-search configuration')
    search = config['search']
    families = config.get('families')
    if not isinstance(families,dict) or not families or any(f not in FAMILIES for f in families):
        raise ValueError('Unknown or missing strategy family')
    if search.get('use_development_only') is not True or search.get('locked_oos_access') is not False:
        raise ValueError('Strategy search must exclude locked OOS data')
    if not isinstance(search.get('symbols'),list) or search.get('initial_symbol') not in search['symbols']:
        raise ValueError('Initial symbol must be in symbols')
    for name in ('max_trials_per_family','max_runtime_minutes_per_family','walk_forward_folds'):
        if type(search.get(name)) is not int or search[name]<=0:
            raise ValueError('Search bounds must be positive integers')
    if type(search.get('seed')) is not int: raise ValueError('Integer seed required')
    for family in families.values():
        if not isinstance(family,dict) or type(family.get('enabled')) is not bool:
            raise ValueError('Family enabled must be an explicit boolean')
        if not isinstance(family.get('methods'),list) or not family['methods'] or any(not isinstance(m,str) or not m for m in family['methods']):
            raise ValueError('Family methods must be a nonempty list of names')
    framework=config.get('framework',{})
    if framework.get('maximum_complexity',0)<=0 or framework.get('minimum_train_sessions',0)<=0:
        raise ValueError('Bounded framework settings required')
    if any(config.get('output',{}).get(k) is not True for k in ('save_all_trials','save_failed_trials','freeze_best_candidate')):
        raise ValueError('Trial preservation and freezing must remain enabled')
    return config


VERSION='stockgpt-multifamily-v1'
PARAMETERS={
    'trend_following':['fast','slow','confirmation','adx_threshold'],
    'volatility':['window','atr_window','confirmation','band_width','expansion'],
    'market_regime':['states','iterations','drift','change_threshold','threshold'],
    'machine_learning':['trees','depth','min_leaf','selected_features','threshold'],
    'symbolic':['degree','terms','alpha','tree_depth','population','generations','gp_complexity_penalty','threshold'],
    'hybrid':['fast','slow','confirmation','states','threshold','window','atr_window','band_width','expansion','rsi_threshold'],
}
FLOAT_PARAMETERS={'drift','change_threshold','threshold','band_width','expansion','alpha','gp_complexity_penalty'}
TRIAL_COLUMNS=['family','trial','status','parameters','source_versions_id','development_trade_count','SUCCESS','PARTIAL','FAILURE','OPEN',
               'completed_success_rate','average_directional_return','maximum_drawdown','trading_costs',
               'mean_fold_net_return','stability_across_folds','complexity','eligible','score','fold_metrics','error','seed','elapsed_seconds']


def sha(path): return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def sample_parameters(trial,family,config):
    spaces=config['framework']['spaces']
    p={'method':trial.suggest_categorical('method',config['families'][family]['methods'])}
    for name in PARAMETERS[family]:
        low,high=spaces[name]
        p[name]=trial.suggest_float(name,low,high,log=name=='alpha') if name in FLOAT_PARAMETERS else trial.suggest_int(name,low,high)
    p['target_horizon']=trial.suggest_int('target_horizon',*config['framework']['target_horizon'])
    if 'fast' in p and p['fast']>=p['slow']: raise ValueError('Invalid MA order')
    return p


def walk_forward_folds(n,config):
    settings=config['framework']; count=config['search']['walk_forward_folds']
    first=settings['minimum_train_sessions']+settings['embargo_sessions']
    if n-first<count*2: raise ValueError('Insufficient development rows for chronological folds')
    boundaries=np.linspace(first,n,count+1,dtype=int)
    return [(slice(0,int(start-settings['embargo_sessions'])),slice(int(start),int(end))) for start,end in zip(boundaries[:-1],boundaries[1:])]


def model_targets(prices,horizon):
    # Called on training bars only during validation. Tail labels stay unknown.
    p=prices.close
    if prices.attrs['adjustment']['mode']=='raw_with_actions': p=p*prices.split_ratio.cumprod()
    return p.shift(-horizon)/p-1


def evaluate_candidate(family,parameters,bars,features,earnings,rules,config):
    validate_features(features)
    module=importlib.import_module('src.strategy_families.'+family)
    fold_metrics=[]; completed=[]; costs=0.; complexity=0; opened=0; fit_audits=[]
    for number,(training,validation) in enumerate(walk_forward_folds(len(bars),config)):
        train=features.iloc[training]; query=features.iloc[validation]
        history=features.iloc[:validation.start]
        targets=model_targets(bars.iloc[training],parameters['target_horizon'])
        kwargs={'training_features':train,'training_targets':targets,'history_features':history,'seed':config['search']['seed']+number}
        state=module.generate_signals(query,parameters,**kwargs)
        if not state.index.equals(query.index) or not state.isin(['BULLISH','BEARISH','NEUTRAL']).all(): raise ValueError('Invalid family signal output')
        prefix=module.generate_signals(query.iloc[:max(1,len(query)//2)],parameters,**kwargs)
        if not np.array_equal(state.iloc[:len(prefix)].to_numpy(),prefix.to_numpy()): raise ValueError('Family failed no-lookahead prefix check')
        fitted=state.attrs.get('fit_index',[])
        if any(date not in train.index for date in fitted): raise ValueError('Learned fit used nontraining rows')
        complexity=max(complexity,state.attrs.get('complexity',1))
        if complexity>config['framework']['maximum_complexity']: raise ValueError('Maximum complexity exceeded')
        signals=pd.DataFrame({'state':state,'signal_timestamp':query.signal_timestamp_utc},index=query.index)
        result=run_backtest(bars.iloc[validation],signals,earnings,rules)
        if result.metadata['provisional']: raise ValueError('Provisional backtest cannot qualify for discovery')
        ledger=result.trades
        closed=ledger[ledger.classification!='OPEN']
        completed.append(closed); opened+=int((ledger.classification=='OPEN').sum())
        if len(ledger):
            costs+=float((ledger.entry_fee+ledger.exit_fee+ledger.borrow_cost).sum())
            costs+=float((ledger.entry_qty*(ledger.entry_fill_price-ledger.entry_price).abs()).sum())
            costs+=float((ledger.final_shares*(ledger.exit_fill_price-ledger.exit_price).abs()).fillna(0).sum())
        fold_metrics.append({'fold':number,'training_start':str(train.index[0]),'training_end':str(train.index[-1]),
                             'validation_start':str(query.index[0]),'validation_end':str(query.index[-1]),**result.summary})
        fit_audits.append({'fold':number,'fit_rows':len(fitted),'fit_end':str(max(fitted)) if fitted else None})
    trades=pd.concat(completed,ignore_index=True)
    n=len(trades)
    counts={name:int((trades.classification==name).sum()) for name in ('SUCCESS','PARTIAL','FAILURE')}
    rate=counts['SUCCESS']/n if n else 0.
    directional=float(trades.directional_return.mean()) if n else 0.
    drawdown=max(abs(f['max_drawdown']) for f in fold_metrics)
    stability=float(np.std([f['net_portfolio_return'] for f in fold_metrics]))
    mean_net=float(np.mean([f['net_portfolio_return'] for f in fold_metrics]))
    selection=config['selection']; weights=config['framework']['weights']; minimum=selection['minimum_development_trades']
    eligible=n>=minimum
    score=weights['success_rate']*rate+weights['directional_return']*directional+weights['net_return']*mean_net
    if selection['penalize_drawdown']: score-=weights['drawdown']*drawdown
    if selection['penalize_instability']: score-=weights['instability']*stability
    if selection['prefer_simple_strategies']: score-=weights['complexity']*complexity
    score-=weights['insufficient_trades']*max(0,minimum-n)/minimum
    return {'development_trade_count':n,**counts,'OPEN':opened,'completed_success_rate':rate,
            'average_directional_return':directional if n else None,'maximum_drawdown':drawdown,'trading_costs':costs,
            'mean_fold_net_return':mean_net,'stability_across_folds':stability,'complexity':complexity,
            'eligible':eligible,'score':score,'fold_metrics':fold_metrics,'fit_audits':fit_audits}


def _evaluation_worker(output,*args):
    try:
        from threadpoolctl import threadpool_limits
        with threadpool_limits(limits=1): result=evaluate_candidate(*args)
        output.put(('ok',result))
    except Exception:
        output.put(('error',traceback.format_exc()))


def bounded_evaluation(seconds,*args):
    """Terminate an unfinished trial when the family's remaining wall-clock budget expires."""
    if seconds<=0: raise TimeoutError('Family runtime budget exhausted')
    context=multiprocessing.get_context('spawn'); output=context.Queue()
    worker=context.Process(target=_evaluation_worker,args=(output,*args))
    worker.start()
    try:
        try: status,payload=output.get(timeout=seconds)
        except queue.Empty: raise TimeoutError('Family runtime budget exhausted; worker terminated')
        if status!='ok': raise RuntimeError(payload)
        return payload
    finally:
        worker.join(timeout=.1)
        if worker.is_alive(): worker.terminate(); worker.join()
        output.close()


def load_approved_development(manifest_path,symbol):
    manifest=json.loads(Path(manifest_path).read_text())
    if manifest.get('status')!='PASS' or manifest.get('scope')!='development_only' or manifest.get('symbol')!=symbol:
        raise PermissionError('Approved development-only manifest required')
    if not manifest.get('clean_split_approved') or not manifest.get('earnings_point_in_time_verified'):
        raise PermissionError('Clean split and point-in-time earnings approval required')
    approval=manifest.get('backtest_engine_approval',{})
    expected={str(p.relative_to(ROOT)).replace('\\','/'):sha(p) for p in [ROOT/'src/backtest.py',ROOT/'src/earnings_filter.py',ROOT/'src/performance.py']}
    if approval.get('approved') is not True or approval.get('source_sha256')!=expected:
        raise PermissionError('Exact current backtest engine approval required')
    frames={}
    for name in ('bars','features','earnings'):
        item=manifest['artifacts'][name]; path=(ROOT/item['path']).resolve()
        if not path.is_relative_to(ROOT/'data/development'/symbol): raise PermissionError('Only isolated development artifact paths are allowed')
        if sha(path)!=item['sha256']: raise ValueError('Approved development artifact hash mismatch')
        frames[name]=pd.read_parquet(path)
    bars,features,earnings=(frames[k] for k in ('bars','features','earnings'))
    if not bars.index.equals(features.index): raise ValueError('Bar/feature session mismatch')
    if bars.index.max()>pd.Timestamp(manifest['development_end']) or bars.index.max()>=pd.Timestamp(manifest['locked_oos_start']): raise PermissionError('Development boundary violated')
    if earnings.attrs.get('coverage_verified') is not True: raise PermissionError('Verified historical earnings coverage required')
    return bars,features,earnings,manifest


def write_outputs(folder,symbol,rows,status,best=None,reason=None):
    frame=pd.DataFrame(rows).reindex(columns=TRIAL_COLUMNS)
    for name in ('parameters','fold_metrics'):
        if name in frame: frame[name]=frame[name].map(lambda value:json.dumps(value,sort_keys=True) if isinstance(value,(dict,list)) else value)
    frame.to_csv(folder/(symbol+'_all_trials.csv'),index=False)
    comparison=[]
    for family in sorted(FAMILIES):
        trials=[r for r in rows if r['family']==family]
        valid=[r for r in trials if r.get('eligible') and r['status']=='COMPLETE']
        comparison.append({'family':family,'attempted':len(trials),'complete':sum(r['status']=='COMPLETE' for r in trials),
                           'errors':sum(r['status']=='ERROR' for r in trials),'eligible':len(valid),
                           'best_score':max(r['score'] for r in valid) if valid else None,
                           'status':'NOT_RUN' if not trials else 'EVALUATED'})
    pd.DataFrame(comparison).to_csv(folder/(symbol+'_family_comparison.csv'),index=False)
    (folder/(symbol+'_best_candidate.json')).write_text(json.dumps({'status':status,'candidate':best,'reason':reason},indent=2,default=str,allow_nan=False))
    (folder/(symbol+'_search_summary.md')).write_text(f'# {symbol} strategy search\n\nStatus: **{status}**\n\nAttempted candidates: {len(rows)}.\n\n{reason or "Development-only walk-forward evaluation completed."}\n\nNo locked OOS prices, labels, trades or performance were loaded or evaluated. No monitoring approval is implied.\n',encoding='utf-8')
    if status!='RUNNING' and folder.parent==ROOT/'reports/strategy_search':
        for name in (symbol+'_all_trials.csv',symbol+'_family_comparison.csv',symbol+'_best_candidate.json',symbol+'_search_summary.md'):
            target=folder.parent/name
            if target.exists():
                history=folder.parent/'history'; history.mkdir(exist_ok=True)
                (history/(uuid.uuid4().hex+'-'+name)).write_bytes(target.read_bytes())
            temp=folder.parent/(uuid.uuid4().hex+'-'+name)
            temp.write_bytes((folder/name).read_bytes()); temp.replace(target)


def run_search(config_path=ROOT/'config/strategy_search.yaml',*,symbol=None,manifest_path=None,output_dir=None):
    config=load_search_config(config_path)
    if not any(f['enabled'] for f in config['families'].values()): raise PermissionError('Strategy search is disabled')
    symbol=symbol or config['search']['initial_symbol']
    if symbol!='AA': raise PermissionError('AA must pass the complete pipeline before symbol expansion')
    folder=Path(output_dir) if output_dir is not None else ROOT/'reports/strategy_search'/datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
    folder.mkdir(parents=True,exist_ok=False)
    rows=[]
    (folder/'search_configuration.json').write_text(json.dumps(config,indent=2))
    try:
        data_report=ROOT/'reports/AA_data_quality.json'
        if data_report.exists():
            quality=json.loads(data_report.read_text())
            if quality.get('dataset_approved') is not True: raise PermissionError('Data Agent dataset is not approved; no development prices or OOS data were loaded')
        require_execution('strategy')
        rules=load_rules()
        if config['selection']['target_success_threshold']!=rules['classification']['success_min_directional_move']: raise ValueError('Search and backtest success thresholds disagree')
        bars,features,earnings,manifest=load_approved_development(manifest_path or ROOT/config['framework']['input_manifest'],symbol)
        validate_data(bars,rules); validate_features(features)
        if tuple(config['framework']['model_columns'])!=MODEL_COLUMNS: raise ValueError('Unsupported model-column specification')
        walk_forward_folds(len(bars),config)
    except Exception as exc:
        write_outputs(folder,symbol,rows,'BLOCKED',reason=str(exc))
        (folder/'execution.log').write_text(traceback.format_exc())
        print(json.dumps({'status':'BLOCKED','attempted':0,'reason':str(exc),'reports':str(folder)}))
        raise
    source_paths=list((ROOT/'src/strategy_families').glob('*.py'))+[ROOT/'src/strategy_search.py',ROOT/'src/backtest.py',ROOT/'src/earnings_filter.py',ROOT/'src/performance.py',ROOT/'config/feature_definitions.json']
    versions={str(p.relative_to(ROOT)):sha(p) for p in source_paths}
    versions_id=hashlib.sha256(json.dumps(versions,sort_keys=True).encode()).hexdigest()
    (folder/'source_versions.json').write_text(json.dumps({'source_sha256':versions,'config_sha256':sha(config_path),'framework':VERSION},indent=2))
    with (folder/'execution.log').open('w') as log:
        log.write('Approved development-only inputs loaded; no OOS access.\n')
        for family_number,(family,settings) in enumerate(config['families'].items()):
            if not settings['enabled']: continue
            sampler=optuna.samplers.TPESampler(seed=config['search']['seed']+family_number)
            study=optuna.create_study(direction='maximize',sampler=sampler,storage='sqlite:///'+str((folder/(family+'.sqlite3')).resolve()),study_name=family)
            deadline=time.monotonic()+config['search']['max_runtime_minutes_per_family']*60
            def objective(trial):
                begin=time.monotonic(); params={}; record={'family':family,'trial':trial.number,'seed':config['search']['seed'],'source_versions_id':versions_id}
                try:
                    params=sample_parameters(trial,family,config)
                    metrics=bounded_evaluation(deadline-time.monotonic(),family,params,bars,features,earnings,rules,config)
                    record.update(metrics); record['status']='COMPLETE'
                    return metrics['score']
                except Exception as exc:
                    if isinstance(exc,TimeoutError): study.stop()
                    record.update(status='ERROR',eligible=False,error=str(exc)); raise
                finally:
                    record.update(parameters=params or dict(trial.params),elapsed_seconds=time.monotonic()-begin)
                    rows.append(record)
                    with (folder/'trial_journal.jsonl').open('a') as journal: journal.write(json.dumps(record,default=str,allow_nan=False)+'\n')
                    log.write(f'{family} trial {trial.number}: {record["status"]}\n'); log.flush()
            study.optimize(objective,n_trials=config['search']['max_trials_per_family'],timeout=config['search']['max_runtime_minutes_per_family']*60,n_jobs=1,catch=(Exception,))
            write_outputs(folder,symbol,rows,'RUNNING')
    qualified=[r for r in rows if r.get('eligible') and r['status']=='COMPLETE']
    winner=max(qualified,key=lambda r:r['score']) if qualified else None
    status='NO_QUALIFYING_CANDIDATE' if winner is None else 'SELECTED_NOT_FROZEN'
    if winner is not None and config['output']['freeze_best_candidate']:
        # A final refit is still development-only. Labels use only observed development closes.
        horizon=winner['parameters']['target_horizon']; module=importlib.import_module('src.strategy_families.'+winner['family'])
        final=module.generate_signals(features.iloc[[-1]],winner['parameters'],training_features=features.iloc[:-horizon],
            training_targets=model_targets(bars,horizon),history_features=features.iloc[:-1],seed=config['search']['seed'])
        frozen_dir=ROOT/'strategies/frozen'; frozen_dir.mkdir(parents=True,exist_ok=True)
        target=frozen_dir/(symbol+'_strategy.json')
        if target.exists(): raise FileExistsError('Existing frozen candidate cannot be overwritten')
        model=folder/(symbol+'_final_model.joblib'); joblib.dump(final.attrs.get('model'),model)
        for path in source_paths:
            target_source=folder/'frozen_sources'/path.relative_to(ROOT)
            target_source.parent.mkdir(parents=True,exist_ok=True)
            with target_source.open('xb') as handle: handle.write(path.read_bytes())
        freeze={'status':'FROZEN_PENDING_INDEPENDENT_VALIDATION','symbol':symbol,'family':winner['family'],'parameters':winner['parameters'],
                'seed':config['search']['seed'],'source_sha256':versions,'development_manifest':manifest,
                'search_configuration':config,'research_rules':rules,'source_version':VERSION,
                'model_artifact':str(model),'model_sha256':sha(model),'feature_definitions':json.loads((ROOT/'config/feature_definitions.json').read_text()),
                'total_attempted':len(rows),'oos_evaluated':False,'development_metrics':winner}
        with target.open('x') as handle: json.dump(freeze,handle,indent=2,default=str,allow_nan=False)
        winner=freeze; status='FROZEN_PENDING_INDEPENDENT_VALIDATION'
    write_outputs(folder,symbol,rows,status,winner)
    (folder/'source_versions.json').write_text(json.dumps({'source_sha256':versions,'config_sha256':sha(config_path),'framework':VERSION},indent=2))
    print(json.dumps({'status':status,'attempted':len(rows),'reports':str(folder)}))
    return folder

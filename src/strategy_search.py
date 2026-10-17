"""Persistent serial Optuna research using approved, isolated DEVELOPMENT inputs."""
from contextlib import contextmanager
from copy import deepcopy
from datetime import datetime, timezone
import hashlib
import importlib
from importlib.metadata import version as package_version
import json
import math
import multiprocessing
from pathlib import Path
import queue
import time
import traceback
import numpy as np
import optuna
import pandas as pd
import yaml
from optuna.trial import TrialState
from research.governance import require_execution
from src.backtest import load_rules, validate_data
from src.strategies.common import fingerprint, validate_frame
from src.walk_forward import fold_slices, fold_assignment, initial_report, verify_development_boundary

ROOT = Path(__file__).resolve().parents[1]
FAMILIES = ('trend_following', 'volatility', 'market_regime', 'machine_learning', 'rule_discovery', 'hybrid')
VERSION = 'stockgpt-search-v4-audited-walk-forward'
LABEL_HORIZON = 5  # Fixed training-only target, never optimized.
WEIGHTS = dict(net=1., success=.25, directional=.25, drawdown=1., instability=1., trades=.1, complexity=.01, regime_coverage=.1)


def load_approved_development(manifest_path, symbol):
    manifest = json.loads(Path(manifest_path).read_text())
    if manifest.get('status')!='PASS' or manifest.get('scope')!='development_only' or manifest.get('symbol')!=symbol:
        raise PermissionError('Approved development-only manifest required')
    if manifest.get('clean_split_approved') is not True or manifest.get('earnings_point_in_time_verified') is not True:
        raise PermissionError('Clean split and point-in-time earnings approval required')
    engine = [ROOT/'src/backtest.py',ROOT/'src/earnings_filter.py',ROOT/'src/performance.py']
    expected = {p.relative_to(ROOT).as_posix():hashlib.sha256(p.read_bytes()).hexdigest() for p in engine}
    approval = manifest.get('backtest_engine_approval',{})
    if approval.get('approved') is not True or approval.get('source_sha256')!=expected:
        raise PermissionError('Exact current backtest engine approval required')
    if type(manifest.get('total_session_count')) is not int:
        raise PermissionError('Approved total_session_count split provenance required before data reads')
    frames = {}
    for name in ('bars','features','earnings'):
        item = manifest['artifacts'][name]
        path = (ROOT/item['path']).resolve()
        if not path.is_relative_to((ROOT/'data/development'/symbol).resolve()):
            raise PermissionError('Only isolated development artifact paths allowed')
        if hashlib.sha256(path.read_bytes()).hexdigest()!=item['sha256']:
            raise ValueError('Approved data artifact hash mismatch')
        frames[name] = pd.read_parquet(path)
    bars,features,earnings = (frames[k] for k in ('bars','features','earnings'))
    if not bars.index.equals(features.index) or bars.empty:
        raise ValueError('Bar/feature session mismatch or empty input')
    if bars.index.max()>pd.Timestamp(manifest['development_end']) or bars.index.max()>=pd.Timestamp(manifest['locked_oos_start']):
        raise PermissionError('Development boundary violated')
    if earnings.attrs.get('coverage_verified') is not True:
        raise PermissionError('Verified historical earnings coverage required')
    verify_development_boundary(bars.index,load_rules(),total_session_count=manifest['total_session_count'],
                                development_end=manifest['development_end'],locked_oos_start=manifest['locked_oos_start'])
    return bars,features,earnings,manifest


def load_search_config(path=ROOT/'config/strategy_search.yaml'):
    c = yaml.safe_load(Path(path).read_text(encoding='utf-8'))
    s, d, selection, output = (c[k] for k in ('search', 'development', 'selection', 'output'))
    if s['optimizer'] != 'optuna_tpe' or s['first_symbol'] not in s['symbols']:
        raise ValueError('Unsupported optimizer or initial symbol')
    for v in (s['trials_per_family'], s['max_runtime_minutes_per_family'], d['walk_forward_splits'], d['minimum_completed_validation_trades']):
        if type(v) is not int or v <= 0: raise ValueError('Positive integer budgets/folds required')
    if type(s['random_seed']) is not int: raise ValueError('Integer seed required')
    if output['expose_locked_oos'] is not False: raise PermissionError('Locked OOS access forbidden')
    if any(d[k] is not True for k in ('fraction_from_research_rules', 'exclude_open_from_completed_accuracy', 'purge_overlapping_label_periods')):
        raise ValueError('Development isolation/purging required')
    if any(v is not True for v in (selection['preserve_all_trials'], selection['freeze_before_oos'], output['save_all_trials'])):
        raise ValueError('Preserve all trials and freeze-before-OOS required')
    if selection['objective'] != 'robust_risk_adjusted_return': raise ValueError('Unsupported objective')
    for key in ('minimum_positive_validation_folds','minimum_market_regimes','minimum_completed_trades_per_regime','maximum_strategy_complexity'):
        if type(selection[key]) is not int or selection[key]<=0: raise ValueError('Positive selection bound required: '+key)
    for key in ('maximum_validation_drawdown','minimum_market_regime_coverage'):
        if not 0<=selection[key]<=1: raise ValueError('Selection fraction outside [0,1]: '+key)
    if set(selection['score_weights'])!=set(WEIGHTS) or any(type(v) not in (int,float) or not math.isfinite(v) or v<0 for v in selection['score_weights'].values()):
        raise ValueError('Finite nonnegative weights for every reported component required')
    if set(c['families']) != set(FAMILIES): raise ValueError('Six supported families required')
    for family, settings in c['families'].items():
        if type(settings['enabled']) is not bool: raise ValueError('Explicit enabled flags required')
        for key, bounds in settings.items():
            if isinstance(bounds, list) and len(bounds)==2 and all(type(v) in (int, float) for v in bounds):
                if not all(math.isfinite(v) for v in bounds) or bounds[0]>bounds[1]: raise ValueError('Invalid bounds: '+key)
        importlib.import_module('src.strategies.'+family).Strategy(config=c)
    return c


def sample_parameters(trial, family, config, prefix=''):
    if family=='hybrid':
        return {key: sample_parameters(trial, component, config, key+'.') for key,component in
                [('trend','trend_following'), ('volatility','volatility'), ('regime','market_regime')]}
    strategy = importlib.import_module('src.strategies.'+family).Strategy(config=config)
    p = {}
    for name,(low,high) in strategy.ranges.items():
        suggest = trial.suggest_int if type(low) is int and type(high) is int else trial.suggest_float
        p[name] = suggest(prefix+name, low, high)
    methods = config['families'][family]['models'] if family=='machine_learning' else list(strategy.methods)
    if methods: p['method'] = trial.suggest_categorical(prefix+'method', methods)
    return p


def walk_forward_folds(n, config, rules):
    return fold_slices(n,config,rules)


def training_labels(features):
    move = features.price_close.shift(-LABEL_HORIZON)/features.price_close-1
    return np.sign(move), pd.Series(features.index,index=features.index).shift(-LABEL_HORIZON)


def selection_gate(m, config):
    """Hard requirements precede ranking, regardless of caller-provided eligibility."""
    numeric = ('completed_trades','success_rate','average_directional_return','mean_net_return','max_drawdown',
               'fold_instability','complexity','folds_with_completed_trades','positive_validation_folds',
               'market_regimes_covered','market_regime_coverage','unknown_regime_completed_trades')
    if any(k not in m or type(m[k]) not in (int,float) or not math.isfinite(m[k]) for k in numeric):
        raise ValueError('Missing/nonfinite development metric')
    for k in ('success_rate','market_regime_coverage','max_drawdown'):
        if not 0<=m[k]<=1: raise ValueError('Invalid bounded metric: '+k)
    for k in ('completed_trades','complexity','folds_with_completed_trades','positive_validation_folds','market_regimes_covered','unknown_regime_completed_trades'):
        if m[k]<0 or int(m[k])!=m[k]: raise ValueError('Invalid count: '+k)
    if m['fold_instability']<0: raise ValueError('Negative fold instability')
    s = config['selection']
    reasons = []
    if not m['completed_trades']: reasons.append('zero_completed_trades')
    if m['completed_trades']<config['development']['minimum_completed_validation_trades']: reasons.append('insufficient_completed_trades')
    if s['require_positive_net_return'] and m['mean_net_return']<=0: reasons.append('nonpositive_net_return')
    if s['require_multiple_validation_folds'] and m['folds_with_completed_trades']<2: reasons.append('insufficient_active_folds')
    if m['positive_validation_folds']<s['minimum_positive_validation_folds']: reasons.append('insufficient_positive_folds')
    if m['max_drawdown']>s['maximum_validation_drawdown']: reasons.append('excessive_drawdown')
    if m['complexity']>s['maximum_strategy_complexity']: reasons.append('excessive_complexity')
    if m['market_regimes_covered']<s['minimum_market_regimes']: reasons.append('insufficient_market_regimes')
    if m['market_regime_coverage']<s['minimum_market_regime_coverage']: reasons.append('insufficient_market_regime_coverage')
    if m['unknown_regime_completed_trades']: reasons.append('unknown_entry_regime')
    return reasons


def score_components(m, config):
    reasons = selection_gate(m,config)
    if reasons: raise ValueError('Candidate rejected before ranking: '+', '.join(reasons))
    w = config['selection']['score_weights']
    return dict(net=w['net']*m['mean_net_return'],success=w['success']*m['success_rate'],
                directional=w['directional']*m['average_directional_return'],drawdown=-w['drawdown']*m['max_drawdown'],
                instability=-w['instability']*m['fold_instability'],
                trades=w['trades']*min(1.,m['completed_trades']/(2*config['development']['minimum_completed_validation_trades'])),
                complexity=-w['complexity']*math.log1p(m['complexity']) if config['selection']['complexity_penalty'] else 0.,
                regime_coverage=w['regime_coverage']*m['market_regime_coverage'])


def robustness_score(m, config):
    score = float(sum(score_components(m,config).values()))
    if not math.isfinite(score): raise ValueError('Nonfinite score')
    return score


def market_regimes(features):
    """Fixed causal market context: sign of existing SPY 20-session momentum."""
    momentum = features['spy_momentum_20']
    result = pd.Series('UNKNOWN',index=features.index)
    result.loc[momentum>0] = 'MARKET_UP'
    result.loc[momentum<0] = 'MARKET_DOWN'
    result.loc[momentum==0] = 'MARKET_FLAT'
    return result


def regime_metrics(regimes, trades, signals, config):
    by_timestamp = pd.Series(regimes.to_numpy(),index=pd.DatetimeIndex(signals.signal_timestamp))
    entries = pd.to_datetime(trades.entry_signal_timestamp,utc=True)
    assigned = by_timestamp.reindex(entries).fillna('UNKNOWN').to_numpy()
    ledger = trades.copy()
    ledger['entry_market_regime'] = assigned
    detail = {}
    available = sorted(set(regimes)-{'UNKNOWN'})
    minimum = config['selection']['minimum_completed_trades_per_regime']
    for name in sorted(set(available)|set(assigned)):
        group = ledger[ledger.entry_market_regime==name]
        detail[name] = dict(completed_trades=len(group),SUCCESS=int((group.classification=='SUCCESS').sum()),
                            success_rate=float((group.classification=='SUCCESS').mean()) if len(group) else None,
                            average_directional_return=float(group.directional_return.mean()) if len(group) else None,
                            net_pnl=float(group.net_pnl.sum()) if len(group) else 0.,
                            available_sessions=int((regimes==name).sum()))
    covered = sum(detail[name]['completed_trades']>=minimum for name in available)
    return dict(market_regimes_covered=covered,market_regimes_available=len(available),
                market_regime_coverage=covered/len(available) if available else 0.,
                unknown_regime_completed_trades=int((ledger.entry_market_regime=='UNKNOWN').sum()),
                regime_metrics=detail),ledger


def write_json(path, value):
    path = Path(path)
    temp = path.with_suffix(path.suffix+'.tmp')
    temp.write_text(json.dumps(value,indent=2,sort_keys=True,default=str,allow_nan=False),encoding='utf-8')
    temp.replace(path)


def evaluate_candidate(family, parameters, bars, features, earnings, rules, config, *, development_end, artifact_dir, total_session_count=None):
    folder = Path(artifact_dir)
    folder.mkdir(parents=True,exist_ok=True)
    report = initial_report(family,parameters,rules,config)
    write_json(folder/'walk_forward_report.json',report)
    try:
        report['boundary_verification'] = verify_development_boundary(features.index,rules,
            total_session_count=total_session_count,development_end=development_end)
        result = _evaluate_candidate(family,parameters,bars,features,earnings,rules,config,
                                     development_end=development_end,artifact_dir=folder,report=report)
        report.update(metrics=result,status='REJECTED' if not result['eligible'] else 'ELIGIBLE',
                      initial_search_evidence='INSUFFICIENT_EVIDENCE' if result['completed_trades']<config['development']['minimum_completed_validation_trades'] else 'MINIMUM_MET',
                      selection_reasons=result['rejection_reasons'])
        return result
    except BaseException as exc:
        report.update(status='FAIL',error=f'{type(exc).__name__}: {exc}')
        for fold in report['folds']:
            if fold['status']=='RUNNING': fold.update(status='FAIL',error=str(exc))
        raise
    finally:
        write_json(folder/'walk_forward_report.json',report)


def _evaluate_candidate(family, parameters, bars, features, earnings, rules, config, *, development_end, artifact_dir, report):
    if not bars.index.equals(features.index) or features.index[-1]>pd.Timestamp(development_end):
        raise PermissionError('Development boundary/session mismatch')
    validate_data(bars,rules)
    validate_frame(features,rules)
    cls = importlib.import_module('src.strategies.'+family).Strategy
    folder = Path(artifact_dir)
    folder.mkdir(parents=True,exist_ok=True)
    folds, completed, costs, complexity = [], [], 0., 0
    validation_regimes, validation_signals = [], []
    for i,(train,query) in enumerate(walk_forward_folds(len(features),config,rules)):
        audit = fold_assignment(bars,features,train,query,i,LABEL_HORIZON if family in ('machine_learning','rule_discovery') else 0)
        audit.update(status='RUNNING',execution_rules_sha256=report['execution_rules_sha256'],earnings_rules_sha256=report['earnings_rules_sha256'])
        report['folds'].append(audit)
        write_json(folder/'walk_forward_report.json',report)
        training, validation, context = features.iloc[train],features.iloc[query],features.iloc[:query.start]
        decision_time = pd.Timestamp(validation.signal_timestamp_utc.iloc[0])
        if pd.to_datetime(context.signal_timestamp_utc,utc=True).max()>decision_time:
            raise PermissionError('Training/context information unavailable at first validation decision timestamp')
        audit['model_fit_information_cutoff'] = str(decision_time)
        local = deepcopy(config)
        local['search']['random_seed'] += i
        strategy = cls(parameters,config=local,rules=rules)
        labels, ends = training_labels(training) if family in ('machine_learning','rule_discovery') else (None,None)
        strategy.fit(training,labels,label_end=ends,development_end=development_end)
        audit.update(model_seed=strategy.seed,fit_sessions=[str(d) for d in strategy.fit_index],
                     preprocessing_fit_end=str(strategy.fit_index.max()) if len(strategy.fit_index) else None,
                     training_label_end_max=str(ends[labels.notna()].max()) if ends is not None else None)
        signals = strategy.generate_signals(validation,history=context)
        prefix = strategy.generate_signals(validation.iloc[:max(1,len(validation)//2)],history=context)
        pd.testing.assert_frame_equal(signals.iloc[:len(prefix)],prefix)
        if not signals.state.isin(['BULLISH','BEARISH','NEUTRAL']).all(): raise ValueError('Invalid signals')
        if len(strategy.fit_index) and strategy.fit_index.max()>training.index[-1]: raise PermissionError('Fit leakage')
        from src.backtest import run_backtest
        result = run_backtest(bars.iloc[query],signals,earnings,rules)
        if result.metadata['provisional']: raise ValueError('Provisional backtest rejected')
        fold_dir = folder/f'fold_{i}'
        strategy.save(fold_dir/'model')
        signals.to_csv(fold_dir/'signals.csv')
        result.trades.to_csv(fold_dir/'trades.csv',index=False)
        result.equity.to_csv(fold_dir/'equity.csv')
        ledger = result.trades
        completed.append(ledger[ledger.classification!='OPEN'])
        validation_regimes.append(market_regimes(validation))
        validation_signals.append(signals)
        if len(ledger):
            costs += float((ledger.entry_fee+ledger.exit_fee+ledger.borrow_cost).sum())
            costs += float((ledger.entry_qty*(ledger.entry_fill_price-ledger.entry_price).abs()).sum())
            costs += float((ledger.final_shares*(ledger.exit_fill_price-ledger.exit_price).abs()).fillna(0).sum())
        if strategy.model is not None and hasattr(strategy.model,'estimators_'):
            nodes = sum(t.tree_.node_count for t in np.asarray(strategy.model.estimators_,dtype=object).ravel())
        else: nodes = len(json.dumps(parameters)) + (len(strategy.selected_columns) if hasattr(strategy,'selected_columns') else 0)
        complexity = max(complexity,nodes)
        metric = dict(fold=i,training_end=str(training.index[-1]),validation_start=str(validation.index[0]),
                      validation_end=str(validation.index[-1]),**result.summary)
        write_json(fold_dir/'metrics.json',metric)
        audit.update(status='COMPLETE',performance=metric,engine_metadata=result.metadata,
                     completed_trades=ledger[ledger.classification!='OPEN'].astype(object).where(pd.notna(ledger),None).to_dict(orient='records'),
                     open_positions=ledger[ledger.classification=='OPEN'].astype(object).where(pd.notna(ledger),None).to_dict(orient='records'),
                     artifacts=dict(ledger=str(fold_dir/'trades.csv'),signals=str(fold_dir/'signals.csv'),
                                    equity=str(fold_dir/'equity.csv'),model=str(fold_dir/'model')))
        write_json(folder/'walk_forward_report.json',report)
        folds.append(metric)
    trades = pd.concat(completed,ignore_index=True)
    n = len(trades)
    returns = [f['net_portfolio_return'] for f in folds]
    m = dict(completed_trades=n,**{k:int((trades.classification==k).sum()) for k in ('SUCCESS','PARTIAL','FAILURE')},
             OPEN=sum(f['OPEN'] for f in folds),success_rate=float((trades.classification=='SUCCESS').mean()) if n else 0.,
             average_directional_return=float(trades.directional_return.mean()) if n else 0.,mean_net_return=float(np.mean(returns)),
             max_drawdown=max(abs(f['max_drawdown']) for f in folds),fold_instability=float(np.std(returns)),
             folds_with_completed_trades=sum(f['completed_trades']>0 for f in folds),complexity=int(complexity),trading_costs=costs,fold_metrics=folds)
    coverage, annotated = regime_metrics(pd.concat(validation_regimes),trades,pd.concat(validation_signals),config)
    annotated.to_csv(folder/'completed_trades_by_regime.csv',index=False)
    m.update(coverage,positive_validation_folds=sum(r>0 for r in returns))
    m['development_evidence'] = ('LOW_EVIDENCE' if n<rules['validation']['low_evidence_below_completed_trades'] else 'SAMPLE_THRESHOLD_MET')
    reasons = selection_gate(m,config)
    m.update(eligible=not reasons,rejection_reasons=reasons,score=None,score_components=None)
    if not reasons:
        m.update(score=robustness_score(m,config),score_components=score_components(m,config))
    write_json(folder/'evaluation.json',m)
    return m


@contextmanager
def exclusive_run(folder):
    """OS lock is released on process death, permitting safe stale-trial recovery."""
    lock = (Path(folder)/'runner.lock').open('a+b')
    try:
        lock.seek(0)
        if lock.read(1)==b'': lock.write(b'0'); lock.flush()
        lock.seek(0)
        if __import__('os').name=='nt':
            import msvcrt
            msvcrt.locking(lock.fileno(),msvcrt.LK_NBLCK,1)
        else:
            import fcntl
            fcntl.flock(lock.fileno(),fcntl.LOCK_EX|fcntl.LOCK_NB)
        yield
    finally: lock.close()


def _evaluation_worker(output, args, kwargs):
    try:
        from threadpoolctl import threadpool_limits
        with threadpool_limits(limits=1): result = evaluate_candidate(*args,**kwargs)
        output.put(('ok',result))
    except Exception:
        output.put(('error',traceback.format_exc()))


def bounded_evaluation(seconds, *args, **kwargs):
    if seconds<=0: raise TimeoutError('Family runtime budget exhausted')
    report_path = Path(kwargs['artifact_dir'])/'walk_forward_report.json' if 'artifact_dir' in kwargs else None
    if report_path is not None and len(args)>=7:
        report_path.parent.mkdir(parents=True,exist_ok=True)
        write_json(report_path,initial_report(args[0],args[1],args[5],args[6]))
    context = multiprocessing.get_context('spawn')
    output = context.Queue()
    worker = context.Process(target=_evaluation_worker,args=(output,args,kwargs))
    worker.start()
    failure = None
    try:
        try: status,result = output.get(timeout=seconds)
        except queue.Empty: raise TimeoutError('Family runtime budget exhausted; worker terminated')
        if status!='ok': raise ValueError(result)
        return result
    except BaseException as exc:
        failure = f'{type(exc).__name__}: {exc}'
        raise
    finally:
        worker.join(timeout=.1)
        if worker.is_alive(): worker.terminate(); worker.join()
        output.close()
        if report_path is not None and report_path.exists():
            report = json.loads(report_path.read_text())
            if failure is not None or report['status']=='RUNNING':
                report.update(status='FAIL',error=failure or 'Worker interrupted or runtime budget exhausted')
                for fold in report['folds']:
                    if fold['status']=='RUNNING': fold.update(status='FAIL',error=report['error'])
                write_json(report_path,report)


def export_trials(study, folder, family):
    records = []
    for t in study.get_trials(deepcopy=False):
        row = dict(family=family,trial=t.number,status=t.state.name,value=t.value,parameters=t.params,**t.user_attrs)
        row['elapsed_seconds'] = t.duration.total_seconds() if t.duration else None
        records.append(row)
        dest = folder/f'trial_{t.number:05d}'
        dest.mkdir(parents=True,exist_ok=True)
        write_json(dest/'experiment.json',row)
    frame = pd.DataFrame(records)
    for name in frame:
        frame[name] = frame[name].map(lambda v:json.dumps(v,sort_keys=True) if isinstance(v,(dict,list)) else v)
    frame.to_csv(folder/'all_trials.csv',index=False)
    return records


def execute_studies(config, rules, folder, identity, evaluator, *, timed_evaluator=False):
    """Internal coordinator. Injectable evaluator permits isolated engineering tests."""
    folder = Path(folder)
    folder.mkdir(parents=True,exist_ok=True)
    with exclusive_run(folder):
        contract = dict(version=VERSION,config=config,rules=rules,identity=identity,score_weights=WEIGHTS,label_horizon=LABEL_HORIZON)
        path = folder/'contract.json'
        if path.exists() and fingerprint(json.loads(path.read_text()))!=fingerprint(contract):
            raise ValueError('Resume contract changed: config/data/rules/source differ')
        write_json(path,contract)
        studies = {}
        storage = 'sqlite:///'+(folder/'studies.sqlite3').resolve().as_posix()
        for family, settings in config['families'].items():
            if not settings['enabled']: continue
            study = optuna.create_study(storage=storage,study_name=f'{identity["symbol"]}:{family}',direction='maximize',load_if_exists=True)
            studies[family] = study
            for t in study.get_trials(deepcopy=False):
                if t.state==TrialState.RUNNING:
                    study._storage.set_trial_user_attr(t._trial_id,'error','Interrupted prior process; retained as FAIL, never duplicated')
                    study.tell(t.number,state=TrialState.FAIL)
        limit = min(rules['development']['maximum_trials'],config['search']['trials_per_family']*len(studies))
        while sum(len(s.trials) for s in studies.values())<limit:
            progressed = False
            for family, study in studies.items():
                if sum(len(s.trials) for s in studies.values())>=limit: break
                if len(study.trials)>=config['search']['trials_per_family']: continue
                spent = sum(t.duration.total_seconds() if t.duration else 0. for t in study.trials)
                budget = config['search']['max_runtime_minutes_per_family']*60
                if spent>=budget: continue
                seed = config['search']['random_seed']+FAMILIES.index(family)*100000+len(study.trials)
                study.sampler = optuna.samplers.TPESampler(seed=seed)
                trial = study.ask()
                destination = folder/family/f'trial_{trial.number:05d}'
                destination.mkdir(parents=True,exist_ok=False)
                trial.set_user_attr('sampler_seed',seed)
                trial.set_user_attr('model_seed',config['search']['random_seed'])
                trial.set_user_attr('scope','development_only')
                begin = time.monotonic()
                try:
                    params = sample_parameters(trial,family,config)
                    trial.set_user_attr('strategy_parameters',params)
                    metrics = (evaluator(family,params,destination,budget-spent) if timed_evaluator
                               else evaluator(family,params,destination))
                    reasons = selection_gate(metrics,config)
                    metrics.update(eligible=not reasons,rejection_reasons=reasons,score=None,score_components=None)
                    score = None
                    if not reasons:
                        score = robustness_score(metrics,config)
                        metrics.update(score=score,score_components=score_components(metrics,config))
                    trial.set_user_attr('metrics',metrics)
                    trial.set_user_attr('robustness_score',score)
                    trial.set_user_attr('eligible',metrics['eligible'])
                    if not metrics['completed_trades']: raise ValueError('Zero completed trades')
                    if time.monotonic()-begin>budget-spent: raise TimeoutError('Runtime budget exceeded; result rejected')
                    trial.set_user_attr('elapsed_seconds',time.monotonic()-begin)
                    study.tell(trial,score if metrics['eligible'] else None,state=TrialState.COMPLETE if metrics['eligible'] else TrialState.PRUNED)
                except Exception as exc:
                    trial.set_user_attr('error',f'{type(exc).__name__}: {exc}')
                    (destination/'error.log').write_text(traceback.format_exc(),encoding='utf-8')
                    study.tell(trial,state=TrialState.FAIL)
                finally:
                    export_trials(study,folder/family,family)
                    with (folder/'execution.log').open('a',encoding='utf-8') as log:
                        log.write(f'{datetime.now(timezone.utc).isoformat()} {family} trial={trial.number} state={study.trials[trial.number].state.name}\n')
                progressed = True
            if not progressed: break
        rows = [r for f,s in studies.items() for r in export_trials(s,folder/f,f)]
        write_json(folder/'all_trials.json',rows)
        flat = pd.DataFrame(rows)
        for column in flat:
            flat[column] = flat[column].map(lambda v:json.dumps(v,sort_keys=True) if isinstance(v,(dict,list)) else v)
        flat.to_csv(folder/(identity['symbol']+'_all_trials.csv'),index=False)
        # Explicit columns keep a composite objective from hiding weak metrics.
        comparison = [dict(family=r['family'],trial=r['trial'],status=r['status'],**r.get('metrics',{})) for r in rows]
        frame = pd.json_normalize(comparison)
        for column in frame:
            frame[column] = frame[column].map(lambda v:json.dumps(v,sort_keys=True) if isinstance(v,(dict,list)) else v)
        frame.to_csv(folder/(identity['symbol']+'_development_metrics.csv'),index=False)
        summary = dict(status='DEVELOPMENT_COMPLETE',attempted=len(rows),effective_total_trial_limit=limit,oos_used=False,
                       best_per_family={f:(dict(trial=s.best_trial.number,parameters=s.best_trial.user_attrs['strategy_parameters'],score=s.best_value)
                                          if any(t.state==TrialState.COMPLETE for t in s.trials) else None) for f,s in studies.items()},
                       locked_oos_qualification=dict(status='NOT_EVALUATED',separate_from_development_ranking=True,
                           rule=rules['validation']['qualification'],low_evidence_below_completed_trades=rules['validation']['low_evidence_below_completed_trades']))
        write_json(folder/'summary.json',summary)
        return summary


def run_search(config_path=ROOT/'config/strategy_search.yaml', *, symbol=None, manifest_path=None, output_dir=None,dataset_scope=None):
    config, rules = load_search_config(config_path),load_rules()
    symbol = symbol or config['search']['first_symbol']
    if symbol not in rules['symbol_scope'] or symbol not in config['search']['symbols']:
        raise PermissionError(f'{symbol} is outside the configured research symbol scope')
    if not any(s['enabled'] for s in config['families'].values()): raise PermissionError('All families disabled')
    require_execution('strategy',symbol=symbol,dataset_scope=dataset_scope)  # Before data files or studies are opened.
    if manifest_path is None: raise PermissionError('Approved development-only manifest required')
    if dataset_scope=='historical_development':
        from src.historical_research import load_development
        expected=(ROOT/'data/historical_development'/symbol/'manifest.json').resolve()
        if Path(manifest_path).resolve()!=expected:raise PermissionError('Historical manifest must use its isolated canonical path')
        bars,features,earnings,manifest=load_development(symbol)
    else:
        bars,features,earnings,manifest = load_approved_development(manifest_path,symbol)
    # Invalid essential inputs stop the run, rather than spending a trial budget.
    validate_data(bars,rules)
    validate_frame(features,rules)
    walk_forward_folds(len(features),config,rules)
    source = {str(p.relative_to(ROOT)):hashlib.sha256(p.read_bytes()).hexdigest() for p in
              list((ROOT/'src/strategies').glob('*.py'))+[Path(__file__),ROOT/'src/walk_forward.py',ROOT/'src/backtest.py',ROOT/'src/earnings_filter.py',ROOT/'src/performance.py']}
    dependencies = {name:package_version(name) for name in ('optuna','numpy','pandas','scikit-learn','scipy','hmmlearn','exchange-calendars','joblib','PyYAML')}
    identity = dict(symbol=symbol,manifest=manifest,sources=source,dependencies=dependencies)
    def evaluate(family,params,destination,remaining):
        return bounded_evaluation(remaining,family,params,bars,features,earnings,rules,config,development_end=manifest['development_end'],artifact_dir=destination,total_session_count=manifest['total_session_count'])
    folder = output_dir or ROOT/'reports/strategy_search'/f'{symbol}_{fingerprint(dict(config=config,rules=rules,identity=identity))[:16]}'
    return execute_studies(config,rules,folder,identity,evaluate,timed_evaluator=True)

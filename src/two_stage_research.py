"""Two-stage research state machine. Strategy role has no OOS loader."""
from copy import deepcopy
from datetime import datetime, timezone
import hashlib
import json
import multiprocessing as mp
from pathlib import Path
import queue
import time
import traceback
import numpy as np
import optuna
import pandas as pd
from research.governance import require_execution
from src.advanced_research import aggregate
from src.backtest import run_backtest
from src.pattern_discovery import discover
from src.strategies import strategy_class, p0_strategy_class
from src.strategies.common import ROOT, fingerprint, load_strategy
from src.strategy_program import Strategy as ProgramStrategy
from src.strategy_search import (load_search_config, training_labels, sample_parameters,
    market_regimes, regime_metrics, selection_gate, score_components, robustness_score, write_json)
from src.two_stage_data import configuration, read_manifest, load_partition, claim_selection
from src.walk_forward import fold_slices, fold_assignment
from src.research_provenance import environment_versions


def version_snapshot():
    return {p.relative_to(ROOT).as_posix():hashlib.sha256(p.read_bytes()).hexdigest()
            for directory in ('src','research','scripts','config','agents')
            for p in (ROOT/directory).rglob('*') if p.suffix in ('.py','.yaml','.md')}


def construct(spec, policy, rules, config):
    if spec['kind'] == 'program': return ProgramStrategy(spec['program'],policy=policy['program'],config=config,rules=rules)
    family = spec['family']
    cls = p0_strategy_class(family) if family in ('event_meta_labeling','selective_prediction','change_point') else strategy_class(family)
    return cls(spec['parameters'], config=config, rules=rules)


def fit_spec(spec, features, development_end, policy, rules, config):
    strategy = construct(spec,policy,rules,config)
    supervised = spec.get('family') in ('machine_learning','rule_discovery','selective_prediction')
    targets, ends = training_labels(features) if supervised else (None,None)
    strategy.fit(features,targets,label_end=ends,development_end=development_end)
    return strategy


def calibration_diagnostics(model,features,context,rules):
    """Post-signal evaluation labels only; never fits a model or selects thresholds."""
    from src.probability_calibration import ChronologicalCalibratedForest
    from src.strategies.common import MODEL_COLUMNS
    if not isinstance(model.model,ChronologicalCalibratedForest):
        return dict(status='NOT_APPLICABLE_UNCALIBRATED_MODEL')
    if model.family == 'event_meta_labeling':
        from src.advanced_research import shared_features
        from src.event_labels import training_event_labels
        combined = pd.concat([context,features])
        event = model.policy['events']
        targets,_,_ = training_event_labels(combined,rules,horizon=event['maximum_label_sessions'],atr_threshold=event['atr_threshold'])
        targets = targets.abs().reindex(features.index)
        matrix = shared_features(combined,model.parameters['lookback']).loc[features.index]
        definition = 'Primary-event profit-before-adverse-barrier outcome; not completed-trade SUCCESS'
    else:
        targets,_ = training_labels(features)
        matrix = features[list(MODEL_COLUMNS)]
        definition = 'Existing five-session directional training target; not completed-trade SUCCESS'
    valid = targets.notna() & np.isfinite(matrix.to_numpy()).all(axis=1)
    if not valid.any(): return dict(status='INSUFFICIENT_MATURED_LABELS',n=0)
    truth = targets.loc[valid].to_numpy()
    probability = model.model.predict_proba('stock',matrix.loc[valid])
    classes = model.model.classes_
    one_hot = (truth[:,None] == classes[None,:]).astype(float)
    brier = ((probability-one_hot)**2).sum(axis=1)+(~np.isin(truth,classes)).astype(float)
    correct_probability = (probability*one_hot).sum(axis=1)
    confidence = probability.max(axis=1)
    accuracy = classes[probability.argmax(axis=1)] == truth
    ece = 0.
    for low in np.arange(10)/10:
        mask = (confidence >= low) & (confidence < low+.1 if low < .9 else confidence <= 1.)
        if mask.any(): ece += mask.mean()*abs(float(accuracy[mask].mean())-float(confidence[mask].mean()))
    return dict(status='EVALUATED_ON_HELD_OUT_PERIOD',n=int(valid.sum()),multiclass_brier=float(brier.mean()),
        log_loss=float(-np.log(np.clip(correct_probability,1e-12,1)).mean()),expected_calibration_error_10_bins=ece,
        target_definition=definition,labels_used_as_live_inputs=False,model_refit=False)


def evaluate_research(spec, data, policy, rules, config, destination):
    """Input contains research partition only. No selection object or path accepted."""
    destination = Path(destination)
    destination.mkdir(parents=True,exist_ok=False)
    report = dict(status='RUNNING',specification=spec,scope='research_only',folds=[],selection_rows_loaded=0,oos_rows_loaded=0)
    write_json(destination/'walk_forward_report.json',report)
    folds, unsuccessful,calibrations = [], [],[]
    try:
        f, bars = data['features'],data['bars']
        for i,(train,val) in enumerate(fold_slices(len(f),config,rules)):
            audit = fold_assignment(bars,f,train,val,i,5)
            audit['status'] = 'RUNNING'
            report['folds'].append(audit)
            write_json(destination/'walk_forward_report.json',report)
            model = fit_spec(spec,f.iloc[train],f.index[-1],policy,rules,config)
            signals = model.generate_signals(f.iloc[val],history=f.iloc[:val.start])
            prefix = model.generate_signals(f.iloc[val].iloc[:2],history=f.iloc[:val.start])
            pd.testing.assert_frame_equal(signals.iloc[:2],prefix)
            result = run_backtest(bars.iloc[val],signals,data['earnings'],rules)
            if result.metadata['provisional']: raise ValueError('Provisional run cannot pass research')
            output = destination/f'fold_{i}'
            output.mkdir()
            model.save(output/'model')
            result.trades.to_csv(output/'trades.csv',index=False)
            result.equity.to_csv(output/'equity.csv')
            signals.to_csv(output/'signals.csv')
            diagnostic = calibration_diagnostics(model,f.iloc[val],f.iloc[:val.start],rules)
            calibrations.append(diagnostic)
            write_json(output/'metrics.json',dict(performance=result.summary,engine=result.metadata,probability_calibration=diagnostic))
            complexity = getattr(model,'complexity',0)
            if not complexity:
                estimator = getattr(model.model,'model',model.model)
                if hasattr(estimator,'estimators_'):
                    complexity = sum(t.tree_.node_count for t in np.asarray(estimator.estimators_,dtype=object).ravel())
                else: complexity = len(json.dumps(spec))
            folds.append(dict(result=result,signals=signals,regimes=market_regimes(f.iloc[val]),complexity=int(complexity),
                signal_coverage=float(signals.state.ne('NEUTRAL').mean())))
            failed = result.trades.loc[result.trades.classification.isin(['FAILURE','PARTIAL'])].copy()
            failed['fold'] = i
            unsuccessful.append(failed)
            audit.update(status='COMPLETE',performance=result.summary,model_fit_rows=[str(d) for d in model.fit_index],
                preprocessing_fit_end=str(model.fit_index.max()) if len(model.fit_index) else None)
            write_json(destination/'walk_forward_report.json',report)
        metrics = aggregate(folds,config,rules,policy)
        metrics['probability_calibration_if_applicable'] = calibrations
        report.update(status='ELIGIBLE' if metrics['eligible'] else 'REJECTED',metrics=metrics)
        pd.concat(unsuccessful,ignore_index=True).to_csv(destination/'unsuccessful_signals.csv',index=False)
        write_json(destination/'regime_performance.json',metrics['regime_metrics'])
        return metrics
    except BaseException as exc:
        report.update(status='FAILED',error=f'{type(exc).__name__}: {exc}',traceback=traceback.format_exc())
        raise
    finally: write_json(destination/'walk_forward_report.json',report)


def _worker(result_queue,args):
    try:
        from threadpoolctl import threadpool_limits
        with threadpool_limits(limits=1): result = evaluate_research(*args)
        result_queue.put(('ok',result))
    except BaseException: result_queue.put(('error',traceback.format_exc()))


def bounded_research(seconds,*args):
    if seconds <= 0: raise TimeoutError('Stage computation budget exhausted')
    context = mp.get_context('spawn')
    channel = context.Queue()
    worker = context.Process(target=_worker,args=(channel,args))
    worker.start()
    try:
        try: status,result = channel.get(timeout=seconds)
        except queue.Empty: raise TimeoutError('Research worker exceeded remaining stage budget')
        if status != 'ok': raise ValueError(result)
        return result
    finally:
        worker.join(timeout=.1)
        if worker.is_alive(): worker.terminate(); worker.join()
        channel.close()


def stage_trials(stage,data,policy,rules,config,folder,*,patterns=None,bounded=True):
    folder = Path(folder)
    folder.mkdir(parents=True,exist_ok=True)
    contract = fingerprint(dict(stage=stage,data=hashlib.sha256(data['features'].to_csv().encode()).hexdigest(),
        policy=policy,rules=rules,config=config,sources=version_snapshot()))
    storage = 'sqlite:///'+(folder/'study.sqlite3').resolve().as_posix()
    study = optuna.create_study(study_name=stage+'_'+contract[:16],storage=storage,load_if_exists=True,
        direction='maximize',sampler=optuna.samplers.TPESampler(seed=rules['development']['random_seed']))
    contract_file = folder/'contract.json'
    if contract_file.exists() and json.loads(contract_file.read_text())['sha256'] != contract:
        raise PermissionError('Cannot resume a study after source/data/configuration changes')
    write_json(contract_file,{'sha256':contract})
    # After interruption, keep evidence and fail orphaned RUNNING trials rather
    # than rerunning their IDs. Completed trials are never evaluated twice.
    for trial in study.get_trials(states=(optuna.trial.TrialState.RUNNING,)):
        study.tell(trial.number,state=optuna.trial.TrialState.FAIL)
    maximum = policy[stage]['maximum_trials']
    candidates = []
    if stage == 'stage2':
        available = [p for p in patterns if p.get('program') and p.get('evidence') != 'INSUFFICIENT_MATCHED_EVIDENCE']
        available.sort(key=lambda p:(p.get('adjusted_qvalue') if p.get('adjusted_qvalue') is not None else 1.,-p.get('frequency',0),p['id']))
        seen = set()
        available = available[:policy['stage2'].get('maximum_hypotheses',len(available))]
        for p in available:
            for refinement in range(policy['stage2']['maximum_refinements_per_hypothesis']+1):
                program = deepcopy(p['program'])
                if refinement:
                    holdings = policy['stage2'].get('holding_candidates',[program['maximum_holding_sessions']])
                    program['maximum_holding_sessions'] = holdings[min(refinement,len(holdings)-1)]
                key = fingerprint(program)
                if key not in seen:
                    candidates.append(dict(kind='program',program=program,hypothesis_id=p['id'],refinement=refinement))
                    seen.add(key)
                    if len(candidates) >= policy['stage2'].get('maximum_compiled',1000): break
            if len(candidates) >= policy['stage2'].get('maximum_compiled',1000): break
    spent = sum(max(0.,(t.datetime_complete-t.datetime_start).total_seconds()) for t in study.trials if t.datetime_complete and t.datetime_start)
    stop = time.monotonic()+max(0.,policy['execution']['maximum_minutes_per_stage']*60-spent)
    history = []
    for number in range(len(study.trials), maximum):
        if time.monotonic() >= stop: break
        if stage == 'stage2' and number >= len(candidates): break
        trial = study.ask()
        if stage == 'stage1':
            family = policy['stage1']['families'][number % len(policy['stage1']['families'])]
            try: spec = dict(kind='family',family=family,parameters=sample_parameters(trial,family,config))
            except Exception as exc:
                trial.set_user_attr('failure',str(exc)); study.tell(trial,state=optuna.trial.TrialState.FAIL); continue
        else: spec = candidates[number]
        trial.set_user_attr('specification',spec)
        target = folder/f'trial_{trial.number:04d}'
        try:
            args = (spec,data,policy,rules,config,target)
            metric = bounded_research(stop-time.monotonic(),*args) if bounded else evaluate_research(*args)
            trial.set_user_attr('metrics',metric)
            if metric['eligible']: study.tell(trial,metric['score'])
            else: study.tell(trial,state=optuna.trial.TrialState.PRUNED)
        except Exception as exc:
            trial.set_user_attr('failure',f'{type(exc).__name__}: {exc}')
            study.tell(trial,state=optuna.trial.TrialState.FAIL)
            target.mkdir(parents=True,exist_ok=True)
            write_json(target/'failure.json',dict(error=str(exc),traceback=traceback.format_exc(),specification=spec))
            if isinstance(exc,TimeoutError): break
    for trial in study.trials:
        history.append(dict(trial=trial.number,state=trial.state.name,specification=trial.user_attrs.get('specification'),
            metrics=trial.user_attrs.get('metrics'),failure=trial.user_attrs.get('failure'),
            artifacts=str(folder/f'trial_{trial.number:04d}')))
    write_json(folder/'all_trials.json',history)
    if stage == 'stage2':
        tested = {r['specification'].get('hypothesis_id') for r in history if r.get('specification')}
        write_json(folder/'hypothesis_dispositions.json',[dict(id=p['id'],
            status='TESTED' if p['id'] in tested else 'NOT_TESTED',
            reason=None if p['id'] in tested else 'Invalid/insufficient matched evidence or configured hypothesis, compilation, refinement or trial budget') for p in patterns])
    pd.DataFrame([dict(trial=r['trial'],state=r['state'],family=(r['specification'] or {}).get('family','generated_program'),
        hypothesis=(r['specification'] or {}).get('hypothesis_id'),score=(r['metrics'] or {}).get('score'),
        completed_trades=(r['metrics'] or {}).get('completed_trades'),failure=r['failure']) for r in history]).to_csv(folder/'leaderboard.csv',index=False)
    write_json(folder/'regime_report.json',{str(r['trial']):(r['metrics'] or {}).get('regime_metrics') for r in history})
    eligible = [r for r in history if r['metrics'] and r['metrics']['eligible']]
    return max(eligible,key=lambda r:r['metrics']['score'],default=None),history


def freeze_finalist(stage,trial,research,manifest,dates,policy,rules,config,folder,*,benchmark_only=False):
    if benchmark_only and stage != 'stage1': raise PermissionError('Only Stage 1 may supply a benchmark-only comparator')
    if trial.get('metrics',{}).get('eligible') is not True and not benchmark_only:
        raise PermissionError('Research eligibility required before freezing a finalist')
    destination = Path(folder)/'finalists'/stage
    destination.mkdir(parents=True,exist_ok=False)
    model = fit_spec(trial['specification'],research['features'],dates[-1],policy,rules,config)
    model.save(destination/'model')
    record = dict(stage=stage,symbol=manifest['symbol'],benchmark_only=benchmark_only,trial=trial['trial'],specification=trial['specification'],research_metrics=trial['metrics'],
        model_directory=str(destination/'model'),model_sha256=hashlib.sha256((destination/'model/strategy.joblib').read_bytes()).hexdigest(),
        source_sha256=version_snapshot(),rules_sha256=fingerprint(rules),config_sha256=fingerprint(policy),
        data_manifest_sha256=fingerprint(manifest),seed=rules['development']['random_seed'],environment=environment_versions(),
        status='FROZEN_BEFORE_SELECTION',frozen_at=datetime.now(timezone.utc).isoformat())
    with (destination/'freeze.json').open('x',encoding='utf-8') as stream: json.dump(record,stream,indent=2)
    return record


def verify_frozen(record):
    if record['source_sha256'] != version_snapshot(): raise PermissionError('Frozen source/configuration changed')
    if record['environment'] != environment_versions(): raise PermissionError('Frozen dependency environment changed')
    file = Path(record['model_directory'])/'strategy.joblib'
    if hashlib.sha256(file.read_bytes()).hexdigest() != record['model_sha256']:
        raise PermissionError('Frozen model changed')
    return load_strategy(record['model_directory'])


def choose_competition_winner(results,policy):
    """Predeclared incremental-value gate. Never tunes thresholds using selection."""
    baseline = next((r for r in results if r['stage'] == 'stage1'),None)
    comparison = policy['architecture']['comparison']
    assessments,eligible = [],[]
    for row in results:
        if not row['metrics']['eligible']: continue
        if row['stage'] == 'stage1':
            eligible.append(row)
            continue
        reasons,deltas = [],{}
        if baseline is None:
            reasons.append('no_executed_stage1_baseline')
        else:
            measured,reference = row['metrics'],baseline['metrics']
            names = ('mean_net_return','success_rate','completed_trades','max_drawdown','fold_instability','signal_coverage','complexity')
            deltas = {name:measured[name]-reference[name] for name in names}
            if deltas['mean_net_return'] <= comparison['minimum_net_return_improvement']:
                reasons.append('no_incremental_net_return')
            if reference['eligible'] and measured['score']-reference['score'] <= comparison['minimum_score_improvement_when_baseline_eligible']:
                reasons.append('no_incremental_robustness_score')
        assessments.append(dict(stage=row['stage'],status='DEVELOPMENT_INCREMENT_SUPPORTED' if not reasons else 'INCREMENT_NOT_ESTABLISHED',
            reasons=reasons,stage2_minus_stage1=deltas,evidence_scope='reserved_development_selection_only',
            independent_oos_evidence=False))
        if not reasons: eligible.append(row)
    return max(eligible,key=lambda r:r['metrics']['score'],default=None),assessments


def selection_competition(symbol,finalists,selection,policy,rules,config,folder):
    """Call only after the single-use receipt is claimed and selection loaded."""
    results = []
    for record in finalists:
        if record.get('symbol') != symbol: raise PermissionError('Cross-stock finalist transfer requires separate demonstrated validation')
        model = verify_frozen(record)
        signals = model.generate_signals(selection['features'],history=selection['context_features'])
        result = run_backtest(selection['bars'],signals,selection['earnings'],rules)
        if result.metadata['provisional']: raise ValueError('Provisional selection forbidden')
        directory = Path(folder)/'competition'/record['stage']
        directory.mkdir(parents=True,exist_ok=False)
        result.trades.to_csv(directory/'trades.csv',index=False)
        signals.to_csv(directory/'signals.csv')
        result.equity.to_csv(directory/'equity.csv')
        evidence = dict(result=result,signals=signals,regimes=market_regimes(selection['features']),
            complexity=record['research_metrics']['complexity'],signal_coverage=float(signals.state.ne('NEUTRAL').mean()))
        metric = aggregate([evidence],config,rules,policy)
        # Chronological consistency is measured on the research folds; selection
        # is ONE untouched comparison period with no refitting or subfold tuning.
        for name in ('fold_instability','folds_with_completed_trades','positive_validation_folds'):
            metric[name] = record['research_metrics'][name]
        reasons = selection_gate(metric,config)
        if not record['research_metrics']['eligible']: reasons.append('research_gates_failed_benchmark_only')
        if metric['signal_coverage'] < policy['selection']['minimum_signal_coverage']: reasons.append('insufficient_signal_coverage')
        metric.update(eligible=not reasons,rejection_reasons=reasons,score=None,score_components=None,
                      consistency_source='research_walk_forward_only',statistical_uncertainty=result.summary['success_rate_wilson_interval'],
                      probability_calibration_if_applicable=calibration_diagnostics(model,selection['features'],selection['context_features'],rules))
        if not reasons: metric.update(score=robustness_score(metric,config),score_components=score_components(metric,config))
        write_json(directory/'metrics.json',dict(metrics=metric,engine=result.metadata))
        results.append(dict(stage=record['stage'],metrics=metric,finalist=record))
    best,increments = choose_competition_winner(results,policy)
    report = dict(status='FROZEN_WINNER' if best else 'NO_QUALIFIED_CANDIDATE',symbol=symbol,competition=results,
        winner=best,selection_reused=False,oos_evaluated=False,incremental_value=increments,
        transferability='NOT_ESTABLISHED',live_forward_evidence='NOT_RUN',monitoring_approved=False,
        note='Winning artifact is the unchanged pre-selection finalist. No selection refit or parameter update.')
    write_json(Path(folder)/'comparison_report.json',report)
    write_json(Path(folder)/'winner.json',report)
    return report


def blocked_outputs(folder,reason):
    for name in ('stage1_benchmark','stage1_regimes','stage1_unsuccessful_signals','stage2_pattern_catalog',
                 'hypothesis_history','generated_strategy_specifications','comparison_report','winner','independent_oos_validation'):
        path = Path(folder)/(name+'.json')
        if not path.exists(): write_json(path,dict(status='NOT_RUN',reason=reason,claims_of_success=False))


def run(symbol,folder,*,llm_response=None,resume=False,bounded=True,root=ROOT):
    folder = Path(folder)
    folder.mkdir(parents=True,exist_ok=resume)
    policy,rules = configuration()
    config = load_search_config()
    config['search']['random_seed'] = rules['development']['random_seed']
    report = dict(status='RUNNING',symbol=symbol,started_at=datetime.now(timezone.utc).isoformat(),
        environment=environment_versions(),
        sources=version_snapshot(),policy=policy,rules_sha256=fingerprint(rules),oos_rows_loaded=0,selection_rows_loaded=0,
        stage1='NOT_RUN',stage2='NOT_RUN',engineering_acceptance='REQUIRES_FULL_SUITE_PASS',
        monitoring_activated=False,brokerage_orders=0)
    if resume and (folder/'execution.json').exists():
        previous = json.loads((folder/'execution.json').read_text())
        if previous['sources'] != report['sources'] or previous['symbol'] != symbol:
            raise PermissionError('Resume requires unchanged source/configuration and symbol')
    write_json(folder/'execution.json',report)
    try:
        if symbol not in policy['symbols']: raise PermissionError('Unknown research symbol')
        if (Path(root)/'data/two_stage'/symbol/'selection_consumed.json').exists():
            raise PermissionError('Selection has already been consumed; no further development against this partition')
        # Authorize this dataset, not a permanent global verdict on the ticker.
        # Manifest approval, legacy quarantine and all role gates still apply.
        require_execution('strategy',symbol=symbol,dataset_scope='two_stage',data_root=root)
        manifest,plan,dates = read_manifest(symbol,policy,rules,root=root)
        research = load_partition(symbol,manifest,plan,dates,'research',rules,root=root)
        report['research_rows_loaded'] = len(research['bars'])
        first_train,_ = fold_slices(len(research['features']),config,rules)[0]
        prefix = research['features'].iloc[first_train]
        stage1,history1 = stage_trials('stage1',research,policy,rules,config,folder/'stage1',bounded=bounded)
        report.update(stage1='COMPLETE',stage1_attempts=len(history1))
        report['stage1_family_coverage'] = {family:sum(r.get('specification',{}).get('family') == family for r in history1 if r.get('specification'))
                                          for family in policy['stage1']['families']}
        if llm_response is not None:
            response_file = folder/'llm_response.raw.json'
            content = Path(llm_response).read_bytes()
            if response_file.exists():
                if response_file.read_bytes() != content: raise PermissionError('Cannot replace recorded LLM proposals in a resumed run')
            else:
                with response_file.open('xb') as stream: stream.write(content)
        catalog = discover(prefix,policy,rules,config,llm_response=llm_response)
        write_json(folder/'stage2_pattern_catalog.json',catalog)
        write_json(folder/'hypothesis_history.json',catalog['patterns'])
        write_json(folder/'generated_strategy_specifications.json',[r for r in catalog['patterns'] if r.get('program')])
        if policy['stage2']['llm']['required'] and catalog['methods'].get('llm_hypotheses') != 'ACTUAL_RESPONSE_COMPILED_AND_MEASURED':
            report.update(status='WAITING_FOR_LLM_PROPOSALS',stage2='CATALOG_CREATED_LLM_PENDING')
            blocked_outputs(folder,'An actual catalog-bound LLM response is required before Stage 2 completes')
            return report
        if any(status.startswith('FAILED') for status in catalog['methods'].values()):
            raise ValueError('A configured discovery method failed; inspect the catalog before selection')
        stage2,history2 = stage_trials('stage2',research,policy,rules,config,folder/'stage2',patterns=catalog['patterns'],bounded=bounded)
        report.update(stage2='COMPLETE',stage2_attempts=len(history2))
        benchmark_only = False
        if stage1 is None and policy['architecture']['comparison']['retain_executable_baseline_if_research_rejected']:
            executed = [r for r in history1 if r.get('metrics')]
            stage1 = max(executed,key=lambda r:r['metrics']['mean_net_return'],default=None)
            benchmark_only = stage1 is not None
        finalists = [freeze_finalist(stage,trial,research,manifest,dates,policy,rules,config,folder,
                         benchmark_only=benchmark_only if stage == 'stage1' else False)
                     for stage,trial in (('stage1',stage1),('stage2',stage2)) if trial is not None]
        write_json(folder/'frozen_finalists.json',finalists)
        if not finalists:
            report['status'] = 'NO_QUALIFIED_CANDIDATE'
            blocked_outputs(folder,'No candidate passed research gates; selection and OOS remain unopened')
            return report
        if version_snapshot() != report['sources']: raise PermissionError('Source changed during research')
        claim_selection(symbol,finalists,root=root)
        selection = load_partition(symbol,manifest,plan,dates,'selection',rules,root=root,finalists=finalists)
        report['selection_rows_loaded'] = len(selection['bars'])
        competition = selection_competition(symbol,finalists,selection,policy,rules,config,folder)
        report['status'] = competition['status']
        write_json(folder/'independent_oos_validation.json',dict(status='NOT_RUN',reason='Independent Validation command required for a frozen winner'))
        return report
    except Exception as exc:
        report.update(status='BLOCKED' if report.get('research_rows_loaded',0) == 0 else 'FAILED',
            error=f'{type(exc).__name__}: {exc}',traceback=traceback.format_exc())
        blocked_outputs(folder,report['error'])
        return report
    finally:
        report['finished_at'] = datetime.now(timezone.utc).isoformat()
        write_json(folder/'execution.json',report)

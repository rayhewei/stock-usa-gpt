"""Persistent BO, controlled invention and diagnostics; research partition only."""
from copy import deepcopy
import hashlib,json,math,time,traceback
from pathlib import Path
import optuna
import pandas as pd
from src.bayesian_spaces import canonical,automatic_space,validate_space,structure_key,sample_program,sampler,refine_hypothesis
from src.research_budget import ResearchBudget,BudgetExceeded
from src.strategy_search import sample_parameters,exclusive_run,write_json
from src.strategies.common import fingerprint
from src.research_provenance import environment_versions
import multiprocessing as mp
import queue


DEFAULTS=dict(optimizer='tpe',startup_trials=10,gp_max_continuous_dimensions=5,gp_justification=None,
    multi_objective=False,multi_objective_justification=None,objectives=['mean_net_return','max_drawdown','fold_instability','complexity'],
    minimum_signal_coverage=.05,trials_before_agent_feedback=10,constant_relative_radius=.5,constant_absolute_radius=.01,maximum_parameter_dimensions=24,
    max_runtime_minutes=dict(stage1=120,stage2=360,per_stock=480),max_api_calls_per_stock=0,max_cost_usd_per_stock=0.,future_evaluation='prospective_only')
OBJECTIVES={'mean_net_return':'maximize','max_drawdown':'minimize','fold_instability':'minimize','complexity':'minimize'}


def settings(policy):
    bo=deepcopy(policy['execution'].get('bayesian') or DEFAULTS)
    if type(bo['multi_objective']) is not bool:raise ValueError('Explicit multi-objective boolean required')
    for key in ('startup_trials','gp_max_continuous_dimensions','trials_before_agent_feedback','maximum_parameter_dimensions'):
        if type(bo[key]) is not int or bo[key]<1:raise ValueError('Positive BO integer required: '+key)
    if bo['optimizer'] not in ('tpe','gp'):raise ValueError('Unknown BO optimizer')
    for value in [bo['constant_relative_radius'],bo['constant_absolute_radius'],*bo['max_runtime_minutes'].values()]:
        if type(value) not in (int,float) or not math.isfinite(value) or value<=0:raise ValueError('Finite positive search/runtime bounds required')
    if type(bo['max_api_calls_per_stock']) is not int or bo['max_api_calls_per_stock']<0 or type(bo['max_cost_usd_per_stock']) not in (int,float) or not math.isfinite(bo['max_cost_usd_per_stock']) or bo['max_cost_usd_per_stock']<0:
        raise ValueError('Finite nonnegative API/spend limits required')
    if not 0<bo['minimum_signal_coverage']<=1:raise ValueError('Signal coverage must have a nonzero minimum')
    if bo['future_evaluation']!='prospective_only':raise PermissionError('New strategies require genuinely new prospective evaluation data')
    if bo['multi_objective'] and (not bo['multi_objective_justification'] or not bo['objectives'] or len(set(bo['objectives']))!=len(bo['objectives']) or any(x not in OBJECTIVES for x in bo['objectives'])):
        raise ValueError('Multi-objective BO requires justification and named economic/risk objectives')
    return bo


def limits(policy):
    bo=settings(policy)
    return dict(evaluations={s:policy[s]['maximum_trials'] for s in ('stage1','stage2')},
        runtime_seconds={k:v*60 for k,v in bo['max_runtime_minutes'].items()},max_api_calls=bo['max_api_calls_per_stock'],max_cost_usd=bo['max_cost_usd_per_stock'])


def diagnostic_reward(metric):
    """Poor but executable candidates teach BO; only gate survivors can win."""
    n=metric.get('completed_trades',0)
    return float(metric.get('mean_net_return',0)-metric.get('max_drawdown',0)-metric.get('fold_instability',0)
        +.1*metric.get('signal_coverage',0)-.001*math.log1p(metric.get('complexity',0))-(5-min(5,n))*10)


def _agent_worker(channel,callback,feedback):
    try:channel.put(('ok',callback(feedback)))
    except BaseException:channel.put(('error',traceback.format_exc()))


def bounded_agent(seconds,callback,feedback):
    if seconds<=0:raise TimeoutError('Agent runtime cap exhausted')
    context=mp.get_context('spawn');channel=context.Queue();worker=context.Process(target=_agent_worker,args=(channel,callback,feedback));worker.start()
    try:
        try:status,result=channel.get(timeout=seconds)
        except queue.Empty:raise TimeoutError('Agent refinement exceeded runtime cap')
        if status!='ok':raise ValueError(result)
        return result
    finally:
        worker.join(timeout=.1)
        if worker.is_alive():worker.terminate();worker.join()
        channel.close()


def optimize_stage(stage,data,policy,rules,config,folder,*,patterns,evaluate,bounded_evaluate,source_snapshot,bounded=True,research_agent=None):
    if stage not in ('stage1','stage2'):raise ValueError('Unknown research stage')
    forbidden={'selection','oos','locked_oos','selection_features','oos_features','oos_results'}
    if forbidden.intersection(data):raise PermissionError('Optimizer accepts research partition only')
    if stage=='stage2' and len(patterns or [])>policy['stage2']['maximum_patterns']+policy['stage2']['maximum_patterns_per_method']:
        raise ValueError('Research catalog proposal cap exceeded')
    if any(any(token in str(col).lower() for token in ('oos','future','label','target','selection')) for col in data['features'].columns):
        raise PermissionError('Future/selection/label columns are forbidden in research features')
    caps=rules['development'].get('two_stage_maximum_evaluations',{})
    if caps and policy[stage]['maximum_trials']>caps[stage]:raise PermissionError('Stage evaluation cap exceeds research rules')
    bo=settings(policy);folder=Path(folder);folder.mkdir(parents=True,exist_ok=True)
    budget=ResearchBudget(policy['execution'].get('budget_path',folder.parent/'resource_budget.sqlite3'),limits(policy))
    initial_sources=source_snapshot()
    contract=fingerprint(dict(stage=stage,features=data['features'].to_json(date_format='iso'),
        bars=data['bars'].to_json(date_format='iso'),earnings=data['earnings'].to_json(date_format='iso'),
        attrs={k:data[k].attrs for k in ('bars','features','earnings')},patterns=patterns,policy=policy,rules=rules,config=config,sources=initial_sources,environment=environment_versions()))
    history=[];registry={};rejections=[]
    with exclusive_run(folder):
        path=folder/'contract.json'
        if path.exists() and json.loads(path.read_text())['sha256']!=contract:raise PermissionError('Cannot resume changed BO source/data/configuration/catalog')
        write_json(path,dict(sha256=contract,sources=initial_sources,scope='research_only',selection_rows_loaded=0,oos_rows_loaded=0))
        registry_path=folder/'strategy_registry.json'
        if registry_path.exists():
            saved=json.loads(registry_path.read_text());registry=saved['structures'];rejections=saved['rejections']
        def save_registry():write_json(registry_path,dict(structures=registry,rejections=rejections))
        def optimizer_for(entry):
            chosen=deepcopy(bo)
            chosen['optimizer']='tpe' if stage=='stage1' else entry.get('optimizer',bo['optimizer'])
            chosen['gp_justification']=entry.get('optimizer_justification') or bo.get('gp_justification')
            return chosen
        def register(row,hypothesis,refinement=0,parent=None):
            try:
                if not all(row.get(k) or row.get('llm_'+k) for k in ('observation','hypothesis','falsifier')):
                    raise ValueError('Observation, falsifiable hypothesis and rejection condition required')
                program=canonical(row['program']);space=deepcopy(row.get('parameter_space')) or automatic_space(program,policy['program'],bo)
                # Explicit spaces refer to their supplied AST, so preserve its
                # path layout rather than reordering it before parameter binding.
                if row.get('parameter_space'):program=deepcopy(row['program'])
                validate_space(program,space,policy['program'],bo);key=structure_key(program,space)
                selection=dict(optimizer=row.get('optimizer',bo['optimizer']),optimizer_justification=row.get('optimizer_justification'))
                sampler(optimizer_for(selection),rules['development']['random_seed'],space)
                if key in registry:
                    registry[key].setdefault('aliases',[]).append(hypothesis)
                    # Union equivalent bounded spaces, rather than dropping a
                    # different numeric hypothesis merely because its AST matches.
                    for proposed in space.values():
                        existing=next((b for b in registry[key]['parameter_space'].values() if b['path']==proposed['path'] and b['type']==proposed['type'] and b.get('when')==proposed.get('when')),None)
                        if existing and existing['type'] in ('int','float'):
                            existing['low']=min(existing['low'],proposed['low']);existing['high']=max(existing['high'],proposed['high'])
                    validate_space(registry[key]['program'],registry[key]['parameter_space'],policy['program'],bo)
                    rejections.append(dict(hypothesis=hypothesis,status='DUPLICATE_STRUCTURE',equivalent_to=key));return None
                if len(registry)>=policy['stage2']['maximum_compiled']:raise ValueError('Compiled structure cap reached')
                registry[key]=dict(id=key,hypothesis_id=hypothesis,refinement=refinement,parent=parent,program=program,parameter_space=space,
                    observation=row.get('observation') or row.get('llm_observation') or row.get('description'),
                    hypothesis=row.get('hypothesis') or row.get('llm_hypothesis'),falsifier=row.get('falsifier') or row.get('llm_falsifier'),provenance=row.get('provenance','measured_research_catalog'),**selection)
                return key
            except Exception as exc:
                rejections.append(dict(hypothesis=hypothesis,status='REJECTED_SPECIFICATION',reason=str(exc),proposal=row));return None
        if not registry_path.exists():
            if stage=='stage1':
                for family in policy['stage1']['families']:registry[family]=dict(id=family,kind='family',family=family,hypothesis_id=family)
            else:
                seen_hypotheses=set()
                ordered=sorted(patterns or [],key=lambda row:(row.get('adjusted_qvalue') if row.get('adjusted_qvalue') is not None else 1.,-float(row.get('frequency',0) or 0),str(row.get('id',''))))
                for row in ordered:
                    identifier=str(row.get('id',fingerprint(row)))
                    if identifier not in seen_hypotheses and len(seen_hypotheses)>=policy['stage2']['maximum_hypotheses']:
                        rejections.append(dict(hypothesis=identifier,status='HYPOTHESIS_CAP'));continue
                    seen_hypotheses.add(identifier)
                    if not row.get('program') or row.get('evidence')=='INSUFFICIENT_MATCHED_EVIDENCE':
                        rejections.append(dict(hypothesis=identifier,status='REJECTED_PATTERN_EVIDENCE',proposal=row));continue
                    register(row,identifier)
            save_registry()
        studies={}
        def get_study(entry):
            key=entry['id']
            if key not in studies:
                seed=rules['development']['random_seed']+int(hashlib.sha256(key.encode()).hexdigest()[:6],16)
                studies[key]=optuna.create_study(study_name=stage+'_'+contract[:12]+'_'+key,storage='sqlite:///'+(folder/'study.sqlite3').resolve().as_posix(),
                    load_if_exists=True,directions=[OBJECTIVES[k] for k in bo['objectives']] if bo['multi_objective'] else ['maximize'],
                    sampler=sampler(optimizer_for(entry),seed,entry.get('parameter_space')))
                for trial in studies[key].get_trials(states=(optuna.trial.TrialState.RUNNING,)):
                    studies[key]._storage.set_trial_user_attr(trial._trial_id,'failure','Interrupted trial; never rerun')
                    studies[key].tell(trial.number,state=optuna.trial.TrialState.FAIL)
                    if 'evaluation_id' in trial.user_attrs:budget.finish(f"{stage}:{trial.user_attrs['evaluation_id']}",'INTERRUPTED_FAILED')
            return studies[key]
        def records():
            rows=[]
            for entry in registry.values():
                study=get_study(entry)
                for trial in study.trials:
                    rows.append(dict(trial=trial.user_attrs.get('evaluation_id',trial.number),local_trial=trial.number,study=study.study_name,state=trial.state.name,
                        structure_id=entry['id'],specification=trial.user_attrs.get('specification'),parameters=trial.params,
                        metrics=trial.user_attrs.get('metrics'),optimization_values=trial.values,failure=trial.user_attrs.get('failure'),
                        artifacts=trial.user_attrs.get('artifacts'),pareto=False))
            return sorted(rows,key=lambda r:(r['trial'],r['study']))
        def export():
            rows=records();write_json(folder/'all_trials.json',rows)
            pd.json_normalize(rows).to_csv(folder/'leaderboard.csv',index=False)
            write_json(folder/'regime_report.json',{str(r['trial']):(r['metrics'] or {}).get('regime_metrics') for r in rows})
            write_json(folder/'hypothesis_dispositions.json',dict(rejections=rejections,structures=list(registry)))
            write_json(folder/'resource_report.json',budget.snapshot());save_registry()
            return rows
        budget.start_clock(stage)
        for entry in list(registry.values()):get_study(entry)
        cursor=len(records())
        try:
            while registry:
                history=records()
                if len(history)>=policy[stage]['maximum_trials'] or budget.remaining_seconds(stage)<=0:break
                counts={}
                for row in history:
                    hypothesis=registry[row['structure_id']]['hypothesis_id'];counts[hypothesis]=counts.get(hypothesis,0)+1
                available=[e for e in registry.values() if counts.get(e['hypothesis_id'],0)<policy[stage].get('max_trials_per_family',policy[stage].get('max_trials_per_invented_strategy',policy[stage]['maximum_trials']))]
                if not available:break
                entry=available[cursor%len(available)];cursor+=1;study=get_study(entry)
                # Persistent reservations are shared across both stages and all
                # run directories for the same stock. Failed attempts consume budget.
                snap=budget.snapshot();used=next((r['count'] for r in snap['reservations'] if r['stage']==stage and r['kind']=='evaluation'),0)
                eval_id=used;reservation=f'{stage}:{eval_id}'
                try:
                    if not budget.reserve_evaluation(stage,reservation):raise RuntimeError('Evaluation reservation replay')
                except BudgetExceeded:break
                seed=rules['development']['random_seed']+int(hashlib.sha256(entry['id'].encode()).hexdigest()[:6],16)+len(study.trials)
                study.sampler=sampler(optimizer_for(entry),seed,entry.get('parameter_space'));trial=study.ask()
                target=folder/f'trial_{eval_id:04d}';trial.set_user_attr('evaluation_id',eval_id);trial.set_user_attr('artifacts',str(target));trial.set_user_attr('sampler_seed',seed)
                try:
                    if stage=='stage1':spec=dict(kind='family',family=entry['family'],parameters=sample_parameters(trial,entry['family'],config))
                    else:spec=dict(kind='program',program=sample_program(trial,entry['program'],entry['parameter_space'],policy['program']),hypothesis_id=entry['hypothesis_id'],refinement=entry['refinement'])
                    trial.set_user_attr('specification',spec);target.mkdir(parents=True,exist_ok=False)
                    write_json(target/'executable_specification.json',spec);write_json(target/'parameter_space.json',entry.get('parameter_space',{'family':entry.get('family'),'bounds_source':'config/strategy_search.yaml'}))
                    # Existing evaluator creates its own directory.
                    destination=target/'evaluation'
                    args=(spec,data,policy,rules,config,destination)
                    metric=bounded_evaluate(budget.remaining_seconds(stage),*args) if bounded else evaluate(*args)
                    if budget.remaining_seconds(stage)<=0:raise TimeoutError('Stage or per-stock runtime cap exceeded')
                    if source_snapshot()!=initial_sources:
                        raise PermissionError('Evaluation source changed')
                    if metric.get('completed_trades',0)==0 or metric.get('signal_coverage',0)<bo['minimum_signal_coverage']:
                        metric['eligible']=False;metric.setdefault('rejection_reasons',[]).append('zero_trades_or_insufficient_signal_coverage')
                    trial.set_user_attr('metrics',metric)
                    penalty=0 if metric.get('eligible') else 1000
                    values=[float(metric.get(name,0))+(-penalty if OBJECTIVES[name]=='maximize' else penalty) for name in bo['objectives']] if bo['multi_objective'] else [float(metric['score']) if metric.get('eligible') else diagnostic_reward(metric)]
                    if not all(math.isfinite(v) for v in values):raise ValueError('Nonfinite trial objective')
                    study.tell(trial,values);budget.finish(reservation,'EVALUATED_ELIGIBLE' if metric.get('eligible') else 'EVALUATED_REJECTED')
                    write_json(target/'diagnostics.json',dict(status='ELIGIBLE' if metric.get('eligible') else 'REJECTED',metrics=metric,optimization_values=values))
                except Exception as exc:
                    trial.set_user_attr('failure',f'{type(exc).__name__}: {exc}');study.tell(trial,state=optuna.trial.TrialState.FAIL);budget.finish(reservation,'FAILED')
                    target.mkdir(parents=True,exist_ok=True);write_json(target/'failure.json',dict(error=str(exc),traceback=traceback.format_exc(),specification=trial.user_attrs.get('specification')))
                    if isinstance(exc,PermissionError):raise
                finally:history=export()
                if stage=='stage2' and len(study.trials)%bo['trials_before_agent_feedback']==0:
                    prior=[e['refinement'] for e in registry.values() if e['hypothesis_id']==entry['hypothesis_id']];round_number=max(prior,default=0)+1
                    feedback=dict(scope='research_only',selection_rows_loaded=0,oos_rows_loaded=0,structure_id=entry['id'],program=entry['program'],
                        parameter_space=entry['parameter_space'],trials=[r for r in history if r['structure_id']==entry['id']],last_metrics=trial.user_attrs.get('metrics'),
                        allowed_refinement_round=round_number,remaining_evaluations=policy[stage]['maximum_trials']-len(history))
                    feedback_file=folder/f'feedback_{eval_id:04d}.json';write_json(feedback_file,feedback)
                    if round_number<=policy['stage2']['maximum_refinements_per_hypothesis'] and len(registry)<policy['stage2']['maximum_compiled']:
                        try:
                            callback=research_agent or refine_hypothesis
                            proposals=(bounded_agent(budget.remaining_seconds(stage),callback,deepcopy(feedback)) if bounded else callback(deepcopy(feedback)))
                            if source_snapshot()!=initial_sources:raise PermissionError('Agent modified evaluation source')
                            if not isinstance(proposals,list) or len(proposals)>policy['stage2']['maximum_hypotheses']:raise ValueError('Agent proposal budget exceeded')
                            for proposal in proposals:
                                if not all(proposal.get(k) for k in ('observation','hypothesis','falsifier')):
                                    rejections.append(dict(status='REJECTED_MISSING_FALSIFIABLE_HYPOTHESIS',proposal=proposal));continue
                                key=register(proposal,entry['hypothesis_id'],round_number,entry['id'])
                                if key:get_study(registry[key])
                            write_json(folder/f'agent_response_{eval_id:04d}.json',dict(proposals=proposals,source='external_agent' if research_agent else 'controlled_research_agent_v1'))
                        except Exception as exc:
                            rejections.append(dict(status='AGENT_REFINEMENT_FAILED',reason=str(exc)))
                            if isinstance(exc,PermissionError):raise
                        finally:export()
        finally:
            try:history=export()
            finally:budget.stop_clock(stage)
            write_json(folder/'resource_report.json',budget.snapshot())
        eligible=[r for r in history if r['metrics'] and r['metrics'].get('eligible')]
        if bo['multi_objective']:
            def dominates(a,b):
                av,bv=a['metrics'],b['metrics'];signs={k:1 if OBJECTIVES[k]=='maximize' else -1 for k in bo['objectives']}
                return all(signs[k]*av[k]>=signs[k]*bv[k] for k in signs) and any(signs[k]*av[k]>signs[k]*bv[k] for k in signs)
            eligible=[r for r in eligible if not any(dominates(other,r) for other in eligible)]
            for row in eligible:row['pareto']=True
            write_json(folder/'pareto_front.json',eligible)
        best=max(eligible,key=lambda r:r['metrics']['score'],default=None)
        write_json(folder/'stage_summary.json',dict(status='RESEARCH_CANDIDATE' if best else 'NO_ACCEPTABLE_CANDIDATE',attempted=len(history),
            eligible=len(eligible),best=best,scope='research_only',oos_used=False,monitoring_approved=False))
        return best,history

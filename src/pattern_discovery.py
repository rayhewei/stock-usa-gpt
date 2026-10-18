"""Research-prefix pattern catalog, matched controls and bounded DSL hypotheses."""
from itertools import product
import json
from pathlib import Path
import numpy as np
import pandas as pd
from scipy.stats import ttest_ind
from sklearn.cluster import KMeans
from src.strategy_program import Strategy, feature, constant, binary, validate_program
from src.strategies.common import fingerprint


def specification(condition, *, side=1, horizon=10, exit_condition=None):
    return dict(schema_version=1, bullish=condition if side == 1 else constant(0),
        bearish=condition if side == -1 else constant(0), exit=exit_condition or constant(0),
        mode='event', maximum_holding_sessions=horizon)


def distribution(values, rules):
    values = pd.Series(values).dropna()
    if not len(values): return {'n':0, 'mean':None, 'median':None, 'q10':None, 'q90':None, 'success_threshold_fraction':None}
    return dict(n=len(values), mean=float(values.mean()), median=float(values.median()),
        q10=float(values.quantile(.1)), q90=float(values.quantile(.9)),
        success_threshold_fraction=float((values >= rules['classification']['success_min_directional_move']).mean()))


def describe(identifier, method, expression, frame, condition, policy, rules, seed, *, analysis_start=0):
    horizon = policy['stage2']['discovery_horizon_sessions']
    outcomes = frame.price_close.shift(-horizon)/frame.price_open.shift(-1)-1
    eligible = outcomes.notna() & (np.arange(len(frame)) >= analysis_start)
    events = condition.fillna(False).astype(bool) & eligible
    regime = np.sign(frame.spy_momentum_20).fillna(0)
    volatility = (frame.volatility_20 > frame.volatility_20.median()).astype(int)
    # Same-regime/volatility controls; exclude any overlapping event label window.
    exclusion = policy['stage2']['matched_control_exclusion_sessions']
    blocked = pd.Series(False, index=frame.index)
    for p in np.flatnonzero(events.to_numpy()): blocked.iloc[max(0,p-exclusion):min(len(frame),p+exclusion+1)] = True
    rng = np.random.default_rng(seed)
    controls = []
    for r in sorted(regime.unique()):
        for v in (0,1):
            group = (regime == r) & (volatility == v)
            count = int((events & group).sum())
            available = np.flatnonzero((group & eligible & ~blocked).to_numpy())
            if count and len(available): controls.extend(rng.choice(available, min(count,len(available)), replace=False).tolist())
    selected = outcomes.loc[events]
    baseline = outcomes.iloc[sorted(controls)]
    # Keep every observation, including patterns with no defensible controls.
    n = policy['stage2']['minimum_pattern_occurrences']
    valid = len(selected) >= n and len(baseline) >= n
    p = None
    if valid:
        if selected.var() == 0 and baseline.var() == 0: p = 1. if selected.mean() == baseline.mean() else 0.
        else:
            value = float(ttest_ind(selected, baseline, equal_var=False).pvalue)
            p = value if np.isfinite(value) else None
    side = 1 if len(selected) and selected.mean() >= 0 else -1
    program = specification(expression, side=side, horizon=min(policy['stage2'].get('holding_candidates',[2*horizon])))
    _, complexity = validate_program(program, policy['program'])
    observation = f'{method}: {int(events.sum())} labeled occurrences inside discovery training prefix; matched controls={len(baseline)}.'
    return dict(id=identifier, method=method, observation=observation,
        frequency=int(events.sum())/int(eligible.sum()) if eligible.any() else 0.,
        usable_occurrences=int(events.sum()), unlabeled_tail_occurrences=int((condition.fillna(False).astype(bool) & ~outcomes.notna()).sum()),
        outcome_distribution=distribution(selected, rules), matched_control_distribution=distribution(baseline,rules),
        unconditional_baseline=distribution(outcomes.loc[eligible],rules),
        event_sessions=[str(d) for d in selected.index], control_sessions=[str(d) for d in baseline.index],
        event_outcomes=selected.tolist(), control_outcomes=baseline.tolist(),
        exploratory_welch_pvalue=p, adjusted_qvalue=None, evidence='EXPLORATORY_ASSOCIATION' if valid else 'INSUFFICIENT_MATCHED_EVIDENCE',
        uncertainty_note='Overlapping outcomes and market dependence limit iid tests; q-values are exploratory, not causal proof or final validation.',
        discovery_start=str(frame.index[analysis_start]), discovery_end=str(frame.index[-1]),
        hypothesis=f'After this observable pattern, {"bullish" if side == 1 else "bearish"} next-open exposure held at most {program["maximum_holding_sessions"]} sessions will outperform matched research controls after engine costs. Reject on held-out research folds if existing gates fail.',
        falsifier='Nonpositive net returns, insufficient completed trades/coverage, excessive drawdown, instability or failure of existing hard gates.',
        program=program, complexity=complexity)


def discover(frame, policy, rules, search_config, *, llm_response=None):
    """Caller passes ONLY initial research training prefix, never full development."""
    if len(frame) < 80: raise ValueError('Insufficient discovery training prefix')
    seed = rules['development']['random_seed']
    model = Strategy(specification(constant(0)), policy=policy['program'], config=search_config, rules=rules)
    records, status = [], {}
    def add(method, expression, tag, *, mask=None, start=0):
        try:
            if mask is None: mask = model.expression(expression, frame).fillna(0).ne(0)
            row = describe(f'{method}_{tag}', method, expression, frame, mask, policy, rules, seed, analysis_start=start)
            records.append(row)
        except Exception as exc:
            records.append(dict(id=f'{method}_{tag}', method=method, status='REJECTED', error=f'{type(exc).__name__}: {exc}', program=None))
    cap = policy['stage2']['maximum_patterns_per_method']
    methods = policy['stage2']['methods']
    for method in methods:
        before = len(records)
        try:
            if method == 'time_series_motifs':
                values = pd.concat([frame.return_1.shift(i) for i in range(4,-1,-1)], axis=1).dropna()
                cluster = KMeans(n_clusters=cap, random_state=seed, n_init=10).fit(values)
                for k, center in enumerate(cluster.cluster_centers_):
                    distance = {'op':'motif_distance','template':center.tolist()}
                    threshold = float(np.quantile(np.sqrt(np.mean((values-center)**2,axis=1)), .2))
                    add(method, binary('lt',distance,constant(threshold)), str(k))
            elif method == 'matrix_profile_motifs':
                window = 5
                values = np.lib.stride_tricks.sliding_window_view(frame.return_1.to_numpy(),window)
                valid = np.isfinite(values).all(axis=1) & (np.nanstd(values,axis=1) > 1e-12)
                positions = np.flatnonzero(valid)
                values = values[valid]
                normalized = (values-values.mean(axis=1)[:,None])/values.std(axis=1)[:,None]
                # Exact self-join matrix profile with a trivial-match exclusion zone.
                squared = np.maximum(0.,(normalized**2).sum(axis=1)[:,None]+(normalized**2).sum(axis=1)[None,:]-2*normalized@normalized.T)
                squared[np.abs(positions[:,None]-positions[None,:]) < window] = np.inf
                profile = squared.min(axis=1)
                chosen = []
                for index in np.argsort(profile):
                    if not np.isfinite(profile[index]) or any(abs(positions[index]-positions[p]) < window for p in chosen): continue
                    chosen.append(int(index))
                    expression = {'op':'motif_distance','template':normalized[index].tolist(),'normalized':True}
                    distances = np.sqrt(np.mean((normalized-normalized[index])**2,axis=1))
                    add(method,binary('lt',expression,constant(float(np.quantile(distances,.2)))),str(index))
                    if len(chosen) >= cap: break
            elif method in ('anomaly_change_points','anomaly_detection','change_point_detection'):
                threshold = float(frame.return_1.abs().quantile(.9))
                if method != 'change_point_detection':
                    add(method,binary('gt',{'op':'abs','args':[feature('return_1')]},constant(threshold)),'shock')
                # Causal change in trailing return means, no retrospective segmentation.
                fast = {'op':'mean','args':[feature('return_1')],'window':5}
                slow = {'op':'mean','args':[feature('return_1')],'window':20}
                if method != 'anomaly_detection':
                    add(method,binary('gt',binary('subtract',fast,slow),constant(threshold/4)),'transition')
            elif method == 'market_regimes':
                columns = ['momentum_20','volatility_20','volume_ratio_20']
                values = frame[columns].dropna()
                scale = values.std(ddof=0).replace(0,1.)
                mean = values.mean()
                cluster = KMeans(n_clusters=cap, random_state=seed, n_init=10).fit((values-mean)/scale)
                for k, center in enumerate(cluster.cluster_centers_):
                    original = center*scale.to_numpy()+mean.to_numpy()
                    distance = {'op':'cluster_distance','features':columns,'center':original.tolist(),'scale':scale.tolist()}
                    add(method,binary('lt',distance,constant(1.)),str(k))
            elif method == 'sequence_mining':
                sequences = []
                for signs in product((-1,1), repeat=3):
                    nodes = [binary('gt' if side == 1 else 'lt', {'op':'lag','args':[feature('return_1')],'window':lag+1},constant(0)) for lag,side in enumerate(signs)]
                    expression = binary('and',nodes[0],binary('and',nodes[1],nodes[2]))
                    count = int(model.expression(expression,frame).fillna(0).sum())
                    sequences.append((count,signs,expression))
                for _,signs,expression in sorted(sequences,key=lambda x:(-x[0],x[1]))[:cap]: add(method,expression,''.join('u' if s == 1 else 'd' for s in signs))
            elif method == 'symbolic_features':
                invented = binary('divide',feature('momentum_20'),binary('add',feature('atr_fraction'),constant(1e-6)))
                add(method,binary('gt',invented,constant(2.)),'momentum_atr')
                invented = binary('multiply',feature('return_1'),feature('volume_ratio_20'))
                add(method,binary('gt',invented,constant(float(frame.return_1.abs().quantile(.7)))),'price_volume')
            elif method == 'cross_variable_relationships':
                correlation = {'op':'corr','args':[feature('return_1'),feature('spy_return_1')],'window':20}
                divergence = binary('subtract',feature('momentum_20'),feature('spy_momentum_20'))
                add(method,binary('and',binary('lt',correlation,constant(.25)),binary('gt',divergence,constant(0))),'decoupling')
                add(method,binary('and',binary('gt',{'op':'lag','args':[feature('spy_return_1')],'window':1},constant(0)),binary('lt',feature('return_1'),constant(0))),'lagged_market')
            elif method == 'probabilistic_models':
                expression = binary('gt',{'op':'probability','horizon':policy['stage2']['discovery_horizon_sessions']},constant(.25))
                split = int(len(frame)*.7)
                predictive = Strategy(specification(expression),policy=policy['program'],config=search_config,rules=rules).fit(frame.iloc[:split],development_end=frame.index[-1])
                values = predictive.expression(expression,frame).iloc[split:]
                mask = pd.Series(False,index=frame.index)
                mask.loc[values.index] = values.fillna(0).ne(0)
                add(method,expression,'fold_local_probability',mask=mask,start=split)
            elif method == 'program_synthesis':
                # A bounded grammar combines newly invented expressions, not a
                # fixed family name or arbitrary executable source.
                prior = [r for r in records if r.get('program')][:cap]
                for i,row in enumerate(prior):
                    entry = row['program']['bullish'] if row['program']['bullish'] != constant(0) else row['program']['bearish']
                    gate = binary('lt',feature('atr_fraction'),constant(float(frame.atr_fraction.quantile(.8))))
                    add(method,binary('and',entry,gate),str(i))
            elif method == 'llm_hypotheses':
                status[method] = 'WAITING_FOR_ACTUAL_LLM_RESPONSE' if policy['stage2']['llm']['required'] else 'OPTIONAL_NOT_CONNECTED'
                continue
            else: raise ValueError('Unsupported discovery method '+method)
            status[method] = 'EXECUTED' if len(records) > before else 'NO_PATTERNS'
        except Exception as exc:
            status[method] = 'FAILED: '+str(exc)
    tested = [(i,r['exploratory_welch_pvalue']) for i,r in enumerate(records) if r.get('exploratory_welch_pvalue') is not None]
    ordered = sorted(tested,key=lambda x:x[1])
    adjusted = 1.
    for rank in range(len(ordered),0,-1):
        i,p = ordered[rank-1]
        adjusted = min(adjusted,p*len(ordered)/rank)
        records[i]['adjusted_qvalue'] = adjusted
    result = dict(schema_version=1, scope='initial_research_training_prefix_only',
        research_prefix_sha256=hashlib_sha(frame), start=str(frame.index[0]),end=str(frame.index[-1]),
        methods=status, patterns=records, tested_patterns=len(tested),
        multiplicity='Benjamini-Hochberg exploratory q-values across all measured non-LLM hypotheses; all attempts retained')
    result['catalog_sha256'] = fingerprint(result)
    if llm_response is not None:
        response = json.loads(Path(llm_response).read_text())
        if response.get('catalog_sha256') != result['catalog_sha256'] or not all(response.get(k) for k in ('provider','model','created_at','proposals')):
            raise PermissionError('Actual LLM response must identify this exact catalog and its provenance')
        if len(response['proposals']) > cap: raise ValueError('LLM proposal budget exceeded')
        for i,row in enumerate(response['proposals']):
            if not row.get('observation') or not row.get('hypothesis') or not row.get('falsifier'):
                raise ValueError('LLM proposals require observation, hypothesis and falsifier')
            nodes,complexity = validate_program(row['program'],policy['program'])
            # Quantification is computed, never accepted as LLM-supplied numbers.
            expression = row['program']['bullish']
            if expression == constant(0): expression = row['program']['bearish']
            start = 0
            evaluator = model
            if any(node['op'] == 'probability' for node in nodes):
                start = int(len(frame)*.7)
                evaluator = Strategy(row['program'],policy=policy['program'],config=search_config,rules=rules).fit(
                    frame.iloc[:start],development_end=frame.index[-1])
            measured = describe('llm_'+str(i),'llm_hypotheses',expression,frame,
                evaluator.expression(expression,frame).fillna(0).ne(0),policy,rules,seed,analysis_start=start)
            measured.update(program=row['program'], llm_hypothesis=row['hypothesis'], llm_observation=row['observation'],
                            llm_falsifier=row['falsifier'],complexity=complexity, provenance={k:response[k] for k in ('provider','model','created_at')})
            result['patterns'].append(measured)
        result['methods']['llm_hypotheses'] = 'ACTUAL_RESPONSE_COMPILED_AND_MEASURED'
        result['llm_response_sha256'] = fingerprint(response)
        measured = sorted([(i,r['exploratory_welch_pvalue']) for i,r in enumerate(result['patterns'])
                           if r.get('exploratory_welch_pvalue') is not None],key=lambda x:x[1])
        adjusted = 1.
        for rank in range(len(measured),0,-1):
            index,pvalue = measured[rank-1]
            adjusted = min(adjusted,pvalue*len(measured)/rank)
            result['patterns'][index]['adjusted_qvalue'] = adjusted
        result['tested_patterns'] = len(measured)
        result['multiplicity'] = 'Exploratory Benjamini-Hochberg q-values across all measured catalog and LLM hypotheses; dependence caveats retained'
    result['complete_catalog_sha256'] = fingerprint(result)
    return result


def hashlib_sha(frame):
    import hashlib
    return hashlib.sha256(frame.to_csv().encode()).hexdigest()

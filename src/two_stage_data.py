"""Separate research/selection capabilities. No price acquisition or discovery."""
from decimal import Decimal, ROUND_FLOOR
import hashlib
import json
from pathlib import Path
import exchange_calendars as xcals
import pandas as pd
import yaml
from src.backtest import load_rules, validate_data
from src.strategies.common import ROOT, fingerprint, validate_frame
from src.earnings_filter import EarningsFilter
from src.research_exposure import assert_unexposed_cohort


class UniqueKeyLoader(yaml.SafeLoader):
    pass


def unique_mapping(loader,node,deep=False):
    result = {}
    for key_node,value_node in node.value:
        key = loader.construct_object(key_node,deep=deep)
        if key in result: raise ValueError('Duplicate configuration key: '+str(key))
        result[key] = loader.construct_object(value_node,deep=deep)
    return result


UniqueKeyLoader.add_constructor(yaml.resolver.BaseResolver.DEFAULT_MAPPING_TAG,unique_mapping)


def configuration():
    raw = yaml.load((ROOT/'config/two_stage_research.yaml').read_text(),Loader=UniqueKeyLoader)
    rules = load_rules()
    config = normalize_configuration(raw,rules)
    from src.bayesian_research import settings
    settings(config)
    architecture = yaml.load((ROOT/'config/research_architecture.yaml').read_text(),Loader=UniqueKeyLoader)
    if architecture['orchestrators'] != 1 or architecture['invention']['restricted_to_named_families'] is not False or architecture['invention']['allow_evaluation_code_changes'] is not False:
        raise PermissionError('One orchestrator, open invention and fixed evaluation code required')
    if architecture['evidence']['automatic_monitoring_approval'] is not False:
        raise PermissionError('Independent validation cannot automatically approve monitoring')
    comparison = architecture['comparison']
    if comparison['require_stage1_baseline_for_stage2_winner'] is not True or comparison['strict_improvement'] is not True:
        raise PermissionError('Stage 2 must demonstrate incremental value over an executed baseline')
    for name in ('minimum_net_return_improvement','minimum_score_improvement_when_baseline_eligible'):
        if type(comparison[name]) not in (int,float) or not 0 <= comparison[name] < float('inf'):
            raise ValueError('Finite nonnegative incremental-value bounds required')
    config['architecture'] = architecture
    if not 0 < config['selection']['fraction_of_development'] < .5:
        raise ValueError('Reserved selection must be a proper minority of development')
    if not all(config['selection'][k] is True for k in ('gap_from_research_rules','require_clean_reservation_approval','consume_once')):
        raise PermissionError('Clean reservation, embargo and single-use selection required')
    limits=rules['development'].get('two_stage_maximum_evaluations')
    if limits and any(config[s]['maximum_trials']>limits[s] for s in ('stage1','stage2')):
        raise ValueError('Stage evaluation budgets exceed research_rules.yaml')
    if not limits and sum(config[s]['maximum_trials'] for s in ('stage1','stage2'))>rules['development']['maximum_trials']:
        raise ValueError('Combined stage budgets exceed research_rules.yaml')
    if any(type(config[s]['maximum_trials']) is not int or config[s]['maximum_trials'] < 1 for s in ('stage1','stage2')):
        raise ValueError('Positive bounded stage budgets required')
    if config['execution']['activate_monitoring'] is not False:
        raise PermissionError('Automatic monitoring activation forbidden')
    return config, rules


def normalize_configuration(raw,rules):
    """Consume the user's schema without rewriting it or weakening outer rules."""
    if not isinstance(raw,dict): raise ValueError('Mapping YAML configuration required')
    sections = {'research','splits','stage_1_fixed_benchmark','stage_2_autonomous_invention','selection','validation','operations'}
    if set(raw) != sections: raise ValueError('Missing or unknown two-stage configuration sections')
    research,splits,one,two,selection,validation,operations = (raw[k] for k in
        ('research','splits','stage_1_fixed_benchmark','stage_2_autonomous_invention','selection','validation','operations'))
    if splits['development_fraction'] != rules['split']['development_fraction'] or splits['locked_oos_fraction'] != rules['split']['final_oos_fraction']:
        raise PermissionError('Two-stage configuration contradicts original 60/40 split')
    if abs(splits['discovery_fraction_within_development']+splits['selection_fraction_within_development']-1) > 1e-12:
        raise ValueError('Discovery/selection fractions must sum to one')
    if splits['walk_forward_folds_in_discovery'] != rules['development']['folds']:
        raise ValueError('Fold counts contradict research rules')
    required = [splits['require_purge_for_overlapping_labels'],splits['lock_oos_before_stage_1'],
        research['one_stock_at_a_time'],selection['compare_stage_1_and_stage_2'],selection['use_shared_selection_period_once_per_batch'],
        selection['selection_results_not_used_for_revision'],selection['freeze_before_locked_oos'],selection['record_all_search_attempts'],
        one['save_all_trials'],one['create_failure_diagnostics'],two['reject_unsafe_generated_code'],
        two['require_executable_strategy_spec'],two['save_rejected_hypotheses'],*validation.values()]
    if any(v is not True for v in required) or splits['selection_result_visible_to_generators'] is not False:
        raise PermissionError('Missing data-isolation, validation or history-preservation controls')
    if operations['promote_to_monitoring_automatically'] is not False or operations['live_brokerage_orders'] is not False:
        raise PermissionError('Monitoring promotion and brokerage orders forbidden')
    if research['reference_rules'] != 'config/research_rules.yaml': raise ValueError('Unexpected research rules source')
    if operations['github_actions_entrypoint'] != 'python -m src.two_stage_pipeline': raise ValueError('Unsupported pipeline entrypoint')
    for value in (one['max_trials_per_family'],two['max_pattern_candidates'],two['max_hypotheses'],
                  two['max_compiled_strategies'],two['max_trials_per_invented_strategy']):
        if type(value) is not int or value <= 0: raise ValueError('Positive integer research budgets required')
    if type(two['max_refinement_rounds']) is not int or two['max_refinement_rounds'] < 0:
        raise ValueError('Nonnegative refinement budget required')
    if type(two.get('llm_required',True)) is not bool:raise ValueError('Explicit LLM requirement boolean required')
    holdings = two['maximum_holding_days_candidates']
    if not holdings or any(type(v) is not int or not 1 <= v <= 252 for v in holdings):
        raise ValueError('Holding candidates must be bounded positive session counts')
    caps=rules['development'].get('two_stage_maximum_evaluations')
    outer = sum(caps.values()) if caps else rules['development']['maximum_trials']
    first = min(caps['stage1'],one.get('max_evaluations',caps['stage1'])) if caps else min(outer//2,one['max_trials_per_family']*len(one['families']))
    second=min(caps['stage2'],two.get('max_evaluations',caps['stage2'])) if caps else outer-first
    if first < len(one['families']) or outer-first < 1:
        raise ValueError('Outer trial budget cannot cover the configured families and invention')
    aliases = {'matrix_profile_motifs':'matrix_profile_motifs','anomaly_detection':'anomaly_detection',
        'change_point_detection':'change_point_detection','unsupervised_regime_discovery':'market_regimes',
        'temporal_sequence_mining':'sequence_mining','symbolic_feature_synthesis':'symbolic_features',
        'multivariate_interactions':'cross_variable_relationships','probabilistic_prediction':'probabilistic_models'}
    try: methods = [aliases[name] for name in two['pattern_methods']]
    except KeyError as exc: raise ValueError('Unsupported discovery method '+str(exc)) from exc
    methods += ['llm_hypotheses','program_synthesis']
    if not one['enabled'] or not two['enabled'] or two['unrestricted_strategy_family_names'] is not True:
        raise ValueError('Both stages and open strategy-family invention required')
    warnings = []
    if not caps and one['max_trials_per_family']*len(one['families'])+two['max_compiled_strategies']*two['max_trials_per_invented_strategy'] > outer:
        warnings.append(f'Research rules cap all research at {outer} trials: effective Stage 1={first}, Stage 2={outer-first}; configured per-family/per-program values remain upper bounds.')
    if selection['low_evidence_below_completed_trades'] < rules['validation']['low_evidence_below_completed_trades']:
        warnings.append('LOW_EVIDENCE remains below 30 completed trades per research rules; configured 5-trade threshold cannot establish confidence.')
    if research['random_seed'] != rules['development']['random_seed']:
        warnings.append('Research-rules seed takes precedence over the companion seed.')
    return dict(schema_version=1,initial_symbol='AA',symbols=research['symbols'],
        source_configuration=raw,compatibility_warnings=warnings,
        selection=dict(fraction_of_development=splits['selection_fraction_within_development'],gap_from_research_rules=True,
            require_clean_reservation_approval=True,consume_once=True,maximum_finalists_per_stage=1,minimum_signal_coverage=.05),
        stage1=dict(maximum_trials=first,families=one['families'],max_trials_per_family=one['max_trials_per_family'],optional_later=[]),
        stage2=dict(maximum_trials=min(second,two['max_compiled_strategies']*two['max_trials_per_invented_strategy']),
            maximum_refinements_per_hypothesis=two['max_refinement_rounds'],discovery_horizon_sessions=5,
            minimum_pattern_occurrences=5,maximum_patterns_per_method=max(1,two['max_pattern_candidates']//len(methods)),
            maximum_patterns=two['max_pattern_candidates'],maximum_hypotheses=two['max_hypotheses'],
            maximum_compiled=two['max_compiled_strategies'],max_trials_per_invented_strategy=two['max_trials_per_invented_strategy'],
            holding_candidates=holdings,matched_control_exclusion_sessions=5,methods=methods,
            llm=dict(required=two.get('llm_required',True),proposals_file=None,protocol='catalog_bound_json_proposals')),
        program=dict(maximum_nodes=40,maximum_depth=8,maximum_lookback=200,maximum_holding_sessions=max(holdings),
                     model_estimators=32,model_depth=3),
        execution=dict(maximum_minutes_per_stage=30,automatic_oos_after_freeze=False,activate_monitoring=False,
            bayesian=operations.get('bayesian_optimization')))


def partition_plan(total, config, rules):
    if type(total) is not int or total <= 0: raise ValueError('Total session metadata required')
    development = int((Decimal(str(rules['split']['development_fraction']))*total).to_integral_value(rounding=ROUND_FLOOR))
    boundary = int(((Decimal(1)-Decimal(str(config['selection']['fraction_of_development'])))*development).to_integral_value(rounding=ROUND_FLOOR))
    selection = development-boundary
    gap = rules['development']['embargo_sessions']
    research = development-selection-gap
    if research < 80 or selection < 5: raise ValueError('Insufficient two-stage history')
    return dict(research_count=research, gap_count=gap, selection_count=selection,
                development_count=development, selection_position=research+gap,
                oos_position=development, total_session_count=total)


def engine_hashes():
    return {name: hashlib.sha256((ROOT/name).read_bytes()).hexdigest()
            for name in ('src/backtest.py','src/earnings_filter.py','src/performance.py')}


def read_manifest(symbol, config, rules, *, root=ROOT):
    path = Path(root)/'data/two_stage'/symbol/'manifest.json'
    manifest = json.loads(path.read_text())
    required = dict(status='PASS', symbol=symbol, scope='two_stage_development',
        clean_split_approved=True, selection_clean_approved=True,
        selection_previously_used=False, earnings_point_in_time_verified=True)
    if any(manifest.get(k) != v for k, v in required.items()):
        raise PermissionError('Clean research/selection/OOS provenance and PIT earnings approval required')
    assert_unexposed_cohort(manifest,root=root)
    if manifest.get('engine_sha256') != engine_hashes():
        raise PermissionError('Exact approved backtest engine source identifiers required')
    plan = partition_plan(manifest['total_session_count'], config, rules)
    if manifest.get('partition_plan') != plan:
        raise PermissionError('Partition metadata contradicts original 60/40 or reservation policy')
    cal = xcals.get_calendar(rules['data']['exchange_calendar'])
    dates = cal.sessions_in_range(manifest['development_start'], manifest['development_end'])
    if len(dates) != plan['development_count'] or dates[-1] >= pd.Timestamp(manifest['locked_oos_start']):
        raise PermissionError('Original development/OOS boundary mismatch')
    if manifest['selection_start'] != str(dates[plan['selection_position']].date()) or manifest['research_end'] != str(dates[plan['research_count']-1].date()):
        raise PermissionError('Research and selection date boundaries disagree')
    return manifest, plan, dates


def load_partition(symbol, manifest, plan, dates, partition, rules, *, root=ROOT, finalists=None):
    if partition not in ('research','selection'): raise PermissionError('No OOS access in Strategy data loader')
    if partition == 'selection' and not finalists:
        raise PermissionError('Frozen finalists required before selection access')
    if partition == 'selection':
        receipt = Path(root)/'data/two_stage'/symbol/'selection_consumed.json'
        if not receipt.exists() or json.loads(receipt.read_text()).get('finalists_sha256') != fingerprint(finalists):
            raise PermissionError('Matching single-use selection receipt required before opening prices')
    folder = (Path(root)/'data/two_stage'/symbol/partition).resolve()
    frames = {}
    names = ('bars','features','earnings','context_features') if partition == 'selection' else ('bars','features','earnings')
    for name in names:
        entry = manifest['artifacts'][partition][name]
        file = (Path(root)/entry['path']).resolve()
        if not file.is_relative_to(folder): raise PermissionError('Partition path escape forbidden')
        if hashlib.sha256(file.read_bytes()).hexdigest() != entry['sha256']:
            raise ValueError('Partition artifact hash mismatch')
        frames[name] = pd.read_parquet(file)
    expected = dates[:plan['research_count']] if partition == 'research' else dates[plan['selection_position']:]
    if not frames['bars'].index.equals(expected) or not frames['features'].index.equals(expected):
        raise PermissionError('Partition contains forbidden dates or missing sessions')
    validate_data(frames['bars'], rules)
    validate_frame(frames['features'], rules)
    if partition == 'selection':
        context = frames['context_features']
        if not context.index.equals(dates[:plan['selection_position']]):
            raise PermissionError('Selection context must be strictly prior sessions including embargo')
        validate_frame(context, rules)
        if pd.to_datetime(context.signal_timestamp_utc,utc=True).max() >= pd.to_datetime(frames['features'].signal_timestamp_utc,utc=True).min():
            raise PermissionError('Historical context unavailable before first selection decision')
    EarningsFilter(frames['earnings'], xcals.get_calendar(rules['data']['exchange_calendar']), rules, expected, strict=True)
    return frames


def claim_selection(symbol, finalists, *, root=ROOT):
    """Consume before opening any data, even if a later evaluation crashes."""
    if not finalists: raise PermissionError('No frozen finalists')
    receipt = Path(root)/'data/two_stage'/symbol/'selection_consumed.json'
    receipt.parent.mkdir(parents=True, exist_ok=True)
    with receipt.open('x', encoding='utf-8') as stream:
        json.dump({'symbol': symbol, 'status': 'CONSUMED', 'finalists_sha256': fingerprint(finalists)}, stream, indent=2)
    return receipt

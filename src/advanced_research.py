"""P0 fixed-candidate architecture comparison. No OOS reader or search loop."""
from copy import deepcopy
from datetime import datetime, timezone
import hashlib
import json
import traceback
import platform
from importlib.metadata import version
from pathlib import Path
import joblib
import numpy as np
import pandas as pd
import yaml
from src.backtest import load_rules, run_backtest, validate_data
from src.event_labels import price_events, training_event_labels
from src.earnings_filter import EarningsFilter
import exchange_calendars as xcals
from src.probability_calibration import ChronologicalCalibratedForest
from src.strategies import strategy_class
from src.strategies.common import ROOT, fingerprint, signal_frame, validate_frame
from src.strategy_search import (load_approved_development, load_search_config, market_regimes,
    regime_metrics, selection_gate, score_components, robustness_score, write_json)
from src.walk_forward import fold_slices, fold_assignment, verify_development_boundary

P0_FAMILIES = ('event_meta_labeling', 'change_point', 'selective_prediction')
ARCHITECTURES = ('universal', 'stock_specific', 'shared_with_adapters')


def settings():
    policy = yaml.safe_load((ROOT/'config/advanced_research.yaml').read_text())
    sharing = yaml.safe_load((ROOT/'config/model_sharing.yaml').read_text())['model_sharing']
    if tuple(policy['families']) != P0_FAMILIES or policy['phase'] != 'P0':
        raise ValueError('Only priority-ordered P0 families are supported')
    if tuple(sharing['compare_architectures']) != ARCHITECTURES:
        raise ValueError('Compare all three architectures without assuming a winner')
    if not all(sharing['validation'].values()) or sharing['stock_specific']['require_development_only_selection'] is not True:
        raise PermissionError('Chronology, synchronized evaluation and OOS protection are mandatory')
    if policy['search']['enabled'] is not False:
        raise PermissionError('P0 runner evaluates fixed candidates, not an expensive search')
    if any(sharing['advanced_families'][f] is not True for f in P0_FAMILIES):
        raise ValueError('P0 families must be explicitly configured')
    if policy['calibration']['method'] != 'chronological_platt' or policy['events']['ambiguous_bar'] != 'failure':
        raise ValueError('Unsupported P0 calibration or event-label convention')
    return policy, sharing, load_search_config(), load_rules()


def preflight(output_dir):
    """Metadata-only gate: do not partially load one stock before all are approved."""
    policy, sharing, config, rules = settings()
    report = dict(status='BLOCKED', phase='P0', checked_at=datetime.now(timezone.utc).isoformat(),
        oos_rows_loaded=0, market_rows_loaded=0, symbols={}, comparison='NOT_RUN',
        research_rules_sha256=fingerprint(rules), model_sharing_sha256=fingerprint(sharing),
        message='No architecture preference is established before independent validation.')
    for symbol in sharing['symbols']:
        path = ROOT/'data/development'/symbol/'manifest.json'
        reasons = []
        if not path.is_file():
            reasons.append('Missing isolated approved development manifest')
        else:
            try:
                manifest = json.loads(path.read_text())
                required = dict(status='PASS', scope='development_only', symbol=symbol,
                    clean_split_approved=True, earnings_point_in_time_verified=True)
                if any(manifest.get(k) != v for k, v in required.items()):
                    reasons.append('Development, point-in-time earnings or clean split approval missing')
                if manifest.get('backtest_engine_approval', {}).get('approved') is not True:
                    reasons.append('Backtest engine approval missing')
                for name in ('bars', 'features', 'earnings'):
                    item = manifest.get('artifacts', {}).get(name, {})
                    file = (ROOT/item.get('path', '')).resolve()
                    if not file.is_relative_to((ROOT/'data/development'/symbol).resolve()) or not file.is_file() or not item.get('sha256'):
                        reasons.append('Missing or unsafe isolated '+name+' artifact')
            except (ValueError, TypeError) as exc:
                reasons.append(str(exc))
        report['symbols'][symbol] = {'status': 'BLOCKED' if reasons else 'METADATA_READY', 'reasons': reasons, 'manifest': str(path)}
    if all(s['status'] == 'METADATA_READY' for s in report['symbols'].values()):
        report.update(status='METADATA_READY_REQUIRES_ARTIFACT_VALIDATION')
    folder = Path(output_dir)
    folder.mkdir(parents=True, exist_ok=False)
    write_json(folder/'preflight.json', report)
    rows = ['# P0 architecture comparison', '', 'Status: '+report['status'], '',
            'No prices or OOS results were loaded during metadata preflight.', '',
            '| Symbol | Development gate | Issue |', '|---|---|---|']
    rows += [f"| {s} | {r['status']} | {'; '.join(r['reasons']) or 'Artifact validation pending'} |" for s, r in report['symbols'].items()]
    rows += ['', 'Universal, stock-specific and shared-with-adapters performance: NOT EVALUATED.',
             'No per-stock candidate is selected or frozen while the comparison is blocked.']
    (folder/'comparison.md').write_text('\n'.join(rows)+'\n', encoding='utf-8')
    if report['status'] == 'BLOCKED':
        write_json(folder/'walk_forward_report.json', {'status': 'NOT_RUN_DATA_GATES', 'folds': [], 'oos_rows_loaded': 0})
        (folder/'candidates').mkdir()
        for symbol in sharing['symbols']:
            write_json(folder/'candidates'/(symbol+'.json'), {'symbol': symbol, 'status': 'NOT_EVALUATED_DATA_GATES',
                'candidate': None, 'frozen': False, 'oos_evaluated': False})
    return report


def shared_features(features, lookback=20):
    """Five fixed causal dimensionless features; no fitted normalization here."""
    momentum = features.price_close.pct_change(lookback, fill_method=None)
    vol = features.price_close.pct_change(fill_method=None).rolling(lookback).std(ddof=0)
    benchmark = (1+features.spy_return_1).rolling(lookback).apply(np.prod, raw=True)-1
    return pd.DataFrame(dict(normalized_momentum=momentum/(vol*np.sqrt(lookback)).where(vol > 0),
        relative_strength=momentum-benchmark, atr_percent=features.atr_fraction,
        realized_volatility=vol, market_regime=np.sign(features.spy_momentum_20)), index=features.index).replace([np.inf, -np.inf], np.nan)


def synchronized_plan(datasets, rules, config):
    """Verify every original 60% boundary BEFORE intersecting development dates."""
    common = None
    for symbol, data in datasets.items():
        bars, features, manifest = data['bars'], data['features'], data['manifest']
        if manifest.get('synthetic') is not True and any(manifest.get(k) != v for k, v in
                dict(status='PASS', scope='development_only', symbol=symbol, clean_split_approved=True,
                     earnings_point_in_time_verified=True).items()):
            raise PermissionError('Approved development manifest required: '+symbol)
        verify_development_boundary(features.index, rules, total_session_count=manifest['total_session_count'],
            development_end=manifest['development_end'], locked_oos_start=manifest['locked_oos_start'])
        if not bars.index.equals(features.index): raise ValueError('Price/feature alignment: '+symbol)
        validate_data(bars, rules)
        validate_frame(features, rules)
        if data['earnings'].attrs.get('coverage_verified') is not True:
            raise PermissionError('Historical earnings coverage not approved: '+symbol)
        EarningsFilter(data['earnings'], xcals.get_calendar(rules['data']['exchange_calendar']), rules, bars.index, strict=True)
        common = features.index if common is None else common.intersection(features.index)
    if common is None or common.empty:
        raise ValueError('No common development sessions')
    # Never recompute a 60/40 split after joining stocks.
    reference = next(iter(datasets.values()))['features'].reindex(common)
    validate_frame(reference, rules)
    folds = fold_slices(len(common), config, rules)
    audit = []
    for i, (train, val) in enumerate(folds):
        cutoff = min(pd.to_datetime(d['features'].reindex(common).signal_timestamp_utc.iloc[val], utc=True).min() for d in datasets.values())
        if any(pd.to_datetime(d['features'].reindex(common).signal_timestamp_utc.iloc[train], utc=True).max() >= cutoff for d in datasets.values()):
            raise PermissionError('Cross-stock training availability overlaps validation')
        sample = next(iter(datasets.values()))
        audit.append(fold_assignment(sample['bars'].loc[common], sample['features'].loc[common], train, val, i, 0))
    return common, folds, audit


def fixed_candidates(config, rules, policy):
    """One bounded default per priority family; parameters are not optimized."""
    if len(P0_FAMILIES) > min(policy['maximum_candidates'], rules['development']['maximum_trials']):
        raise ValueError('Fixed candidate count exceeds approved budget')
    return [{'family': f, 'parameters': strategy_class(f)(config=config, rules=rules).parameters} for f in P0_FAMILIES]


def directional_labels(features, horizon):
    movement = features.price_close.shift(-horizon)/features.price_close-1
    return np.sign(movement), pd.Series(features.index, index=features.index).shift(-horizon)


def probability_states(probabilities, classes, parameters, primary=None):
    ordered = np.sort(probabilities, axis=1)
    confident = ordered[:, -1] >= parameters['probability_threshold']
    if primary is None:
        margin = ordered[:, -1]-ordered[:, -2]
        accept = confident & (margin >= parameters['minimum_margin']) & (margin > 0)
        return classes[probabilities.argmax(axis=1)]*accept
    # Binary meta confidence must be confidence in class 1, never failure class 0.
    correct = list(classes).index(1)
    return primary*(probabilities[:, correct] >= parameters['probability_threshold'])


def event_holding_states(primary, accepted, horizon):
    """Predeclared exits: rejected event, opposite accepted event or fixed expiry.

    No event means hold, including the accepted signal day for horizon sessions.
    This never exits at a retrospectively profitable intraday barrier touch.
    """
    state = remaining = 0
    output = []
    for event, decision in zip(primary, accepted):
        remaining = max(0, remaining-1)
        if not remaining: state = 0
        if event:
            state = int(decision)
            remaining = horizon if state else 0
        output.append(state)
    return np.asarray(output)


def _fit_fold(candidate, architecture, datasets, common, train, val, policy, rules, config, output):
    family, parameters = candidate['family'], candidate['parameters']
    stocks = sorted(datasets)
    training = {s: datasets[s]['features'].loc[common].iloc[train] for s in stocks}
    context = {s: datasets[s]['features'].loc[common].iloc[:val.start] for s in stocks}
    queries = {s: datasets[s]['features'].loc[common].iloc[val] for s in stocks}
    output.mkdir(parents=True)
    artifacts, signals, models = {}, {}, {}
    calibration_audit = {}
    if family == 'change_point':
        returns = {s: f.price_close.pct_change(fill_method=None).dropna() for s, f in training.items()}
        pooled = pd.concat(list(returns.values()))
        # Shared adapters use each stock's train-only normalization, then one
        # shared CUSUM. Algebraically this can match stock-specific CUSUM.
        standardized = pd.concat([(r-r.mean())/r.std(ddof=0) for r in returns.values()])
        for s in stocks:
            model = strategy_class(family)(parameters, config=config, rules=rules).fit(
                training[s], development_end=common[-1])
            if architecture == 'universal': model.mean, model.scale = float(pooled.mean()), float(pooled.std(ddof=0))
            if architecture == 'shared_with_adapters':
                model.mean = float(returns[s].mean()+returns[s].std(ddof=0)*standardized.mean())
                model.scale = float(returns[s].std(ddof=0)*standardized.std(ddof=0))
            models[s] = model
            signals[s] = model.generate_signals(queries[s], history=context[s])
            pd.testing.assert_frame_equal(signals[s].iloc[:2], model.generate_signals(queries[s].iloc[:2], history=context[s]))
        complexity = len(parameters)*len(stocks) if architecture != 'universal' else len(parameters)
    else:
        xs, ys, ends, labels = {}, {}, {}, {}
        for s in stocks:
            # Rolling features use only this training prefix, not validation rows.
            xs[s] = shared_features(training[s], parameters.get('lookback', 20))
            if family == 'event_meta_labeling':
                y, end, ledger = training_event_labels(training[s], rules,
                    horizon=policy['events']['maximum_label_sessions'], atr_threshold=policy['events']['atr_threshold'])
                ys[s] = y.abs()  # side +/-1 denotes a successful primary event; zero a failure.
                ends[s] = end
                ledger.to_csv(output/(s+'_training_events.csv'), index=False)
            else:
                ys[s], ends[s] = directional_labels(training[s], policy['events']['maximum_label_sessions'])
        groups = [[s] for s in stocks] if architecture == 'stock_specific' else [stocks]
        complexity = 0
        for group in groups:
            model = ChronologicalCalibratedForest(seed=config['search']['random_seed'],
                max_depth=parameters['max_depth'], fraction=policy['calibration']['fraction_of_training'],
                minimum_rows=policy['calibration']['minimum_rows'], adapters=architecture == 'shared_with_adapters')
            model.fit({s: xs[s] for s in group}, {s: ys[s] for s in group}, {s: ends[s] for s in group})
            complexity += model.complexity
            calibration_audit['+'.join(group)] = model.audit
            for s in group:
                models[s] = model
                combined = pd.concat([context[s], queries[s]])
                x = shared_features(combined, parameters.get('lookback', 20)).loc[queries[s].index]
                valid = np.isfinite(x.to_numpy()).all(axis=1)
                score = pd.Series(0., index=x.index)
                primary = price_events(combined, policy['events']['atr_threshold']).loc[x.index] if family == 'event_meta_labeling' else None
                if valid.any():
                    probabilities = model.predict_proba(s, x.loc[valid])
                    pd.testing.assert_frame_equal(x.iloc[:2], shared_features(combined.iloc[:len(context[s])+2], parameters.get('lookback', 20)).iloc[-2:])
                    score.loc[valid] = probability_states(probabilities, model.classes_, parameters,
                        primary.loc[valid].to_numpy() if primary is not None else None)
                    pd.DataFrame(probabilities, index=x.index[valid], columns=[str(c) for c in model.classes_]).to_csv(output/(s+'_calibrated_probabilities.csv'))
                if primary is not None:
                    score.loc[:] = event_holding_states(primary.to_numpy(), score.to_numpy(), policy['events']['maximum_label_sessions'])
                    score.loc[~valid] = 0.
                signals[s] = signal_frame(queries[s], score)
    joblib.dump(models, output/'development_models.joblib')
    write_json(output/'calibration_audit.json', calibration_audit)
    for s in stocks:
        result = run_backtest(datasets[s]['bars'].loc[common].iloc[val], signals[s], datasets[s]['earnings'], rules)
        if result.metadata['provisional']: raise ValueError('Provisional backtests rejected')
        signals[s].to_csv(output/(s+'_signals.csv'))
        result.trades.to_csv(output/(s+'_trades.csv'), index=False)
        result.equity.to_csv(output/(s+'_equity.csv'))
        write_json(output/(s+'_metrics.json'), {'performance': result.summary, 'engine': result.metadata})
        artifacts[s] = {'result': result, 'signals': signals[s], 'regimes': market_regimes(queries[s]),
                        'complexity': complexity, 'signal_coverage': float(signals[s].state.ne('NEUTRAL').mean())}
    return artifacts


def aggregate(folds, config, rules, policy):
    completed = pd.concat([f['result'].trades.loc[f['result'].trades.classification != 'OPEN'] for f in folds], ignore_index=True)
    returns = [f['result'].summary['net_portfolio_return'] for f in folds]
    count = len(completed)
    coverage, _ = regime_metrics(pd.concat([f['regimes'] for f in folds]), completed, pd.concat([f['signals'] for f in folds]), config)
    costs = 0.
    for f in folds:
        trades = f['result'].trades
        if len(trades):
            costs += float((trades.entry_fee+trades.exit_fee+trades.borrow_cost).sum())
            costs += float((trades.entry_qty*(trades.entry_fill_price-trades.entry_price).abs()).sum())
            costs += float((trades.final_shares*(trades.exit_fill_price-trades.exit_price).abs()).fillna(0).sum())
    metric = dict(completed_trades=count, **{k: int(completed.classification.eq(k).sum()) for k in ('SUCCESS','PARTIAL','FAILURE')},
        OPEN=sum(f['result'].summary['OPEN'] for f in folds), success_rate=float(completed.classification.eq('SUCCESS').mean()) if count else 0.,
        average_directional_return=float(completed.directional_return.mean()) if count else 0.,
        mean_net_return=float(np.mean(returns)), max_drawdown=max(abs(f['result'].summary['max_drawdown']) for f in folds),
        fold_instability=float(np.std(returns)), folds_with_completed_trades=sum(f['result'].summary['completed_trades'] > 0 for f in folds),
        positive_validation_folds=sum(r > 0 for r in returns), complexity=max(f['complexity'] for f in folds),
        signal_coverage=float(np.mean([f['signal_coverage'] for f in folds])), trading_costs=costs, fold_net_returns=returns,
        development_evidence='LOW_EVIDENCE' if count < rules['validation']['low_evidence_below_completed_trades'] else 'SAMPLE_THRESHOLD_MET', **coverage)
    reasons = selection_gate(metric, config)
    if metric['signal_coverage'] < policy['selection']['minimum_signal_coverage']: reasons.append('insufficient_signal_coverage')
    metric.update(eligible=not reasons, rejection_reasons=reasons, score=None, score_components=None,
                  locked_oos_qualification='NOT_EVALUATED')
    if not reasons: metric.update(score=robustness_score(metric, config), score_components=score_components(metric, config))
    return metric


def compare(datasets, output_dir, *, policy=None, sharing=None, config=None, rules=None):
    """Evaluate a bounded, predeclared candidate set on synchronized development.

    Direct callers supply approved DEVELOPMENT dictionaries; CLI enforces the
    manifest loader. Synthetic callers must explicitly mark evidence synthetic.
    """
    defaults = settings()
    policy, sharing, config, rules = [provided if provided is not None else default for provided, default in zip((policy, sharing, config, rules), defaults)]
    if set(datasets) != set(sharing['symbols']): raise ValueError('All configured stocks required for equivalent comparison')
    folder = Path(output_dir)
    folder.mkdir(parents=True, exist_ok=False)
    report = dict(status='RUNNING', scope='development_only', oos_rows_loaded=0, phase='P0',
        implementation_version='stockgpt-p0-1', python=platform.python_version(),
        random_seed=config['search']['random_seed'],
        dependencies={name: version(name) for name in ('numpy','pandas','scikit-learn','exchange-calendars','PyYAML','joblib')},
        started_at=datetime.now(timezone.utc).isoformat(), attempts=[], selected={}, independent_validation='NOT_RUN',
        architecture_preference='NOT_ESTABLISHED', research_rules_sha256=fingerprint(rules),
        model_sharing_sha256=fingerprint(sharing), p0_config_sha256=fingerprint(policy), search_config_sha256=fingerprint(config),
        evidence='SYNTHETIC_ENGINEERING_ONLY' if all(d['manifest'].get('synthetic') is True for d in datasets.values()) else 'ACTUAL_APPROVED_DEVELOPMENT')
    report['source_sha256'] = {p.relative_to(ROOT).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
        for directory in ('src', 'research', 'scripts') for p in (ROOT/directory).rglob('*.py')}
    report['data_versions'] = {s: fingerprint(d['manifest']) for s, d in datasets.items()}
    report['development_frame_sha256'] = {s: {name: hashlib.sha256(d[name].to_csv().encode()).hexdigest()
        for name in ('bars', 'features', 'earnings')} for s, d in datasets.items()}
    write_json(folder/'run_config.json', {'policy': policy, 'sharing': sharing, 'search': config, 'rules': rules})
    write_json(folder/'experiment.json', report)
    rows = []
    try:
        common, folds, assignments = synchronized_plan(datasets, rules, config)
        write_json(folder/'synchronized_folds.json', {'sessions': [str(d) for d in common], 'folds': assignments,
            'split_policy': 'Original per-stock 60% verified before intersection; no joined-data re-split'})
        candidates = fixed_candidates(config, rules, policy)
        for architecture in ARCHITECTURES:
            for number, candidate in enumerate(candidates):
                attempt = dict(architecture=architecture, candidate=number, **candidate, status='RUNNING', folds=[])
                report['attempts'].append(attempt)
                destination = folder/architecture/f'trial_{number:03d}'
                destination.mkdir(parents=True)
                write_json(folder/'experiment.json', report)
                try:
                    collected = {s: [] for s in datasets}
                    for i, (training, validation) in enumerate(folds):
                        audit = dict(fold=i, status='RUNNING', training_end=str(common[training.stop-1]),
                            validation_start=str(common[validation.start]), validation_end=str(common[validation.stop-1]),
                            assignment='../../synchronized_folds.json')
                        attempt['folds'].append(audit)
                        write_json(destination/'walk_forward_report.json', attempt)
                        result = _fit_fold(candidate, architecture, datasets, common, training, validation, policy, rules, config, destination/f'fold_{i}')
                        for s, value in result.items(): collected[s].append(value)
                        audit.update(status='COMPLETE', stocks={s: {'performance': v['result'].summary, 'signal_coverage': v['signal_coverage']} for s, v in result.items()})
                        write_json(destination/'walk_forward_report.json', attempt)
                    metrics = {s: aggregate(values, config, rules, policy) for s, values in collected.items()}
                    attempt.update(status='COMPLETE', per_stock=metrics)
                    # Equal-weight independent sleeves, reset at each fold; never
                    # concatenate stock ledgers into an imaginary single account.
                    attempt['pooled'] = dict(completed_trades=sum(m['completed_trades'] for m in metrics.values()),
                        SUCCESS=sum(m['SUCCESS'] for m in metrics.values()), mean_net_return=float(np.mean([m['mean_net_return'] for m in metrics.values()])),
                        aggregation='Equal-weight stock mean of fold-reset portfolio returns; correlated evidence, not independent samples')
                    attempt['pooled'].update({k: sum(m[k] for m in metrics.values()) for k in ('PARTIAL', 'FAILURE', 'OPEN')})
                    attempt['pooled']['trading_costs'] = sum(m['trading_costs'] for m in metrics.values())
                    attempt['pooled']['signal_coverage'] = float(np.mean([m['signal_coverage'] for m in metrics.values()]))
                    attempt['pooled']['max_stock_fold_drawdown'] = max(m['max_drawdown'] for m in metrics.values())
                    n = attempt['pooled']['completed_trades']
                    attempt['pooled']['success_rate'] = attempt['pooled']['SUCCESS']/n if n else None
                    for s, m in metrics.items(): rows.append({'architecture': architecture, 'candidate': number, 'family': candidate['family'], 'symbol': s,
                        **{k: v for k, v in m.items() if not isinstance(v, (dict, list))}, 'rejection_reasons': ';'.join(m['rejection_reasons'])})
                except Exception as exc:
                    attempt.update(status='FAILED', error=f'{type(exc).__name__}: {exc}', traceback=traceback.format_exc())
                    for audit in attempt['folds']:
                        if audit['status'] == 'RUNNING': audit.update(status='FAILED', error=str(exc))
                    # Model failure is retained; missing/invalid essential input is
                    # caught before trials, not silently converted into performance.
                write_json(destination/'walk_forward_report.json', attempt)
                write_json(folder/'experiment.json', report)
        _select(report, datasets, folder)
        pd.DataFrame(rows).to_csv(folder/'comparison.csv', index=False)
        report.update(status='COMPLETE' if rows else 'NO_VALID_EVALUATIONS',
            total_attempted_models=len(report['attempts']), completed_at=datetime.now(timezone.utc).isoformat())
    except BaseException as exc:
        report.update(status='FAIL', error=f'{type(exc).__name__}: {exc}')
        raise
    finally:
        write_json(folder/'experiment.json', report)
    return report


def _select(report, datasets, folder):
    candidates = folder/'candidates'
    candidates.mkdir()
    for architecture in ARCHITECTURES:
        attempts = [a for a in report['attempts'] if a['architecture'] == architecture and a['status'] == 'COMPLETE']
        universal = [a for a in attempts if all(m['eligible'] for m in a['per_stock'].values())]
        universal_best = max(universal, key=lambda a: np.mean([m['score'] for m in a['per_stock'].values()]), default=None)
        for symbol in datasets:
            eligible = [a for a in attempts if a['per_stock'][symbol]['eligible']]
            best = universal_best if architecture == 'universal' else max(eligible, key=lambda a: a['per_stock'][symbol]['score'], default=None)
            selection = dict(symbol=symbol, architecture=architecture, status='NO_VALID_CANDIDATE' if best is None else 'DEVELOPMENT_SELECTED',
                candidate=None if best is None else {'trial': best['candidate'], 'family': best['family'], 'parameters': best['parameters'],
                    'fold_artifacts': str(folder/architecture/f"trial_{best['candidate']:03d}")},
                metrics=None if best is None else best['per_stock'][symbol], oos_evaluated=False, frozen=False,
                random_seed=report['random_seed'], data_version=report['data_versions'][symbol],
                research_rules_sha256=report['research_rules_sha256'], source_sha256=report['source_sha256'],
                note='Development selection only. Freeze a separately refitted artifact and submit to independent Validation Agent before any OOS evaluation.',
                evidence=report['evidence'])
            report['selected'][architecture+'/'+symbol] = selection
            write_json(candidates/(architecture+'_'+symbol+'.json'), selection)

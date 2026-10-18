"""Fold planning and split provenance using development rows and metadata only."""
from decimal import Decimal, ROUND_FLOOR
import numpy as np
import pandas as pd
from src.strategies.common import fingerprint


def verify_development_boundary(index, rules, *, total_session_count, development_end, locked_oos_start=None):
    if type(total_session_count) is not int or total_session_count<=0:
        raise ValueError('Approved total_session_count metadata required; never infer it from prices')
    split = rules['split']
    if split['rounding']!='floor_development_remainder_oos': raise ValueError('Unsupported split rounding')
    expected = int((Decimal(str(split['development_fraction']))*total_session_count).to_integral_value(rounding=ROUND_FLOOR))
    if len(index)!=expected or index.empty or index[-1]!=pd.Timestamp(development_end):
        raise PermissionError('Isolated rows do not match the approved chronological development fraction/end')
    if locked_oos_start is not None and index[-1]>=pd.Timestamp(locked_oos_start):
        raise PermissionError('Development crosses locked OOS boundary')
    return dict(status='VERIFIED_METADATA',development_fraction=split['development_fraction'],
                total_session_count=total_session_count,development_session_count=expected,
                development_start=str(index[0]),development_end=str(index[-1]),
                rounding=split['rounding'],oos_rows_loaded=0)


def fold_slices(n, config, rules):
    count = rules['development']['folds']
    if config['development']['walk_forward_splits']!=count:
        raise ValueError('Search fold count contradicts research_rules.yaml')
    if rules['development']['validation']!='expanding_walk_forward': raise ValueError('Unsupported fold policy')
    gap = rules['development']['embargo_sessions']
    if type(gap) is not int or gap<0: raise ValueError('Nonnegative session gap required')
    first = n//2
    if first-gap<30 or n-first<count*2: raise ValueError('Insufficient development rows')
    boundaries = np.linspace(first,n,count+1,dtype=int)
    return [(slice(0,int(a)-gap),slice(int(a),int(b))) for a,b in zip(boundaries[:-1],boundaries[1:])]


def fold_assignment(bars, features, training, validation, number, horizon):
    """Exact positions and timestamps, including embargo and purged label rows."""
    def rows(selection):
        positions = list(range(*selection.indices(len(features))))
        return [dict(position=p,session=str(features.index[p]),
                     open_timestamp=str(bars.open_timestamp.iloc[p]),close_timestamp=str(bars.close_timestamp.iloc[p]),
                     available_at=str(bars.available_at.iloc[p]),signal_timestamp=str(features.signal_timestamp_utc.iloc[p]))
                for p in positions]
    return dict(fold=number,training_positions=[training.start,training.stop],validation_positions=[validation.start,validation.stop],
                position_convention='zero-based half-open',training=rows(training),validation=rows(validation),
                gap=rows(slice(training.stop,validation.start)),
                purged_label_positions=list(range(max(training.start,training.stop-horizon),training.stop)),
                policy='Train labels use training-only prices; unknown forward-label tail is purged. Gap is context only.',
                rules_unchanged=True)


def initial_report(family, parameters, rules, config):
    return dict(schema_version=1,status='RUNNING',family=family,parameters=parameters,scope='development_only',
                oos_rows_loaded=0,development_fraction=rules['split']['development_fraction'],
                research_rules_sha256=fingerprint(rules),search_config_sha256=fingerprint(config),
                execution_rules_sha256=fingerprint(rules['execution']),earnings_rules_sha256=fingerprint(rules['earnings']),
                minimum_completed_validation_trades=config['development']['minimum_completed_validation_trades'],
                folds=[],metrics=None,initial_search_evidence='NOT_EVALUATED',locked_oos_qualification='NOT_EVALUATED')

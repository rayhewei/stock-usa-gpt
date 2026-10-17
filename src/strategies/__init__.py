"""Development-only strategy modules. Importing never starts a search."""
from importlib import import_module

CORE_FAMILIES = ('trend_following', 'volatility', 'market_regime',
                 'machine_learning', 'rule_discovery', 'hybrid')
EXTENSION_FAMILIES = ('event_meta_labeling', 'change_point', 'adaptive_ensemble',
                     'relative_strength', 'volatility_normalized', 'event_aware',
                     'time_series_foundation', 'selective_prediction')


def strategy_class(family):
    """Explicit opt-in lookup; this registry does not enable Optuna families."""
    if family not in CORE_FAMILIES + EXTENSION_FAMILIES:
        raise ValueError('Unknown strategy family: ' + str(family))
    return import_module('src.strategies.' + family).Strategy


def p0_strategy_class(family):
    """Versioned P0 variants; never replace previously fitted strategy classes."""
    modules = {'event_meta_labeling': 'event_prediction', 'change_point': 'change_point',
               'selective_prediction': 'calibrated_prediction'}
    if family not in modules:
        raise ValueError('Family is outside P0: ' + str(family))
    return import_module('src.strategies.'+modules[family]).Strategy

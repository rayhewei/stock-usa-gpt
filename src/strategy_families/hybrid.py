"""Bounded combinations of causal trend, volatility and fold-local regimes."""
import numpy as np
from . import trend_following,volatility,market_regime
from .common import attach
FAMILY = 'hybrid'


def build_candidate(parameters):
    return {'family':FAMILY,'parameters':dict(parameters)}


def generate_signals(features,parameters,*,training_features=None,training_targets=None,history_features=None,seed=42):
    p=parameters; kwargs={'training_features':training_features,'training_targets':training_targets,'history_features':history_features,'seed':seed}
    if p['method']=='regime_plus_trend':
        trend=trend_following.generate_signals(features,{**p,'method':'ma_crossover'},**kwargs)
        regime=market_regime.generate_signals(features,{**p,'method':'clustering'},**kwargs)
        result=trend.where(trend==regime,'NEUTRAL')
        return attach(result,regime.attrs.get('model'),regime.attrs.get('fit_index'),complexity=regime.attrs['complexity']+4)
    if p['method']=='volatility_plus_momentum':
        vol=volatility.generate_signals(features,{**p,'method':'bollinger_breakout'},**kwargs)
        bull=(vol=='BULLISH')&(features.rsi_14>p['rsi_threshold'])
        bear=(vol=='BEARISH')&(features.rsi_14<100-p['rsi_threshold'])
        result=vol.copy(); result[:]='NEUTRAL'; result.loc[bull]='BULLISH'; result.loc[bear]='BEARISH'
        return attach(result,complexity=7)
    raise ValueError('Unknown hybrid method')

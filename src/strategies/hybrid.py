"""Trend targets confirmed by configured regime and volatility components."""
from copy import deepcopy
from .common import FoldStrategy, signal_frame
from .trend_following import Strategy as Trend
from .volatility import Strategy as Volatility
from .market_regime import Strategy as Regime


class Strategy(FoldStrategy):
    family = 'hybrid'

    def __init__(self, parameters=None, **kwargs):
        supplied = deepcopy(parameters or {})
        nested = {name: supplied.pop(name, None) for name in ('trend', 'volatility', 'regime')}
        super().__init__(supplied, **kwargs)
        flags = self.config['families'][self.family]
        self.require_regime = flags['require_regime_confirmation']
        self.use_volatility = flags['use_volatility_filter']
        component_args = {'config': self.config, 'rules': self.rules}
        self.trend = Trend(nested['trend'], **component_args)
        self.volatility = Volatility(nested['volatility'], **component_args)
        self.regime = Regime(nested['regime'], **component_args)
        self.parameters = {'trend': self.trend.parameters, 'volatility': self.volatility.parameters, 'regime': self.regime.parameters}

    def parameter_ranges(self):
        return {name: component.parameter_ranges() for name, component in [('trend', self.trend), ('volatility', self.volatility), ('regime', self.regime)]}

    def _fit(self, targets, label_end):
        args = {'development_end': self.development_end}
        self.trend.fit(self.history, **args)
        self.volatility.fit(self.history, **args)
        if self.require_regime:
            self.regime.fit(self.history, **args)
            self.fit_index = self.regime.fit_index.copy()

    def generate_signals(self, features, *, history=None):
        self.checked_query(features, history)
        result = self.trend.generate_signals(features, history=history)
        accepted = result.state != 'NEUTRAL'
        if self.require_regime:
            accepted &= self.regime.generate_signals(features, history=history).state == result.state
        if self.use_volatility:
            accepted &= self.volatility.generate_signals(features, history=history).state == result.state
        result.loc[~accepted, 'state'] = 'NEUTRAL'
        return result

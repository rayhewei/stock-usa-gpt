"""Bounded declarative strategy compiler. No eval, exec or arbitrary imports."""
from copy import deepcopy
import hashlib
import json
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from src.strategies.common import FoldStrategy, MODEL_COLUMNS, ROOT, signal_frame, fingerprint

FEATURES = frozenset(MODEL_COLUMNS + ('price_open','price_close','price_high','price_low',
    'rsi_14','atr_fraction','macd','macd_signal','spy_momentum_20','xlb_momentum_20',
    'spy_relative_momentum_20','xlb_relative_momentum_20','trend_regime','gap_fraction','drawdown_60'))
BINARY = frozenset(('add','subtract','multiply','divide','gt','lt','and','or','corr'))
UNARY = frozenset(('abs','negate','lag','mean','std'))


def feature(name): return {'op':'feature','name':name}
def constant(value): return {'op':'constant','value':float(value)}
def binary(op, left, right): return {'op':op,'args':[left,right]}


def validate_program(program, policy):
    if set(program) != {'schema_version','bullish','bearish','exit','mode','maximum_holding_sessions'} or program['schema_version'] != 1:
        raise ValueError('Explicit versioned entry/exit/NEUTRAL program schema required')
    if program['mode'] not in ('target','event'):
        raise ValueError('Unknown state transition mode')
    holding = program['maximum_holding_sessions']
    if type(holding) is not int or not 1 <= holding <= policy['maximum_holding_sessions']:
        raise ValueError('Holding horizon outside configured bounds')
    nodes = []
    def visit(node, depth):
        if not isinstance(node, dict) or depth > policy['maximum_depth']:
            raise ValueError('Invalid or excessively deep expression')
        nodes.append(node)
        op = node.get('op')
        if op == 'feature':
            if set(node) != {'op','name'} or node['name'] not in FEATURES: raise ValueError('Unapproved or future feature')
        elif op == 'constant':
            if set(node) != {'op','value'} or type(node['value']) not in (int,float) or not np.isfinite(node['value']) or abs(node['value']) > 1e6:
                raise ValueError('Bounded finite constant required')
        elif op in BINARY | UNARY:
            count = 2 if op in BINARY else 1
            extra = {'window'} if op in ('lag','mean','std','corr') else set()
            if set(node) != {'op','args'} | extra or not isinstance(node['args'], list) or len(node['args']) != count:
                raise ValueError('Invalid operator arguments')
            if extra:
                window = node['window']
                if type(window) is not int or not (1 if op == 'lag' else 2) <= window <= policy['maximum_lookback']:
                    raise ValueError('Only bounded positive historical windows allowed')
            for child in node['args']: visit(child, depth+1)
        elif op == 'motif_distance':
            if set(node) not in ({'op','template'},{'op','template','normalized'}) or not isinstance(node['template'], list) or not 2 <= len(node['template']) <= min(20, policy['maximum_lookback']):
                raise ValueError('Invalid bounded motif template')
            if 'normalized' in node and type(node['normalized']) is not bool: raise ValueError('Explicit motif normalization flag required')
            if any(type(x) not in (int,float) or not np.isfinite(x) or abs(x) > 100 for x in node['template']):
                raise ValueError('Invalid motif constant')
        elif op == 'cluster_distance':
            if set(node) != {'op','features','center','scale'} or not 1 <= len(node['features']) <= 7 or len(node['center']) != len(node['features']) or len(node['scale']) != len(node['features']):
                raise ValueError('Invalid regime prototype')
            if any(f not in FEATURES for f in node['features']) or not np.isfinite(node['center']).all() or not np.isfinite(node['scale']).all() or min(node['scale']) <= 0:
                raise ValueError('Invalid regime scale or feature')
        elif op == 'probability':
            if set(node) != {'op','horizon'} or type(node['horizon']) is not int or not 1 <= node['horizon'] <= 20:
                raise ValueError('Bounded probabilistic label horizon required')
        else:
            raise ValueError('Unsupported strategy expression: '+str(op))
    for name in ('bullish','bearish','exit'): visit(program[name], 1)
    complexity = len(nodes)+sum(len(n.get('template', []))+len(n.get('center', []))*2 for n in nodes)
    if complexity > policy['maximum_nodes'] or len(json.dumps(program)) > 20000:
        raise ValueError('Strategy program exceeds complexity budget')
    if len({n['horizon'] for n in nodes if n['op'] == 'probability'}) > 1:
        raise ValueError('One fold-local probability model per program permitted')
    return nodes, complexity


class Strategy(FoldStrategy):
    family = 'generated_program'

    def __init__(self, program, *, policy, config=None, rules=None):
        self.program = deepcopy(program)
        self.program_policy = deepcopy(policy)
        self.nodes, self.complexity = validate_program(self.program, self.program_policy)
        if config is None:
            from src.strategies.common import search_settings
            config = search_settings()
        config = deepcopy(config)
        config['families'][self.family] = {'enabled': False}
        super().__init__(config=config, rules=rules)

    def _fit(self, targets, label_end):
        horizons = [n['horizon'] for n in self.nodes if n['op'] == 'probability']
        if horizons:
            horizon = horizons[0]
            target = np.sign(self.history.price_close.shift(-horizon)/self.history.price_close-1)
            ends = pd.Series(self.history.index, index=self.history.index).shift(-horizon)
            x, y = self.training_matrix(target, ends)
            if len(np.unique(y)) < 2: raise ValueError('Probabilistic program requires two matured training classes')
            self.model = RandomForestClassifier(n_estimators=self.program_policy['model_estimators'],
                max_depth=self.program_policy['model_depth'], random_state=self.seed, n_jobs=1).fit(x,y)

    def expression(self, node, frame):
        op = node['op']
        if op == 'feature':
            if node['name'] not in frame: raise ValueError('Missing approved feature '+node['name'])
            return frame[node['name']].astype(float)
        if op == 'constant': return pd.Series(float(node['value']), index=frame.index)
        if op == 'probability':
            x, valid = self.query_matrix(frame)
            result = pd.Series(np.nan, index=frame.index)
            if x is not None:
                p = self.model.predict_proba(x)
                bullish = p[:, list(self.model.classes_).index(1)] if 1 in self.model.classes_ else 0.
                bearish = p[:, list(self.model.classes_).index(-1)] if -1 in self.model.classes_ else 0.
                result.loc[valid] = bullish-bearish
            return result
        if op == 'motif_distance':
            def distance(a):
                if node.get('normalized'):
                    if a.std() <= 1e-12: return np.nan
                    a = (a-a.mean())/a.std()
                return np.sqrt(np.mean((a-node['template'])**2))
            values = frame.return_1.rolling(len(node['template'])).apply(
                distance, raw=True)
            return values
        if op == 'cluster_distance':
            return np.sqrt(((frame[node['features']]-node['center'])/node['scale']).pow(2).mean(axis=1, skipna=False))
        args = [self.expression(child, frame) for child in node['args']]
        a = args[0]
        if op == 'abs': return a.abs()
        if op == 'negate': return -a
        if op == 'lag': return a.shift(node['window'])
        if op == 'mean': return a.rolling(node['window']).mean()
        if op == 'std': return a.rolling(node['window']).std(ddof=0)
        b = args[1]
        valid = a.notna() & b.notna()
        if op == 'add': return a+b
        if op == 'subtract': return a-b
        if op == 'multiply': return a*b
        if op == 'divide': return (a/b.where(b.abs() > 1e-12)).replace([np.inf,-np.inf], np.nan)
        if op == 'gt': return (a > b).astype(float).where(valid)
        if op == 'lt': return (a < b).astype(float).where(valid)
        if op == 'and': return ((a != 0) & (b != 0)).astype(float).where(valid)
        if op == 'or': return ((a != 0) | (b != 0)).astype(float).where(valid)
        if op == 'corr': return a.rolling(node['window']).corr(b)
        raise ValueError('Compiler operator invariant violated')

    def generate_signals(self, features, *, history=None):
        combined = self.checked_query(features, history)
        signals = {name: self.expression(self.program[name], combined).reindex(features.index) for name in ('bullish','bearish','exit')}
        state = age = 0
        result = []
        for date in features.index:
            bull, bear, close = (signals[k].loc[date] for k in ('bullish','bearish','exit'))
            if not all(np.isfinite(x) for x in (bull,bear,close)) or close or (bull and bear):
                state = age = 0
            else:
                desired = 1 if bull else -1 if bear else 0
                if desired and desired != state:
                    state, age = desired, 0
                elif not desired and self.program['mode'] == 'target': state = age = 0
                if state and age >= self.program['maximum_holding_sessions']: state = age = 0
            result.append(state)
            if state: age += 1
        return signal_frame(features, pd.Series(result, index=features.index))

    def metadata(self):
        result = super().metadata()
        result.update(program=self.program, program_sha256=fingerprint(self.program),
                      program_policy=self.program_policy, strategy_complexity=self.complexity)
        return result

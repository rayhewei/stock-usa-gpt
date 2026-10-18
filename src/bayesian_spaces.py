"""Bounded strategy parameters and conservative executable-AST equivalence."""
from copy import deepcopy
import hashlib,importlib.util,json,math
import optuna
from src.strategy_program import validate_program,feature,constant,binary


COMMUTATIVE={'add','multiply','and','or'}


def canonical(node):
    if isinstance(node,list):return [canonical(v) for v in node]
    if not isinstance(node,dict):return node
    result={k:canonical(v) for k,v in node.items()}
    if result.get('op')=='gt':result['op']='lt';result['args'].reverse()
    if result.get('op') in COMMUTATIVE:result['args'].sort(key=lambda x:json.dumps(x,sort_keys=True))
    if result.get('op')=='constant':result['value']=float(result['value'])
    return result


def at(program,path):
    value=program
    for key in path:value=value[key]
    return value


def assign(program,path,value):
    target=program
    for key in path[:-1]:target=target[key]
    target[path[-1]]=value


def automatic_space(program,program_policy,bo):
    space={}
    def visit(node,path,parent_op=None):
        op=node['op']
        if op=='constant' and (parent_op in ('gt','lt') or parent_op in ('add','subtract','multiply','divide') and abs(node['value'])>1e-5):
            radius=max(abs(node['value'])*bo['constant_relative_radius'],bo['constant_absolute_radius'])
            space['/'.join(map(str,path))]=dict(path=path+['value'],type='float',low=max(-1e6,node['value']-radius),high=min(1e6,node['value']+radius))
        if 'window' in node:
            base=node['window'];space['/'.join(map(str,path))+'/window']=dict(path=path+['window'],type='int',low=max(1 if op=='lag' else 2,int(base*.5)),high=min(program_policy['maximum_lookback'],max(base,int(base*1.5))))
        for i,child in enumerate(node.get('args',[])):visit(child,path+['args',i],op)
    for key in ('bullish','bearish','exit'):visit(program[key],[key])
    space['mode']=dict(path=['mode'],type='categorical',choices=['target','event'])
    space['holding']=dict(path=['maximum_holding_sessions'],type='int',low=1,high=program_policy['maximum_holding_sessions'],when={'parameter':'mode','equals':'event'})
    if len(space)>bo['maximum_parameter_dimensions']:raise ValueError('Invented parameter dimension cap exceeded; provide a smaller explicit space')
    return space


def validate_space(program,space,policy,bo):
    validate_program(program,policy)
    if not space or len(space)>bo['maximum_parameter_dimensions']:raise ValueError('Nonempty bounded parameter space required')
    seen=set();paths=set()
    for name,bound in space.items():
        if not isinstance(name,str) or not name:raise ValueError('Parameter names must be nonempty strings')
        if set(bound)-{'path','type','low','high','choices','when','log'}:raise ValueError('Unknown search-space field')
        path=bound['path'];current=at(program,path)
        if not path or tuple(path) in paths:raise ValueError('Duplicate parameter target')
        paths.add(tuple(path))
        if path[-1] not in ('value','window','horizon','maximum_holding_sessions','mode'):raise ValueError('Cannot parameterize evaluation code, features, or arbitrary fields')
        when=bound.get('when')
        if when and (set(when)!={'parameter','equals'} or when['parameter'] not in seen):raise ValueError('Conditions must refer to an earlier bounded parameter')
        if when and (space[when['parameter']]['type']!='categorical' or when['equals'] not in space[when['parameter']]['choices']):raise ValueError('Condition must match an earlier categorical choice')
        if bound['type']=='categorical':
            if path!=['mode'] or not bound.get('choices') or any(v not in ('target','event') for v in bound['choices']):raise ValueError('Only explicit strategy transition modes may be categorical')
            extremes=bound['choices']
        elif bound['type'] in ('int','float'):
            low,high=bound['low'],bound['high']
            if any(type(v) not in (int,float) or not math.isfinite(v) for v in (low,high)) or low>high:raise ValueError('Finite ordered bounds required')
            if bound['type']=='int' and any(type(v) is not int for v in (low,high)):raise ValueError('Integral bounds required')
            if path[-1] in ('window','horizon','maximum_holding_sessions') and bound['type']!='int':raise ValueError('Session windows require integer parameters')
            if bound.get('log') and low<=0:raise ValueError('Log-space lower bound must be positive')
            extremes=[low,high]
        else:raise ValueError('Unsupported parameter distribution')
        for value in extremes:
            candidate=deepcopy(program);assign(candidate,path,value);validate_program(candidate,policy)
        seen.add(name)
    return space


def structure_key(program,space):
    shape=deepcopy(program)
    for bound in space.values():assign(shape,bound['path'],'<'+bound['type']+'>')
    # Numeric literal placeholders are strings only in the fingerprint; they
    # never reach the executable compiler.
    def ordered(node):
        if isinstance(node,list):return [ordered(x) for x in node]
        if not isinstance(node,dict):return node
        result={k:ordered(v) for k,v in node.items()}
        if result.get('op')=='gt':result['op']='lt';result['args'].reverse()
        if result.get('op') in COMMUTATIVE:result['args'].sort(key=lambda x:json.dumps(x,sort_keys=True))
        return result
    return hashlib.sha256(json.dumps(ordered(shape),sort_keys=True).encode()).hexdigest()


def sample_program(trial,program,space,policy):
    candidate=deepcopy(program);values={}
    for name,bound in space.items():
        when=bound.get('when')
        if when and values.get(when['parameter'])!=when['equals']:continue
        kind=bound['type']
        if kind=='categorical':value=trial.suggest_categorical(name,bound['choices'])
        elif kind=='int':value=trial.suggest_int(name,bound['low'],bound['high'],log=bound.get('log',False))
        else:value=trial.suggest_float(name,bound['low'],bound['high'],log=bound.get('log',False))
        assign(candidate,bound['path'],value);values[name]=value
    validate_program(candidate,policy)
    return candidate


def sampler(settings,seed,space=None):
    if settings['optimizer']=='tpe':return optuna.samplers.TPESampler(seed=seed,n_startup_trials=settings['startup_trials'])
    if settings['optimizer']!='gp':raise ValueError('Unknown Bayesian optimizer')
    if not settings.get('gp_justification') or not space or len(space)>settings['gp_max_continuous_dimensions'] or any(v['type']!='float' or v.get('when') for v in space.values()):
        raise ValueError('GP requires justified small, unconditional continuous space')
    if importlib.util.find_spec('torch') is None:raise ImportError('Optional Optuna GP backend requires torch; use TPE or explicitly install the optional backend in the virtual environment')
    return optuna.samplers.GPSampler(seed=seed,n_startup_trials=settings['startup_trials'],deterministic_objective=True)


def refine_hypothesis(feedback):
    """Controlled research-only agent: explicit risk/coverage hypotheses, not hindsight exits."""
    program=deepcopy(feedback['program']);metrics=feedback.get('last_metrics') or {}
    reasons=metrics.get('rejection_reasons',[])
    if 'excessive_drawdown' in reasons or metrics.get('max_drawdown',0)>.15:
        gate=binary('lt',feature('atr_fraction'),constant(.06))
        for side in ('bullish','bearish'):
            if program[side]!=constant(0):program[side]=binary('and',program[side],deepcopy(gate))
        observation='Research diagnostics show drawdown; test an explicit volatility risk filter.'
    else:
        for side in ('bullish','bearish'):
            if program[side]!=constant(0):program[side]=binary('or',program[side],{'op':'lag','window':1,'args':[deepcopy(program[side])]})
        observation='Test whether one-session temporal persistence improves coverage and fold consistency.'
    return [dict(program=program,observation=observation,hypothesis='The new temporal/risk condition improves robustness after costs.',
        falsifier='Reject if development walk-forward evidence fails the unchanged gates.',parent=feedback['structure_id'],provenance='controlled_research_agent_v1')]

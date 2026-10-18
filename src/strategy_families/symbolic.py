"""Bounded symbolic regression/GP fitted exclusively inside a training fold."""
import numpy as np
import pandas as pd
from sklearn.preprocessing import PolynomialFeatures
from sklearn.feature_selection import SelectKBest,f_regression
from sklearn.linear_model import Ridge
from .common import training_arrays,states,attach,MODEL_COLUMNS
FAMILY = 'symbolic'


def build_candidate(parameters):
    return {'family':FAMILY,'parameters':dict(parameters)}


def tree_value(tree,x):
    if isinstance(tree,int): return x[:,tree]
    op,left,right=tree; a=tree_value(left,x); b=tree_value(right,x)
    if op=='+': value=a+b
    elif op=='-': value=a-b
    elif op=='*': value=a*b
    else: value=np.divide(a,b,out=np.zeros_like(a),where=np.abs(b)>1e-8)
    return np.clip(value,-1e6,1e6)


def nodes(tree):
    return 1 if isinstance(tree,int) else 1+nodes(tree[1])+nodes(tree[2])


def random_tree(rng,depth):
    if depth==0 or rng.random()<.25: return int(rng.integers(len(MODEL_COLUMNS)))
    return (str(rng.choice(['+','-','*','/'])),random_tree(rng,depth-1),random_tree(rng,depth-1))


def mutate(tree,rng,depth):
    if depth==0 or isinstance(tree,int) or rng.random()<.3: return random_tree(rng,depth)
    op,left,right=tree
    return (op,mutate(left,rng,depth-1),right) if rng.random()<.5 else (op,left,mutate(right,rng,depth-1))


def generate_signals(features,parameters,*,training_features=None,training_targets=None,history_features=None,seed=42):
    if training_targets is None: raise ValueError('Training labels required')
    x,q,y,valid,scaler,index=training_arrays(features,training_features,training_targets)
    p=parameters; score=pd.Series(np.nan,index=features.index)
    if p['method']=='symbolic_regression':
        library=PolynomialFeatures(degree=p['degree'],include_bias=False).fit(x)
        terms=library.transform(x)
        selector=SelectKBest(f_regression,k=min(p['terms'],terms.shape[1])).fit(terms,y)
        model=Ridge(alpha=p['alpha']).fit(selector.transform(terms),y)
        if valid.any(): score.loc[valid]=model.predict(selector.transform(library.transform(q)))
        fitted={'scaler':scaler,'library':library,'selector':selector,'model':model,
                'equation_terms':library.get_feature_names_out(MODEL_COLUMNS)[selector.get_support()].tolist()}
        complexity=int(selector.get_support().sum())*p['degree']
    elif p['method']=='genetic_programming':
        rng=np.random.default_rng(seed)
        population=[random_tree(rng,p['tree_depth']) for _ in range(p['population'])]
        best=None
        for _ in range(p['generations']):
            ranked=[]
            for tree in population:
                z=tree_value(tree,x)[:,None]
                model=Ridge(alpha=p['alpha']).fit(z,y)
                loss=float(np.mean((model.predict(z)-y)**2))+p['gp_complexity_penalty']*nodes(tree)
                ranked.append((loss,tree,model))
            ranked.sort(key=lambda item:item[0]); best=ranked[0]
            elite=[item[1] for item in ranked[:max(1,len(ranked)//4)]]
            population=list(elite)
            while len(population)<p['population']:
                parent=elite[int(rng.integers(len(elite)))]; child=mutate(parent,rng,p['tree_depth'])
                other=elite[int(rng.integers(len(elite)))]
                if not isinstance(child,int) and not isinstance(other,int) and rng.random()<.5:
                    child=(child[0],child[1],other[2]) # bounded equal-depth subtree crossover
                population.append(child)
        _,tree,model=best
        if valid.any(): score.loc[valid]=model.predict(tree_value(tree,q)[:,None])
        fitted={'scaler':scaler,'tree':tree,'model':model}; complexity=nodes(tree)
    else: raise ValueError('Unknown symbolic method')
    return attach(states(score,p['threshold']),fitted,index,complexity)

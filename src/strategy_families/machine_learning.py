"""Supervised models fitted only on explicit training-fold rows/labels."""
import pandas as pd
from sklearn.ensemble import RandomForestRegressor,GradientBoostingRegressor
from sklearn.feature_selection import SelectKBest,f_regression
from .common import training_arrays,states,attach
FAMILY = 'machine_learning'


def build_candidate(parameters):
    return {'family':FAMILY,'parameters':dict(parameters)}


def generate_signals(features,parameters,*,training_features=None,training_targets=None,history_features=None,seed=42):
    if training_targets is None: raise ValueError('Training labels required')
    x,q,y,valid,scaler,index=training_arrays(features,training_features,training_targets)
    p=parameters; selector=SelectKBest(f_regression,k=p['selected_features']).fit(x,y)
    if p['method']=='random_forest': model=RandomForestRegressor(n_estimators=p['trees'],max_depth=p['depth'],min_samples_leaf=p['min_leaf'],random_state=seed,n_jobs=1)
    elif p['method']=='gradient_boosting': model=GradientBoostingRegressor(n_estimators=p['trees'],max_depth=p['depth'],min_samples_leaf=p['min_leaf'],random_state=seed)
    else: raise ValueError('Unknown ML method')
    model.fit(selector.transform(x),y)
    score=pd.Series(float('nan'),index=features.index)
    if valid.any(): score.loc[valid]=model.predict(selector.transform(q))
    return attach(states(score,p['threshold']),{'scaler':scaler,'selector':selector,'model':model},index,complexity=p['depth']*p['trees'])

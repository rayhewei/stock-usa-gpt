"""Causal family utilities. Learned fits accept training rows only."""
import numpy as np
import pandas as pd
from sklearn.preprocessing import StandardScaler

MODEL_COLUMNS=('return_1','momentum_20','volatility_20','volume_ratio_20','body_fraction','spy_return_1','xlb_return_1')


def validate_features(features):
    if features.empty or features.index.has_duplicates or not features.index.is_monotonic_increasing:
        raise ValueError('Ordered unique historical features required')
    if any('label' in str(c).lower() or 'target' in str(c).lower() or 'future' in str(c).lower() for c in features):
        raise ValueError('Labels/future values cannot be supplied as decision features')


def states(score,threshold=0.,confirmation=1):
    side=pd.Series(np.select([score>threshold,score<-threshold],[1,-1],default=0),index=score.index)
    if confirmation>1:
        side=pd.Series(np.select([side.rolling(confirmation).min()==1,side.rolling(confirmation).max()==-1],[1,-1],default=0),index=score.index)
    return side.map({1:'BULLISH',-1:'BEARISH',0:'NEUTRAL'}).rename('state')


def rolling_inputs(features,training_features=None):
    validate_features(features)
    if training_features is None: return features
    if training_features.index.max()>=features.index.min(): raise ValueError('Training features must precede decision features')
    return pd.concat([training_features,features])


def training_arrays(features,training_features,training_targets=None):
    validate_features(features)
    if training_features is None or training_features.empty: raise ValueError('Training fold required')
    validate_features(training_features)
    if training_features.index.max()>=features.index.min(): raise ValueError('Training/validation overlap')
    train=training_features[list(MODEL_COLUMNS)].replace([np.inf,-np.inf],np.nan)
    mask=train.notna().all(axis=1)
    if training_targets is not None: mask &= training_targets.reindex(train.index).notna()
    train=train.loc[mask]
    if len(train)<20: raise ValueError('Insufficient complete training observations')
    scaler=StandardScaler().fit(train)
    query=features[list(MODEL_COLUMNS)].replace([np.inf,-np.inf],np.nan)
    valid=query.notna().all(axis=1)
    x=scaler.transform(train)
    q=scaler.transform(query.loc[valid]) if valid.any() else np.empty((0,len(MODEL_COLUMNS)))
    y=training_targets.reindex(train.index).to_numpy() if training_targets is not None else None
    return x,q,y,valid,scaler,train.index


def attach(result,model=None,fit_index=None,complexity=1):
    result.attrs['model']=model
    result.attrs['fit_index']=list(fit_index) if fit_index is not None else []
    result.attrs['complexity']=int(complexity)
    return result

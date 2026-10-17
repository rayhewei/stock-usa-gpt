"""Training-only regimes; HMM validation uses forward filtering, never smoothing."""
import numpy as np
import pandas as pd
from scipy.special import logsumexp
from sklearn.cluster import KMeans
from hmmlearn.hmm import GaussianHMM
from .common import training_arrays,states,attach
FAMILY = 'market_regime'


def build_candidate(parameters):
    return {'family':FAMILY,'parameters':dict(parameters)}


def filter_hmm(model,x,alpha=None):
    variance=np.diagonal(model.covars_,axis1=1,axis2=2)
    if (variance<=0).any(): raise ValueError('Invalid HMM covariance')
    log_trans=np.log(np.maximum(model.transmat_,np.finfo(float).tiny))
    results=[]
    for row in x:
        prior=np.log(np.maximum(model.startprob_,np.finfo(float).tiny)) if alpha is None else logsumexp(alpha[:,None]+log_trans,axis=0)
        emission=-.5*(np.log(2*np.pi*variance)+((row-model.means_)**2)/variance).sum(axis=1)
        alpha=prior+emission; alpha-=logsumexp(alpha)
        results.append(np.exp(alpha))
    return np.asarray(results),alpha


def generate_signals(features,parameters,*,training_features=None,training_targets=None,history_features=None,seed=42):
    x,q,_,valid,scaler,index=training_arrays(features,training_features)
    p=parameters; score=pd.Series(np.nan,index=features.index); model=None
    if p['method']=='clustering':
        model=KMeans(n_clusters=p['states'],random_state=seed,n_init=10).fit(x)
        # Current-return emissions provide direction; no future labels used.
        direction=model.cluster_centers_[:,0]
        if valid.any(): score.loc[valid]=direction[model.predict(q)]
    elif p['method']=='hmm':
        model=GaussianHMM(n_components=p['states'],covariance_type='diag',n_iter=p['iterations'],random_state=seed).fit(x)
        history=x
        if history_features is not None:
            if history_features.index.max()>=features.index.min(): raise ValueError('Historical context overlaps decisions')
            from .common import MODEL_COLUMNS
            known=history_features[list(MODEL_COLUMNS)].dropna()
            history=scaler.transform(known)
        _,alpha=filter_hmm(model,history)
        if valid.any():
            posterior,_=filter_hmm(model,q,alpha)
            score.loc[valid]=posterior@model.means_[:,0]
    elif p['method']=='change_point':
        # Online two-sided CUSUM in training-standardized current return units.
        positive=negative=0.; regime=0
        for date,row in zip(features.index[valid],q):
            positive=max(0.,positive+row[0]-p['drift'])
            negative=min(0.,negative+row[0]+p['drift'])
            if positive>p['change_threshold']: regime=1; positive=0.
            elif negative<-p['change_threshold']: regime=-1; negative=0.
            score.loc[date]=regime
    else: raise ValueError('Unknown regime method')
    return attach(states(score,p['threshold']),{'scaler':scaler,'model':model},index,complexity=p['states']**2 if model is not None else 3)

"""Causal trend rules; all windows include only the current/past closes."""
import pandas as pd
from .common import rolling_inputs,states,attach
FAMILY = 'trend_following'


def build_candidate(parameters):
    return {'family':FAMILY,'parameters':dict(parameters)}


def generate_signals(features,parameters,*,training_features=None,training_targets=None,history_features=None,seed=42):
    f=rolling_inputs(features,history_features if history_features is not None else training_features); c=f.price_close
    p=parameters; fast=p['fast']; slow=p['slow']; method=p['method']
    if fast>=slow: raise ValueError('fast must be smaller than slow')
    if method=='ma_crossover': score=c.rolling(fast).mean()/c.rolling(slow).mean()-1
    elif method=='ma_slope': score=c.rolling(slow).mean().pct_change(fast,fill_method=None)
    elif method=='price_breakout':
        upper=f.price_high.shift(1).rolling(slow).max(); lower=f.price_low.shift(1).rolling(slow).min()
        score=pd.Series(0.,index=f.index).mask(c>upper,1.).mask(c<lower,-1.)
    elif method=='adx_filter':
        up=f.price_high.diff(); down=-f.price_low.diff()
        tr=pd.concat([f.price_high-f.price_low,(f.price_high-c.shift()).abs(),(f.price_low-c.shift()).abs()],axis=1).max(axis=1)
        plus=up.where((up>down)&(up>0),0).rolling(fast).sum()/tr.rolling(fast).sum()
        minus=down.where((down>up)&(down>0),0).rolling(fast).sum()/tr.rolling(fast).sum()
        adx=(100*(plus-minus).abs()/(plus+minus)).rolling(fast).mean()
        score=(c.rolling(fast).mean()/c.rolling(slow).mean()-1).where(adx>=p['adx_threshold'],0)
    else: raise ValueError('Unknown trend method')
    return attach(states(score,confirmation=p['confirmation']).reindex(features.index),complexity=4)

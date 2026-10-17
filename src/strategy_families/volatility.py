"""Bollinger/ATR expansion rules using causal rolling estimates."""
import numpy as np
import pandas as pd
from .common import rolling_inputs,states,attach
FAMILY = 'volatility'


def build_candidate(parameters):
    return {'family':FAMILY,'parameters':dict(parameters)}


def generate_signals(features,parameters,*,training_features=None,training_targets=None,history_features=None,seed=42):
    f=rolling_inputs(features,history_features if history_features is not None else training_features); c=f.price_close; p=parameters
    mean=c.rolling(p['window']).mean(); sd=c.rolling(p['window']).std(ddof=0)
    z=(c-mean)/sd.replace(0,np.nan)
    if p['method']=='bollinger_breakout': score=z.where(z.abs()>=p['band_width'],0)
    elif p['method']=='atr_expansion':
        tr=pd.concat([f.price_high-f.price_low,(f.price_high-c.shift()).abs(),(f.price_low-c.shift()).abs()],axis=1).max(axis=1)
        atr=tr.rolling(p['atr_window']).mean()
        score=c.pct_change(p['confirmation'],fill_method=None).where(tr>p['expansion']*atr.shift(1),0)
    elif p['method']=='volatility_squeeze':
        bandwidth=sd/mean
        squeezed=bandwidth.shift(1)<bandwidth.shift(1).rolling(p['window']).median()
        score=z.where(squeezed&(z.abs()>=p['band_width']),0)
    else: raise ValueError('Unknown volatility method')
    return attach(states(score,confirmation=p['confirmation']).reindex(features.index),complexity=5)

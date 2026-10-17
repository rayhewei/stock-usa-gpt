import numpy as np
import pandas as pd


def baseline_ma(data,rules):
    """Fixed MA5/MA20 state; warmup is NEUTRAL, no tuning or fitting."""
    periods=rules['baseline']
    close=data.close
    if data.attrs['adjustment']['mode']=='raw_with_actions':
        close=close*data.split_ratio.cumprod() # causal forward split normalization
    fast=close.rolling(periods['fast_ma'],min_periods=periods['fast_ma']).mean()
    slow=close.rolling(periods['slow_ma'],min_periods=periods['slow_ma']).mean()
    states=np.select([fast>slow,fast<slow],['BULLISH','BEARISH'],default='NEUTRAL')
    return pd.DataFrame({'state':states,'signal_timestamp':pd.to_datetime(data.available_at,utc=True)+pd.Timedelta(nanoseconds=rules['execution']['signal_latency_ns'])},index=data.index)

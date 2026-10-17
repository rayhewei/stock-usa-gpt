"""Causal daily features. Production reads require explicit Data Agent approval."""
import argparse
import hashlib
import json
from pathlib import Path
import numpy as np
import pandas as pd
import exchange_calendars as xcals

VERSION = 'aa-causal-features-v1'
ROOT = Path(__file__).resolve().parents[1]


def as_sessions(frame):
    frame = frame.copy()
    if 'date' in frame:
        frame.index = pd.DatetimeIndex(pd.to_datetime(frame.pop('date')),name='session')
    if not isinstance(frame.index,pd.DatetimeIndex) or frame.index.tz is not None:
        raise ValueError('Use timezone-naive exchange-session dates, not wall-clock timestamps')
    if not frame.index.equals(frame.index.normalize()) or frame.index.has_duplicates or not frame.index.is_monotonic_increasing:
        raise ValueError('Session dates must be unique, normalized and time ordered')
    required = ['open','high','low','close','adjusted_close','volume']
    if frame.empty or not set(required).issubset(frame): raise ValueError('Missing OHLCV columns or empty input')
    values = frame[required].to_numpy(dtype=float)
    if not np.isfinite(values).all() or (frame[required[:-1]]<=0).any().any() or (frame.volume<0).any():
        raise ValueError('Nonfinite, missing or invalid OHLCV')
    if ((frame.low>frame[['open','close']].min(axis=1)) | (frame.high<frame[['open','close']].max(axis=1)) | (frame.low>frame.high)).any():
        raise ValueError('Inconsistent OHLC')
    expected = xcals.get_calendar('XNYS').sessions_in_range(frame.index[0],frame.index[-1])
    if not frame.index.equals(expected): raise ValueError('Missing or non-exchange sessions')
    return frame


def build_features(prices, benchmarks):
    """Pure deterministic calculations; no fit, labels, optimization or future shifts."""
    frame = as_sessions(prices)
    factor = frame.adjusted_close/frame.close
    o,h,l,c = (frame[name]*factor for name in ('open','high','low','close'))
    v = frame.volume
    result = pd.DataFrame(index=frame.index)
    result['return_1'] = c.pct_change(fill_method=None)
    for n in (20,50,200):
        result[f'sma_{n}'] = c.rolling(n,min_periods=n).mean()
        result[f'close_to_sma_{n}'] = c/result[f'sma_{n}']-1
    for n in (5,20): result[f'momentum_{n}'] = c.pct_change(n,fill_method=None)
    ema12 = c.ewm(span=12,adjust=False,min_periods=12).mean()
    ema26 = c.ewm(span=26,adjust=False,min_periods=26).mean()
    result['macd'] = ema12-ema26
    result['macd_signal'] = result.macd.ewm(span=9,adjust=False,min_periods=9).mean()
    result['macd_histogram'] = result.macd-result.macd_signal
    delta = c.diff()
    gain = delta.clip(lower=0).ewm(alpha=1/14,adjust=False,min_periods=14).mean()
    loss = (-delta.clip(upper=0)).ewm(alpha=1/14,adjust=False,min_periods=14).mean()
    result['rsi_14'] = 100-100/(1+gain/loss.replace(0,np.nan))
    result.loc[(loss==0)&(gain>0),'rsi_14'] = 100
    result.loc[(loss==0)&(gain==0),'rsi_14'] = 50
    tr = pd.concat([h-l,(h-c.shift(1)).abs(),(l-c.shift(1)).abs()],axis=1).max(axis=1)
    result['atr_14'] = tr.ewm(alpha=1/14,adjust=False,min_periods=14).mean()
    result['atr_fraction'] = result.atr_14/c
    sd = c.rolling(20,min_periods=20).std(ddof=0)
    result['bb_upper_20'] = result.sma_20+2*sd
    result['bb_lower_20'] = result.sma_20-2*sd
    result['bb_percent_b'] = (c-result.bb_lower_20)/(4*sd).replace(0,np.nan)
    result['bb_bandwidth'] = 4*sd/result.sma_20
    result['volatility_20'] = result.return_1.rolling(20,min_periods=20).std(ddof=1)*np.sqrt(252)
    result['volume_ratio_20'] = v/v.rolling(20,min_periods=20).mean().replace(0,np.nan)
    result['obv'] = (np.sign(c.diff()).fillna(0)*v).cumsum()
    bar_range = (h-l).replace(0,np.nan)
    result['body_fraction'] = (c-o)/bar_range
    result['upper_wick_fraction'] = (h-pd.concat([o,c],axis=1).max(axis=1))/bar_range
    result['lower_wick_fraction'] = (pd.concat([o,c],axis=1).min(axis=1)-l)/bar_range
    result['doji'] = ((c-o).abs()/bar_range<=0.1).astype(float).where(bar_range.notna())
    result['hammer'] = ((result.lower_wick_fraction>=2*result.body_fraction.abs()) &
                        (result.upper_wick_fraction<=result.body_fraction.abs()) &
                        (result.body_fraction.abs()<=0.3)).astype(float).where(bar_range.notna())
    result['gap_fraction'] = o/c.shift(1)-1
    result['drawdown_60'] = c/c.rolling(60,min_periods=60).max()-1
    for symbol in ('SPY','XLB'):
        if symbol not in benchmarks: raise ValueError(f'Missing benchmark {symbol}')
        benchmark = as_sessions(benchmarks[symbol]).reindex(frame.index)
        if benchmark.adjusted_close.isna().any(): raise ValueError(f'Missing aligned benchmark {symbol}')
        b = benchmark.adjusted_close
        r = b.pct_change(fill_method=None)
        prefix = symbol.lower()
        result[prefix+'_return_1'] = r
        result[prefix+'_momentum_20'] = b.pct_change(20,fill_method=None)
        result[prefix+'_relative_momentum_20'] = result.momentum_20-result[prefix+'_momentum_20']
        result[prefix+'_beta_60'] = result.return_1.rolling(60,min_periods=60).cov(r)/r.rolling(60,min_periods=60).var().replace(0,np.nan)
    # Rule-based context features, not trade recommendations or learned regimes.
    result['trend_regime'] = np.select([(c>result.sma_200)&(result.momentum_20>0),
                                       (c<result.sma_200)&(result.momentum_20<0)],[1.,-1.],default=0.)
    result.loc[result.sma_200.isna(),'trend_regime'] = np.nan
    result['volatility_regime_ratio'] = result.volatility_20/result.volatility_20.rolling(126,min_periods=126).median().replace(0,np.nan)
    result = result.replace([np.inf,-np.inf],np.nan)
    cal = xcals.get_calendar('XNYS')
    result['signal_timestamp_utc'] = pd.DatetimeIndex([cal.session_close(s)+pd.Timedelta(nanoseconds=1) for s in frame.index])
    result['earliest_execution_timestamp_utc'] = pd.DatetimeIndex([cal.session_open(cal.next_session(s)) for s in frame.index])
    return result


def approved_inputs(report_path):
    """Reject unapproved data BEFORE reading any price/benchmark Parquet."""
    report = json.loads(Path(report_path).read_text())
    from src.backtest import load_rules
    rules = load_rules()
    if report.get('symbol') not in rules['symbol_scope'] or report.get('status')!='PASS' or report.get('dataset_approved') is not True:
        raise PermissionError('Data Agent PASS and dataset_approved=true required; no price data opened')
    frames = {}
    for symbol in (report['symbol'],*rules['data']['benchmarks']):
        item = report['datasets'][symbol]
        path = (ROOT/item['parquet']).resolve()
        if not path.is_relative_to(ROOT/'data/processed'): raise PermissionError('Unexpected approved dataset path')
        if hashlib.sha256(path.read_bytes()).hexdigest()!=item['parquet_sha256']: raise ValueError('Approved dataset hash mismatch')
        frames[symbol] = pd.read_parquet(path)
    return frames


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--symbol',default='AA')
    parser.add_argument('--data-report',type=Path)
    parser.add_argument('--output',type=Path)
    args = parser.parse_args()
    frames = approved_inputs(args.data_report or ROOT/f'reports/{args.symbol}_data_quality.json')
    if args.symbol not in frames: raise PermissionError('Requested symbol differs from approved data report')
    features = build_features(frames[args.symbol],{s:frames[s] for s in ('SPY','XLB')})
    output = args.output or ROOT/f'data/processed/{args.symbol}_features.parquet'
    output.parent.mkdir(parents=True,exist_ok=True)
    with output.open('xb') as handle: features.to_parquet(handle,index=True)
    print(json.dumps({'version':VERSION,'symbol':args.symbol,'rows':len(features),'output':str(output),'learned_transformations':False}))


if __name__=='__main__': main()

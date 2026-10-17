import hashlib
import json
import math
import statistics
from datetime import datetime, timezone
from pathlib import Path


def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True).encode()).hexdigest()


def write_new(path, value):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open('x', encoding='utf-8') as f:
        json.dump(value, f, indent=2, allow_nan=False)


def validate_rows(rows):
    dates = [r['date'] for r in rows]
    if not rows or dates != sorted(set(dates)):
        raise ValueError('Empty, duplicate or unsorted market data')
    for r in rows:
        datetime.strptime(r['date'], '%Y-%m-%d')
        if any(not math.isfinite(r[k]) or r[k] <= 0 for k in ('open','high','low','close','adjusted_close')):
            raise ValueError('Invalid prices')
        if r['low'] > min(r['open'],r['close']) or r['high'] < max(r['open'],r['close']) or r['low'] > r['high'] or r['volume'] < 0:
            raise ValueError('Invalid OHLCV')


def features(prices, window):
    return [int(i+1 >= window and p > statistics.mean(prices[i+1-window:i+1]))
            for i,p in enumerate(prices)]


def backtest(prices, window, cost_bps):
    signal = features(prices, window)
    return [ (signal[i-2] if i >= 2 else 0)*(prices[i]/prices[i-1]-1)
             - abs(signal[i-1]-(signal[i-2] if i >= 2 else 0))*cost_bps/10000
             for i in range(1,len(prices)) ]


def metrics(returns):
    if not returns:
        raise ValueError('Empty evaluation segment')
    equity = peak = 1.0
    drawdown = 0.0
    for r in returns:
        equity *= 1+r
        peak = max(peak,equity)
        drawdown = min(drawdown,equity/peak-1)
    sd = statistics.stdev(returns) if len(returns)>1 else 0
    return {'bars':len(returns),'total_return':equity-1,'max_drawdown':drawdown,
            'sharpe_zero_rf':statistics.mean(returns)/sd*math.sqrt(252) if sd else 0}


def now():
    return datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')

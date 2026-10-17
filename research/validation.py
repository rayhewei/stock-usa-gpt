"""Independent scalar implementation. Does not import strategy or backtest code."""
import math


def recompute(prices, window, cost_bps):
    result = []
    previous = 0
    for i in range(1, len(prices)):
        # The target for close i is based only on closes through i-1.
        known = prices[max(0, i-window):i]
        position = int(len(known) == window and prices[i-1] > sum(known)/window)
        # Conservative extra bar delay: close signal executes at next close;
        # this position earns the following close-to-close return.
        result.append(previous * (prices[i]/prices[i-1]-1)
                      - abs(position-previous)*cost_bps/10000)
        previous = position
    return result


def compare(actual, expected):
    if len(actual) != len(expected) or any(
        not math.isfinite(a) or not math.isfinite(b) or abs(a-b) > 1e-12 for a,b in zip(actual, expected)
    ):
        raise ValueError('Independent return reconciliation failed')

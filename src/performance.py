"""Trade classification and portfolio summaries; no parameter selection."""
from decimal import Decimal
from math import sqrt
from statistics import NormalDist
import pandas as pd


def directional_return(entry, exit_price, side, split_factor=1):
    entry,exit_price,factor = map(lambda x:Decimal(str(x)),(entry,exit_price,split_factor))
    if entry<=0 or exit_price<=0 or factor<=0: raise ValueError('Positive prices and split factor required')
    if side=='BULLISH': return exit_price*factor/entry-1
    if side=='BEARISH': return entry/(exit_price*factor)-1
    raise ValueError('Unknown trade direction')


def classify_trade(entry,exit_price,side,rules,split_factor=1):
    if exit_price is None: return 'OPEN'
    value=directional_return(entry,exit_price,side,split_factor)
    c=rules['classification']
    return 'SUCCESS' if value>=Decimal(str(c['success_min_directional_move'])) else 'PARTIAL' if value>=Decimal(str(c['partial_min_directional_move'])) else 'FAILURE'


def summarize(trades,equity,rules):
    completed=trades[trades.classification!='OPEN'] if len(trades) else trades
    counts={name:int((trades.classification==name).sum()) if len(trades) else 0 for name in ('SUCCESS','PARTIAL','FAILURE','OPEN')}
    n=len(completed)
    successes=counts['SUCCESS']
    interval=None
    if n:
        z=NormalDist().inv_cdf((1+rules['validation']['confidence_level'])/2)
        p=successes/n
        center=(p+z*z/(2*n))/(1+z*z/n)
        radius=z*sqrt(p*(1-p)/n+z*z/(4*n*n))/(1+z*z/n)
        interval=[max(0.,center-radius),min(1.,center+radius)]
    initial=rules['execution']['initial_capital']
    curve=pd.Series([initial]+equity.equity.tolist())
    return {'completed_trades':n,**counts,'completed_success_rate':successes/n if n else None,
            'average_directional_return':float(completed.directional_return.mean()) if n else None,
            'average_completed_net_pnl':float(completed.net_pnl.mean()) if n else None,
            'average_completed_net_return_on_entry_notional':float(completed.net_return_on_entry_notional.mean()) if n and 'net_return_on_entry_notional' in completed else None,
            'final_equity':float(curve.iloc[-1]),'net_portfolio_return':float(curve.iloc[-1]/initial-1),
            'max_drawdown':float((curve/curve.cummax()-1).min()),
            'success_rate_wilson_interval':interval,'confidence_level':rules['validation']['confidence_level'],
            'evidence':'LOW_EVIDENCE' if n<rules['validation']['low_evidence_below_completed_trades'] else 'SAMPLE_THRESHOLD_MET',
            'historical_filter_met':bool(n and successes==n),
            'qualification_note':'Historical filter only; not independent validation or future guarantee'}

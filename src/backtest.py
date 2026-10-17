"""Deterministic single-symbol, one-position, fractional-share research engine."""
from dataclasses import dataclass
from pathlib import Path
import hashlib
import json
import math
import numpy as np
import pandas as pd
import yaml
import exchange_calendars as xcals
from .earnings_filter import EarningsFilter,aware
from .performance import classify_trade,directional_return,summarize

VERSION='stockgpt-backtest-v1'
ROOT=Path(__file__).resolve().parents[1]


def load_rules(path=ROOT/'config/research_rules.yaml'):
    rules=yaml.safe_load(Path(path).read_text())
    e=rules['execution']
    for name in ('transaction_cost_bps_each_side','slippage_bps_each_side','annual_short_borrow_rate'):
        if not math.isfinite(e[name]) or e[name]<0: raise ValueError('Invalid cost configuration')
    if e['slippage_bps_each_side']>=10000 or not 0<e['allocation_fraction']<=1 or e['initial_capital']<=0 or e['borrow_day_count']<=0:
        raise ValueError('Invalid execution configuration')
    supported={'missing_open':'reject','earliest_fill':'next_session_open','cash_interest_rate':0,
               'short_proceeds':'restricted_no_interest_no_reinvestment','final_position':'OPEN_marked_at_final_close',
               'raw_action_order':'split_then_dividend_then_exit_then_entry','insolvency':'fail'}
    if any(e[key]!=value for key,value in supported.items()): raise ValueError('Unsupported execution policy')
    earnings_policies={'full_session_rule':'open_at_or_after_announcement',
                      'applicable_session':'announcement_session_unless_after_close_or_nontrading_then_next',
                      'forced_exit':'preceding_applicable_session_open',
                      'existing_positions':'exit_by_preceding_applicable_session_open'}
    if any(rules['earnings'][key]!=value for key,value in earnings_policies.items()): raise ValueError('Unsupported earnings policy')
    if rules['earnings']['sessions_after']<3 or rules['earnings']['sessions_before']<1:
        raise ValueError('Earnings policy requires at least three full post-announcement sessions')
    if not 0<rules['classification']['partial_min_directional_move']<rules['classification']['success_min_directional_move']:
        raise ValueError('Invalid classification thresholds')
    if not math.isclose(rules['split']['development_fraction']+rules['split']['final_oos_fraction'],1): raise ValueError('Invalid split fractions')
    return rules


def validate_data(data,rules):
    d=data.copy()
    required={'open','high','low','close','volume','open_timestamp','close_timestamp','available_at','split_ratio','dividend'}
    if d.empty or not required.issubset(d.columns): raise ValueError('Missing required bar columns or empty data')
    if not isinstance(d.index,pd.DatetimeIndex) or d.index.tz is not None or not d.index.equals(d.index.normalize()):
        raise ValueError('Index must contain timezone-naive exchange-session dates')
    if d.index.has_duplicates or not d.index.is_monotonic_increasing: raise ValueError('Duplicate or non-monotonic dates')
    cal=xcals.get_calendar(rules['data']['exchange_calendar'])
    if not d.index.equals(cal.sessions_in_range(d.index[0],d.index[-1])): raise ValueError('Missing trading session or holiday bar')
    nums=d[['open','high','low','close','volume','split_ratio','dividend']].to_numpy(dtype=float)
    if not np.isfinite(nums).all() or (d[['open','high','low','close','split_ratio']]<=0).any().any() or (d[['volume','dividend']]<0).any().any():
        raise ValueError('Invalid or missing opening/OHLC/action values')
    if ((d.low>d[['open','close']].min(axis=1)) | (d.high<d[['open','close']].max(axis=1)) | (d.low>d.high)).any(): raise ValueError('Invalid OHLC consistency')
    for name in ('open_timestamp','close_timestamp','available_at'):
        d[name]=pd.DatetimeIndex([aware(x) for x in d[name]])
        if not d[name].is_monotonic_increasing or d[name].duplicated().any(): raise ValueError('Non-monotonic bar timestamps')
    for session,row in d.iterrows():
        if row.open_timestamp!=cal.session_open(session) or row.close_timestamp!=cal.session_close(session): raise ValueError('Exchange timezone/calendar timestamp mismatch')
        if row.available_at<row.close_timestamp: raise ValueError('Daily OHLCV cannot be available before close')
    adjustment=d.attrs.get('adjustment',{})
    if not adjustment.get('source') or adjustment.get('mode') not in ('raw_with_actions','total_return_adjusted'):
        raise ValueError('Documented corporate-action price basis required')
    if adjustment.get('other_corporate_actions'):
        raise ValueError('Unsupported corporate actions require upstream adjustment approval')
    if adjustment['mode']=='total_return_adjusted' and ((d.split_ratio!=1).any() or (d.dividend!=0).any()):
        raise ValueError('Adjusted prices plus cash actions would double-count corporate actions')
    return d,cal


def development_view(data,rules):
    """Return only development rows; OOS is represented by identifiers, not results."""
    cut=math.floor(len(data)*rules['split']['development_fraction'])
    if cut<1 or cut>=len(data): raise ValueError('Insufficient rows for split')
    return data.iloc[:cut].copy(),{'development_rows':cut,'locked_oos_rows':len(data)-cut,
                                 'development_end':str(data.index[cut-1].date()),'locked_oos_start':str(data.index[cut].date()),
                                 'oos_evaluated':False}


@dataclass
class BacktestResult:
    trades: pd.DataFrame
    equity: pd.DataFrame
    signals: pd.DataFrame
    summary: dict
    metadata: dict


def run_backtest(data,signals,earnings,rules,provisional=False):
    d,cal=validate_data(data,rules)
    s=signals.copy()
    if not s.index.equals(d.index) or not {'state','signal_timestamp'}.issubset(s.columns): raise ValueError('Signals must align exactly to sessions')
    if not s.state.isin(['BULLISH','BEARISH','NEUTRAL']).all(): raise ValueError('Invalid signal state')
    s['signal_timestamp']=pd.DatetimeIndex([aware(t) for t in s.signal_timestamp])
    if not s.signal_timestamp.is_monotonic_increasing: raise ValueError('Non-monotonic signal timestamps')
    for i,(_,row) in enumerate(d.iterrows()):
        if s.signal_timestamp.iloc[i]<=row.close_timestamp or s.signal_timestamp.iloc[i]<row.available_at: raise ValueError('Signal precedes available closing data')
        if i+1<len(d) and s.signal_timestamp.iloc[i]>=d.open_timestamp.iloc[i+1]: raise ValueError('Signal not available before next eligible open')
    strict=rules['earnings']['strict_point_in_time'] and not provisional
    ef=EarningsFilter(earnings,cal,rules,d.index,strict)
    e=rules['execution']; fee=e['transaction_cost_bps_each_side']/10000; slip=e['slippage_bps_each_side']/10000
    cash=float(e['initial_capital']); position=None; trades=[]; curve=[]; history=[]

    def borrow(price,seconds):
        nonlocal cash
        if position and position['side']=='BEARISH':
            cost=abs(position['qty'])*price*e['annual_short_borrow_rate']*seconds/(e['borrow_day_count']*24*60*60)
            cash-=cost; position['borrow_cost']+=cost

    def ledger(exit_row=None,reason=None,exit_fill=None,exit_fee=0):
        p=position
        closed=exit_row is not None
        mark=exit_row['open'] if closed else d.close.iloc[-1]
        fill=exit_fill if closed else mark
        direction=1 if p['side']=='BULLISH' else -1
        net=direction*(abs(p['qty'])*fill-p['entry_qty']*p['entry_fill_price'])+p['dividend_cash']-p['entry_fee']-exit_fee-p['borrow_cost']
        return {**{k:v for k,v in p.items() if k!='qty'},'exit_timestamp':exit_row.open_timestamp if closed else pd.NaT,
                'exit_price':mark if closed else None,'exit_fill_price':exit_fill,'exit_fee':exit_fee,
                'exit_reason':reason if closed else 'END_OF_SAMPLE_OPEN','final_shares':abs(p['qty']),
                'directional_return':float(directional_return(p['entry_price'],mark,p['side'],p['split_factor'])) if closed else None,
                'classification':classify_trade(p['entry_price'],mark if closed else None,p['side'],rules,p['split_factor']),
                'net_pnl':net if closed else None,'unrealized_net_pnl':net if not closed else None,
                'entry_notional':p['entry_qty']*p['entry_fill_price'],
                'net_return_on_entry_notional':net/(p['entry_qty']*p['entry_fill_price']) if closed else None,
                'mark_timestamp':exit_row.open_timestamp if closed else d.close_timestamp.iloc[-1]}

    for i,(session,row) in enumerate(d.iterrows()):
        if i and position:
            borrow(d.close.iloc[i-1],(row.open_timestamp-d.close_timestamp.iloc[i-1]).total_seconds())
        if position and d.attrs['adjustment']['mode']=='raw_with_actions':
            position['qty']*=row.split_ratio; position['split_factor']*=row.split_ratio
            dividend=position['qty']*row.dividend
            cash+=dividend; position['dividend_cash']+=dividend
        target=s.state.iloc[i-1] if i else 'NEUTRAL'
        decision=s.signal_timestamp.iloc[i-1] if i else row.open_timestamp-pd.Timedelta(nanoseconds=e['signal_latency_ns'])
        blackout,forced=ef.restrictions(session,decision)
        if position and (forced or target!=position['side']):
            qty=position['qty']; fill=row.open*(1-slip if qty>0 else 1+slip)
            exit_fee=abs(qty)*fill*fee
            cash+=qty*fill-exit_fee
            trades.append(ledger(row,'EARNINGS' if forced else 'SIGNAL',fill,exit_fee)); position=None
        if position is None and target!='NEUTRAL' and not blackout and not forced:
            direction=1 if target=='BULLISH' else -1
            fill=row.open*(1+slip if direction>0 else 1-slip)
            qty=cash*e['allocation_fraction']/(fill*(1+fee))
            if qty<=0: raise ValueError('Insolvent portfolio')
            entry_fee=qty*fill*fee
            cash-=direction*qty*fill+entry_fee
            position={'side':target,'qty':direction*qty,'entry_qty':qty,'entry_timestamp':row.open_timestamp,
                      'entry_signal_timestamp':decision,'entry_price':row.open,'entry_fill_price':fill,
                      'entry_fee':entry_fee,'borrow_cost':0.,'dividend_cash':0.,'split_factor':1.}
        if position:
            borrow(row.close,(row.close_timestamp-row.open_timestamp).total_seconds())
        equity=cash+(position['qty']*row.close if position else 0)
        if not math.isfinite(equity) or equity<=0: raise ValueError('Portfolio insolvency or nonfinite equity')
        curve.append({'session':session,'equity':equity,'cash':cash,'signed_shares':position['qty'] if position else 0})
        history.append({'session':session,'state':s.state.iloc[i],'signal_timestamp':s.signal_timestamp.iloc[i],
                        'processed_prior_state':target,'blackout':blackout,'forced_exit':forced,
                        'position_after_open':position['side'] if position else 'NEUTRAL'})
    if position: trades.append(ledger())
    columns=['side','entry_qty','entry_timestamp','entry_signal_timestamp','entry_price','entry_fill_price','entry_fee','borrow_cost','dividend_cash','split_factor',
             'exit_timestamp','exit_price','exit_fill_price','exit_fee','exit_reason','final_shares','directional_return','classification','net_pnl','unrealized_net_pnl','entry_notional','net_return_on_entry_notional','mark_timestamp']
    trade_frame=pd.DataFrame(trades,columns=columns); equity_frame=pd.DataFrame(curve)
    meta={'engine_version':VERSION,'configuration_sha256':hashlib.sha256(json.dumps(rules,sort_keys=True).encode()).hexdigest(),
          'provisional':not strict or bool(ef.warnings),'warnings':ef.warnings,'adjustment':d.attrs['adjustment'],
          'short_accounting':'Restricted proceeds; one position, no reinvestment/interest; signed shares, dividend liabilities and actual calendar-time borrow accrual',
          'signal_trust_boundary':'Supplied signal content cannot be proven causal by the engine; timestamps and baseline prefix invariance are checked'}
    return BacktestResult(trade_frame,equity_frame,pd.DataFrame(history),summarize(trade_frame,equity_frame,rules),meta)

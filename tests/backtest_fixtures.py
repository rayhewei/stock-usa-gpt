"""Explicitly synthetic market bars for engineering tests; never market evidence."""
import copy
import pandas as pd
import exchange_calendars as xcals
from src.backtest import load_rules


def rules_zero_cost():
    rules=copy.deepcopy(load_rules())
    for key in ('transaction_cost_bps_each_side','slippage_bps_each_side','annual_short_borrow_rate'): rules['execution'][key]=0
    return rules


def bars(opens=None,n=10,start='2024-01-02'):
    cal=xcals.get_calendar('XNYS')
    sessions=cal.sessions_in_range(start,pd.Timestamp(start)+pd.Timedelta(days=3*(len(opens) if opens is not None else n)))[:len(opens) if opens is not None else n]
    values=opens if opens is not None else [100.]*len(sessions)
    frame=pd.DataFrame({'open':values,'high':[p*1.01 for p in values],'low':[p*0.99 for p in values],
                        'close':values,'volume':1000.,'split_ratio':1.,'dividend':0.,
                        'open_timestamp':[cal.session_open(s) for s in sessions],
                        'close_timestamp':[cal.session_close(s) for s in sessions],
                        'available_at':[cal.session_close(s) for s in sessions]},index=sessions)
    frame.attrs['adjustment']={'mode':'raw_with_actions','source':'SYNTHETIC known-input engineering fixture'}
    return frame


def signals(frame,states):
    return pd.DataFrame({'state':states,'signal_timestamp':frame.available_at+pd.Timedelta(nanoseconds=1)},index=frame.index)


def events(rows=None,verified=True):
    frame=pd.DataFrame(rows or [],columns=['event_id','announcement_timestamp','known_at','source'])
    frame.attrs['coverage_verified']=verified
    return frame

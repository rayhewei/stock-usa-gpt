import numpy as np
import pandas as pd
import pytest
from src.backtest import run_backtest,load_rules
from tests.backtest_fixtures import bars,signals,events,rules_zero_cost


def test_next_open_not_same_day_open():
    d=bars([100,110,120])
    r=run_backtest(d,signals(d,['BULLISH','NEUTRAL','NEUTRAL']),events(),rules_zero_cost())
    t=r.trades.iloc[0]
    assert t.entry_price==110 and t.exit_price==120
    assert t.entry_timestamp==d.open_timestamp.iloc[1]
    assert t.entry_timestamp>t.entry_signal_timestamp


def test_reversal_exits_before_entry_at_same_open():
    d=bars([100,100,110,100,90])
    r=run_backtest(d,signals(d,['BULLISH','BEARISH','NEUTRAL','BULLISH','NEUTRAL']),events(),rules_zero_cost())
    assert r.trades.side.tolist()==['BULLISH','BEARISH','BULLISH']
    assert r.trades.classification.iloc[-1]=='OPEN'
    assert r.trades.exit_timestamp.iloc[0]==r.trades.entry_timestamp.iloc[1]
    assert r.trades.entry_timestamp.iloc[1]==d.open_timestamp.iloc[2]


def test_final_bar_open_is_not_fabricated_exit():
    d=bars(n=3)
    r=run_backtest(d,signals(d,['NEUTRAL','BULLISH','NEUTRAL']),events(),rules_zero_cost())
    t=r.trades.iloc[0]
    assert t.classification=='OPEN' and pd.isna(t.exit_price) and pd.isna(t.exit_timestamp)
    assert r.summary['completed_trades']==0 and r.summary['OPEN']==1


@pytest.mark.parametrize('damage', ['missing_column','duplicate','unsorted','missing_open','bad_high','missing_session','bad_timestamp','no_adjustment'])
def test_bad_inputs_rejected(damage):
    d=bars(n=6)
    if damage=='missing_column': d=d.drop(columns='volume')
    elif damage=='duplicate': d=pd.concat([d,d.iloc[[-1]]])
    elif damage=='unsorted': d=d.iloc[::-1]
    elif damage=='missing_open': d.loc[d.index[2],'open']=np.nan
    elif damage=='bad_high': d.loc[d.index[2],'high']=1
    elif damage=='missing_session': d=d.drop(index=d.index[2])
    elif damage=='bad_timestamp': d.loc[d.index[2],'available_at']=d.available_at.iloc[0]
    else: d.attrs={}
    with pytest.raises(ValueError): run_backtest(d,signals(d,['NEUTRAL']*len(d)),events(),rules_zero_cost())


def test_short_reciprocal_direction_separate_from_cash_pnl():
    d=bars([100,115,100])
    r=run_backtest(d,signals(d,['BEARISH','NEUTRAL','NEUTRAL']),events(),rules_zero_cost())
    t=r.trades.iloc[0]
    assert t.directional_return==pytest.approx(.15) and t.classification=='SUCCESS'
    assert t.net_pnl==pytest.approx(t.entry_qty*15)
    assert t.net_pnl/(t.entry_qty*115)==pytest.approx(15/115)


def test_costs_borrow_and_cash_ledger_reconcile():
    d=bars([100,100,90,95,96],start='2024-01-11')
    r=run_backtest(d,signals(d,['BEARISH','BEARISH','BULLISH','NEUTRAL','NEUTRAL']),events(),load_rules())
    closed=r.trades[r.trades.classification!='OPEN']
    assert closed.borrow_cost.iloc[0]>0
    for _,t in closed.iterrows():
        side=1 if t.side=='BULLISH' else -1
        expected=side*(t.final_shares*t.exit_fill_price-t.entry_qty*t.entry_fill_price)+t.dividend_cash-t.entry_fee-t.exit_fee-t.borrow_cost
        assert t.net_pnl==pytest.approx(expected)
    assert r.equity.equity.iloc[-1]==pytest.approx(load_rules()['execution']['initial_capital']+closed.net_pnl.sum())


def test_split_and_dividend_long_accounting():
    d=bars([100,100,49,49])
    d.loc[d.index[2],'split_ratio']=2
    d.loc[d.index[2],'dividend']=1
    r=run_backtest(d,signals(d,['BULLISH','BULLISH','NEUTRAL','NEUTRAL']),events(),rules_zero_cost())
    t=r.trades.iloc[0]
    assert t.final_shares==2*t.entry_qty and t.split_factor==2
    assert t.directional_return==pytest.approx(-.02)
    assert t.net_pnl==pytest.approx(0)


def test_short_dividend_liability_and_split():
    d=bars([100,100,49,49])
    d.loc[d.index[2],'split_ratio']=2
    d.loc[d.index[2],'dividend']=1
    r=run_backtest(d,signals(d,['BEARISH','BEARISH','NEUTRAL','NEUTRAL']),events(),rules_zero_cost())
    assert r.trades.dividend_cash.iloc[0]<0
    assert r.trades.net_pnl.iloc[0]==pytest.approx(0)


def test_adjustment_double_count_rejected():
    d=bars(n=4)
    d.attrs['adjustment']['mode']='total_return_adjusted'
    d.loc[d.index[2],'dividend']=1
    with pytest.raises(ValueError,match='double-count'):run_backtest(d,signals(d,['NEUTRAL']*4),events(),rules_zero_cost())


def test_repeat_run_identical():
    d=bars([100,105,95,101,110])
    s=signals(d,['BULLISH','BEARISH','NEUTRAL','BULLISH','BEARISH'])
    a=run_backtest(d,s,events(),load_rules()); b=run_backtest(d,s,events(),load_rules())
    pd.testing.assert_frame_equal(a.trades,b.trades)
    pd.testing.assert_frame_equal(a.equity,b.equity)
    assert a.summary==b.summary and a.metadata==b.metadata


def test_short_borrow_exact_calendar_time_and_fee_equations():
    d=bars([100,100,90],start='2024-01-11')
    rules=load_rules()
    r=run_backtest(d,signals(d,['BEARISH','NEUTRAL','NEUTRAL']),events(),rules)
    t=r.trades.iloc[0]
    seconds=(d.open_timestamp.iloc[2]-d.open_timestamp.iloc[1]).total_seconds()
    expected=t.entry_qty*100*rules['execution']['annual_short_borrow_rate']*seconds/(rules['execution']['borrow_day_count']*86400)
    assert t.borrow_cost==pytest.approx(expected)
    assert t.entry_fill_price==pytest.approx(100*(1-rules['execution']['slippage_bps_each_side']/10000))
    assert t.exit_fill_price==pytest.approx(90*(1+rules['execution']['slippage_bps_each_side']/10000))
    assert t.entry_fee==pytest.approx(t.entry_qty*t.entry_fill_price*rules['execution']['transaction_cost_bps_each_side']/10000)


def test_unsupported_corporate_actions_rejected():
    d=bars(n=3); d.attrs['adjustment']['other_corporate_actions']=['spin-off']
    with pytest.raises(ValueError,match='Unsupported corporate'):run_backtest(d,signals(d,['NEUTRAL']*3),events(),rules_zero_cost())


def test_configuration_values_control_classification_and_costs():
    d=bars([100,100,110]); rules=rules_zero_cost()
    rules['classification']['success_min_directional_move']=.09
    r=run_backtest(d,signals(d,['BULLISH','NEUTRAL','NEUTRAL']),events(),rules)
    assert r.trades.classification.iloc[0]=='SUCCESS'
    assert r.trades.entry_fee.iloc[0]==0

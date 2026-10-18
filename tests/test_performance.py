import pandas as pd
import pytest
from src.performance import classify_trade,directional_return,summarize
from tests.backtest_fixtures import rules_zero_cost


@pytest.mark.parametrize('side,entry,exit_price,expected',[
 ('BULLISH',100,115,'SUCCESS'),('BULLISH',100,108,'PARTIAL'),('BULLISH',100,107.99,'FAILURE'),
 ('BEARISH',115,100,'SUCCESS'),('BEARISH',108,100,'PARTIAL'),('BEARISH',107.99,100,'FAILURE'),
 ('BULLISH',100,None,'OPEN'),('BEARISH',100,None,'OPEN')])
def test_exact_thresholds(side,entry,exit_price,expected):
    assert classify_trade(entry,exit_price,side,rules_zero_cost())==expected


def test_empty_completed_sample_is_not_qualified():
    rules=rules_zero_cost()
    r=summarize(pd.DataFrame(columns=['classification']),pd.DataFrame({'equity':[rules['execution']['initial_capital']]}),rules)
    assert r['completed_trades']==0 and not r['historical_filter_met']
    assert r['completed_success_rate'] is None and r['evidence']=='LOW_EVIDENCE'


def test_open_excluded_uncertainty_and_drawdown():
    rules=rules_zero_cost(); initial=rules['execution']['initial_capital']
    trades=pd.DataFrame({'classification':['SUCCESS','OPEN'],'directional_return':[.2,None],'net_pnl':[100,None]})
    result=summarize(trades,pd.DataFrame({'equity':[initial*.9,initial]}),rules)
    assert result['completed_trades']==1 and result['completed_success_rate']==1
    assert result['OPEN']==1 and result['evidence']=='LOW_EVIDENCE'
    assert result['max_drawdown']==pytest.approx(-.1)
    assert result['success_rate_wilson_interval'][0]<1

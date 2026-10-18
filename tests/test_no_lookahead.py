import pandas as pd
import pytest
from src.backtest import run_backtest,development_view
from src.strategies.baseline_ma import baseline_ma
from tests.backtest_fixtures import bars,signals,events,rules_zero_cost


def test_baseline_prefix_invariance_and_no_current_open_execution():
    rules=rules_zero_cost(); d=bars([100+i%7 for i in range(60)])
    a=baseline_ma(d,rules); b=baseline_ma(d.iloc[:40],rules)
    pd.testing.assert_frame_equal(a.iloc[:40],b)
    full=run_backtest(d,a,events(),rules); prefix=run_backtest(d.iloc[:40],b,events(),rules)
    pd.testing.assert_frame_equal(full.equity.iloc[:40],prefix.equity)


def test_short_borrow_equity_is_prefix_invariant():
    from src.backtest import load_rules
    d=bars([100+i for i in range(10)]); s=signals(d,['BEARISH']*len(d)); rules=load_rules()
    a=run_backtest(d,s,events(),rules); b=run_backtest(d.iloc[:6],s.iloc[:6],events(),rules)
    pd.testing.assert_frame_equal(a.equity.iloc[:6],b.equity)


def test_same_session_or_unavailable_signal_rejected():
    d=bars(n=4); s=signals(d,['BULLISH']*len(d))
    s.loc[d.index[1],'signal_timestamp']=d.open_timestamp.iloc[1]
    with pytest.raises(ValueError):run_backtest(d,s,events(),rules_zero_cost())


def test_oos_values_cannot_change_development_baseline():
    rules=rules_zero_cost(); d=bars(n=50)
    dev,manifest=development_view(d,rules)
    assert len(dev)==30 and manifest['locked_oos_rows']==20 and manifest['oos_evaluated'] is False
    changed=d.copy()
    changed.loc[changed.index[30:],['open','high','low','close']]*=10 # adversarial synthetic OOS mutation
    changed_dev,_=development_view(changed,rules)
    pd.testing.assert_frame_equal(baseline_ma(dev,rules),baseline_ma(changed_dev,rules))

import pandas as pd
import pytest
import exchange_calendars as xcals
from src.earnings_filter import EarningsFilter
from src.backtest import run_backtest
from tests.backtest_fixtures import bars,signals,events,rules_zero_cost


@pytest.mark.parametrize('hour,applicable_offset,resume_offset',[('13:00',0,3),('17:00',0,4),('22:00',1,4)])
def test_premarket_intraday_afterhours_boundaries(hour,applicable_offset,resume_offset):
    d=bars(n=18); cal=xcals.get_calendar('XNYS'); rules=rules_zero_cost()
    event_session=d.index[6]
    event=f'{event_session.date()}T{hour}:00Z'
    e=events([['q',event,str(d.close_timestamp.iloc[0]),'SYNTHETIC']])
    ef=EarningsFilter(e,cal,rules,d.index)
    actual=ef.events[0]
    assert actual['exit']==d.index[6+applicable_offset-1]
    assert actual['resume']==d.index[6+resume_offset]
    assert ef.restrictions(actual['exit'],d.close_timestamp.iloc[1])==(True,True)
    assert ef.restrictions(actual['resume'],d.close_timestamp.iloc[1])==(False,False)
    r=run_backtest(d,signals(d,['BULLISH']*len(d)),e,rules)
    assert r.trades.exit_timestamp.iloc[0]==cal.session_open(actual['exit'])
    assert r.trades.entry_timestamp.iloc[1]==cal.session_open(actual['resume'])


def test_missing_known_at_strict_fails_and_provisional_labeled():
    d=bars(n=12)
    e=events([['q',str(d.open_timestamp.iloc[6]),None,'SYNTHETIC']])
    with pytest.raises(ValueError,match='known-at'):run_backtest(d,signals(d,['BULLISH']*len(d)),e,rules_zero_cost())
    r=run_backtest(d,signals(d,['BULLISH']*len(d)),e,rules_zero_cost(),provisional=True)
    assert r.metadata['provisional'] and r.metadata['warnings']


def test_unknown_future_schedule_cannot_restrict_past_decision():
    d=bars(n=12); cal=xcals.get_calendar('XNYS')
    e=events([['q',str(d.open_timestamp.iloc[6]),str(d.close_timestamp.iloc[5]),'SYNTHETIC']])
    ef=EarningsFilter(e,cal,rules_zero_cost(),d.index,strict=False)
    assert ef.restrictions(d.index[5],d.close_timestamp.iloc[4])==(False,False)
    with pytest.raises(ValueError,match='required exit'):EarningsFilter(e,cal,rules_zero_cost(),d.index,strict=True)


def test_unverified_coverage_rejected_even_if_event_table_empty():
    d=bars(n=4)
    with pytest.raises(ValueError,match='coverage'):run_backtest(d,signals(d,['NEUTRAL']*4),events(verified=False),rules_zero_cost())


def test_naive_event_timestamp_rejected():
    d=bars(n=10)
    e=events([['q','2024-01-10 08:00','2024-01-02T20:00Z','SYNTHETIC']])
    with pytest.raises(ValueError,match='Timezone'):run_backtest(d,signals(d,['NEUTRAL']*len(d)),e,rules_zero_cost())


def test_weekend_announcement_and_market_holiday():
    d=bars(n=20)
    e=events([['q','2024-01-13T12:00:00-05:00','2024-01-02T21:00:00Z','SYNTHETIC']])
    ef=EarningsFilter(e,xcals.get_calendar('XNYS'),rules_zero_cost(),d.index)
    assert ef.events[0]['exit']==pd.Timestamp('2024-01-12')
    assert ef.events[0]['resume']==pd.Timestamp('2024-01-19')


def test_exact_close_is_afterhours():
    d=bars(n=15); cal=xcals.get_calendar('XNYS')
    e=events([['q',str(d.close_timestamp.iloc[6]),str(d.close_timestamp.iloc[0]),'SYNTHETIC']])
    ef=EarningsFilter(e,cal,rules_zero_cost(),d.index)
    assert ef.events[0]['exit']==d.index[6]
    assert ef.events[0]['resume']==d.index[10]

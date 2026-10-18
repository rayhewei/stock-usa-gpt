"""Public schedule and actual release records keep distinct availability times."""
import pandas as pd
import exchange_calendars as xc
import pytest
from src.earnings_filter import EarningsFilter
from src.backtest import load_rules
from tests.backtest_fixtures import events
from src.aal_source_validation import schedule_time,event_key


def fixture_versions(actual_day='2024-04-25'):
    frame=events([
        ['notice','2024-04-25T15:00:00Z','2024-04-10T14:00:00Z','synthetic original notice'],
        ['actual',actual_day+'T11:00:00Z',actual_day+'T11:00:00Z','synthetic public release']])
    frame['logical_event_id']='2024Q1'
    return frame


def test_original_notice_protects_exit_and_actual_time_is_not_backdated():
    cal=xc.get_calendar('XNYS');f=fixture_versions()
    all_versions=EarningsFilter(f,cal,load_rules(),cal.sessions_in_range('2024-04-01','2024-05-02'))
    initial=f.iloc[:1].copy();initial.attrs=f.attrs.copy()
    original_only=EarningsFilter(initial,cal,load_rules(),cal.sessions_in_range('2024-04-01','2024-05-02'))
    before=pd.Timestamp('2024-04-24T20:00:00Z')
    for date in ['2024-04-24','2024-04-25','2024-04-30']:
        assert all_versions.restrictions(pd.Timestamp(date),before)==original_only.restrictions(pd.Timestamp(date),before)
    # Once the actual premarket release is public, its session counts as full.
    after=pd.Timestamp('2024-04-29T20:00:00Z')
    assert all_versions.restrictions(pd.Timestamp('2024-04-30'),after)==(False,False)
    assert original_only.restrictions(pd.Timestamp('2024-04-30'),after)==(True,True)


def test_late_actual_without_advance_notice_is_rejected():
    cal=xc.get_calendar('XNYS');f=fixture_versions().iloc[1:].copy();f.attrs['coverage_verified']=True
    with pytest.raises(ValueError,match='not known before required exit'):
        EarningsFilter(f,cal,load_rules(),cal.sessions_in_range('2024-04-01','2024-05-02'))


def test_unannounced_earlier_event_cannot_use_future_notice_to_claim_safe_exit():
    cal=xc.get_calendar('XNYS')
    with pytest.raises(ValueError,match='not known before required exit'):
        EarningsFilter(fixture_versions('2024-04-22'),cal,load_rules(),cal.sessions_in_range('2024-04-01','2024-05-02'))


def test_unrelated_notice_cannot_approve_another_event():
    cal=xc.get_calendar('XNYS');f=fixture_versions();f.loc[0,'logical_event_id']='other'
    with pytest.raises(ValueError,match='not known before required exit'):
        EarningsFilter(f,cal,load_rules(),cal.sessions_in_range('2024-04-01','2024-05-02'))


def test_source_parser_respects_america_chicago_and_title_year():
    body='Financial results conference call on Thursday, October 26, at 9 a.m. CT.'
    assert schedule_time(body,'2017-10-12')==pd.Timestamp('2017-10-26T14:00:00Z')
    assert event_key('Fourth Quarter and Full Year 2016 Financial Results','2017-01-12')=='2016Q4'


def test_no_guessing_missing_notice_timezone():
    with pytest.raises(ValueError): schedule_time('Thursday, October 26, at 9 a.m.','2017-10-12')

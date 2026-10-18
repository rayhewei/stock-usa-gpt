"""Synthetic stock expansion contracts; no synthetic performance claims."""
import json
import pandas as pd
import pytest
import exchange_calendars as xc
from src.aap_historical_sources import notice_interval
from src.earnings_filter import EarningsFilter
from src.historical_research import authorize_manifest
from tests.backtest_fixtures import bars,events,rules_zero_cost
from tests.test_historical_research import approved_metadata


def test_original_aal_holdout_cannot_enter_rolling_window(approved_metadata):
    root,path,m=approved_metadata
    m['symbol']='AAL';target=root/'data/historical_development/AAL/manifest.json'
    target.parent.mkdir();target.write_text(json.dumps(m))
    original=root/'data/development/AAL/manifest.json';original.parent.mkdir(parents=True)
    original.write_text(json.dumps(dict(locked_oos_start='2022-11-11')))
    with pytest.raises(PermissionError,match='original protected OOS'):authorize_manifest('AAL',root=root)


@pytest.mark.parametrize('symbol',['AAL','AAOI','AAP','AAPL'])
def test_master_dispatches_requested_stock_through_dataset_gate(symbol,tmp_path,monkeypatch):
    import sys
    from src import two_stage_pipeline as pipeline,historical_research as historical
    calls=[];monkeypatch.setattr(pipeline,'verify_tests',lambda p:None)
    monkeypatch.setattr(historical,'run_research',lambda s,t,o:(calls.append(s) or {'status':'SYNTHETIC_DISPATCH'},tmp_path))
    monkeypatch.setattr(sys,'argv',['master','--mode','historical_development','--symbol',symbol,'--test-report','SYNTHETIC_TEST_REPORT'])
    assert pipeline.main()==0 and calls==[symbol]


def test_release_interval_uses_release_date_not_next_day_call():
    c=xc.get_calendar('XNYS')
    lower,upper,precision=notice_interval('results after the market closes on Tuesday, August 23, 2022. Conference call Wednesday August 24 at 8:00 a.m.',c)
    assert lower==c.session_close('2022-08-23') and precision=='after_close_interval'
    assert upper==pd.Timestamp('2022-08-24T04:00:00Z')
    with pytest.raises(ValueError,match='call time'):notice_interval('Conference call Tuesday, August 23, 2022 at 8:00 a.m.',c)


def test_premarket_interval_has_identical_restrictions_to_exact_release():
    d=bars(n=18);cal=xc.get_calendar('XNYS');day=d.index[6]
    e=events([['notice',None,str(d.close_timestamp.iloc[0]),'SYNTHETIC advance notice']])
    lower,upper,precision=notice_interval('before the market opens on '+day.strftime('%A, %B %d, %Y'),cal)
    e['announcement_precision']=precision;e['announcement_earliest']=lower;e['announcement_latest']=upper
    f=EarningsFilter(e,cal,rules_zero_cost(),d.index)
    exact=events([['notice',str(upper-pd.Timedelta(hours=1)),str(d.close_timestamp.iloc[0]),'SYNTHETIC exact comparison']])
    other=EarningsFilter(exact,cal,rules_zero_cost(),d.index)
    assert f.events[0]['event'] is None
    for session in d.index:assert f.restrictions(session,d.close_timestamp.iloc[1])==other.restrictions(session,d.close_timestamp.iloc[1])


def test_premarket_interval_crossing_market_open_is_rejected():
    d=bars(n=18);e=events([['notice',None,str(d.close_timestamp.iloc[0]),'SYNTHETIC notice']])
    e['announcement_precision']='premarket_interval';e['announcement_earliest']=d.open_timestamp.iloc[6]-pd.Timedelta(hours=1)
    e['announcement_latest']=d.close_timestamp.iloc[6]+pd.Timedelta(hours=1)
    with pytest.raises(ValueError,match='ambiguous'):EarningsFilter(e,xc.get_calendar('XNYS'),rules_zero_cost(),d.index)

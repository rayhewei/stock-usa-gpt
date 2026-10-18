import json
from pathlib import Path
import pandas as pd
import pytest
from src.data_agent import validate_dataset, parquet_new, publish_report
from tools.extract_aa_earnings import extract
from tools.data_quality_aa import adjustment_checks
from src.data_quality import session_audit


def observed_rows():
    return json.loads(Path('tests/fixtures/aa_development.json').read_text())['rows']


def test_real_aa_exchange_sessions_and_parquet_roundtrip(tmp_path):
    frame = validate_dataset(observed_rows())
    target = tmp_path/'AA.parquet'
    parquet_new(frame,target)
    pd.testing.assert_frame_equal(frame,pd.read_parquet(target))
    with pytest.raises(FileExistsError): parquet_new(frame,target)


def test_missing_real_session_rejected():
    rows = observed_rows()
    del rows[10]
    with pytest.raises(ValueError,match='missing='): validate_dataset(rows)


def test_duplicate_real_session_rejected():
    rows = observed_rows()
    rows.insert(10,rows[10])
    with pytest.raises(ValueError,match='duplicate'): validate_dataset(rows)


def test_issuer_earnings_does_not_invent_utc_or_known_at(tmp_path):
    fixture = json.loads(Path('tests/fixtures/aa_earnings_source.json').read_text())
    frame = extract(fixture['items'],fixture['source'])
    assert len(frame) == 1
    assert frame['announcement_timestamp_utc'].isna().all()
    assert frame['schedule_known_at_utc'].isna().all()
    assert not frame['timezone_verified'].any()
    parquet_new(frame,tmp_path/'earnings.parquet')


def test_observed_adjustment_factors_do_not_claim_independent_verification():
    # The observed fixture covers 2017, before AA's dividend events in this source.
    result = adjustment_checks(pd.DataFrame(observed_rows()),{})
    assert result['status'] == 'PASS'
    assert result['independent_verification'] is False


def test_adjustment_column_misalignment_is_rejected():
    # Deliberately corrupt alignment of observed values; never report as market data.
    frame = pd.DataFrame(observed_rows())
    frame['adjusted_close'] = frame.adjusted_close.iloc[::-1].to_numpy()
    result = adjustment_checks(frame,{})
    assert result['status'] == 'FAIL'
    assert result['factor_discrepancies']


def test_repeated_report_publication_preserves_history(tmp_path):
    path = tmp_path/'quality.json'
    for stage in ('initial','enriched','final'):
        publish_report({'run_id':'same-run','stage':stage},path)
    assert json.loads(path.read_text())['stage'] == 'final'
    archived = [json.loads(p.read_text())['stage'] for p in (tmp_path/'data_quality_history').iterdir()]
    assert sorted(archived) == ['enriched','initial']


def test_completeness_report_exposes_exact_missing_session():
    frame=pd.DataFrame(observed_rows())
    missing=frame.date.iloc[10]
    q=session_audit(frame.drop(index=10),frame.date.iloc[0],frame.date.iloc[-1])
    assert q['missing_trading_dates']==[missing]
    assert q['expected_daily_bars']==len(frame)
    assert q['observed_rows']==len(frame)-1


def test_completeness_report_exposes_duplicate_and_missing_field():
    frame=pd.DataFrame(observed_rows())
    frame.loc[0,'volume']=float('nan') # deliberate corrupted observation for validation
    frame=pd.concat([frame,frame.iloc[[-1]]],ignore_index=True)
    q=session_audit(frame,frame.date.iloc[0],frame.date.iloc[-1])
    assert q['duplicate_dates']==[frame.date.iloc[-1]]
    assert q['missing_field_observations']['volume']=={'count':1,'dates':[frame.date.iloc[0]]}

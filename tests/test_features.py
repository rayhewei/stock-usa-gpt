import json
from pathlib import Path
import numpy as np
import pandas as pd
import pytest
import exchange_calendars as xcals
from src.features import build_features,approved_inputs


@pytest.fixture
def observed():
    aa = pd.DataFrame(json.loads(Path('tests/fixtures/aa_development.json').read_text())['rows'])
    benchmarks = json.loads(Path('tests/fixtures/aa_benchmarks_development.json').read_text())['rows']
    return aa,{s:pd.DataFrame(rows) for s,rows in benchmarks.items()}


def test_sma_bollinger_and_momentum_on_actual_data(observed):
    aa,b = observed
    f = build_features(aa,b)
    p = aa.adjusted_close.to_numpy()
    assert f.sma_20.iloc[19] == pytest.approx(np.mean(p[:20]))
    assert f.bb_upper_20.iloc[19] == pytest.approx(np.mean(p[:20])+2*np.std(p[:20],ddof=0))
    assert f.momentum_20.iloc[20] == pytest.approx(p[20]/p[0]-1)
    assert f.sma_200.iloc[:199].isna().all()
    assert f.macd_signal.iloc[:33].isna().all()


def test_rsi_scalar_recurrence(observed):
    aa,b = observed
    changes = np.diff(aa.adjusted_close.to_numpy()[:15])
    gains,losses = max(changes[0],0),max(-changes[0],0)
    for change in changes[1:]:
        gains = (13*gains+max(change,0))/14
        losses = (13*losses+max(-change,0))/14
    expected = 100 if losses==0 and gains>0 else 50 if losses==0 else 100-100/(1+gains/losses)
    assert build_features(aa,b).rsi_14.iloc[14] == pytest.approx(expected)


def test_volume_candle_and_context_values(observed):
    aa,b = observed
    f = build_features(aa,b)
    assert f.volume_ratio_20.iloc[19] == pytest.approx(aa.volume.iloc[19]/aa.volume.iloc[:20].mean())
    first = aa.iloc[0]
    assert f.body_fraction.iloc[0] == pytest.approx((first.close-first.open)/(first.high-first.low))
    expected = (aa.adjusted_close.iloc[20]/aa.adjusted_close.iloc[0]-1)-(b['SPY'].adjusted_close.iloc[20]/b['SPY'].adjusted_close.iloc[0]-1)
    assert f.spy_relative_momentum_20.iloc[20] == pytest.approx(expected)
    assert f.trend_regime.iloc[:199].isna().all()


def test_all_features_are_prefix_invariant(observed):
    aa,b = observed
    full = build_features(aa,b)
    prefix = build_features(aa.iloc[:210],{s:x.iloc[:210] for s,x in b.items()})
    pd.testing.assert_frame_equal(full.iloc[:210],prefix)


def test_future_benchmark_rows_do_not_affect_past(observed):
    aa,b = observed
    pd.testing.assert_frame_equal(build_features(aa.iloc[:210],b),
        build_features(aa.iloc[:210],{s:x.iloc[:210] for s,x in b.items()}))


def test_signal_after_close_and_fill_next_session(observed):
    aa,b = observed
    f = build_features(aa,b)
    cal = xcals.get_calendar('XNYS')
    for session,row in f.iterrows():
        assert row.signal_timestamp_utc > cal.session_close(session)
        assert row.earliest_execution_timestamp_utc == cal.session_open(cal.next_session(session))
        assert row.earliest_execution_timestamp_utc > row.signal_timestamp_utc


def test_missing_benchmark_session_rejected(observed):
    aa,b = observed
    b['SPY'] = b['SPY'].drop(index=10)
    with pytest.raises(ValueError,match='sessions'): build_features(aa,b)


def test_duplicate_or_unsorted_prices_rejected(observed):
    aa,b = observed
    with pytest.raises(ValueError,match='time ordered'): build_features(aa.iloc[::-1],b)
    with pytest.raises(ValueError,match='unique'): build_features(pd.concat([aa,aa.iloc[[-1]]]),b)


def test_unapproved_report_blocks_before_any_price_read(tmp_path,monkeypatch):
    path = tmp_path/'quality.json'
    path.write_text(json.dumps({'symbol':'AA','status':'FAIL','dataset_approved':False}))
    def forbidden(*args,**kwargs): raise AssertionError('Unapproved price read occurred')
    monkeypatch.setattr(pd,'read_parquet',forbidden)
    with pytest.raises(PermissionError): approved_inputs(path)


def test_no_infinite_features_or_imputed_warmup(observed):
    aa,b = observed
    frame = build_features(aa,b)
    numeric = frame.select_dtypes(include='number')
    assert not np.isinf(numeric.to_numpy()).any()
    assert frame.volatility_20.iloc[:20].isna().all()
    assert frame.spy_beta_60.iloc[:60].isna().all()


def test_atr_scalar_recurrence(observed):
    aa,b = observed
    factor = aa.adjusted_close/aa.close
    high,low,close = aa.high*factor,aa.low*factor,aa.adjusted_close
    atr = high.iloc[0]-low.iloc[0]
    for i in range(1,14):
        tr = max(high.iloc[i]-low.iloc[i],abs(high.iloc[i]-close.iloc[i-1]),abs(low.iloc[i]-close.iloc[i-1]))
        atr = (13*atr+tr)/14
    assert build_features(aa,b).atr_14.iloc[13] == pytest.approx(atr)


def test_holiday_execution_session(observed):
    aa,b = observed
    row = build_features(aa,b).loc['2017-01-13']
    assert row.earliest_execution_timestamp_utc == pd.Timestamp('2017-01-17T14:30:00Z')


def test_every_feature_has_formula_and_lookback_metadata(observed):
    aa,b = observed
    frame = build_features(aa,b)
    metadata = json.loads(Path('config/feature_definitions.json').read_text())
    names = set(frame)-{'signal_timestamp_utc','earliest_execution_timestamp_utc'}
    assert names == set(metadata['features'])
    assert len(names) == metadata['feature_count'] == 39
    assert metadata['learned_transformations'] == []
    for entry in metadata['features'].values():
        assert entry['formula'] and entry['minimum_observations'] >= 1
        assert 'lookback_bars' in entry

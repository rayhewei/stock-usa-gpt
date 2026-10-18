"""Primary-source audit checks. No optimization and no locked price reads."""
from pathlib import Path
import pandas as pd
import pytest
import exchange_calendars as xc
from src.aal_source_validation import issuer_earnings,ssga_distributions
from src.backtest import load_rules,validate_data
from src.earnings_filter import EarningsFilter
from src.features import build_features
from src.strategies.common import strategy_features
from src.strategy_search import load_approved_development
from tools.prepare_aal_development import causal_total_return

RAW=Path('data/raw/AAL_alternatives_20261016T062717724234Z')
MANIFEST=Path('data/development/AAL/prepared_20261016T064506758448Z/manifest.json')


@pytest.mark.local_data
def test_source_events_keep_actual_release_availability_separate():
    frame=issuer_earnings(RAW,'2022-11-10')
    assert len(frame)==48 and frame.logical_event_id.nunique()==24
    for _,group in frame.groupby('logical_event_id'):
        actual=group[group.version_kind=='actual_release'].iloc[0]
        notice=group[group.version_kind!='actual_release'].iloc[0]
        assert actual.announcement_timestamp==actual.known_at
        assert notice.known_at<actual.known_at
    cal=xc.get_calendar('XNYS')
    ef=EarningsFilter(frame,cal,load_rules(),cal.sessions_in_range('2017-01-03','2022-11-10'))
    assert not ef.warnings


def test_forward_cash_adjustment_never_uses_future_distributions():
    close=pd.Series([100.,99.,101.,104.])
    cash=pd.Series([0.,1.,0.,2.])
    pd.testing.assert_series_equal(causal_total_return(close,cash).iloc[:3],causal_total_return(close.iloc[:3],cash.iloc[:3]))
    changed=cash.copy();changed.iloc[-1]=1000.
    pd.testing.assert_series_equal(causal_total_return(close,cash).iloc[:3],causal_total_return(close,changed).iloc[:3])


@pytest.mark.local_data
def test_development_package_is_isolated_and_timestamped():
    import json,hashlib
    manifest=json.loads(MANIFEST.read_text())
    engine=manifest['backtest_engine_approval']['source_sha256']
    stale=any(hashlib.sha256(Path(name).read_bytes()).hexdigest()!=digest for name,digest in engine.items())
    if stale:
        # Immutable historical approval must NOT follow changed engine source.
        # Recheck its isolated Data artifacts without fabricating new approval.
        with pytest.raises(PermissionError,match='engine approval'):
            load_approved_development(MANIFEST,'AAL')
        bars,features,earnings=(pd.read_parquet(manifest['artifacts'][name]['path']) for name in ('bars','features','earnings'))
    else:
        bars,features,earnings,manifest=load_approved_development(MANIFEST,'AAL')
    assert len(bars)==1476 and bars.index[-1]==pd.Timestamp('2022-11-10')
    assert manifest['locked_oos_start']=='2022-11-11'
    assert (features.signal_timestamp_utc>bars.available_at).all()
    validate_data(bars,load_rules())


@pytest.mark.local_data
def test_primary_distribution_source_covers_all_development_quarters():
    f=ssga_distributions(RAW/'ssga_distributions.xlsx')
    for symbol in ('SPY','XLB'):
        data=f[(f.symbol==symbol)&(f.session>='2017-01-03')&(f.session<='2022-11-10')]
        assert len(data)==23 and data.session.nunique()==23
        assert (data.cash>0).all()

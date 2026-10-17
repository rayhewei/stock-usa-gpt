import pandas as pd
import pytest
from src.yahoo_earnings import parse_earnings_observations


def html(date='January 23, 2025 at 7 AM EST',symbol='AAL'):
    return f'<table><thead><tr><th>Symbol</th><th>Company</th><th>Earnings Date</th></tr></thead><tbody><tr><td>{symbol}</td><td>Engineering fixture</td><td>{date}</td></tr></tbody></table>'


def test_no_historical_known_at_is_inferred_from_calendar_snapshot():
    f=parse_earnings_observations(html(),'AAL','https://finance.yahoo.com/calendar/earnings?symbol=AAL')
    assert f.known_at.isna().all() and not f.attrs['coverage_verified']
    assert f.announcement_timestamp_lower_bound.iloc[0]==pd.Timestamp('2025-01-23T12:00:00Z')
    assert f.announcement_timestamp_upper_bound.iloc[0]==pd.Timestamp('2025-01-23T13:00:00Z')
    assert 'announcement_timestamp' not in f  # Cannot masquerade as exact engine input.


@pytest.mark.parametrize('content',[html(symbol='AA'),'<table><tr><th>Earnings Call Time</th></tr><tr><td>Before market</td></tr></table>'])
def test_wrong_symbol_or_general_calendar_rejected(content):
    with pytest.raises(ValueError): parse_earnings_observations(content,'AAL','source')


def test_invalid_timezone_label_does_not_get_silently_reinterpreted():
    with pytest.raises(ValueError,match='DST'): parse_earnings_observations(html('July 23, 2025 at 7 AM EST'),'AAL','source')

"""Archive Yahoo earnings observations without inventing historical availability."""
from io import StringIO
import hashlib
import re
import pandas as pd
from bs4 import BeautifulSoup


def parse_earnings_observations(content, symbol, source_url):
    soup=BeautifulSoup(content,'html.parser')
    table=soup.find('table')
    if table is None: raise ValueError('Yahoo response contains no earnings table')
    frame=pd.read_html(StringIO(str(table)))[0]
    required={'Symbol','Company','Earnings Date'}
    if not required.issubset(frame): raise ValueError('Yahoo response is not symbol-specific historical earnings data')
    if set(frame.Symbol.dropna())!={symbol} or frame.Symbol.isna().any():
        raise ValueError('Yahoo earnings symbol filter was not honored')
    source_hash=hashlib.sha256(content.encode('utf-8')).hexdigest()
    rows=[]
    for text in frame['Earnings Date']:
        match=re.fullmatch(r'(.+ at \d{1,2} [AP]M) (EDT|EST)',str(text))
        if not match: raise ValueError('Unrecognized Yahoo date/time precision or timezone')
        stamp=pd.to_datetime(match[1],format='%B %d, %Y at %I %p')
        stamp=stamp.tz_localize('America/New_York',ambiguous='raise',nonexistent='raise')
        if stamp.tzname()!=match[2]: raise ValueError('Yahoo timezone label conflicts with exchange-local DST')
        lower=stamp.tz_convert('UTC')
        rows.append(dict(event_id=hashlib.sha256((symbol+str(text)).encode()).hexdigest(),symbol=symbol,
                         source_display_date=text,announcement_timestamp_lower_bound=lower,
                         announcement_timestamp_upper_bound=lower+pd.Timedelta(hours=1),
                         timestamp_precision='displayed_hour_only_not_verified_exact_release_time',
                         known_at=pd.NaT,source=source_url,raw_source_sha256=source_hash))
    result=pd.DataFrame(rows).sort_values('announcement_timestamp_lower_bound').reset_index(drop=True)
    if result.event_id.duplicated().any(): raise ValueError('Duplicate Yahoo earnings observations')
    result.attrs.update(coverage_verified=False,historical_schedule_known_at_verified=False,
                        current_snapshot_is_not_historical_schedule_archive=True)
    return result

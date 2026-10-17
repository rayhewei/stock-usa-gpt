"""Explicit completeness/provenance reporting; never backfill historical schedules."""
import json
from datetime import datetime,timezone
from pathlib import Path
import pandas as pd
import exchange_calendars as xcals


def session_audit(frame,start,end):
    dates=pd.to_datetime(frame['date']).dt.strftime('%Y-%m-%d')
    expected={d.date().isoformat() for d in xcals.get_calendar('XNYS').sessions_in_range(start,end)}
    observed=set(dates)
    fields=['open','high','low','close','volume','adjusted_close']
    return {'expected_daily_bars':len(expected),'observed_rows':len(frame),'distinct_dates':len(observed),
            'missing_trading_dates':sorted(expected-observed),'unexpected_dates':sorted(observed-expected),
            'duplicate_dates':sorted(set(dates[dates.duplicated(False)])),
            'missing_field_observations':{k:{'count':int(frame[k].isna().sum()),'dates':dates[frame[k].isna()].tolist()} for k in fields}}


def enrich_report(report,root):
    root=Path(root)
    for symbol,item in report['datasets'].items():
        if 'parquet' not in item: continue
        frame=pd.read_parquet(root/item['parquet'])
        params=item['source']['parameters']
        start=datetime.fromtimestamp(params['period1'],timezone.utc).date().isoformat()
        end=(pd.Timestamp(datetime.fromtimestamp(params['period2'],timezone.utc))-pd.Timedelta(days=1)).date().isoformat()
        item['observation_quality']=session_audit(frame,start,end)
        item['requested_range']={'start_inclusive':start,'end_inclusive':end}
        item['actual_range']={'first_session':frame.date.min(),'last_session':frame.date.max(),'daily_bars':len(frame)}
        raw=root/item['source']['raw_path']
        payload=json.loads(raw.read_bytes())['chart']['result'][0]
        actions=payload.get('events',{})
        item['corporate_action_records']={kind:[{'event_session_utc':datetime.fromtimestamp(int(v['date']),timezone.utc).date().isoformat(),**v}
                                                for v in records.values()] for kind,records in actions.items()}
        item['timestamp_quality']={'retrieved_utc':item['source']['retrieved_utc'],
            'provider_exchange_timezone':payload['meta'].get('exchangeTimezoneName'),
            'bar_timestamp_semantics':'Session label/open timestamp, not historical availability of completed OHLCV',
            'original_market_data_known_at_verified':False,
            'limitation':'Downloaded adjusted history may have been revised; retrieval time is not original publication time'}
    earnings=report.get('earnings',{})
    if earnings.get('dataset'):
        e=pd.read_parquet(root/earnings['dataset'])
        conflicts=e.groupby('event_date').source_timestamp_raw.nunique()
        earnings['timestamp_quality']={'records':len(e),'distinct_publication_dates':int(e.event_date.nunique()),
            'missing_verified_utc_timestamp':int(e.announcement_timestamp_utc.isna().sum()),
            'missing_historical_schedule_known_at':int(e.schedule_known_at_utc.isna().sum()),
            'dates_with_conflicting_source_timestamps':conflicts[conflicts>1].index.tolist(),
            'original_scheduling_versions_verified':False,'current_calendar_used_to_fill_history':False,
            'revision_policy':'Retain all versions with known_at, superseded_at and source hash; choose only a version known by the historical decision. Unknown availability stays unknown and fails strict validation.'}
    report['earnings_current_calendar_fallback']='FORBIDDEN'
    return report

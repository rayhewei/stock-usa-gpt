"""Extract issuer earnings publication records without inventing source timezone."""
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from src.data_agent import parquet_new, publish_report
from research.engine import write_new


def extract(items, source):
    rows = []
    for item in items:
        headline = item['Headline']
        if not re.search(r'Alcoa.*Reports.*Quarter',headline,re.I):
            continue
        raw_time = item['PressReleaseDate']
        date = datetime.strptime(raw_time,'%m/%d/%Y %H:%M:%S')
        if not datetime(2017,1,1) <= date < datetime(2026,10,16):
            continue
        rows.append({'event_date':date.date().isoformat(),'source_timestamp_raw':raw_time,
                     'announcement_timestamp_utc':pd.NaT,'schedule_known_at_utc':pd.NaT,
                     'timestamp_precision':'source_local_second_timezone_unverified',
                     'headline':headline,'source_url':item['LinkToDetailPage'],
                     'retrieved_utc':source['retrieved_utc'],'source_sha256':source['sha256'],
                     'timezone_verified':False,'historical_schedule_verified':False})
    frame = pd.DataFrame(rows).sort_values('event_date').reset_index(drop=True)
    for name in ('announcement_timestamp_utc','schedule_known_at_utc'):
        frame[name] = pd.to_datetime(frame[name],utc=True).astype('datetime64[ns, UTC]')
    return frame


def main():
    folder = ROOT/'data/raw/20261016T041641820366Z'
    source = json.loads((folder/'earnings_feed.source.json').read_text())
    items = json.loads((folder/'earnings_feed.response').read_bytes())['GetPressReleaseListResult']
    frame = extract(items,source)
    target = ROOT/'data/processed/AA_earnings.parquet'
    parquet_new(frame,target)
    stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
    coverage = {'status':'FAIL','records':len(frame),'source':source,'parquet':str(target.relative_to(ROOT)),
                'issues':['Issuer timestamp timezone unverified: no UTC timestamp fabricated',
                          'Historical announcement schedule known-at timestamps not yet paired and verified',
                          'Quarterly completeness and amended releases require review'],
                'scheduling_releases_available':sum('Schedules' in i['Headline'] and 'Earnings' in i['Headline'] for i in items)}
    write_new(ROOT/'reports'/('AA_earnings_quality_'+stamp+'.json'),coverage)
    report = json.loads((ROOT/'reports/AA_data_quality.json').read_text())
    report['run_id'] = stamp
    report['earnings_status'] = coverage
    report['critical_failures'][0] = 'Issuer earnings records acquired, but source timezone, known-at schedule and full coverage remain unverified'
    publish_report(report,ROOT/'reports/AA_data_quality.json')
    print(json.dumps({'records':len(frame),'parquet':str(target),'status':'FAIL','issues':coverage['issues']},indent=2))


if __name__ == '__main__':
    main()

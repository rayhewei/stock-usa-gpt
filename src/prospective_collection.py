"""Capture future observations without exposing sealed research partitions."""
import argparse
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
from urllib.parse import quote
import exchange_calendars as xc
import pandas as pd
import requests
import yaml
from src.github_archive import GitHubArchive

ROOT=Path(__file__).resolve().parents[1]


def latest_completed(calendar,now):
    now=pd.Timestamp(now)
    if now.tzinfo is None: raise ValueError('Timezone-aware execution time required')
    day=pd.Timestamp(now.tz_convert('America/New_York').date())
    session=calendar.date_to_session(day,direction='previous')
    if calendar.session_close(session)>now: session=calendar.previous_session(session)
    return session


def partition_plan(config,rules,two_stage):
    count=config['target_sessions']
    if type(count) is not int or count<100: raise ValueError('Explicit bounded cohort size required')
    calendar=xc.get_calendar(rules['data']['exchange_calendar'],start=config['collection_start'],end='2035-12-31')
    sessions=calendar.sessions[calendar.sessions>=pd.Timestamp(config['collection_start'])][:count]
    if len(sessions)!=count: raise ValueError('Calendar does not cover prospective cohort')
    dev=int(count*rules['split']['development_fraction'])
    # Supplied two-stage schema is the sole source of the reserved development fraction.
    research_fraction=two_stage['splits']['discovery_fraction_within_development']
    research=int(dev*research_fraction)
    return dict(total_sessions=count,development_count=dev,research_count=research,
        selection_count=dev-research,oos_count=count-dev,
        collection_start=str(sessions[0].date()),research_end=str(sessions[research-1].date()),
        selection_start=str(sessions[research].date()),development_end=str(sessions[dev-1].date()),
        oos_start=str(sessions[dev].date()),collection_end=str(sessions[-1].date()),
        status='PROPOSED_NOT_APPROVED',legacy_history_reused=False,
        disclaimer='Calendar targets are not acquired data or statistical evidence. Embargo/purging remain mandatory.')


def collect(config,output,*,now=None,get=requests.get):
    now=pd.Timestamp(now or datetime.now(timezone.utc))
    calendar=xc.get_calendar('XNYS')
    latest=latest_completed(calendar,now)
    folder=Path(output)/now.strftime('%Y%m%dT%H%M%S%fZ')
    folder.mkdir(parents=True,exist_ok=False)
    report=dict(status='WAITING_FOR_FIRST_PROSPECTIVE_SESSION',observed_at=now.isoformat(),
        latest_completed_session=str(latest.date()),collection_start=config['collection_start'],
        research_approved=False,artifacts=[],issues=[])
    if latest>=pd.Timestamp(config['collection_start']):
        report['status']='COLLECTED_UNAPPROVED'
        # Fetch only the prospective interval; no legacy locked OOS prices are read.
        start=int(pd.Timestamp(config['collection_start'],tz='America/New_York').timestamp())
        end=int(now.timestamp())
        for symbol in dict.fromkeys(config['symbols']+config['benchmark_symbols']):
            url='https://query1.finance.yahoo.com/v8/finance/chart/'+quote(symbol,safe='')
            params=dict(period1=start,period2=end,interval='1d',events='div,splits',includeAdjustedClose='true')
            item=dict(symbol=symbol,url=url,parameters=params,observed_at=now.isoformat())
            try:
                response=get(url,params=params,timeout=config['request_timeout_seconds'],headers={'User-Agent':'StockGPT-Research/1.0'})
                body=response.content
                if len(body)>config['maximum_response_bytes']: raise ValueError('Response exceeds archive limit')
                path=folder/(symbol+'.response')
                path.write_bytes(body)  # Preserve unsuccessful responses as evidence too.
                item.update(path=path.name,sha256=hashlib.sha256(body).hexdigest(),http_status=response.status_code)
                response.raise_for_status()
                parsed=json.loads(body)
                result=parsed['chart']['result'][0]
                timestamps=pd.to_datetime(result.get('timestamp',[]),unit='s',utc=True)
                days=pd.DatetimeIndex(timestamps.tz_convert('America/New_York').date)
                eligible=(days>=pd.Timestamp(config['collection_start']))&(days<=latest)
                item.update(provider_timestamp_count=len(days),completed_prospective_bars=int(eligible.sum()),
                    first_completed_session=str(days[eligible][0].date()) if eligible.any() else None,
                    last_completed_session=str(days[eligible][-1].date()) if eligible.any() else None,
                    field_sources={'OHLCV':'chart.result.indicators.quote','adjusted_close':'chart.result.indicators.adjclose',
                        'corporate_actions':'chart.result.events','timestamps':'chart.result.timestamp'},
                    quality='UNAPPROVED_SINGLE_PROVIDER',earnings_pit_verified=False)
                if not eligible.any() or days[eligible][-1]!=latest: raise ValueError('Latest completed session is absent')
            except (requests.RequestException,ValueError,KeyError,IndexError,TypeError) as error:
                report['status']='FAIL'
                item['error']=str(error)
                report['issues'].append(symbol+': '+str(error))
            report['artifacts'].append(item)
    report['unresolved']=['Independent OHLCV/action verification','Advance earnings notices with observed publication timestamps',
        'Point-in-time earnings revision coverage','Explicit cohort preregistration and partition approval']
    (folder/'collection_report.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
    return folder,report


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--config',default='config/prospective_collection.yaml')
    parser.add_argument('--output',default='data/prospective')
    parser.add_argument('--archive-github',action='store_true')
    args=parser.parse_args()
    config=yaml.safe_load(Path(args.config).read_text())
    folder,report=collect(config,args.output)
    if args.archive_github:
        import os
        repository=os.environ['STOCKGPT_ARCHIVE_REPOSITORY']
        if repository==os.environ.get('GITHUB_REPOSITORY'):
            raise PermissionError('Sealed data archive must be separate from the strategy source repository')
        archive=GitHubArchive(repository,config['archive_branch'],os.environ['STOCKGPT_ARCHIVE_TOKEN'])
        archive.ensure_branch()
        for file in sorted(folder.iterdir()):
            archive.append(config['archive_prefix']+'/'+folder.name+'/'+file.name,file.read_bytes())
    print(json.dumps({'report':str(folder/'collection_report.json'),'status':report['status']}))
    return int(report['status']=='FAIL')


if __name__=='__main__': raise SystemExit(main())

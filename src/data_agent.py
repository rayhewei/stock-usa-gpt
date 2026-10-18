"""AA Data Agent acquisition and quality checks; never builds strategies."""
import hashlib
import json
import math
import uuid
from datetime import datetime, timezone
from pathlib import Path
import pandas as pd
import requests
import exchange_calendars as xcals
from research.__main__ import parse_yahoo
from research.engine import validate_rows, write_new

ROOT = Path(__file__).resolve().parents[1]


def fetch(url, folder, name, params=None):
    response = requests.get(url,params=params,timeout=40,headers={'User-Agent':'StockGPT-Research/1.0'})
    raw = folder/(name+'.response')
    with raw.open('xb') as handle:
        handle.write(response.content)
    metadata = {'url':url,'parameters':params,'status_code':response.status_code,
                'retrieved_utc':datetime.now(timezone.utc).isoformat(),
                'sha256':hashlib.sha256(response.content).hexdigest(),'raw_path':str(raw.relative_to(ROOT))}
    write_new(folder/(name+'.source.json'),metadata)
    response.raise_for_status()
    return response.content,metadata


def validate_dataset(rows):
    validate_rows(rows)
    frame = pd.DataFrame(rows)
    if not frame['volume'].map(lambda v: math.isfinite(v) and v >= 0).all():
        raise ValueError('Non-finite or negative volume')
    calendar = xcals.get_calendar('XNYS')
    expected = {d.date().isoformat() for d in calendar.sessions_in_range(frame['date'].iloc[0],frame['date'].iloc[-1])}
    observed = set(frame['date'])
    missing,extra = sorted(expected-observed),sorted(observed-expected)
    if missing or extra:
        raise ValueError(f'Exchange-session mismatch: missing={missing}, extra={extra}')
    return frame


def parquet_new(frame,path):
    path.parent.mkdir(parents=True,exist_ok=True)
    with path.open('xb') as handle:
        frame.to_parquet(handle,index=False,engine='pyarrow')
    pd.testing.assert_frame_equal(frame,pd.read_parquet(path))


def publish_report(report, path):
    # Keep earlier reports, including the original FAIL, before updating the current view.
    if path.exists():
        history = path.parent/'data_quality_history'
        history.mkdir(exist_ok=True)
        archived = history/(report['run_id']+'-'+uuid.uuid4().hex+'-previous-'+path.name)
        with archived.open('xb') as handle:
            handle.write(path.read_bytes())
    temporary = path.with_name(report['run_id']+'-'+path.name)
    write_new(temporary,report)
    temporary.replace(path)


def run():
    stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
    raw = ROOT/'data/raw'/stamp
    processed = ROOT/'data/processed'/stamp
    raw.mkdir(parents=True,exist_ok=False)
    processed.mkdir(parents=True,exist_ok=False)
    results = {}
    issues = []
    for symbol in ('AA','SPY','XLB'):
        try:
            params = {'period1':int(datetime(2017,1,1,tzinfo=timezone.utc).timestamp()),
                      'period2':int(datetime(2026,10,16,tzinfo=timezone.utc).timestamp()),
                      'interval':'1d','events':'div,splits','includeAdjustedClose':'true'}
            content,source = fetch('https://query1.finance.yahoo.com/v8/finance/chart/'+symbol,raw,symbol,params)
            excluded = []
            rows = parse_yahoo(content,symbol,excluded)
            rows = [r for r in rows if '2017-01-01' <= r['date'] < '2026-10-16']
            frame = validate_dataset(rows)
            target = processed/(symbol+'.parquet')
            parquet_new(frame,target)
            canonical = ROOT/'data/processed'/(symbol+'.parquet')
            if not canonical.exists():
                with canonical.open('xb') as handle:
                    handle.write(target.read_bytes())
            actions = json.loads(content)['chart']['result'][0].get('events',{})
            write_new(processed/(symbol+'_actions.json'),actions)
            results[symbol] = {'status':'PRICE_CHECKS_PASS_NOT_DATA_APPROVAL','rows':len(frame),
                'first_session':frame['date'].iloc[0],'last_session':frame['date'].iloc[-1],
                'parquet':str(target.relative_to(ROOT)),'parquet_sha256':hashlib.sha256(target.read_bytes()).hexdigest(),
                'source':source,'excluded_terminal_bars':excluded,
                'dividend_events':len(actions.get('dividends',{})),'split_events':len(actions.get('splits',{})),
                'checks':['source retrieval and hash','OHLC consistency','positive finite prices','finite nonnegative volume',
                          'duplicate dates','XNYS session completeness','Parquet roundtrip'],
                'independent_adjustment_verification':False}
        except Exception as exc:
            results[symbol] = {'status':'FAIL','error':str(exc)}
            issues.append(f'{symbol}: {exc}')
    # A real primary-source attempt; HTTP errors are preserved, not inferred as successful acquisition.
    try:
        fetch('https://news.alcoa.com/press-releases/default.aspx',raw,'earnings_archive')
        earnings_status = 'ARCHIVE_DOWNLOADED_NOT_PARSED_OR_COVERAGE_VERIFIED'
    except Exception as exc:
        earnings_status = str(exc)
    issues.extend(['Historical earnings timestamps and announcement-time schedule coverage not verified: '+earnings_status,
                   'Corporate-action adjustments are provider-supplied, not independently verified',
                   'Clean 60/40 holdout migration requires prospective coverage and approval; legacy overlap cannot be erased',
                   'Research rules and source choices are proposed, not configuration-approved'])
    for benchmark in ('SPY','XLB'):
        if benchmark in results and 'rows' in results[benchmark] and 'rows' in results.get('AA',{}):
            aa = pd.read_parquet(processed/'AA.parquet')['date']
            bm = pd.read_parquet(processed/(benchmark+'.parquet'))['date']
            if not aa.equals(bm):
                issues.append(f'{benchmark} session coverage differs from AA; alignment requires review')
    report = {'symbol':'AA','run_id':stamp,'phase':1,'status':'FAIL','dataset_approved':False,
              'datasets':results,'earnings_status':earnings_status,'critical_failures':issues,
              'artifact_policy':'Versioned Parquet and raw responses preserved; full dataset is Data/Validation-only, not Strategy-approved',
              'strategy_discovery_executed':False,'oos_evaluation_executed':False,
              'slack_messages_sent':0,'github_writes':0}
    write_new(processed/'data_quality.json',report)
    publish_report(report,ROOT/'reports/AA_data_quality.json')
    print(json.dumps({'status':report['status'],'run':stamp,'datasets':{s:r.get('rows',r.get('error')) for s,r in results.items()},
                      'report':'reports/AA_data_quality.json','unresolved':issues},indent=2))
    return 1


if __name__ == '__main__':
    raise SystemExit(run())

"""AA-only data acquisition audit. No features, signals, discovery or OOS performance."""
import contextlib
import hashlib
import json
import math
import re
import subprocess
import sys
import uuid
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urljoin
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from src.data_agent import run,fetch,parquet_new,publish_report
from research.engine import write_new
from tools.extract_aa_earnings import extract
from src.data_quality import enrich_report


def adjustment_checks(frame,events):
    """Check provider's own dividend/factor consistency; NOT independent verification."""
    dividends = {datetime.fromtimestamp(int(v['date']),timezone.utc).date().isoformat():float(v['amount'])
                 for v in events.get('dividends',{}).values()}
    splits = {datetime.fromtimestamp(int(v['date']),timezone.utc).date().isoformat():v
              for v in events.get('splits',{}).values()}
    invalid = [date for date,v in splits.items() if float(v.get('numerator',0))<=0 or float(v.get('denominator',0))<=0]
    issues = []
    for i in range(1,len(frame)):
        previous,current = frame.iloc[i-1],frame.iloc[i]
        date = current['date']
        if date in splits:
            continue # Split-adjusted OHLC basis needs an independent source review.
        observed = (previous.adjusted_close/previous.close)/(current.adjusted_close/current.close)
        expected = 1-dividends.get(date,0)/previous.close
        if not math.isfinite(observed) or abs(observed-expected)>0.00005:
            issues.append({'date':date,'observed_factor_ratio':observed,'expected_dividend_factor_ratio':expected})
    return {'status':'PASS' if not issues and not invalid else 'FAIL',
            'scope':'provider-internal consistency only','tolerance_absolute':0.00005,
            'dividend_events':len(dividends),'split_events':len(splits),'invalid_split_dates':invalid,
            'factor_discrepancies':issues,'independent_verification':False}


def earnings_coverage(frame,start,end):
    months = pd.period_range(start=start,end=end,freq='Q')
    # For AA's calendar fiscal year, reports occur in Jan/Apr/Jul/Oct.
    # This diagnostic flags missing publication quarters, never generates event dates.
    observed = set(pd.to_datetime(frame.event_date).dt.to_period('Q').astype(str)) if len(frame) else set()
    return {'diagnostic':'calendar-quarter publication coverage; not a complete earnings schedule guarantee',
            'quarters_without_publication':[str(q) for q in months if str(q) not in observed],
            'duplicate_publication_dates':frame.loc[frame.event_date.duplicated(False),'event_date'].tolist() if len(frame) else []}


def main():
    if sys.prefix == sys.base_prefix: raise RuntimeError('Use .venv')
    if len(sys.argv)==3 and sys.argv[1]=='--render-existing':
        report_path = Path(sys.argv[2]).resolve()
        report = json.loads(report_path.read_text())
        enrich_report(report,ROOT)
        version=report_path.parent/('data_quality_AA-enriched-'+uuid.uuid4().hex+'.json')
        write_new(version,report)
        publish_report(report,ROOT/'reports/AA_data_quality.json')
        return render_report(report,report_path.parent,ROOT/'data/raw'/report['run_id'],ROOT/'data/processed'/report['run_id'])
    stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
    reports = ROOT/'reports/data_agent'/stamp
    reports.mkdir(parents=True,exist_ok=False)
    with (reports/'acquisition.log').open('x',encoding='utf-8') as log:
        with contextlib.redirect_stdout(log): run()
    report = json.loads((ROOT/'reports/AA_data_quality.json').read_text())
    raw = ROOT/'data/raw'/report['run_id']
    processed = ROOT/'data/processed'/report['run_id']
    actions = {}
    for symbol in ('AA','SPY','XLB'):
        if 'parquet' in report['datasets'].get(symbol,{}):
            frame = pd.read_parquet(ROOT/report['datasets'][symbol]['parquet'])
            payload = json.loads((raw/(symbol+'.response')).read_bytes())['chart']['result'][0]
            meta = payload['meta']
            dates_utc = [datetime.fromtimestamp(t,timezone.utc).date().isoformat() for t in payload['timestamp']]
            from zoneinfo import ZoneInfo
            local_dates = [datetime.fromtimestamp(t,ZoneInfo('America/New_York')).date().isoformat() for t in payload['timestamp']]
            report['datasets'][symbol]['timezone_checks'] = {
                'provider_exchange_timezone':meta.get('exchangeTimezoneName'),
                'provider_currency':meta.get('currency'),
                'UTC_and_exchange_session_dates_match':dates_utc==local_dates,
                'exchange_timezone_expected':meta.get('exchangeTimezoneName')=='America/New_York'}
            actions[symbol] = adjustment_checks(frame,payload.get('events',{}))
            report['datasets'][symbol]['adjustment_checks'] = actions[symbol]
    feeds = []
    feed_failures = []
    for host,name in [('news.alcoa.com','issuer_all_news'),('investors.alcoa.com','issuer_investor_news')]:
        try:
            content,source = fetch('https://'+host+'/feed/PressRelease.svc/GetPressReleaseList',raw,name,
                {'pageSize':-1,'pageNumber':0,'year':-1,'bodyType':2,'pressReleaseDateFilter':3,'includeTags':'true','excludeSelection':1})
            items = json.loads(content)['GetPressReleaseListResult']
            frame = extract(items,source)
            if len(frame):
                frame['source_url'] = frame.source_url.map(lambda u:urljoin('https://'+host,u))
                parquet_new(frame,processed/(name+'_earnings.parquet'))
            write_new(processed/(name+'_earnings_coverage.json'),earnings_coverage(frame,'2017-01-01','2026-10-15'))
            feeds.append({'source':source,'records':len(frame),'frame':frame,'items':items})
        except Exception as exc:
            feed_failures.append({'source':host,'error':str(exc)})
    if feeds:
        combined = pd.concat([f['frame'] for f in feeds],ignore_index=True).drop_duplicates(['event_date','source_timestamp_raw']).sort_values('event_date').reset_index(drop=True)
        parquet_new(combined,processed/'AA_earnings.parquet')
        coverage = earnings_coverage(combined,'2017-01-01','2026-10-15')
        report['earnings'] = {'records':len(combined),'dataset':str((processed/'AA_earnings.parquet').relative_to(ROOT)),
            'distinct_publication_dates':int(combined.event_date.nunique()),
            'sources':[{'metadata':f['source'],'records':f['records']} for f in feeds],
            'failures':feed_failures,'coverage':coverage,
            'UTC_timestamp_verified':False,'historical_schedule_known_at_verified':False}
    else:
        report['earnings'] = {'records':0,'failures':feed_failures,'status':'FAIL'}
    # Document an actual independent price-source attempt, without silently substituting it.
    try:
        content,source = fetch('https://stooq.com/q/d/l/',raw,'independent_stooq_AA',
            {'s':'aa.us','i':'d','d1':'20170101','d2':'20261015'})
        if not content.decode(errors='replace').startswith('Date,Open,High,Low,Close,Volume'):
            raise ValueError('Independent source returned non-OHLCV content (HTML/challenge); not usable market data')
        report['independent_source_attempt'] = {'source':source,'status':'REVIEW_REQUIRED_NOT_VERIFIED',
                                               'csv_header':content[:100].decode(errors='replace').splitlines()[0]}
    except Exception as exc:
        report['independent_source_attempt'] = {'status':'FAIL','error':str(exc)}
    report['critical_failures'] = ['Exact earnings timestamp timezones and historical known-at schedules are not verified',
                                  'Independent corporate-action/adjustment verification is not complete']
    if report.get('earnings',{}).get('coverage',{}).get('quarters_without_publication'):
        report['critical_failures'].append('Earnings publication quarter coverage has gaps')
    for symbol,result in report['datasets'].items():
        if result.get('status')=='FAIL' or result.get('adjustment_checks',{}).get('status')=='FAIL':
            report['critical_failures'].append(symbol+' price/action validation failed')
    report['field_sources'] = {
        'date':'Yahoo chart.timestamp: epoch UTC, cross-checked against America/New_York and XNYS',
        'open/high/low/close/volume':'Yahoo chart.result.indicators.quote; provider basis retained, not silently readjusted',
        'adjusted_close':'Yahoo chart.result.indicators.adjclose; provider supplied, independent verification pending',
        'dividends/splits':'Yahoo chart.result.events; raw event dates, amounts and ratios retained',
        'earnings event_date/source_timestamp_raw':'Issuer Q4 public press-release feed PressReleaseDate; timezone unspecified',
        'earnings announcement_timestamp_utc/schedule_known_at_utc':'NULL until evidence verifies timezone and historical schedule availability',
        'benchmark OHLCV':'Yahoo SPY broad-market and XLB materials-sector ETF chart fields',
        'retrieved_utc/source_sha256':'Locally recorded actual response retrieval time and SHA256',
        'exchange sessions':'Installed exchange-calendars XNYS version '+__import__('importlib.metadata',fromlist=['version']).version('exchange-calendars')}
    report['dataset_approved'] = False
    report['status'] = 'FAIL'
    report['note'] = 'This is data-quality evaluation only; no OOS performance or strategy computation occurred.'
    enrich_report(report,ROOT)
    write_new(reports/'data_quality_AA.json',report)
    publish_report(report,ROOT/'reports/AA_data_quality.json')
    return render_report(report,reports,raw,processed)


def render_report(report,reports,raw,processed):
    actions = {symbol:r.get('adjustment_checks',{}) for symbol,r in report['datasets'].items()}
    test_id = uuid.uuid4().hex
    test_xml = reports/('tests-'+test_id+'.xml')
    test_log = reports/('tests-'+test_id+'.log')
    result = subprocess.run([sys.executable,'-m','pytest','-q','tests/test_data_agent.py','--junitxml',str(test_xml)],cwd=ROOT,capture_output=True,text=True)
    test_log.write_text(result.stdout+'\n'+result.stderr,encoding='utf-8')
    lines = ['# AA data quality','', '**Result: FAIL — not approved for point-in-time strategy research.**','',
             'Run: '+report['run_id'],'','## Acquisition and price checks','',
             '| Dataset | Complete bars | First session | Last session | Price checks |','|---|---:|---|---|---|']
    for symbol,r in report['datasets'].items():
        lines.append(f"| {symbol} | {r.get('rows','N/A')} | {r.get('first_session','N/A')} | {r.get('last_session','N/A')} | {r.get('status')} |")
    lines += ['','## Exact completeness, sources and timestamps','']
    for symbol,r in report['datasets'].items():
        q=r.get('observation_quality',{})
        lines += [f'### {symbol}','',
            'Requested range: `'+json.dumps(r.get('requested_range',{}))+'`',
            'Observed/expected rows: '+str(q.get('observed_rows'))+'/'+str(q.get('expected_daily_bars')),
            'Missing trading dates: `'+json.dumps(q.get('missing_trading_dates',[]))+'`',
            'Duplicate dates: `'+json.dumps(q.get('duplicate_dates',[]))+'`',
            'Missing field observations: `'+json.dumps(q.get('missing_field_observations',{}))+'`',
            'Source: `'+r.get('source',{}).get('url','unavailable')+'`',
            'Timestamp quality: `'+json.dumps(r.get('timestamp_quality',{}))+'`','']
    lines += ['','AA is the only research stock. SPY and XLB are benchmarks. Raw responses use unique directories and exclusive creation; no earlier raw file was overwritten.',
              '','Checks executed: missing/duplicate XNYS dates, OHLC consistency, positive finite prices, finite nonnegative volume, Parquet roundtrip, UTC versus New York dates, dividend factor consistency and split ratio validity.',
              '','## Corporate actions and adjustments','',json.dumps(actions,indent=2).join(['```json\n','\n```']),
              '','Provider-internal checks do not establish independent adjustment correctness. Provider-adjusted history can be revised after corporate actions; it is not proof of original point-in-time availability.',
              '','## Earnings','',f"Extracted publication records: {report['earnings'].get('records',0)}; distinct publication dates: {report['earnings'].get('distinct_publication_dates','not counted')}.",
              '','Actual issuer timestamps are preserved without assuming a timezone. UTC and historical schedule-known-at fields remain NULL. Retrospective issuer publication records do not prove that a future earnings blackout date was known at each historical signal time.',
              '', 'Coverage: `'+json.dumps(report['earnings'].get('coverage',{}))+'`',
              '', 'Earnings timestamp/revision quality: `'+json.dumps(report['earnings'].get('timestamp_quality',{}))+'`',
              '', '**No current earnings calendar is used to fill historical gaps.** A revised announcement date must have its own source version and historical known-at time. Use only the version available by the historical decision; a retrospective actual date or retrieval timestamp is not a substitute.',
              '','## Field provenance','']
    lines += ['- **'+key+'**: '+value for key,value in report['field_sources'].items()]
    lines += ['','Raw: `'+str(raw)+'`','Processed: `'+str(processed)+'`',
              'Latest JSON evidence: `'+str(ROOT/'reports/AA_data_quality.json')+'` (previous versions preserved)',
              '','## Automated tests','',f'Executed `{sys.executable} -m pytest -q tests/test_data_agent.py`; exit code {result.returncode}.',
              'JUnit: `'+str(test_xml)+'`; log: `'+str(test_log)+'`',
              '','## Approval blockers','']
    lines += ['- '+issue for issue in report['critical_failures']]
    lines += ['','No features, strategy optimization, signals, OOS evaluation, Slack messages or GitHub writes were performed.']
    text='\n'.join(lines)+'\n'
    (reports/('data_quality_AA-'+test_id+'.md')).write_text(text,encoding='utf-8')
    canonical=ROOT/'data_quality_AA.md'
    if canonical.exists():
        with (reports/('previous_data_quality_AA-'+test_id+'.md')).open('xb') as stream: stream.write(canonical.read_bytes())
    canonical.write_text(text,encoding='utf-8')
    print(json.dumps({'result':'FAIL','report':str(canonical),'evidence':str(reports),
                      'datasets':{s:r.get('rows') for s,r in report['datasets'].items()},
                      'earnings_records':report['earnings'].get('records',0),'tests_exit_code':result.returncode},indent=2))
    return 1


if __name__ == '__main__': raise SystemExit(main())

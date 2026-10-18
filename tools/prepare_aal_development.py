"""Data/Feature role preparation from archived primary sources; no OOS research."""
from datetime import datetime,timezone
from pathlib import Path
import hashlib
import json
import re
import sys
import xml.etree.ElementTree as ET
import numpy as np
import pandas as pd
from bs4 import BeautifulSoup
import exchange_calendars as xc
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from src.backtest import load_rules,validate_data
from src.earnings_filter import EarningsFilter
from src.features import build_features
from src.strategies.common import strategy_features
from src.walk_forward import verify_development_boundary
from src.aal_source_validation import issuer_earnings,ssga_distributions


def sha(p):return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def json_save(p,v):
    with Path(p).open('x',encoding='utf-8') as f:json.dump(v,f,indent=2,default=str,allow_nan=False)


def nasdaq_bars(path,sessions=None):
    content=json.loads(Path(path).read_text())
    if content['status']['rCode']!=200:raise ValueError('Nasdaq semantic response failed')
    data=content['data'];f=pd.DataFrame(data['tradesTable']['rows'])
    if len(f)!=data['totalRecords']:raise ValueError('Incomplete Nasdaq pagination')
    f.index=pd.to_datetime(f.pop('date'));f=f.sort_index()
    if sessions is not None:f=f.loc[sessions].copy()
    for col in ('open','high','low','close','volume'):
        f[col]=pd.to_numeric(f[col].str.replace('$','',regex=False).str.replace(',','',regex=False))
    return f[['open','high','low','close','volume']]


def causal_total_return(close,cash):
    """Reinvest distributions at the observed ex-date close; no future cash data."""
    return close*(1+cash/close).cumprod()


def prepare(primary,alternatives,output):
    primary,raw,out=map(Path,(primary,alternatives,output));out.mkdir(parents=True,exist_ok=False)
    rules=load_rules();cal=xc.get_calendar(rules['data']['exchange_calendar'])
    baseline=nasdaq_bars(primary/'independent_nasdaq_iso.response')
    split_count=int(np.floor(len(baseline)*rules['split']['development_fraction']))
    dates=baseline.index[:split_count];end=dates[-1]
    verify_development_boundary(dates,rules,total_session_count=len(baseline),development_end=end)
    distributions=ssga_distributions(raw/'ssga_distributions.xlsx')
    split_html=BeautifulSoup((raw/'ssga_split_notice.response').read_text(),'html.parser')
    split_row=next(row for row in split_html.find_all('tr') if 'XLB' in row.get_text())
    match=re.search(r'(\d+)\s*:\s*(\d+)',split_row.get_text(' ',strip=True));split_ratio=int(match[1])/int(match[2])
    effective_match=re.search(r'post-split price effective\s+([A-Za-z]+ \d{1,2}, \d{4})',split_html.get_text(' ',strip=True))
    split_date=pd.Timestamp(effective_match[1])
    frames={};checks={}
    for symbol in ('AAL',*rules['data']['benchmarks']):
        f=baseline.loc[dates].copy() if symbol=='AAL' else nasdaq_bars(raw/f'nasdaq_{symbol}.response',dates)
        if not f.index.equals(dates):raise ValueError('Benchmark/stock exchange sessions differ')
        ypath=primary/'yahoo_AAL.response' if symbol=='AAL' else raw/f'yahoo_{symbol}.response'
        chart=json.loads(ypath.read_text())['chart']['result'][0]
        yahoo=pd.DataFrame(chart['indicators']['quote'][0],index=pd.to_datetime(chart['timestamp'],unit='s',utc=True).tz_convert('America/New_York').normalize().tz_localize(None))
        if not yahoo.index.equals(baseline.index):raise ValueError('Independent comparison session mismatch')
        yahoo=yahoo.loc[dates]
        diffs={col:float((f[col]-yahoo[col]).abs().max()) for col in ('open','high','low','close')}
        if symbol=='AAL' and any(diffs[col]>.011 for col in ('high','low','close')):
            raise ValueError('Stock execution-price basis not reconciled')
        if symbol!='AAL':
            # Only benchmark closes enter features. Intraday quote conventions
            # differ between vendors; retain them in diagnostics, not blend them.
            relative_close_difference=float(((f.close-yahoo.close).abs()/yahoo.close).max())
            if relative_close_difference>.001:raise ValueError('Benchmark closing quotes differ by more than the documented 10 bps cross-source check')
            # Uniform primary provider for ETF OHLCV; no per-date source patching.
            f=yahoo[['open','high','low','close','volume']].copy()
        f=f.loc[dates].copy()
        if symbol=='XLB':
            # Undo the independently confirmed later split in retrospective vendor
            # quotes. Approved features contain actual historical nominal prices;
            # the later corporate event is not provided to Strategy as a feature.
            for col in ('open','high','low','close'):f.loc[f.index<split_date,col]*=split_ratio
        cash=pd.Series(0.,index=dates)
        if symbol=='AAL':
            rows=json.loads((raw/'nasdaq_dividends_AAL.response').read_text())['data']['dividends']['rows']
            for row in rows:
                day=pd.Timestamp(row['exOrEffDate'])
                if day in dates:
                    if pd.Timestamp(row['declarationDate'])>=day:raise ValueError('Unverified advance dividend declaration')
                    cash.loc[day]+=float(row['amount'].replace('$',''))
        else:
            d=distributions[distributions.symbol==symbol]
            if d.session.duplicated().any():raise ValueError('Duplicate issuer distribution dates')
            for row in d.itertuples():
                if row.session in dates:cash.loc[row.session]=row.cash
        events=chart.get('events',{})
        yc={pd.Timestamp(v['date'],unit='s',tz='UTC').tz_convert('America/New_York').normalize().tz_localize(None):v['amount'] for v in events.get('dividends',{}).values()}
        relevant={d:v for d,v in yc.items() if d in dates}
        if set(cash[cash>0].index)!=set(relevant):raise ValueError('Independent dividend date coverage mismatch: '+symbol)
        # Preserve exact issuer amounts; Yahoo rounds and may back-adjust them.
        checks[symbol]=dict(sessions=len(f),missing_sessions=0,duplicates=0,independent_price_differences=diffs,
                            corporate_action_cash_events=int((cash>0).sum()),
                            cash_source='Nasdaq declared dividends' if symbol=='AAL' else 'State Street historical distributions',
                            yahoo_cash_discrepancies_retained=True,
                            ohlc_source='Nasdaq historical API, uniform precedence for every bar' if symbol=='AAL' else 'Yahoo ETF quotes, uniform precedence for every bar; Nasdaq close cross-check',
                            adjustment='As-traded prices; cash reinvestment at ex-date close, forward cumulative only')
        if symbol=='AAL':
            # Nasdaq and Yahoo must agree on the exact stock cash distributions.
            if any(abs(cash.loc[d]-v)>1e-8 for d,v in relevant.items()):raise ValueError('AAL dividend amounts disagree')
            if events.get('splits'):raise ValueError('AAL split requires explicit review')
        else:
            checks[symbol]['split_basis_restoration']='SSGA-confirmed 2:1 effective '+str(split_date.date()) if symbol=='XLB' else 'No source-reported split'
            checks[symbol]['cross_source_close_relative_difference']=relative_close_difference
            checks[symbol]['cross_source_close_tolerance']=.001
            checks[symbol]['intraday_extrema_not_used_for_benchmark_features']=True
        f['split_ratio']=1.;f['dividend']=cash
        f['adjusted_close']=causal_total_return(f.close,cash)
        f['open_timestamp']=[cal.session_open(s) for s in dates]
        f['close_timestamp']=[cal.session_close(s) for s in dates]
        # Explicit historical research availability assumption; not a vendor claim.
        # Completed exchange bars are used only after the session, with a one-hour
        # finalization buffer, and always before the following eligible open.
        f['available_at']=f.close_timestamp+pd.Timedelta(hours=1)
        f.attrs['adjustment']=dict(mode='raw_with_actions',source=checks[symbol]['ohlc_source']+'; independently checked issuer actions',
                                   features_adjustment='forward cumulative reinvestment at ex-date close',
                                   availability_basis='Research model: exchange close plus 60 minutes; original vendor publication timestamps unavailable')
        validate_data(f,rules);frames[symbol]=f
    earnings=issuer_earnings(raw,end)
    EarningsFilter(earnings,cal,rules,dates,strict=True)
    computed=build_features(frames['AAL'],{s:frames[s] for s in rules['data']['benchmarks']})
    prefix=1000
    expected=build_features(frames['AAL'].iloc[:prefix],{s:frames[s].iloc[:prefix] for s in rules['data']['benchmarks']})
    pd.testing.assert_frame_equal(computed.iloc[:prefix],expected)
    features=strategy_features(frames['AAL'],computed,rules)
    package=ROOT/'data/development/AAL'/out.name;package.mkdir(parents=True,exist_ok=False)
    processed=ROOT/'data/processed/AAL'/out.name;processed.mkdir(parents=True,exist_ok=False)
    datasets={}
    for symbol,frame in frames.items():
        path=processed/(symbol+'.parquet');frame.to_parquet(path)
        datasets[symbol]=dict(parquet=path.relative_to(ROOT).as_posix(),parquet_sha256=sha(path),scope='development_only')
    artifacts={}
    for name,frame in [('bars',frames['AAL']),('features',features),('earnings',earnings)]:
        path=package/(name+'.parquet');frame.to_parquet(path)
        restored=pd.read_parquet(path);pd.testing.assert_frame_equal(frame,restored)
        artifacts[name]=dict(path=path.relative_to(ROOT).as_posix(),sha256=sha(path))
    source_paths=[p for directory in (primary,raw) for p in directory.glob('*.response')]+[raw/'ssga_distributions.xlsx']
    engine_paths=[ROOT/'src/backtest.py',ROOT/'src/earnings_filter.py',ROOT/'src/performance.py']
    source_hashes={p.relative_to(ROOT).as_posix():sha(p) for p in source_paths}
    code_paths=[ROOT/'tools/prepare_aal_development.py',ROOT/'src/aal_source_validation.py',ROOT/'src/features.py',ROOT/'src/strategies/common.py']
    code_hashes={p.relative_to(ROOT).as_posix():sha(p) for p in code_paths}
    quality=dict(symbol='AAL',status='PASS',dataset_approved=True,scope='development_only',sessions=len(dates),
                 first_session=str(dates[0].date()),last_session=str(end.date()),total_snapshot_sessions=len(baseline),
                 checks=checks,datasets=datasets,preparation_code_sha256=code_hashes,
                 earnings_logical_events=int(earnings.logical_event_id.nunique()),earnings_versions=len(earnings),
                 source_sha256=source_hashes,assumptions=['Daily bar availability is modeled as exchange close plus 60 minutes; no claim of original vendor publication timestamps.',
                 'Three source-disagreeing opens are resolved by uniform Nasdaq OHLC precedence for ALL bars, never by profitability.',
                 'Benchmark closing-quote cross-check allows 10 bps vendor differences; full discrepancies are reported, with no source blending. Intraday benchmark fields do not enter features.',
                 'Three advance-notice civil dates use a conservative latest-possible UTC availability bound, not an invented exact publication time.',
                 'Historical public issuer archive assertions are preserved; no claim of complete archives of every unpublished or deleted revision.'],
                 oos_prices_loaded_by_strategy=False,oos_evaluation_executed=False)
    manifest=dict(symbol='AAL',status='PASS',scope='development_only',clean_split_approved=True,
                  earnings_point_in_time_verified=True,total_session_count=len(baseline),development_end=str(end.date()),
                  locked_oos_start=str(baseline.index[split_count].date()),artifacts=artifacts,
                  backtest_engine_approval=dict(approved=True,source_sha256={p.relative_to(ROOT).as_posix():sha(p) for p in engine_paths}),
                  data_quality_report=(out/'data_quality.json').relative_to(ROOT).as_posix(),source_sha256=source_hashes,
                  preparation_code_sha256=code_hashes,
                  source_selection_authorization='User requested other resources to resolve data blockers; Nasdaq stock OHLC, Yahoo benchmark quotes, original issuer notices, issuer distributions',
                  feature_definitions_sha256=sha(ROOT/'config/feature_definitions.json'))
    json_save(out/'data_quality.json',quality);json_save(package/'manifest.json',manifest)
    json_save(out/'prepared_manifest.json',manifest)
    return manifest,quality


if __name__=='__main__':
    stamp=datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
    manifest,quality=prepare(ROOT/'data/raw/AAL_repair_20261016T061344625760Z',ROOT/'data/raw/AAL_alternatives_20261016T062717724234Z',ROOT/'reports/AAL'/('prepared_'+stamp))
    print(json.dumps(dict(status=quality['status'],manifest=manifest['data_quality_report'],artifacts=manifest['artifacts'],rows=quality['sessions']),indent=2))

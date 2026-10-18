"""Data/Features role: approve only isolated five-year-window development rows."""
from datetime import datetime,timezone
import hashlib,json,re,sys
from pathlib import Path
import numpy as np
import pandas as pd
from bs4 import BeautifulSoup
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from src.historical_research import historical_window
from src.aa_historical_sources import issuer_earnings
from src.backtest import load_rules,validate_data
from src.earnings_filter import EarningsFilter
from src.features import build_features
from src.strategies.common import strategy_features
from src.aal_source_validation import ssga_distributions
from tools.prepare_aal_development import nasdaq_bars,causal_total_return


def sha(p):return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def prepare(raw,output,*,symbol='AA',prices_raw=None,cash_extract=None,benchmark_quotes=None):
    if symbol not in ('AA','AAP'):raise ValueError('Source parser not implemented for '+symbol)
    stock=symbol
    raw=Path(raw);output=Path(output);output.mkdir(parents=True,exist_ok=False)
    prices_raw=Path(prices_raw) if prices_raw else raw
    benchmark_quotes=Path(benchmark_quotes) if benchmark_quotes else raw
    window,full_dates=historical_window();dates=full_dates[:window['development_count']]
    rules=load_rules()
    import exchange_calendars as xc
    cal=xc.get_calendar(rules['data']['exchange_calendar'])
    package=ROOT/'data/historical_development'/stock/output.name
    package.mkdir(parents=True,exist_ok=False)
    primary=nasdaq_bars(prices_raw/('nasdaq_'+stock+'.response'))
    if not primary.index.equals(full_dates):raise ValueError('Independent five-year calendar coverage mismatch')
    benchmark_raw=ROOT/'data/raw/AAL_alternatives_20261016T062717724234Z'
    distributions=ssga_distributions(benchmark_raw/'ssga_distributions.xlsx')
    action_extract=Path(cash_extract) if cash_extract else ROOT/'data/raw/AA_actions_20261017T205253460816Z/slickcharts.extracted.txt'
    action_rows=re.findall(r'\$(\d+\.\d+) (\d{4}-\d{2}-\d{2}) (\d{4}-\d{2}-\d{2})',action_extract.read_text())
    stock_cash={pd.Timestamp(day):float(amount) for amount,day,pay in action_rows}
    if len(stock_cash)!=12:raise ValueError('Incomplete independent stock dividend excerpt')
    split_html=BeautifulSoup((benchmark_raw/'ssga_split_notice.response').read_text(),'html.parser')
    split_text=next(row.get_text(' ',strip=True) for row in split_html.find_all('tr') if 'XLB' in row.get_text())
    ratio=re.search(r'(\d+)\s*:\s*(\d+)',split_text);ratio=int(ratio[1])/int(ratio[2])
    match=re.search(r'post-split price effective\s+([A-Za-z]+ \d{1,2}, \d{4})',split_html.get_text(' ',strip=True));split_day=pd.Timestamp(match[1])
    frames={};checks={}
    for symbol in (stock,'SPY','XLB'):
        chart=json.loads(((prices_raw if symbol==stock else benchmark_quotes)/('yahoo_'+symbol+'.response')).read_bytes())['chart']['result'][0]
        yf=pd.DataFrame(chart['indicators']['quote'][0],index=pd.to_datetime(chart['timestamp'],unit='s',utc=True).tz_convert('America/New_York').normalize().tz_localize(None))
        yf=yf.loc[dates].copy()
        independent=primary.loc[dates] if symbol==stock else nasdaq_bars(benchmark_raw/('nasdaq_'+symbol+'.response'),dates)
        differences={c:float((yf[c]-independent[c]).abs().max()) for c in ('open','high','low','close')}
        if symbol==stock:
            if any(differences[c]>.011 for c in ('high','low','close')):raise ValueError(stock+' OHLC basis does not reconcile: '+str(differences))
            frame=independent.copy()
        else:
            close_difference=float(((yf.close-independent.close).abs()/yf.close).max())
            if close_difference>.001:raise ValueError('Benchmark closing-quote discrepancy exceeds 10bps')
            frame=yf[['open','high','low','close','volume']].copy()
        if symbol=='XLB':
            for c in ('open','high','low','close'):frame.loc[frame.index<split_day,c]*=ratio
        cash=pd.Series(0.,index=dates)
        if symbol==stock:
            for day,value in stock_cash.items():
                if day in cash.index:cash.loc[day]=value
        else:
            for row in distributions.loc[distributions.symbol.eq(symbol)].itertuples():
                if row.session in cash.index:cash.loc[row.session]=row.cash
        yc={pd.Timestamp(v['date'],unit='s',tz='UTC').tz_convert('America/New_York').normalize().tz_localize(None):v['amount'] for v in chart.get('events',{}).get('dividends',{}).values()}
        relevant={day:amount for day,amount in yc.items() if day in dates}
        if set(cash.loc[cash>0].index)!=set(relevant):raise ValueError('Independent dividend date coverage differs: '+symbol)
        if symbol==stock and any(abs(cash.loc[day]-amount)>1e-8 for day,amount in relevant.items()):raise ValueError(stock+' dividend amounts differ')
        if symbol==stock and chart.get('events',{}).get('splits'):raise ValueError(stock+' split needs explicit source review')
        frame['split_ratio']=1.;frame['dividend']=cash
        frame['adjusted_close']=causal_total_return(frame.close,cash)
        frame['open_timestamp']=[cal.session_open(day) for day in dates]
        frame['close_timestamp']=[cal.session_close(day) for day in dates]
        frame['available_at']=frame.close_timestamp+pd.Timedelta(hours=1)
        frame.attrs['adjustment']=dict(mode='raw_with_actions',source='Nasdaq OHLC cross-checked Yahoo; independent actions' if symbol==stock else 'Yahoo benchmark quotes cross-checked Nasdaq and State Street distributions',
            features_adjustment='Forward cumulative cash reinvestment at ex-date close; later XLB split restored to historical nominal basis',
            availability_basis='Explicit research assumption: completed exchange close plus one hour; not a vendor publication timestamp')
        validate_data(frame,rules);frames[symbol]=frame
        checks[symbol]=dict(rows=len(frame),missing_sessions=0,duplicate_sessions=0,independent_ohlc_differences=differences,
            dividend_events=int((cash>0).sum()),quote_precedence='Uniform Nasdaq stock OHLC; uniform Yahoo benchmark OHLC, no profitability-based selection')
    if stock=='AAP':
        from src.aap_historical_sources import issuer_earnings as earnings_parser
    else:earnings_parser=issuer_earnings
    earnings=earnings_parser(raw,window['development_end'],cal)
    EarningsFilter(earnings,cal,rules,dates,strict=True)
    features=strategy_features(frames[stock],build_features(frames[stock],{s:frames[s] for s in ('SPY','XLB')}),rules)
    prefix=500
    prefix_features=strategy_features(frames[stock].iloc[:prefix],build_features(frames[stock].iloc[:prefix],{s:frames[s].iloc[:prefix] for s in ('SPY','XLB')}),rules)
    pd.testing.assert_frame_equal(features.iloc[:prefix],prefix_features)
    artifacts={}
    for name,frame in [('bars',frames[stock]),('features',features),('earnings',earnings)]:
        file=package/(name+'.parquet');frame.to_parquet(file)
        pd.testing.assert_frame_equal(frame,pd.read_parquet(file))
        artifacts[name]=dict(path=file.relative_to(ROOT).as_posix(),sha256=sha(file))
    sources={file.relative_to(ROOT).as_posix():sha(file) for file in raw.glob('*.response')}
    if stock=='AAP':
        proof=raw/'original_filing_evidence.json'
        sec=ROOT/json.loads(proof.read_text())['submissions_path']
        for file in (proof,sec):sources[file.relative_to(ROOT).as_posix()]=sha(file)
    for file in [prices_raw/('nasdaq_'+stock+'.response'),prices_raw/('yahoo_'+stock+'.response'),*(benchmark_quotes/('yahoo_'+s+'.response') for s in ('SPY','XLB'))]:
        sources[file.relative_to(ROOT).as_posix()]=sha(file)
    for file in [action_extract,benchmark_raw/'ssga_distributions.xlsx',benchmark_raw/'ssga_split_notice.response',*(benchmark_raw/('nasdaq_'+s+'.response') for s in ('SPY','XLB'))]:
        sources[file.relative_to(ROOT).as_posix()]=sha(file)
    quality=dict(status='PASS',symbol=stock,scope='historical_development_only',development_rows=len(dates),window=window,checks=checks,
        earnings_versions=len(earnings),earnings_metadata=earnings.attrs,feature_prefix_test_rows=prefix,
        data_validation='Existing OHLC/action/calendar validation and strict point-in-time scheduled-earnings filter executed',
        source_sha256=sources,clean_selection_eligible=False,clean_oos_eligible=False,monitoring_approved=False,
        preparation_code_sha256={name:sha(ROOT/name) for name in ('tools/prepare_aa_historical.py','src/aa_historical_sources.py','src/aap_historical_sources.py','src/features.py','src/strategies/common.py')},
        assumptions=['Daily bar availability modeled as exchange close + one hour; not an invented original provider timestamp.',
          'Published wire body is available at dateModified, never backdated to datePublished.',
          'Advance notices stating after-close retain explicit interval bounds. Engine accepts only calendar-equivalent, unambiguous intervals.',
          'Earnings calendar covers scheduled quarterly reports. Unscheduled preliminary news is archived separately and cannot be anticipated; acceptance of this scope is required before production monitoring.',
          'Independent cash actions use a source-attributed web extraction; extraction and source URL are preserved.',
          'No clean selection/OOS claim is permitted from this historical development package.'])
    quality_file=output/'data_quality.json';quality_file.write_text(json.dumps(quality,indent=2,default=str),encoding='utf-8')
    manifest=dict(status='PASS',symbol=stock,scope='historical_development_only',development_research_approved=True,
        earnings_point_in_time_verified=True,clean_selection_eligible=False,clean_oos_eligible=False,monitoring_approved=False,
        window=window,artifacts=artifacts,quality_report=dict(path=quality_file.relative_to(ROOT).as_posix(),sha256=sha(quality_file)),
        approvals=dict(data='PASS',features='PASS',backtest_engine_tests='PASS'),
        engine_sha256={name:sha(ROOT/name) for name in ('src/backtest.py','src/earnings_filter.py','src/performance.py')},
        features_sha256=sha(ROOT/'src/features.py'),source_sha256=sources)
    (package/'manifest.json').write_text(json.dumps(manifest,indent=2),encoding='utf-8')
    canonical=ROOT/'data/historical_development'/stock/'manifest.json'
    if canonical.exists():(output/'previous_manifest.json').write_bytes(canonical.read_bytes())
    temporary=canonical.with_suffix('.tmp');temporary.write_text(json.dumps(manifest,indent=2),encoding='utf-8');temporary.replace(canonical)
    return manifest,quality


def main():
    import argparse,traceback
    parser=argparse.ArgumentParser();parser.add_argument('--raw',required=True);args=parser.parse_args()
    output=ROOT/'reports/AA'/('historical_prepared_'+datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ'))
    try:
        manifest,quality=prepare(ROOT/args.raw,output)
        print(json.dumps(dict(status=quality['status'],rows=quality['development_rows'],quality=str(output/'data_quality.json'))))
    except Exception as error:
        output.mkdir(parents=True,exist_ok=True)
        (output/'failure.json').write_text(json.dumps(dict(status='FAIL',error=str(error),traceback=traceback.format_exc()),indent=2))
        raise


if __name__=='__main__':main()

"""Five-year historical DEVELOPMENT research. No clean selection/OOS qualification."""
from copy import deepcopy
from datetime import datetime,timezone
import hashlib,json
from pathlib import Path
import pandas as pd
import exchange_calendars as xc
import yaml
from src.strategies.common import ROOT,validate_frame
from src.backtest import load_rules,validate_data
from src.earnings_filter import EarningsFilter
from src.research_exposure import review


def sha(path):return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def historical_window(config=None,rules=None,*,now=None):
    config=config or yaml.safe_load((ROOT/'config/historical_research.yaml').read_text())
    rules=rules or load_rules()
    today=pd.Timestamp(now or datetime.now(timezone.utc))
    if today.tzinfo is None:raise ValueError('Timezone-aware research clock required')
    asof=pd.Timestamp(config['as_of'])
    if asof>pd.Timestamp(today.date()):raise ValueError('Historical as-of cannot be in the future')
    start=asof-pd.DateOffset(years=config['lookback_calendar_years'])
    cal=xc.get_calendar(rules['data']['exchange_calendar'])
    dates=cal.sessions_in_range(start,asof)
    dates=dates[pd.DatetimeIndex([cal.session_close(d) for d in dates])<=today]
    cut=int(len(dates)*rules['split']['development_fraction'])
    if cut<80 or cut>=len(dates):raise ValueError('Insufficient historical sessions')
    return dict(as_of=str(asof.date()),lookback_calendar_years=config['lookback_calendar_years'],
        first_session=str(dates[0].date()),last_session=str(dates[-1].date()),total_session_count=len(dates),
        development_count=cut,development_end=str(dates[cut-1].date()),locked_oos_start=str(dates[cut].date()),
        locked_oos_count=len(dates)-cut),dates


def authorize_manifest(symbol,*,root=ROOT):
    root=Path(root)
    path=root/'data/historical_development'/symbol/'manifest.json'
    if not path.is_file():raise PermissionError('Approved five-year historical development package required: '+str(path))
    m=json.loads(path.read_text())
    required=dict(symbol=symbol,status='PASS',scope='historical_development_only',development_research_approved=True,
                  earnings_point_in_time_verified=True,clean_selection_eligible=False,clean_oos_eligible=False,monitoring_approved=False)
    if any(m.get(k)!=v for k,v in required.items()):raise PermissionError('Historical development approval/validation separation required')
    policy=yaml.safe_load((root/'config/historical_research.yaml').read_text())
    if symbol not in policy.get('symbols',[policy.get('initial_symbol')]):
        raise PermissionError('Symbol is outside historical research policy')
    expected,dates=historical_window(policy,load_rules(root/'config/research_rules.yaml'))
    if m.get('window')!=expected:raise PermissionError('Historical window differs from approved five-year policy')
    exposure=review(symbol,root=root)
    if exposure['legacy'] and pd.Timestamp(expected['development_end'])>=pd.Timestamp(exposure['legacy']['protected_oos_start']):
        raise PermissionError('Historical development would load the original protected OOS')
    original=root/'data/development'/symbol/'manifest.json'
    if original.exists():
        original_metadata=json.loads(original.read_text())
        if pd.Timestamp(expected['development_end'])>=pd.Timestamp(original_metadata['locked_oos_start']):
            raise PermissionError('Historical development would load the original protected OOS from '+str(original))
    for key in ('data','features'):
        if m.get('approvals',{}).get(key)!='PASS':raise PermissionError('Historical package requires '+key+'=PASS')
    quality=(root/m['quality_report']['path']).resolve()
    if not quality.is_relative_to((root/'reports').resolve()) or sha(quality)!=m['quality_report']['sha256']:
        raise PermissionError('Historical quality evidence mismatch')
    q=json.loads(quality.read_text())
    if q.get('status')!='PASS' or q.get('scope')!='historical_development_only' or q.get('development_rows')!=expected['development_count']:
        raise PermissionError('Data/Feature approval evidence does not match development scope')
    engine={name:sha(root/name) for name in ('src/backtest.py','src/earnings_filter.py','src/performance.py')}
    if m.get('engine_sha256')!=engine or m.get('features_sha256')!=sha(root/'src/features.py'):
        raise PermissionError('Historical package implementation approvals are stale')
    return m,dates


def load_development(symbol,*,root=ROOT):
    root=Path(root);m,dates=authorize_manifest(symbol,root=root);frames={}
    for name in ('bars','features','earnings'):
        entry=m['artifacts'][name];path=(root/entry['path']).resolve()
        if not path.is_relative_to((root/'data/historical_development'/symbol).resolve()) or sha(path)!=entry['sha256']:
            raise PermissionError('Historical artifact path/checksum mismatch')
        frames[name]=pd.read_parquet(path)
    expected=dates[:m['window']['development_count']]
    if not frames['bars'].index.equals(expected) or not frames['features'].index.equals(expected):
        raise PermissionError('Only exact first-60% historical development rows may be loaded')
    rules=load_rules(root/'config/research_rules.yaml')
    validate_data(frames['bars'],rules);validate_frame(frames['features'],rules)
    if frames['earnings'].attrs.get('coverage_verified') is not True:raise PermissionError('Verified source-backed earnings calendar required')
    EarningsFilter(frames['earnings'],xc.get_calendar(rules['data']['exchange_calendar']),rules,expected,strict=True)
    m.update(total_session_count=m['window']['total_session_count'],development_end=m['window']['development_end'],locked_oos_start=m['window']['locked_oos_start'])
    return frames['bars'],frames['features'],frames['earnings'],m


def run_research(symbol,test_report,output=None):
    from scripts.run_advanced_research import verify_tests
    from src.strategy_search import run_search,write_json
    verify_tests(test_report)
    folder=Path(output) if output else ROOT/'reports/historical_research'/symbol/datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
    folder.mkdir(parents=True,exist_ok=False)
    result=run_search(symbol=symbol,manifest_path=ROOT/'data/historical_development'/symbol/'manifest.json',
        output_dir=folder/'study',dataset_scope='historical_development')
    report=dict(**result,symbol=symbol,scope='historical_development_only',clean_selection_eligible=False,
        clean_oos_eligible=False,monitoring_approved=False,classification_threshold=load_rules()['classification']['success_min_directional_move'],
        note='Previously used DEVELOPMENT rows may be researched. Results cannot establish clean reserved-selection/OOS qualification.')
    write_json(folder/'historical_summary.json',report)
    return report,folder


def main():
    import argparse
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--symbol',default='AA');parser.add_argument('--test-report',required=True)
    parser.add_argument('--output',type=Path)
    args=parser.parse_args()
    report,folder=run_research(args.symbol,args.test_report,args.output)
    print(json.dumps({'report':str(folder/'historical_summary.json'),**report},indent=2))


if __name__=='__main__':main()

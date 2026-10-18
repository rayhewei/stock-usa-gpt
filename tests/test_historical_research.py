"""Synthetic permission/timing fixtures; no historical strategy-performance claims."""
from copy import deepcopy
import hashlib,json
from pathlib import Path
import pandas as pd
import pytest
import exchange_calendars as xc
from src.historical_research import historical_window,authorize_manifest
from src.aa_historical_sources import publication,quarter
from src.earnings_filter import EarningsFilter
from research.governance import require_execution,load_configuration
from tests.backtest_fixtures import bars,events,rules_zero_cost

ROOT=Path(__file__).resolve().parents[1]


def test_exact_five_year_window_and_legacy_exposure():
    window,dates=historical_window(now='2026-10-17T23:00:00Z')
    assert window['first_session']=='2021-10-18' and window['last_session']=='2026-10-16'
    assert window['total_session_count']==1255 and window['development_count']==753
    assert window['development_end']=='2024-10-15' and window['locked_oos_start']=='2024-10-16'
    assert len(dates[753:][dates[753:]<pd.Timestamp('2025-01-01')])==53


def test_no_unfinished_session_is_included():
    config=dict(as_of='2026-10-16',lookback_calendar_years=5)
    w,_=historical_window(config,now='2026-10-16T19:00:00Z')
    assert w['last_session']=='2026-10-15'
    with pytest.raises(ValueError,match='future'):
        historical_window(dict(as_of='2027-01-01',lookback_calendar_years=5),now='2026-10-17T12:00:00Z')


@pytest.fixture
def approved_metadata(tmp_path):
    # Explicit synthetic approval metadata, in a temporary workspace only.
    for name in ('config/historical_research.yaml','config/research_rules.yaml','config/exposure_register.yaml',
                 'src/backtest.py','src/earnings_filter.py','src/performance.py','src/features.py'):
        target=tmp_path/name;target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes((ROOT/name).read_bytes())
    w,_=historical_window()
    quality=tmp_path/'reports/quality.json';quality.parent.mkdir();quality.write_text(json.dumps(dict(status='PASS',scope='historical_development_only',development_rows=w['development_count'],fixture='SYNTHETIC metadata only')))
    m=dict(symbol='AA',status='PASS',scope='historical_development_only',development_research_approved=True,
        earnings_point_in_time_verified=True,clean_selection_eligible=False,clean_oos_eligible=False,monitoring_approved=False,
        window=w,approvals=dict(data='PASS',features='PASS',backtest_engine_tests='PASS'),
        quality_report=dict(path='reports/quality.json',sha256=hashlib.sha256(quality.read_bytes()).hexdigest()),
        engine_sha256={n:hashlib.sha256((tmp_path/n).read_bytes()).hexdigest() for n in ('src/backtest.py','src/earnings_filter.py','src/performance.py')},
        features_sha256=hashlib.sha256((tmp_path/'src/features.py').read_bytes()).hexdigest())
    path=tmp_path/'data/historical_development/AA/manifest.json';path.parent.mkdir(parents=True);path.write_text(json.dumps(m))
    return tmp_path,path,m


def test_previously_used_development_can_be_researched_without_claiming_clean_oos(approved_metadata):
    root,path,m=approved_metadata
    actual,_=authorize_manifest('AA',root=root)
    assert actual['window']['development_end']<'2025-01-01' and actual['clean_oos_eligible'] is False
    require_execution('strategy',symbol='AA',dataset_scope='historical_development',data_root=root)
    for stage in ('validation','monitoring'):
        with pytest.raises(PermissionError,match='cannot authorize'):
            require_execution(stage,symbol='AA',dataset_scope='historical_development',data_root=root)


@pytest.mark.parametrize('key,value',[('clean_oos_eligible',True),('clean_selection_eligible',True),
    ('monitoring_approved',True),('earnings_point_in_time_verified',False),('scope','two_stage_development')])
def test_historical_approval_cannot_be_laundered_into_clean_validation(approved_metadata,key,value):
    root,path,m=approved_metadata;m[key]=value;path.write_text(json.dumps(m))
    with pytest.raises(PermissionError):authorize_manifest('AA',root=root)


def test_quality_and_source_hashes_are_real_gates(approved_metadata):
    root,path,m=approved_metadata
    (root/'reports/quality.json').write_text('{"status":"FAIL"}')
    with pytest.raises(PermissionError,match='quality evidence'):authorize_manifest('AA',root=root)


def test_original_protected_oos_cannot_be_moved_into_historical_development(approved_metadata,monkeypatch):
    from src import historical_research as module
    root,path,m=approved_metadata
    w,dates=historical_window();w['development_end']='2025-01-02';m['window']=w
    path.write_text(json.dumps(m));monkeypatch.setattr(module,'historical_window',lambda *a,**kw:(w,dates))
    with pytest.raises(PermissionError,match='original protected OOS'):authorize_manifest('AA',root=root)


def interval_event(data):
    e=events([['notice',None,str(data.close_timestamp.iloc[0]),'SYNTHETIC original advance notice']])
    day=data.index[6];cal=xc.get_calendar('XNYS')
    e['announcement_precision']='after_close_interval'
    e['announcement_earliest']=cal.session_close(day)
    e['announcement_latest']=pd.Timestamp(day.date(),tz='America/New_York')+pd.Timedelta(days=1)
    return e


def test_after_close_notice_keeps_interval_and_identical_earnings_rules():
    d=bars(n=18);cal=xc.get_calendar('XNYS');rules=rules_zero_cost()
    e=interval_event(d);filtered=EarningsFilter(e,cal,rules,d.index)
    exact=events([['notice',str(d.close_timestamp.iloc[6]+pd.Timedelta(minutes=10)),str(d.close_timestamp.iloc[0]),'SYNTHETIC comparison fixture']])
    comparison=EarningsFilter(exact,cal,rules,d.index)
    assert pd.isna(e.announcement_timestamp.iloc[0]) and filtered.events[0]['event'] is None
    for day in d.index:
        assert filtered.restrictions(day,d.close_timestamp.iloc[1])==comparison.restrictions(day,d.close_timestamp.iloc[1])


def test_ambiguous_or_unknown_earnings_time_remains_rejected():
    d=bars(n=18);cal=xc.get_calendar('XNYS');e=interval_event(d)
    e['announcement_earliest']=d.open_timestamp.iloc[6]-pd.Timedelta(hours=1)
    with pytest.raises(ValueError,match='ambiguous'):EarningsFilter(e,cal,rules_zero_cost(),d.index)
    e['announcement_precision']='unknown'
    with pytest.raises(ValueError,match='Missing earnings'):EarningsFilter(e,cal,rules_zero_cost(),d.index)


def synthetic_publication(tmp_path,**changes):
    article=dict(**{'@type':'NewsArticle'},headline='Alcoa Schedules First Quarter 2024 Earnings Release',
        datePublished='2024-03-01T13:00:00Z',dateModified='2024-03-02T14:00:00Z')
    article.update(changes)
    file=tmp_path/'publication.html';file.write_text('<script type="application/ld+json">'+json.dumps(article)+'</script>Alcoa via Business Wire<a href="https://www.businesswire.com/news/home/SYNTHETIC/en/">Original</a>')
    return file,article['headline']


def test_current_publication_body_is_not_backdated_to_first_publication(tmp_path):
    path,title=synthetic_publication(tmp_path)
    result=publication(path,title)
    assert result['known_at']==pd.Timestamp('2024-03-02T14:00:00Z')
    assert result['published']==pd.Timestamp('2024-03-01T13:00:00Z')
    assert quarter('3Q21 Results: SYNTHETIC',result['published'])=='2021Q3'


def test_publication_requires_explicit_timezone_and_matching_source(tmp_path):
    path,title=synthetic_publication(tmp_path,datePublished='2024-03-01 13:00:00')
    with pytest.raises(ValueError,match='UTC/offset'):publication(path,title)
    path,title=synthetic_publication(tmp_path)
    with pytest.raises(ValueError,match='headline'):publication(path,'Different article')


def test_master_explicit_historical_mode_never_opens_selection(tmp_path,monkeypatch):
    import sys
    from src import historical_research as historical,two_stage_pipeline as pipeline
    calls=[]
    monkeypatch.setattr(pipeline,'verify_tests',lambda path:None)
    monkeypatch.setattr(historical,'run_research',lambda symbol,report,output:(calls.append(symbol) or {'status':'SYNTHETIC_DISPATCH_TEST'},tmp_path))
    def forbidden(*a,**kw):raise AssertionError('Historical dispatch must not enter clean selection/OOS workflow')
    monkeypatch.setattr(pipeline,'run',forbidden)
    monkeypatch.setattr(sys,'argv',['master','--mode','historical_development','--symbol','AA','--test-report','SYNTHETIC_TEST_REPORT'])
    assert pipeline.main()==0 and calls==['AA']


def test_master_historical_mode_cannot_dispatch_oos_validation(monkeypatch):
    import sys
    from src import two_stage_pipeline as pipeline
    monkeypatch.setattr(pipeline,'verify_tests',lambda path:None)
    monkeypatch.setattr(sys,'argv',['master','--mode','historical_development','--symbol','AA','--test-report','SYNTHETIC_TEST_REPORT','--validate'])
    with pytest.raises(SystemExit) as error:pipeline.main()
    assert error.value.code==2

"""Development boundary, exact fold assignment and per-candidate audit tests."""
from copy import deepcopy
import json
import pandas as pd
import pytest
from src import strategy_search as search
from src.walk_forward import verify_development_boundary,fold_assignment
from src.backtest import load_rules
from tests.test_strategy_modules import fixture_data
from tests.backtest_fixtures import events


def test_exact_expanding_indices_and_timestamps(fixture_data):
    bars,f = fixture_data
    c,r = search.load_search_config(),load_rules()
    folds = search.walk_forward_folds(len(f),c,r)
    expected = [(0,190,195,260),(0,255,260,325),(0,320,325,390)]
    assert [(a.start,a.stop,b.start,b.stop) for a,b in folds]==expected
    for i,((a,b),(start,end,vstart,vend)) in enumerate(zip(folds,expected)):
        assigned = fold_assignment(bars,f,a,b,i,5)
        assert [row['position'] for row in assigned['training']]==list(range(start,end))
        assert [row['position'] for row in assigned['validation']]==list(range(vstart,vend))
        assert [row['position'] for row in assigned['gap']]==list(range(end,vstart))
        assert assigned['purged_label_positions']==list(range(end-5,end))
        for kind in ('training','validation','gap'):
            for row in assigned[kind]:
                p = row['position']
                assert pd.Timestamp(row['session'])==bars.index[p]
                assert pd.Timestamp(row['open_timestamp'])==bars.open_timestamp.iloc[p]
                assert pd.Timestamp(row['close_timestamp'])==bars.close_timestamp.iloc[p]
                assert pd.Timestamp(row['available_at'])==bars.available_at.iloc[p]
                assert pd.Timestamp(row['signal_timestamp'])==bars.close_timestamp.iloc[p]+pd.Timedelta(nanoseconds=1)
        assert bars.index[end-1]<bars.index[vstart]
    positions = [p for _,v in folds for p in range(v.start,v.stop)]
    assert positions==list(range(195,390))


def test_boundary_uses_rules_and_metadata_only(fixture_data,monkeypatch):
    _,f = fixture_data
    monkeypatch.setattr(pd,'read_parquet',lambda *args:pytest.fail('OOS/file read'))
    r = load_rules()
    proof = verify_development_boundary(f.index,r,total_session_count=651,development_end=f.index[-1])
    assert proof['development_session_count']==390 and proof['development_fraction']==.6
    assert proof['oos_rows_loaded']==0
    other = deepcopy(r)
    other['split']['development_fraction']=.5
    with pytest.raises(PermissionError): verify_development_boundary(f.index,other,total_session_count=651,development_end=f.index[-1])
    with pytest.raises(ValueError): verify_development_boundary(f.index,r,total_session_count=None,development_end=f.index[-1])


def test_no_fold_count_override():
    c,r = search.load_search_config(),load_rules()
    c['development']['walk_forward_splits']=4
    with pytest.raises(ValueError,match='contradicts'): search.walk_forward_folds(390,c,r)


def test_uneven_last_fold_has_all_remaining_development_rows():
    folds = search.walk_forward_folds(391,search.load_search_config(),load_rules())
    assert [(a.stop,b.start,b.stop) for a,b in folds]==[(190,195,260),(255,260,325),(320,325,391)]


@pytest.mark.parametrize('family',['machine_learning','market_regime','hybrid'])
def test_supervised_fit_and_report_are_training_only(fixture_data,tmp_path,family):
    bars,f = fixture_data
    c,r = search.load_search_config(),load_rules()
    m = search.evaluate_candidate(family,{},bars,f,events(),r,c,development_end=f.index[-1],
                                  artifact_dir=tmp_path,total_session_count=650)
    report = json.loads((tmp_path/'walk_forward_report.json').read_text())
    assert report['scope']=='development_only' and report['oos_rows_loaded']==0
    assert report['metrics']==json.loads((tmp_path/'evaluation.json').read_text())
    assert report['boundary_verification']['status']=='VERIFIED_METADATA'
    for i,fold in enumerate(report['folds']):
        assert fold['status']=='COMPLETE'
        train_positions = {x['position'] for x in fold['training']}
        train_dates = {x['session'] for x in fold['training']}
        purged_dates = {str(f.index[p]) for p in fold['purged_label_positions']}
        assert set(fold['fit_sessions']).issubset(train_dates-purged_dates)
        if family=='machine_learning':
            assert pd.Timestamp(fold['training_label_end_max'])<=pd.Timestamp(fold['training'][-1]['session'])
        assert fold['execution_rules_sha256']==report['execution_rules_sha256']
        assert fold['earnings_rules_sha256']==report['earnings_rules_sha256']
        ledger = pd.read_csv(tmp_path/f'fold_{i}/trades.csv')
        assert len(ledger)==len(fold['completed_trades'])+len(fold['open_positions'])
        assert all(t['classification']=='OPEN' for t in fold['open_positions'])
    assert report['initial_search_evidence']==('INSUFFICIENT_EVIDENCE' if m['completed_trades']<5 else 'MINIMUM_MET')


def test_zero_trade_rejection_and_report(fixture_data,tmp_path,monkeypatch):
    from src.strategies.trend_following import Strategy
    bars,f = fixture_data
    def neutral(self,features,*,history=None):
        self.checked_query(features,history)
        return pd.DataFrame({'state':'NEUTRAL','signal_timestamp':features.signal_timestamp_utc},index=features.index)
    monkeypatch.setattr(Strategy,'generate_signals',neutral)
    m = search.evaluate_candidate('trend_following',{},bars,f,events(),load_rules(),search.load_search_config(),
                                  development_end=f.index[-1],artifact_dir=tmp_path,total_session_count=650)
    report = json.loads((tmp_path/'walk_forward_report.json').read_text())
    assert m['completed_trades']==0 and not m['eligible'] and m['score'] is None
    assert report['status']=='REJECTED' and report['initial_search_evidence']=='INSUFFICIENT_EVIDENCE'
    assert 'zero_completed_trades' in report['selection_reasons']


def test_report_exists_for_failed_candidate(fixture_data,tmp_path):
    bars,f = fixture_data
    with pytest.raises(PermissionError):
        search.evaluate_candidate('trend_following',{},bars,f,events(),load_rules(),search.load_search_config(),
                                  development_end=f.index[-2],artifact_dir=tmp_path,total_session_count=650)
    report = json.loads((tmp_path/'walk_forward_report.json').read_text())
    assert report['status']=='FAIL' and report['folds']==[]


def test_timeout_saves_failed_report(fixture_data,tmp_path):
    bars,f = fixture_data
    with pytest.raises(TimeoutError):
        search.bounded_evaluation(.001,'trend_following',{},bars,f,events(),load_rules(),search.load_search_config(),
                                  development_end=f.index[-1],artifact_dir=tmp_path,total_session_count=650)
    assert json.loads((tmp_path/'walk_forward_report.json').read_text())['status']=='FAIL'


def test_delayed_training_information_is_not_available_for_validation(fixture_data,tmp_path):
    bars,original = fixture_data
    f = original.copy()
    f.loc[f.index[180],'signal_timestamp_utc'] = f.signal_timestamp_utc.iloc[-1]
    with pytest.raises(PermissionError,match='unavailable at first validation'):
        search.evaluate_candidate('trend_following',{},bars,f,events(),load_rules(),search.load_search_config(),
                                  development_end=f.index[-1],artifact_dir=tmp_path,total_session_count=650)
    report = json.loads((tmp_path/'walk_forward_report.json').read_text())
    assert report['status']=='FAIL' and report['folds'][0]['status']=='FAIL'

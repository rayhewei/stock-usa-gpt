"""Known artificial metrics, not investment performance evidence."""
import json
import pandas as pd
import pytest
from src import strategy_search as search
from src.backtest import load_rules
from tests.test_persistent_strategy_search import metrics,config_for


@pytest.mark.parametrize('updates,reason',[
    ({'completed_trades':1,'success_rate':1.},'insufficient_completed_trades'),
    ({'mean_net_return':-.01},'nonpositive_net_return'),
    ({'folds_with_completed_trades':1},'insufficient_active_folds'),
    ({'positive_validation_folds':1},'insufficient_positive_folds'),
    ({'max_drawdown':.26},'excessive_drawdown'),
    ({'complexity':10001},'excessive_complexity'),
    ({'market_regimes_covered':1},'insufficient_market_regimes'),
    ({'market_regime_coverage':.5},'insufficient_market_regime_coverage'),
    ({'unknown_regime_completed_trades':1},'unknown_entry_regime')])
def test_hard_requirement_cannot_be_offset_by_large_reward(updates,reason):
    c = search.load_search_config()
    m = metrics(mean_net_return=10.,success_rate=1.,**{k:v for k,v in updates.items() if k not in ('mean_net_return','success_rate')})
    m.update(updates)
    assert reason in search.selection_gate(m,c)
    with pytest.raises(ValueError,match='before ranking'): search.robustness_score(m,c)


def test_exact_gate_boundaries_and_score_components():
    c = search.load_search_config()
    m = metrics(completed_trades=5,positive_validation_folds=2,market_regime_coverage=.67,max_drawdown=.25,complexity=10000)
    assert not search.selection_gate(m,c)
    components = search.score_components(m,c)
    assert set(components)==set(c['selection']['score_weights'])
    assert sum(components.values())==search.robustness_score(m,c)


@pytest.mark.parametrize('update',[{'success_rate':float('nan')},{'complexity':-1},{'completed_trades':1.5},{'success_rate':1.1}])
def test_invalid_metrics_rejected(update):
    with pytest.raises(ValueError): search.selection_gate(metrics(**update),search.load_search_config())


def test_regime_assignment_is_causal_and_uses_signal_timestamp():
    dates = pd.bdate_range('2025-01-06',periods=4)
    f = pd.DataFrame({'spy_momentum_20':[.1,-.1,0.,float('nan')]},index=dates)
    regimes = search.market_regimes(f)
    pd.testing.assert_series_equal(regimes.iloc[:2],search.market_regimes(f.iloc[:2]))
    times = pd.date_range('2025-01-06 21:00:00.000000001',periods=4,tz='UTC')
    signals = pd.DataFrame({'signal_timestamp':times},index=dates)
    trades = pd.DataFrame({'entry_signal_timestamp':times[:2], 'classification':['SUCCESS','FAILURE'],
                           'directional_return':[.2,-.1],'net_pnl':[100.,-50.]})
    m,ledger = search.regime_metrics(regimes,trades,signals,search.load_search_config())
    assert ledger.entry_market_regime.tolist()==['MARKET_UP','MARKET_DOWN']
    assert m['market_regimes_available']==3 and m['market_regimes_covered']==2
    assert m['market_regime_coverage']==2/3
    assert m['regime_metrics']['MARKET_FLAT']['completed_trades']==0
    assert m['regime_metrics']['MARKET_DOWN']['net_pnl']==-50.


def test_rejected_trial_has_no_reward_and_oos_rule_is_separate(tmp_path):
    c = config_for('trend_following',trials=1)
    result = search.execute_studies(c,load_rules(),tmp_path,{'symbol':'AA'},
                                   lambda *args:metrics(completed_trades=1,success_rate=1.,eligible=True))
    rows = json.loads((tmp_path/'all_trials.json').read_text())
    assert rows[0]['status']=='PRUNED' and rows[0]['value'] is None
    assert rows[0]['metrics']['score'] is None and rows[0]['metrics']['score_components'] is None
    assert result['best_per_family']['trend_following'] is None
    assert result['locked_oos_qualification']['status']=='NOT_EVALUATED'
    assert result['locked_oos_qualification']['rule']==load_rules()['validation']['qualification']
    table = pd.read_csv(tmp_path/'AA_development_metrics.csv')
    for column in ('completed_trades','mean_net_return','success_rate','max_drawdown','fold_instability','complexity','market_regime_coverage','rejection_reasons'):
        assert column in table

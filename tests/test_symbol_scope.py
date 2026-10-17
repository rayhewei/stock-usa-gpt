"""Scope permission changes must not bypass research-data or execution gates."""
import pytest
import yaml
from src import strategy_search as search
from src.backtest import load_rules


@pytest.mark.parametrize('symbol',['AA','AAL','AAOI','AAP','AAPL'])
def test_authorized_symbols_reach_existing_execution_gate(symbol,tmp_path,monkeypatch):
    calls = []
    def gate(stage,**kwargs):
        assert kwargs['symbol']==symbol
        calls.append(stage)
        raise PermissionError('Existing data/configuration gates still apply')
    monkeypatch.setattr(search,'require_execution',gate)
    monkeypatch.setattr(search,'load_approved_development',lambda *args:pytest.fail('Premature data access'))
    with pytest.raises(PermissionError,match='Existing data/configuration'):
        search.run_search(symbol=symbol,output_dir=tmp_path)
    assert calls==['strategy']
    assert not (tmp_path/'studies.sqlite3').exists()


@pytest.mark.parametrize('symbol',['MSFT'])
def test_unapproved_symbols_remain_blocked(symbol,monkeypatch):
    monkeypatch.setattr(search,'require_execution',lambda *args,**kwargs:pytest.fail('Scope bypass'))
    with pytest.raises(PermissionError,match='outside the configured research symbol scope'):
        search.run_search(symbol=symbol)


def test_search_configuration_must_also_include_symbol(tmp_path,monkeypatch):
    c = search.load_search_config()
    c['search']['symbols']=['AA']
    path = tmp_path/'search.yaml'
    path.write_text(yaml.safe_dump(c))
    monkeypatch.setattr(search,'require_execution',lambda *args,**kwargs:pytest.fail('Config scope bypass'))
    with pytest.raises(PermissionError,match='outside the configured research symbol scope'):
        search.run_search(path,symbol='AAL')


def test_role_scope_matches_research_scope():
    roles = yaml.safe_load((search.ROOT/'config/roles.yaml').read_text())
    assert roles['active_symbols']==load_rules()['symbol_scope']==['AA','AAL','AAOI','AAP','AAPL']
    assert not set(roles['active_symbols']).intersection(roles['queued_symbols'])

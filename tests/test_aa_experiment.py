"""Experiment orchestration checks: no actual data/search invoked."""
import json
from pathlib import Path
import pytest
import yaml
from scripts import run_aa_trend_experiment as runner


@pytest.mark.parametrize('symbol',['AA','AAL'])
def test_blocked_attempt_preserves_requested_outputs(tmp_path,monkeypatch,symbol):
    (tmp_path/'config').mkdir()
    for name in ('research_rules.yaml','strategy_search.yaml','roles.yaml'):
        (tmp_path/'config'/name).write_bytes((runner.ROOT/'config'/name).read_bytes())
    calls = []
    def blocked(config_path,**kwargs):
        config = yaml.safe_load(Path(config_path).read_text())
        assert [f for f,s in config['families'].items() if s['enabled']]==['trend_following']
        assert config['search']['random_seed']==42 and config['search']['trials_per_family']==30
        assert config['search']['first_symbol']==symbol
        assert config['development']['walk_forward_splits']==3
        assert config['output']['expose_locked_oos'] is False
        calls.append(kwargs)
        raise PermissionError('Engineering test: data not approved')
    monkeypatch.setattr(runner,'run_search',blocked)
    result = runner.run_experiment(tmp_path,symbol=symbol)
    assert result['status']=='BLOCKED' and result['attempted']==0
    assert result['best_candidate'] is None and result['research_rules_unchanged']
    import pandas as pd
    assert pd.read_csv(tmp_path/f'reports/{symbol}/trend_following_trials.csv').empty
    assert pd.read_csv(tmp_path/f'reports/{symbol}/trend_following_walk_forward.csv').empty
    assert json.loads((tmp_path/f'strategies/candidates/{symbol}_trend_following.json').read_text())['candidate'] is None
    # Rerunning preserves the prior published outputs within the new immutable attempt.
    second = runner.run_experiment(tmp_path,symbol=symbol)
    assert (Path(second['experiment_dir'])/'previous_trend_following_summary.json').exists()
    assert len(calls)==2

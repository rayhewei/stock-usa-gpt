"""Fail-closed logical role gates. Not an operating-system sandbox."""
from pathlib import Path
import yaml


ROOT = Path(__file__).resolve().parents[1]


def load_configuration(root=ROOT):
    return yaml.safe_load((Path(root)/'config/roles.yaml').read_text(encoding='utf-8'))


def require_permission(role, tool, configuration=None):
    cfg = configuration if configuration is not None else load_configuration()
    if role not in cfg['roles'] or tool not in cfg['roles'][role]['tools']:
        raise PermissionError(f'{role} may not use {tool}')


def require_execution(stage, configuration=None, *, symbol=None):
    cfg = configuration if configuration is not None else load_configuration()
    if cfg['configuration_approval'] != 'approved' or cfg['gates']['configuration'] != 'PASS':
        raise PermissionError('Configuration approval is pending; research execution blocked')
    scoped = {}
    if symbol is not None:
        if symbol not in cfg['active_symbols']:
            raise PermissionError(f'{symbol} is not an active research symbol')
        scoped = cfg.get('symbol_gates',{}).get(symbol,{})
    migration = scoped.get('migration_status',cfg['split']['migration_status'])
    if migration != 'approved_clean_holdout':
        raise PermissionError('Legacy split/OOS contamination review unresolved')
    prerequisites = {
        'strategy': ('data','features','backtest_engine_tests'),
        'validation': ('data','features','backtest_engine_tests','strategy'),
        'monitoring': ('data','features','backtest_engine_tests','strategy','validation'),
    }
    if stage not in prerequisites:
        raise PermissionError('Unknown gated execution stage')
    gates = {**cfg['gates'],**scoped.get('gates',{})}
    for gate in prerequisites[stage]:
        if gates[gate] != 'PASS':
            raise PermissionError(f'{stage} requires {gate}=PASS')
    if stage == 'monitoring':
        raise PermissionError('Monitoring runner and explicit strategy approval not implemented')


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


def require_execution(stage, configuration=None, *, symbol=None, dataset_scope=None, data_root=ROOT):
    cfg = configuration if configuration is not None else load_configuration()
    if cfg['configuration_approval'] != 'approved' or cfg['gates']['configuration'] != 'PASS':
        raise PermissionError('Configuration approval is pending; research execution blocked')
    scoped = {}
    if symbol is not None:
        if symbol not in cfg['active_symbols']:
            raise PermissionError(f'{symbol} is not an active research symbol')
        scoped = cfg.get('symbol_gates',{}).get(symbol,{})
    migration = scoped.get('migration_status',cfg['split']['migration_status'])
    if dataset_scope not in (None,'two_stage','historical_development'):
        raise PermissionError('Unknown research dataset scope')
    historical=None
    if dataset_scope=='historical_development':
        if stage!='strategy' or not symbol:
            raise PermissionError('Historical development approval cannot authorize validation or monitoring')
        from src.historical_research import authorize_manifest
        historical,_=authorize_manifest(symbol,root=data_root)
    if migration != 'approved_clean_holdout':
        if historical is not None:
            pass  # Dataset approval permits development reuse, never clean OOS.
        elif dataset_scope == 'two_stage' and stage == 'strategy' and symbol:
            # A documented old exposure must not permanently poison a different
            # approved cohort. Resolve permission from the actual manifest,
            # including the preserved exposure dates, never a caller's boolean.
            from src.two_stage_data import configuration as two_stage_configuration,read_manifest
            from src.research_exposure import review
            policy,rules=two_stage_configuration()
            evidence=review(symbol,root=data_root)
            path=Path(data_root)/'data/two_stage'/symbol/'manifest.json'
            if not path.is_file():
                earliest=evidence.get('minimum_new_cohort_start') or evidence.get('prospective_start')
                raise PermissionError(f'{symbol}: approved clean two-stage dataset unavailable; exposure review {evidence["status"]}; prospective start {earliest}; expected {path}')
            if evidence['legacy'] is None:
                raise PermissionError('Legacy exposure inventory missing; cannot authorize a cohort against an unresolved migration flag')
            read_manifest(symbol,policy,rules,root=data_root)
        else:
            raise PermissionError('Legacy split/OOS contamination review unresolved')
    prerequisites = {
        'strategy': ('data','features','backtest_engine_tests'),
        'validation': ('data','features','backtest_engine_tests','strategy'),
        'monitoring': ('data','features','backtest_engine_tests','strategy','validation'),
    }
    if stage not in prerequisites:
        raise PermissionError('Unknown gated execution stage')
    gates = {**cfg['gates'],**scoped.get('gates',{})}
    if historical is not None:
        gates.update(historical['approvals'])
    for gate in prerequisites[stage]:
        if gates[gate] != 'PASS':
            raise PermissionError(f'{stage} requires {gate}=PASS')
    if stage == 'monitoring':
        raise PermissionError('Monitoring runner and explicit strategy approval not implemented')


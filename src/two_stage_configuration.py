"""Audit the user-supplied two-stage files without opening market data."""
from datetime import datetime,timezone
import hashlib
import importlib.util
import json
from pathlib import Path
from src.strategies.common import ROOT
from src.two_stage_data import configuration


def validate_configuration(output):
    output = Path(output)
    output.mkdir(parents=True,exist_ok=False)
    report = dict(status='FAIL',checked_at=datetime.now(timezone.utc).isoformat(),files={},market_rows_loaded=0)
    for name in ('config/research_rules.yaml','config/two_stage_research.yaml','agents/TWO_STAGE_AGENT_PROMPT.md'):
        file = ROOT/name
        report['files'][name] = dict(exists=file.is_file(),absolute_path=str(file),
            sha256=hashlib.sha256(file.read_bytes()).hexdigest() if file.is_file() else None)
    try:
        policy,rules = configuration()
        prompt = (ROOT/'agents/TWO_STAGE_AGENT_PROMPT.md').read_text()
        required = ('Stage 1','Stage 2','Competition and validation','Roles','Per-stock deliverables')
        if not all(s in prompt for s in required): raise ValueError('Agent prompt is missing required workflow sections')
        if importlib.util.find_spec('src.two_stage_pipeline') is None: raise ValueError('Configured Python entrypoint missing')
        report.update(status='PASS_WITH_WARNINGS' if policy['compatibility_warnings'] else 'PASS',yaml_parses=True,
            prompt_sections_present=True,entrypoint_exists=True,warnings=policy['compatibility_warnings'],
            effective_policy=policy,unresolved_data_gates='AA still requires approved PIT earnings, independent adjustments and clean holdout provenance',
            scientific_note='Valid configuration is not data approval, completed research or a validated trading strategy.')
    except Exception as exc: report['error'] = f'{type(exc).__name__}: {exc}'
    (output/'configuration_validation.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
    lines = ['# Two-stage configuration validation','','Result: **'+report['status']+'**.','']
    lines += ['- '+name+': '+('exists' if value['exists'] else 'MISSING') for name,value in report['files'].items()]
    lines += ['','Compatibility findings:','']+['- '+warning for warning in report.get('warnings',[])]
    if report.get('error'): lines += ['',report['error']]
    lines += ['','The files were read and fingerprinted without modification. Market rows loaded: 0.',
              'AA data/holdout gates remain separate from this configuration check.']
    (output/'configuration_validation.md').write_text('\n'.join(lines)+'\n',encoding='utf-8')
    return report


if __name__ == '__main__':
    destination = ROOT/'reports/two_stage_configuration'/datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
    result = validate_configuration(destination)
    print(json.dumps({'status':result['status'],'warnings':result.get('warnings',[]),'report':str(destination/'configuration_validation.md')},indent=2))
    raise SystemExit(1 if result['status'] == 'FAIL' else 0)

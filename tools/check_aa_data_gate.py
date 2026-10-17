"""Run Phase 1 prerequisite checks; stop before acquisition on critical failure."""
import hashlib
import importlib.util
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from research.engine import write_new
from research.governance import load_configuration


def main():
    if sys.prefix == sys.base_prefix:
        raise RuntimeError('Run in .venv')
    stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
    output = ROOT/'reports'/'agent_tests'/stamp
    output.mkdir(parents=True,exist_ok=False)
    cfg = load_configuration()
    checks = []

    def check(name, passed, evidence):
        checks.append({'check':name,'status':'PASS' if passed else 'FAIL','evidence':evidence})

    check('AA-only scope',cfg['active_symbols']==['AA'],cfg['active_symbols'])
    check('research rules available',(ROOT/'research_rules.yaml').is_file(),
          'research_rules.yaml is required for earnings blackout and evaluation settings')
    check('approved uncontaminated 60/40 split',cfg['split']['migration_status']=='approved_clean_holdout',cfg['split'])
    check('Parquet writer available',any(importlib.util.find_spec(p) for p in ('pyarrow','fastparquet')),
          'pyarrow or fastparquet required; neither may be replaced by a renamed JSON file')
    # Inspect metadata only. Do not open OOS prices or compute performance.
    snapshot = ROOT/'runs'/'20261016T003855279745Z'
    source = json.loads((snapshot/'source.json').read_text()) if (snapshot/'source.json').exists() else {}
    raw = snapshot/'raw_response'
    actual_hash = hashlib.sha256(raw.read_bytes()).hexdigest() if raw.exists() else None
    check('prior raw response provenance intact',bool(actual_hash and actual_hash==source.get('sha256')),
          {'source_metadata':str(snapshot/'source.json'),'sha256':actual_hash,'scope':'prior acquisition; not a fresh download'})
    latest_path = ROOT/'reports/AA_data_quality.json'
    latest_quality = json.loads(latest_path.read_text()) if latest_path.exists() else {}
    adjustment_verified = latest_quality.get('datasets',{}).get('AA',{}).get('independent_adjustment_verification',False)
    check('corporate-action adjustment independently verified',adjustment_verified is True,
          'Current Data Agent report requires independent source verification; raw provider availability is insufficient')
    check('historical earnings source configured',(ROOT/'config/earnings_source.yaml').is_file(),
          'No earnings-source contract exists; calendar dates must not be invented')
    check('benchmark source configured',(ROOT/'config/benchmark_source.yaml').is_file(),
          'No approved benchmark-source contract exists')
    # Configuration files are not evidence that a corresponding dataset is validated.
    check('historical earnings dataset available',(ROOT/'data/processed/AA_earnings.parquet').is_file(),
          'Actual source-backed earnings timestamps and known-at fields are required')
    check('price and benchmark Parquet datasets available',all((ROOT/f'data/processed/{s}.parquet').is_file() for s in ('AA','SPY','XLB')),
          'AA, SPY and XLB complete-session Parquet outputs are required')
    current_quality = ROOT/'reports/AA_data_quality.json'
    current = json.loads(current_quality.read_text()) if current_quality.exists() else {}
    check('Data Agent dataset approval',current.get('dataset_approved') is True,
          {'report':str(current_quality),'status':current.get('status'),'dataset_approved':current.get('dataset_approved',False)})
    failed = [c for c in checks if c['status']=='FAIL']
    # Passing prerequisites alone must never be represented as completed Data Agent validation.
    status = 'FAIL' if failed else 'NOT_COMPLETE'
    quality = {'symbol':'AA','phase':1,'status':status,'stage':'pre_acquisition_prerequisites',
               'created_utc':stamp,'checks':checks,'critical_failures':failed,
               'new_acquisition_executed':False,'cleaned_dataset_created':False,
               'point_in_time_suitability':'NOT_ESTABLISHED',
               'note':'Stop before acquisition on critical prerequisite failures. Existing raw data is preserved; its checksum is not a data-quality PASS.'}
    write_new(output/'AA_data_quality.json',quality)
    # Required conventional report path gets a real FAIL record, never a placeholder PASS.
    canonical = ROOT/'reports/AA_data_quality.json'
    if not canonical.exists():
        write_new(canonical,quality)
    phases = [{'phase':1,'role':'Data','status':status,'files_created':[str(output/'AA_data_quality.json')],
               'tests_executed':[c['check'] for c in checks],'unresolved_issues':failed}]
    for number,role in enumerate(('Features','Backtest','Strategy','Validation','Monitoring'),start=2):
        phases.append({'phase':number,'role':role,'status':'NOT_RUN','files_created':[],
                       'tests_executed':[],'unresolved_issues':['Stopped at critical Phase 1 failure']})
    write_new(output/'phase_results.json',{'symbol':'AA','status':'STOPPED','phases':phases,
        'interpreter':sys.executable,'slack_messages_sent':0,'github_writes':0,
        'strategy_discovery_executed':False,'oos_evaluation_executed':False})
    (output/'execution.log').write_text('\n'.join(f"{c['status']} {c['check']}" for c in checks)
        +'\nSTOP: no subsequent phase executed.\n',encoding='utf-8')
    print(json.dumps({'phase_1':status,'passed_checks':len(checks)-len(failed),'failed_checks':len(failed),
                      'reports':str(output),'canonical_data_quality_report':str(canonical),
                      'subsequent_phases':'NOT_RUN'},indent=2))
    return 1


if __name__ == '__main__':
    raise SystemExit(main())

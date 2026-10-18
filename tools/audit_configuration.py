"""Inspect configuration and metadata, run tests, save review artifacts; no discovery/OOS evaluation."""
import hashlib
import importlib.metadata
import importlib.util
import json
import csv
import math
from datetime import datetime, timezone
from pathlib import Path
import subprocess
import sys
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from research.governance import load_configuration


def save(path, value):
    path.write_text(json.dumps(value,indent=2,allow_nan=False),encoding='utf-8')


def file_hash(path):
    h = hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda: stream.read(1024*1024),b''):
            h.update(block)
    return h.hexdigest()


def main():
    if sys.prefix == sys.base_prefix:
        raise RuntimeError('Use the project virtual environment')
    stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
    out = ROOT/'reports'/'configuration'/stamp
    out.mkdir(parents=True,exist_ok=False)
    cfg = load_configuration()
    excluded = {'.git','.venv','__pycache__','.pytest_cache'}
    inventory = []
    for path in sorted(ROOT.rglob('*')):
        rel = path.relative_to(ROOT)
        if path.is_file() and not excluded.intersection(rel.parts) and not (rel.parts[:2] == ('reports','configuration')):
            inventory.append({'path':rel.as_posix(),'bytes':path.stat().st_size,'sha256':file_hash(path),
                              'review':'hash only; market payload not opened semantically' if path.name in ('raw_response','locked_oos.json','development.json') else 'source/configuration/test/metadata artifact'})
    save(out/'inventory.json',inventory)
    packages = {}
    for name in (ROOT/'requirements.in').read_text().splitlines():
        if name and not name.startswith('#'):
            try: packages[name] = importlib.metadata.version(name)
            except importlib.metadata.PackageNotFoundError: packages[name] = 'MISSING'
    parquet = any(importlib.util.find_spec(name) is not None for name in ('pyarrow','fastparquet'))
    save(out/'environment.json',{'interpreter':sys.executable,'python':sys.version,'packages':packages,'parquet_engine_available':parquet})
    snapshots = []
    for p in sorted((ROOT/'runs').glob('*/result.json')):
        result = json.loads(p.read_text())
        if 'rows' in result and 'development_rows' in result:
            total = result['rows']
            cutoff = math.floor(total*0.60)
            snapshots.append({'run':p.parent.name,'total_rows':total,'legacy_development_rows':result['development_rows'],
                              'proposed_development_rows':cutoff,'proposed_oos_rows':total-cutoff,
                              'previously_developed_rows_inside_proposed_oos':max(0,result['development_rows']-cutoff)})
    findings = [
      ('C01','BLOCKER','Legacy fixed-date split conflicts with 60/40 rule',snapshots,
       'Keep old experiments and locks. Approve a contamination-aware protocol; never relabel previously developed observations as untouched OOS.'),
      ('C02','BLOCKER','research_rules.yaml is absent',not (ROOT/'research_rules.yaml').exists(),
       'Approve earnings window/session treatment, embargo/purge, costs/slippage, fill, exit, direction-return definition, seed/search bounds, minimum evidence and qualification policy.'),
      ('C03','BLOCKER','Data Agent gate has not passed',{'parquet_exists':(ROOT/'data/processed/AA.parquet').exists(),'quality_report_exists':(ROOT/'reports/AA_data_quality.json').exists()},
       'Historical earnings timestamps, benchmark histories, exchange sessions, point-in-time corporate-action review and required immutable Parquet artifacts are missing.'),
      ('C04','BLOCKER','Parquet backend required by role outputs',{'installed':parquet},'Approve and install pyarrow or fastparquet inside .venv before producing required Parquet outputs.'),
      ('C05','BLOCKER','Legacy backtest does not satisfy Backtest Agent definition','research/engine.py',
       'Implement short-direction accounting, explicit trades/OPEN, thresholds, slippage, earnings blackout and exchange-session tests. Existing 11 tests alone cannot pass the new gate.'),
      ('C06','BLOCKER','Legacy discovery already occurred before this configuration approval','runs/20261016T003933494706Z and locks/AA.json',
       'Preserve as legacy/nonqualifying evidence; no further discovery now. Original frozen code hashes become stale after governance changes; never overwrite the lock.'),
      ('C07','REVIEW','HISTORICAL_QUALIFIED and LOW_EVIDENCE may both apply','roles/05_validation.md',
       'Use separate qualification and evidence fields. One successful completed trade can meet the historical filter while confidence remains LOW_EVIDENCE. Minimum evidence threshold requires approval.'),
      ('C08','REVIEW','Master close-time rule is stricter than Backtest day-t wording','MASTER_AGENT.md and roles/04_backtest.md',
       'Apply both: signal after session t closes, execute no earlier than next trading session. Intraday execution using the same closing bar is forbidden.'),
      ('C09','BLOCKER','Logical role restrictions are not OS-level isolation','shared workspace and Python process',
       'Manifest allowlists and entrypoint guards exist, but arbitrary Python/file access can bypass them. Restrict development workers to development-only copies; separate OOS credentials/storage before final validation.'),
      ('C10','REVIEW','Backtest role has two stages, not discovery authority','MASTER_AGENT.md workflow',
       'Run fixed-fixture engine tests before discovery; later backtest supplied candidates within development folds. OOS invocation belongs only to Validation.'),
      ('C11','REVIEW','Installed dependencies do not implement a complete feature/search pipeline','research/engine.py and requirements.in',
       'Full requested features, fold-local models, symbolic regression, bounded seeded search and role artifact runners are absent. Select symbolic-regression implementation only after approval.'),
      ('C12','BLOCKER','Frozen legacy candidate is not independently approved for monitoring','locks/AA.json',
       'Monitoring stays disabled. Require independent PASS, explicit strategy approval, exact artifact hash and reliable after-close scheduling.'),
      ('C13','REVIEW','README legacy protocol conflicts with new Master rules','README.md and config.json',
       'Legacy sections describe old execution, not the approved new protocol. Master and explicit role files govern proposed configuration; config.json remains preserved for provenance.'),
      ('C14','REVIEW','Validation role does not specify report filename','roles/05_validation.md',
       'Propose reports/{symbol}_validation.json and separate qualification/evidence fields; obtain approval with the rest of the configuration.'),
    ]
    save(out/'contradictions.json',[dict(id=i,severity=s,issue=t,evidence=e,resolution=r) for i,s,t,e,r in findings])
    connections = [
      {'connection':'Yahoo daily/corporate-action history','status':'prior acquisition succeeded; not live-retested','missing':'independent adjustments/PIT verification, earnings and benchmarks'},
      {'connection':'Alpha Vantage adjusted full history','status':'prior premium-entitlement rejection','missing':'entitled subscription; no credentials stored in report'},
      {'connection':'Historical earnings timestamps','status':'missing','missing':'traceable announcement/ex-date timestamp, timezone and historical revision policy'},
      {'connection':'Benchmark and second-source validation','status':'missing','missing':'approved benchmark(s), aligned history and independent adjusted-return verification'},
      {'connection':'Locked OOS storage','status':'local procedural lock only','missing':'separate role access boundary and contamination-aware dataset approval'},
      {'connection':'GitHub','status':'destination recorded; write workflow not deployed or tested by this audit','missing':'repository read/reconcile, approved branch/PR workflow and secrets handling'},
      {'connection':'Slack','status':'previous successful connector receipt recorded','missing':'automatic notification outbox dispatcher, deduplication/retry policy; new delivery not tested'},
      {'connection':'After-close scheduler','status':'not configured','missing':'calendar-aware close plus provider-finalization delay, timezone/DST, retry and freshness policy'},
    ]
    save(out/'missing_connections.json',connections)
    with (out/'permission_matrix.csv').open('w',newline='',encoding='utf-8') as stream:
        writer = csv.writer(stream)
        writer.writerow(['role','definition','inputs','outputs','allowed_tools','forbidden','completion_gate','status'])
        for name,role in cfg['roles'].items():
            writer.writerow([name,role['definition'],'; '.join(role['inputs']),'; '.join(role['outputs']),'; '.join(role['tools']),'; '.join(role['forbidden']),role['gate'],'BLOCKED / not certified'])
    (out/'handoff.mmd').write_text('''flowchart TD
    Approval[Configuration approval and contamination review] --> Data[Data: AA only]
    Data -->|quality PASS + hashes + approved development-only view| Features[Features]
    Features -->|timing and fold-fit PASS| Engine[Backtest engine tests]
    Engine -->|PASS plus user configuration approval| Strategy[Strategy: first 60 percent only]
    Strategy -->|supplied candidate within development folds| Backtest[Development backtest]
    Backtest -->|development results only| Strategy
    Strategy -->|frozen code parameters seed and attempt registry| Validation[Independent Validation]
    Vault[Sealed final 40 percent: clean protocol required] -->|read only after freeze| Validation
    Validation -->|PASS plus explicit strategy approval| Monitor[Monitoring]
    Monitor --> Ledger[Ledger and notifications through approved writes]
    Data -->|FAIL| Stop[Preserve artifacts and stop]
    Features -->|FAIL| Stop
    Engine -->|FAIL| Stop
    Validation -->|FAIL: no OOS retuning| Stop
''',encoding='utf-8')
    plan = [
      ('configuration','role files/hash drift, input/output contracts, allowlist negatives, user-approval and prerequisite rejection','implemented subset; run results in test_results.json'),
      ('data','actual-source OHLCV, duplicate/missing exchange sessions, DST, complete bars, actions, as-of timestamps, earnings and benchmarks, immutable Parquet roundtrip','not complete'),
      ('features','hand-calculated actual-data indicator checks, warmups/NaNs, prefix invariance, fold-only scaler/regime/selector fitting, no OOS labels','not implemented'),
      ('backtest','next-session fills around weekends/holidays/early closes; long/short accounting; costs/slippage; earnings blackout; SUCCESS boundaries 8/15 percent; OPEN; trade/equity reconciliation; deterministic replay','legacy subset only'),
      ('discovery','first-60-percent allowlist, purged walk-forward, bounded trials and seeds, failed-trial persistence, total attempt count and freeze hashes','blocked pending approval and gates'),
      ('independent_validation','separate recomputation, provenance, no tuning, one frozen OOS evaluation, multiple-testing and uncertainty, zero completed trades not qualified, small samples flagged','not complete; never execute in configuration audit'),
      ('monitoring','stale/revised/missing bar suppression, exact approved version, blackout entry/exit semantics, ledger replay, notification dedup/retry and session-close schedule','not implemented'),
    ]
    save(out/'test_plan.json',[{'stage':s,'checks':c,'current_status':v} for s,c,v in plan])
    command = [sys.executable,'-m','pytest','-q','--junitxml',str(out/'tests.xml')]
    result = subprocess.run(command,cwd=ROOT,capture_output=True,text=True)
    (out/'test_execution.log').write_text(result.stdout+'\n'+result.stderr,encoding='utf-8')
    suites = ET.parse(out/'tests.xml').getroot()
    counts = {key:sum(int(s.get(key,'0')) for s in suites.iter('testsuite')) for key in ('tests','failures','errors','skipped')}
    save(out/'test_results.json',{'command':command,'exit_code':result.returncode,**counts,
                                'scope':'existing regression and new governance tests only; no discovery and no OOS evaluation'})
    report = {'created_utc':stamp,'status':'BLOCKED_PENDING_USER_APPROVAL_AND_PREREQUISITES',
              'configuration':cfg,'findings':len(findings),'role_gates':cfg['gates'],'legacy_split_evidence':snapshots,
              'test_results':counts,'test_exit_code':result.returncode,'artifact_directory':str(out),
              'inspection_scope':'All project-owned files inventoried and hashed, excluding .git/.venv/caches and prior audit output. Role/source/config/test files reviewed; raw and OOS payloads hash-only. No market-performance results opened or computed.',
              'enforcement':'Logical manifest + guarded legacy develop/evaluate functions; no OS sandbox, no complete role executors.',
              'legacy_lock_status':'preserved; noncompliant with new 60/40 protocol; source hash changes prevent reuse',
              'actions_not_executed':['strategy discovery','OOS evaluation','external writes','new data acquisition']}
    save(out/'role_configuration_report.json',report)
    (out/'REVIEW.txt').write_text('StockGPT configuration review\n\nStatus: BLOCKED, awaiting user approval and prerequisites.\n\n'
        +'\n'.join(f'{i} [{s}] {t}\n  {r}' for i,s,t,e,r in findings)
        +'\n\nRole inputs/outputs/tools/gates: permission_matrix.csv\nHandoff diagram: handoff.mmd (Mermaid)\nConnections: missing_connections.json\nTest plan: test_plan.json\nExecuted checks: test_results.json and test_execution.log\n'
        +'\nNo role completion PASS is inferred from the test-suite result. No discovery or OOS evaluation was executed.\n',encoding='utf-8')
    print(json.dumps({'reports':str(out),'test_counts':counts,'exit_code':result.returncode,'research_status':report['status']},indent=2))
    return result.returncode


if __name__ == '__main__':
    raise SystemExit(main())

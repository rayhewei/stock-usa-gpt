"""Run real-development-fixture checks; do not approve or consume full AA data."""
import hashlib
import json
import subprocess
import sys
from datetime import datetime,timezone
from pathlib import Path
import xml.etree.ElementTree as ET
import pandas as pd

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from src.features import build_features,VERSION
from research.engine import write_new


def main():
    if sys.prefix==sys.base_prefix: raise RuntimeError('Use .venv')
    stamp=datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
    folder=ROOT/'reports/features'/stamp
    folder.mkdir(parents=True,exist_ok=False)
    command=[sys.executable,'-m','pytest','-q','tests/test_features.py','--junitxml',str(folder/'tests.xml')]
    tested=subprocess.run(command,cwd=ROOT,capture_output=True,text=True)
    (folder/'tests.log').write_text(tested.stdout+'\n'+tested.stderr,encoding='utf-8')
    aa_path=ROOT/'tests/fixtures/aa_development.json'
    bm_path=ROOT/'tests/fixtures/aa_benchmarks_development.json'
    aa=pd.DataFrame(json.loads(aa_path.read_text())['rows'])
    bm={s:pd.DataFrame(rows) for s,rows in json.loads(bm_path.read_text())['rows'].items()}
    f=build_features(aa,bm)
    with (folder/'AA_development_fixture_features.parquet').open('xb') as handle:
        f.to_parquet(handle,index=True)
    pd.testing.assert_frame_equal(f,pd.read_parquet(folder/'AA_development_fixture_features.parquet'))
    gate=subprocess.run([sys.executable,'-m','src.features'],cwd=ROOT,capture_output=True,text=True)
    (folder/'production_gate.log').write_text(gate.stdout+'\n'+gate.stderr,encoding='utf-8')
    suites=ET.parse(folder/'tests.xml').getroot()
    counts={key:sum(int(s.get(key,0)) for s in suites.iter('testsuite')) for key in ('tests','failures','errors','skipped')}
    report={'version':VERSION,'status':'IMPLEMENTED_TESTED_PRODUCTION_DATA_GATE_BLOCKED',
            'feature_agent_gate':'NOT_PASSED_DATA_AGENT_APPROVAL_REQUIRED','tests':counts,'test_exit_code':tested.returncode,
            'production_command_exit_code':gate.returncode,'production_block_confirmed':'Data Agent PASS' in gate.stderr,
            'fixture_rows':len(f),'feature_count':len(f.columns)-2,
            'artifact_purpose':'Regression demonstration on pre-OOS development fixtures only; not approved production research data',
            'fixtures':{str(p.relative_to(ROOT)):hashlib.sha256(p.read_bytes()).hexdigest() for p in (aa_path,bm_path)},
            'module_sha256':hashlib.sha256((ROOT/'src/features.py').read_bytes()).hexdigest(),
            'definitions':'config/feature_definitions.json','learned_transformations_fitted':False,
            'locked_oos_data_read':False,'strategy_optimization_performed':False,
            'unresolved':['Data Agent FAIL: earnings known-at/timezone/coverage and independent adjustment verification remain unresolved',
                          'No production AA_features.parquet generated; no Feature Agent PASS issued',
                          'After-close timestamps are mathematical availability bounds; live provider delivery/finality must be verified']}
    write_new(folder/'feature_report.json',report)
    print(json.dumps({'reports':str(folder),'test_counts':counts,'features':report['feature_count'],
                      'production_block_confirmed':report['production_block_confirmed']},indent=2))
    return 0 if tested.returncode==0 and report['production_block_confirmed'] else 1


if __name__=='__main__': raise SystemExit(main())

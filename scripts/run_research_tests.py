"""Run ALL automated tests and preserve auditable evidence for P0 evaluation."""
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from scripts.run_advanced_research import source_hashes


def main():
    directory = ROOT/'reports/advanced_research_tests'/datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
    directory.mkdir(parents=True, exist_ok=False)
    before = source_hashes()
    xml = directory/'tests.xml'
    command = [sys.executable, '-m', 'pytest', 'tests', '-q', '--junitxml='+str(xml)]
    with (directory/'pytest.log').open('w', encoding='utf-8') as output:
        result = subprocess.run(command, cwd=ROOT, stdout=output, stderr=subprocess.STDOUT)
    after = source_hashes()
    counts = {}
    if xml.is_file():
        suites = list(ET.parse(xml).getroot().iter('testsuite'))
        counts = {k: sum(int(s.get(k, 0)) for s in suites) for k in ('tests', 'failures', 'errors', 'skipped')}
    report = dict(status='PASS' if result.returncode == 0 and before == after and counts.get('tests', 0) > 0 else 'FAIL',
        full_suite=True, exit_code=result.returncode, command=command, results=counts,
        source_sha256=before, source_unchanged_during_tests=before == after,
        junit_path=xml.relative_to(ROOT).as_posix(), junit_sha256=hashlib.sha256(xml.read_bytes()).hexdigest() if xml.exists() else None,
        finished_at=datetime.now(timezone.utc).isoformat())
    (directory/'test_report.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
    print(json.dumps({'status': report['status'], 'results': counts, 'report': str(directory/'test_report.json')}))
    return 0 if report['status'] == 'PASS' else 1


if __name__ == '__main__':
    raise SystemExit(main())

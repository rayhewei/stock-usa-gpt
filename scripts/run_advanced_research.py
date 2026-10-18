"""Safe default: metadata preflight. Evaluation requires a fresh full-suite PASS."""
import argparse
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from src.advanced_research import preflight, compare
from src.strategy_search import load_approved_development


def source_hashes():
    files = [p for directory in ('src', 'research', 'config', 'tests', 'scripts')
             for p in (ROOT/directory).rglob('*') if p.suffix in ('.py', '.yaml', '.json')]
    return {p.relative_to(ROOT).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(files)}


def verify_tests(path):
    report = json.loads(Path(path).read_text())
    if report.get('status') != 'PASS' or report.get('full_suite') is not True or report.get('exit_code') != 0 or report.get('source_sha256') != source_hashes():
        raise PermissionError('Fresh full-suite PASS matching current source/configuration required')
    xml_path = ROOT/report['junit_path']
    if hashlib.sha256(xml_path.read_bytes()).hexdigest() != report.get('junit_sha256'):
        raise PermissionError('Test evidence checksum mismatch')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=ROOT/'reports/advanced_research'/datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ'))
    parser.add_argument('--evaluate', action='store_true', help='Fixed P0 candidates only; never locked OOS')
    parser.add_argument('--test-report', type=Path)
    args = parser.parse_args()
    report = preflight(args.output)
    print(json.dumps(report, indent=2))
    if not args.evaluate:
        return 0 if report['status'] != 'BLOCKED' else 2
    if report['status'] == 'BLOCKED': return 2
    if args.test_report is None: parser.error('--evaluate requires --test-report from scripts/run_research_tests.py')
    verify_tests(args.test_report)
    datasets = {}
    for symbol, record in report['symbols'].items():
        bars, features, earnings, manifest = load_approved_development(record['manifest'], symbol)
        datasets[symbol] = dict(bars=bars, features=features, earnings=earnings, manifest=manifest)
    result = compare(datasets, args.output/'comparison')
    print(result['status'])
    return 0 if result['status'] == 'COMPLETE' else 1


if __name__ == '__main__':
    raise SystemExit(main())

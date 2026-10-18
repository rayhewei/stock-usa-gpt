"""python -m src.two_stage_pipeline --symbol AA --test-report <full-suite PASS>"""
import argparse
from datetime import datetime,timezone
import json
from pathlib import Path
import subprocess
import sys
from src.strategies.common import ROOT
from scripts.run_advanced_research import verify_tests
from src.two_stage_data import configuration
from src.two_stage_research import run
from src.strategy_search import exclusive_run,write_json


def engineering_acceptance(symbol,report,destination,test_report,validation=None):
    accepted = report['stage1'] == 'COMPLETE' and report['stage2'] == 'COMPLETE' and (
        report['status'] == 'NO_QUALIFIED_CANDIDATE' or
        report['status'] == 'FROZEN_WINNER' and validation is not None and validation.get('status') == 'PASS')
    if not accepted: return
    evidence = dict(status='PASS',symbol=symbol,sources=test_report['source_sha256'],
        run=str(destination),outcome=report['status'],strategy_qualification=(validation or {}).get('qualification','NOT_EVALUATED'),
        note='Engineering acceptance is separate from historical strategy qualification and monitoring approval.')
    write_json(destination/'engineering_acceptance.json',evidence)
    if symbol == 'AA':
        canonical = ROOT/'reports/two_stage/AA_engineering_acceptance.json'
        if canonical.exists():
            history = canonical.parent/'acceptance_history'
            history.mkdir(exist_ok=True)
            previous = history/(datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')+'.json')
            previous.write_bytes(canonical.read_bytes())
        write_json(canonical,evidence)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--symbol',default='AA')
    parser.add_argument('--output',type=Path)
    parser.add_argument('--test-report',type=Path,required=True)
    parser.add_argument('--llm-response',type=Path)
    parser.add_argument('--resume',action='store_true')
    parser.add_argument('--validate',action='store_true',help='Legacy option; Bayesian winners require the separate prospective validation command')
    parser.add_argument('--mode',choices=['historical_development','clean_two_stage'],default='clean_two_stage',
        help='Bayesian two-stage research is the default; the original historical development runner remains explicitly selectable')
    args = parser.parse_args()
    verify_tests(args.test_report)
    if args.mode=='historical_development':
        if args.validate:parser.error('Historical research cannot authorize clean OOS validation; use an approved clean_two_stage cohort')
        from src.historical_research import run_research
        report,folder=run_research(args.symbol,args.test_report,args.output)
        print(json.dumps({'report':str(folder/'historical_summary.json'),**report},indent=2))
        return 0
    config,_ = configuration()
    if args.validate and config['execution'].get('bayesian',{}).get('future_evaluation')=='prospective_only':
        parser.error('Use src.prospective_validation to preregister and independently evaluate a frozen Bayesian winner on genuinely new data')
    if args.symbol != config['initial_symbol']:
        receipt = ROOT/'reports/two_stage/AA_engineering_acceptance.json'
        if not receipt.exists(): parser.error('AA end-to-end engineering acceptance is required before expanding symbols')
        accepted = json.loads(receipt.read_text())
        if accepted.get('status') != 'PASS' or accepted.get('sources') != json.loads(args.test_report.read_text())['source_sha256']:
            parser.error('Current-source AA acceptance required; no automatic expansion from unit tests')
    destination = args.output or ROOT/config['source_configuration']['operations']['write_artifacts_to']/args.symbol/datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
    lock_folder = ROOT/'reports/two_stage'
    lock_folder.mkdir(parents=True,exist_ok=True)
    with exclusive_run(lock_folder):
        report = run(args.symbol,destination,llm_response=args.llm_response,resume=args.resume)
    print(json.dumps(report,indent=2))
    if args.validate and report['status'] == 'FROZEN_WINNER':
        process = subprocess.run([sys.executable,'-m','src.two_stage_validate','--winner',str(destination/'winner.json'),
                                  '--output',str(destination/'validation')],cwd=ROOT)
        validation_file = destination/'validation/independent_oos_validation.json'
        validation = json.loads(validation_file.read_text()) if validation_file.exists() else None
        engineering_acceptance(args.symbol,report,destination,json.loads(args.test_report.read_text()),validation)
        return process.returncode
    engineering_acceptance(args.symbol,report,destination,json.loads(args.test_report.read_text()))
    return 0 if report['status'] in ('FROZEN_WINNER','NO_QUALIFIED_CANDIDATE') else 2


if __name__ == '__main__': raise SystemExit(main())

"""Scaffold entrypoint; --check-config inspects settings without running research."""
import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from src.strategy_search import load_search_config,run_search


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--config',type=Path,default=ROOT/'config/strategy_search.yaml')
    parser.add_argument('--check-config',action='store_true')
    parser.add_argument('--symbol',default=None)
    parser.add_argument('--development-manifest',type=Path)
    parser.add_argument('--output',type=Path)
    parser.add_argument('--dataset-scope',choices=['historical_development','clean_development'])
    parser.add_argument('--test-report',type=Path)
    args = parser.parse_args()
    if args.check_config:
        print(json.dumps(load_search_config(args.config),indent=2))
        return
    try:
        scope=args.dataset_scope or ('historical_development' if (args.symbol or 'AA')=='AA' else 'clean_development')
        if scope=='historical_development':
            if not args.test_report:parser.error('Historical search requires --test-report from scripts/run_research_tests.py')
            from scripts.run_advanced_research import verify_tests
            verify_tests(args.test_report)
            symbol=args.symbol or 'AA'
            manifest=args.development_manifest or ROOT/'data/historical_development'/symbol/'manifest.json'
        else:manifest=args.development_manifest
        run_search(args.config,symbol=args.symbol,manifest_path=manifest,output_dir=args.output,
                   dataset_scope='historical_development' if scope=='historical_development' else None)
    except (PermissionError,NotImplementedError,ValueError,FileNotFoundError) as exc:
        parser.exit(2,str(exc)+'\n')


if __name__=='__main__': main()

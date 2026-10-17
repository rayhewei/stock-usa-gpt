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
    args = parser.parse_args()
    if args.check_config:
        print(json.dumps(load_search_config(args.config),indent=2))
        return
    try:
        run_search(args.config,symbol=args.symbol,manifest_path=args.development_manifest,output_dir=args.output)
    except (PermissionError,NotImplementedError,ValueError,FileNotFoundError) as exc:
        parser.exit(2,str(exc)+'\n')


if __name__=='__main__': main()

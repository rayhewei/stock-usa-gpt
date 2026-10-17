"""Independent Validation-role process, never a strategy-search entrypoint."""
import argparse
import json
from pathlib import Path
from src.two_stage_validation import validate_winner


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--winner',type=Path,required=True)
    parser.add_argument('--output',type=Path,required=True)
    args = parser.parse_args()
    report = validate_winner(args.winner,args.output)
    print(json.dumps(report,indent=2))
    return 0 if report['status'] == 'PASS' else 2


if __name__ == '__main__': raise SystemExit(main())

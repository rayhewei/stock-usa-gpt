"""Metadata-only legacy exposure review; never reads price or OOS result files."""
from datetime import datetime,timezone
import hashlib
import json
from pathlib import Path
import pandas as pd
import yaml

ROOT=Path(__file__).resolve().parents[1]


def review(symbol,*,root=ROOT):
    root=Path(root)
    path=root/'locks'/(symbol+'.json')
    sources={}
    legacy=None
    register=root/'config/exposure_register.yaml'
    registered=None
    if register.exists():
        raw=register.read_bytes()
        registered=yaml.safe_load(raw).get('symbols',{}).get(symbol)
        sources[str(register.relative_to(root))]=hashlib.sha256(raw).hexdigest()
        if registered:
            legacy=dict(registered['legacy'])
    if path.exists():
        raw=path.read_bytes();lock=json.loads(raw)
        config=lock['config']
        if config.get('active_symbol')!=symbol:
            raise ValueError('Legacy lock symbol does not match requested symbol')
        start=pd.Timestamp(config['start']);oos=pd.Timestamp(config['oos_start'])
        end=pd.Timestamp(config['end_exclusive'])
        if any(pd.isna(t) or t.tzinfo is not None or t!=t.normalize() for t in (start,oos,end)) or not start<oos<end:
            raise ValueError('Invalid legacy exposure dates')
        sources[str(path.relative_to(root))]=hashlib.sha256(raw).hexdigest()
        observed=dict(development_start=str(start.date()),development_end_exclusive=str(oos.date()),
            protected_oos_start=str(oos.date()),original_snapshot_end_exclusive=str(end.date()),
            configured_ma_windows=config.get('windows',[]),status=lock.get('status'),
            treatment='QUARANTINED: never relabel as untouched selection/OOS')
        if registered and (registered['lock_sha256']!=hashlib.sha256(raw).hexdigest() or any(
            observed[k]!=legacy[k] for k in ('development_start','development_end_exclusive','protected_oos_start','original_snapshot_end_exclusive'))):
            raise PermissionError('Legacy lock differs from preserved exposure register; review required')
        legacy=observed
    proposed=root/'config/prospective_collection.yaml'
    prospective_start=None
    if proposed.exists():
        raw=proposed.read_bytes();config=yaml.safe_load(raw)
        prospective_start=str(pd.Timestamp(config['collection_start']).date())
        sources[str(proposed.relative_to(root))]=hashlib.sha256(raw).hexdigest()
    minimum=None
    if legacy:
        minimum=max(legacy['original_snapshot_end_exclusive'],prospective_start or legacy['original_snapshot_end_exclusive'],
            registered.get('minimum_new_cohort_start',legacy['original_snapshot_end_exclusive']) if registered else legacy['original_snapshot_end_exclusive'])
    return dict(symbol=symbol,status='REVIEW_COMPLETE_LEGACY_QUARANTINED' if legacy else 'NO_LEGACY_LOCK_FOUND',
        legacy=legacy,minimum_new_cohort_start=minimum,prospective_start=prospective_start,
        sources_sha256=sources,metadata_only=True,price_rows_loaded=0,oos_results_read=False,
        clean_dataset_approved=False,
        note='Review resolves the exposure inventory, not the absence of a clean approved dataset. Configured MA windows are not execution counts.')


def assert_unexposed_cohort(manifest,*,root=ROOT):
    """Approval flags cannot overwrite documented exposure/protected old OOS."""
    evidence=review(manifest['symbol'],root=root)
    minimum=evidence['minimum_new_cohort_start']
    if minimum is not None and pd.Timestamp(manifest['development_start'])<pd.Timestamp(minimum):
        raise PermissionError('Legacy history is quarantined: a new clean cohort must start on or after '+minimum)
    return evidence


def main():
    import argparse
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--symbol',default='AA')
    parser.add_argument('--output',type=Path)
    args=parser.parse_args()
    report=review(args.symbol)
    output=args.output or ROOT/'reports'/args.symbol/'exposure_review'/datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
    output.mkdir(parents=True,exist_ok=False)
    report['reviewed_at']=datetime.now(timezone.utc).isoformat()
    (output/'exposure_review.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
    print(json.dumps({'report':str(output/'exposure_review.json'),**report},indent=2))


if __name__=='__main__': main()

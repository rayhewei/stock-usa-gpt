"""Immutable promotion packages; qualification never implies monitoring approval."""
from datetime import datetime,timezone
import hashlib
import json
from pathlib import Path
import shutil
import pandas as pd
from src.strategies.common import ROOT,load_strategy
from src.two_stage_research import verify_frozen
from src.research_provenance import environment_versions


def sha(path): return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def prepare_promotion(winner_path,validation_path,destination):
    winner=json.loads(Path(winner_path).read_text())
    validation=json.loads(Path(validation_path).read_text())
    if winner.get('status')!='FROZEN_WINNER' or validation.get('status')!='PASS' or validation.get('qualification')!='HISTORICAL_QUALIFIED' or validation.get('oos_evaluated') is not True:
        raise PermissionError('An independently qualified frozen winner is required')
    record=winner['winner']['finalist']
    if record['symbol']!=winner['symbol'] or validation.get('frozen_model_sha256')!=record['model_sha256']:
        raise PermissionError('Winner and independent validation identify different artifacts')
    n=validation['performance']['completed_trades']
    if n<1 or validation['performance']['SUCCESS']!=n:
        raise PermissionError('Every completed OOS trade must meet SUCCESS')
    model=verify_frozen(record)
    output=Path(destination)
    output.mkdir(parents=True,exist_ok=False)
    shutil.copyfile(Path(record['model_directory'])/'strategy.joblib',output/'strategy.joblib')
    shutil.copyfile(Path(record['model_directory'])/'parameters.json',output/'parameters.json')
    shutil.copyfile(validation_path,output/'independent_validation.json')
    model.history.to_parquet(output/'training_features.parquet')
    manifest=dict(schema_version=1,symbol=record['symbol'],version=record['model_sha256'],
        status='PENDING_EXPLICIT_APPROVAL',approved=False,qualification='HISTORICAL_QUALIFIED',
        evidence=validation['evidence'],completed_oos_trades=n,source_sha256=record['source_sha256'],
        environment=record['environment'],training_end=str(model.training_end),
        artifacts={name:sha(output/name) for name in ('strategy.joblib','parameters.json','independent_validation.json','training_features.parquet')},
        created_at=datetime.now(timezone.utc).isoformat(),monitoring_activated=False)
    (output/'promotion.json').write_text(json.dumps(manifest,indent=2),encoding='utf-8')
    return manifest


def approve_promotion(package,authorization_path,registry):
    """Explicit operator authorization is separate from discovery and OOS."""
    package=Path(package)
    manifest=json.loads((package/'promotion.json').read_text())
    if manifest.get('status')!='PENDING_EXPLICIT_APPROVAL' or manifest.get('qualification')!='HISTORICAL_QUALIFIED' or manifest.get('completed_oos_trades',0)<1:
        raise PermissionError('A qualified pending promotion package is required')
    authorization=json.loads(Path(authorization_path).read_text())
    if authorization.get('approved') is not True or authorization.get('model_sha256')!=manifest['version'] or not authorization.get('approved_by'):
        raise PermissionError('Explicit approval tied to the exact model is required')
    timestamp=pd.Timestamp(authorization.get('approved_at'))
    if pd.isna(timestamp) or timestamp.tzinfo is None or timestamp>pd.Timestamp.now(tz='UTC'):
        raise ValueError('Actual timezone-aware approval timestamp required')
    if manifest['evidence']=='LOW_EVIDENCE' and authorization.get('accept_low_evidence') is not True:
        raise PermissionError('Low-evidence approval must be explicit')
    for name,digest in manifest['artifacts'].items():
        file=(package/name).resolve()
        if not file.is_relative_to(package.resolve()) or sha(file)!=digest: raise ValueError('Promotion artifact changed')
    validation=json.loads((package/'independent_validation.json').read_text())
    counts=validation.get('performance',{})
    if validation.get('status')!='PASS' or validation.get('qualification')!='HISTORICAL_QUALIFIED' or validation.get('oos_evaluated') is not True or validation.get('frozen_model_sha256')!=manifest['version'] or counts.get('completed_trades')!=manifest['completed_oos_trades'] or counts.get('SUCCESS')!=manifest['completed_oos_trades']:
        raise PermissionError('Independent validation proof mismatch')
    registry=Path(registry)
    target=registry/manifest['symbol']/manifest['version']
    target.parent.mkdir(parents=True,exist_ok=True)
    shutil.copytree(package,target,dirs_exist_ok=False)
    manifest.update(status='APPROVED_FOR_MONITORING',approved=True,approval=authorization,
        package=(Path(manifest['symbol'])/manifest['version']).as_posix())
    manifest['approval_artifact_sha256']=sha(authorization_path)
    current=registry/(manifest['symbol']+'.json')
    if current.exists():
        history=registry/'pointer_history';history.mkdir(exist_ok=True)
        archived=history/(manifest['symbol']+'_'+datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')+'.json')
        archived.write_bytes(current.read_bytes())
    temporary=current.with_suffix('.json.tmp')
    temporary.write_text(json.dumps(manifest,indent=2),encoding='utf-8')
    temporary.replace(current)
    return manifest


def load_approved(symbol,registry,*,root=ROOT):
    registry=Path(registry).resolve()
    manifest=json.loads((registry/(symbol+'.json')).read_text())
    if manifest.get('symbol')!=symbol or manifest.get('approved') is not True or manifest.get('status')!='APPROVED_FOR_MONITORING':
        raise PermissionError('No explicitly approved frozen strategy for '+symbol)
    if manifest.get('qualification')!='HISTORICAL_QUALIFIED' or manifest.get('completed_oos_trades',0)<1:
        raise PermissionError('Independent historical qualification required')
    approval=manifest.get('approval',{})
    if approval.get('approved') is not True or approval.get('model_sha256')!=manifest['version'] or not approval.get('approved_by'):
        raise PermissionError('Approval does not match frozen version')
    if manifest.get('evidence')=='LOW_EVIDENCE' and approval.get('accept_low_evidence') is not True:
        raise PermissionError('Unaccepted LOW_EVIDENCE')
    if manifest['environment']!=environment_versions(): raise PermissionError('Frozen dependency environment differs')
    for name,digest in manifest['source_sha256'].items():
        file=(Path(root)/name).resolve()
        if not file.is_relative_to(Path(root).resolve()) or not file.is_file() or sha(file)!=digest:
            raise PermissionError('Frozen source mismatch: '+name)
    package=(registry/manifest['package']).resolve()
    if not package.is_relative_to(registry): raise PermissionError('Registry path escape')
    for name,digest in manifest['artifacts'].items():
        file=(package/name).resolve()
        if not file.is_relative_to(package) or sha(file)!=digest: raise ValueError('Approved artifact hash mismatch')
    validation=json.loads((package/'independent_validation.json').read_text())
    counts=validation.get('performance',{})
    if validation.get('status')!='PASS' or validation.get('qualification')!='HISTORICAL_QUALIFIED' or validation.get('oos_evaluated') is not True or validation.get('frozen_model_sha256')!=manifest['version'] or counts.get('completed_trades')!=manifest['completed_oos_trades'] or counts.get('SUCCESS')!=manifest['completed_oos_trades']:
        raise PermissionError('Validation proof mismatch')
    if sha(package/'strategy.joblib')!=manifest['version']: raise PermissionError('Version is not exact model SHA256')
    return load_strategy(package),manifest


def main():
    import argparse
    parser=argparse.ArgumentParser(description=__doc__)
    commands=parser.add_subparsers(dest='command',required=True)
    prepare=commands.add_parser('prepare')
    prepare.add_argument('--winner',required=True);prepare.add_argument('--validation',required=True)
    prepare.add_argument('--output',required=True)
    approve=commands.add_parser('approve')
    approve.add_argument('--package',required=True);approve.add_argument('--authorization',required=True)
    approve.add_argument('--registry',default='strategies/approved')
    args=parser.parse_args()
    result=prepare_promotion(args.winner,args.validation,args.output) if args.command=='prepare' else approve_promotion(args.package,args.authorization,args.registry)
    print(json.dumps({'symbol':result['symbol'],'status':result['status'],'version':result['version']}))


if __name__=='__main__': main()

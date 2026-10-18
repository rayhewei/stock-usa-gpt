"""Build a source-only review bundle; never include prices, models or secrets."""
from datetime import datetime,timezone
import hashlib
import json
from pathlib import Path
import re
import shutil

ROOT=Path(__file__).resolve().parents[1]
DIRECTORIES=('src','research','tests','scripts','tools','roles','agents','config','.github')
ROOT_FILES=('README.md','MASTER_AGENT.md','requirements.txt','requirements.in','symbols.txt',
            'pytest.ini','.gitignore','config.json','research_rules.yaml','integrations.json')
EXTENSIONS={'.py','.yaml','.yml','.json','.md','.txt','.in'}


def main():
    folder=ROOT/'reports/deployment_bundle'/datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
    source=folder/'source';source.mkdir(parents=True)
    files=[ROOT/name for name in ROOT_FILES if (ROOT/name).is_file()]
    files += [file for name in DIRECTORIES for file in (ROOT/name).rglob('*')
              if file.is_file() and file.suffix in EXTENSIONS and '__pycache__' not in file.parts]
    files += [ROOT/'strategies/approved/.gitkeep']
    patterns=[re.compile(r'\bxox[baprs]-[A-Za-z0-9-]{15,}'),re.compile(r'\bgh[pousr]_[A-Za-z0-9]{20,}'),
              re.compile(r'\bsk-proj-[A-Za-z0-9_-]{20,}'),re.compile(r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----')]
    entries=[];hashes={}
    for file in sorted(set(files)):
        content=file.read_bytes();decoded=content.decode('utf-8')
        if any(pattern.search(decoded) for pattern in patterns):
            raise PermissionError('Potential secret; review before publishing: '+str(file.relative_to(ROOT)))
        name=file.relative_to(ROOT).as_posix()
        target=source/name;target.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(file,target)
        hashes[name]=hashlib.sha256(content).hexdigest()
        entries.append(dict(path=name,mode='100644',type='blob',content=decoded))
    (folder/'tree_elements.json').write_text(json.dumps(entries),encoding='utf-8')
    report=dict(status='PREPARED_NOT_PUBLISHED',file_count=len(entries),files_sha256=hashes,
        excluded=['data','runs','locks','reports','logs','monitoring ledgers','fitted models','.venv','.env'],
        secret_scan='Known token/private-key pattern scan; not a comprehensive secret detector',
        monitoring_enabled=False,prospective_collection_enabled=False)
    (folder/'bundle_report.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
    print(json.dumps({'status':report['status'],'folder':str(folder),'files':len(entries),
                      'bytes':sum((source/name).stat().st_size for name in hashes)}))


if __name__=='__main__': main()

"""One isolated GPU chart trial when N assigns spare capacity to I."""
import json
import shutil
import sys
from pathlib import Path

root=Path(__file__).resolve().parent
sys.path.insert(0,str(root.parent/'vision'))
import model

def run():
    src=model.ROOT
    report=json.loads((root/'work'/'report.json').read_text())
    assert report['opportunities']['extraGPU']['agent']=='I' and report['stage']=='frozen'
    assert model.DEVICE=='cuda'
    info=json.loads((src/'input.json').read_text())
    assert info['day']==report['day']
    dst=root/'work'/'trials'/report['day']
    dst.mkdir(exist_ok=True,parents=True)
    if (dst/'completed.json').exists():
        return
    cfg=json.loads((src/'experiment.json').read_text())
    cfg['round']+=10000
    (dst/'experiment.json').write_text(json.dumps(cfg))
    shutil.copyfile(src/'input.json',dst/'input.json')
    shutil.copyfile(src/'bars.bin',dst/'bars.bin')
    model.ROOT=dst
    try:
        model.main()
        result=json.loads((dst/'scores.json').read_text())
        assert result['day']==report['day']
        (dst/'completed.json').write_text(json.dumps(dict(day=result['day'],winners=result['winners'])))
    finally:
        (dst/'bars.bin').unlink(missing_ok=True)

if __name__=='__main__':
    run()

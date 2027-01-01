"""Train pooled families once, with a dedicated process for each runtime."""
import os
os.environ.update(OPENBLAS_NUM_THREADS='1', MKL_NUM_THREADS='1', OMP_NUM_THREADS='3')
import sys, json, subprocess, hashlib
from dataset import ROOT, WORK, arrays, sequences, np

def signature(*files):
    sig=hashlib.sha256()
    for fname in files:
        with fname.open('rb') as f:
            for block in iter(lambda:f.read(2**20),b''):
                sig.update(block)
    return sig.hexdigest()

def guard():
    if (ROOT/'PAUSE').exists():
        raise RuntimeError('Paused')
    fields=subprocess.check_output(['nvidia-smi','-i','0',
        '--query-gpu=temperature.gpu,memory.free,utilization.gpu',
        '--format=csv,noheader,nounits'],timeout=10,text=True)
    temp,free,util=map(int,fields.strip().split(','))
    if temp>=82 or free<700:
        raise RuntimeError('GPU thermal or memory guard')
    return util

def main(mode):
    if mode not in ('temporal','trees'):
        raise ValueError(mode)
    x,q=arrays()
    info=json.loads((WORK/'input.json').read_text())
    commit=signature(WORK/'input.json',WORK/'bars.bin',ROOT/'dataset.py',ROOT/'train.py',ROOT/(mode+'.py'))
    meta=WORK/(mode+'.json')
    dest=WORK/(mode+'.npz')
    if meta.exists() and dest.exists():
        previous=json.loads(meta.read_text())
        if previous['training']==commit and previous['predictions']==signature(dest):
            print('Verified saved predictions for',mode)
            return
    pool=np.load(WORK/'pool.npz')
    device='cpu'
    print('Training',mode,info['day'],len(pool['y']),len(q),flush=True)
    if mode=='trees':
        from trees import fit_predict
        results=fit_predict(pool['x'],pool['y'],x[q])
    else:
        import torch
        from temporal import fit_predict
        if os.environ.get('V1_S_CUDA')=='1' and torch.cuda.is_available():
            try:
                if guard()<35:
                    torch.cuda.set_per_process_memory_fraction(.55,0)
                    device='cuda'
            except (RuntimeError,subprocess.SubprocessError,OSError):
                print('GPU unavailable, using CPU',flush=True)
        print('S4 device',device,flush=True)
        batches=(sequences(x,q[i:i+8192]) for i in range(0,len(q),8192))
        results=fit_predict(pool['seq'],pool['y'],batches,device=device,guard=guard if device=='cuda' else None)
    for name,p in results.items():
        if p.shape!=(len(q),5) or not np.isfinite(p).all() or np.any((p<0)|(p>1)):
            raise ValueError('Invalid model scores '+name)
    tmp=dest.with_suffix('.tmp.npz')
    np.savez(tmp,**results)
    tmp.replace(dest)
    manifest=dict(day=info['day'],training=commit,predictions=signature(dest),models=list(results),
                  device=device,train=len(pool['y']),query=len(q))
    meta.with_suffix('.tmp').write_text(json.dumps(manifest))
    meta.with_suffix('.tmp').replace(meta)
    print(manifest,flush=True)

if __name__=='__main__':
    main(sys.argv[1])

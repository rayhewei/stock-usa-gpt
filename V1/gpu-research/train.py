import argparse, hashlib, json, os, subprocess, time
from datetime import datetime
from pathlib import Path
from network import (np,torch,WORK,HERE,CONTEXT,CONFIGS,Transformer,
                     load_data,loss,calibrate,reference)

def save(path,value):
    tmp=path.with_suffix('.tmp')
    torch.save(value,tmp)
    os.replace(tmp,path)

def monitor():
    result=subprocess.check_output(['nvidia-smi','-i','0',
        '--query-gpu=temperature.gpu,memory.free,utilization.gpu',
        '--format=csv,noheader,nounits'],text=True,timeout=10)
    return tuple(int(x) for x in result.split(','))

def guard(idle=False):
    if (HERE/'PAUSE').exists():
        raise SystemExit('PAUSE file present')
    if idle:
        if torch.cuda.is_initialized():
            torch.cuda.synchronize()
        time.sleep(1.5)
    temp,free,util=monitor()
    if temp>=82 or free<700 or (idle and util>=35):
        raise SystemExit(f'GPU busy or hot, retry later. {temp} C, {free} MiB free, {util}% utilization')

def split_signature():
    h=hashlib.sha256()
    for f in [WORK/'input.json',WORK/'bars.bin',HERE/'network.py',HERE/'train.py',Path(reference.__file__)]:
        h.update(f.read_bytes())
    return h.hexdigest()

def train(name,x,y,idx,signature,steps,batch):
    torch.manual_seed(102)
    net=Transformer(*CONFIGS[name]).cuda()
    print(name,sum(p.numel() for p in net.parameters()),'parameters',flush=True)
    opt=torch.optim.AdamW(net.parameters(),lr=.0004,weight_decay=.01)
    scaler=torch.amp.GradScaler('cuda')
    file=WORK/(name+'.pt')
    begin=0
    if file.exists():
        state=torch.load(file,map_location='cpu',weights_only=True)
        if state['signature']==signature:
            net.load_state_dict(state['weights'])
            opt.load_state_dict(state['optimizer'])
            scaler.load_state_dict(state['scale'])
            torch.cuda.set_rng_state(state['rng'])
            begin=state['step']
            print('Resuming',name,begin,flush=True)
        del state
    tokens=torch.bucketize(x[:,0,0].contiguous(),torch.tensor([-1.5,-.6,-.15,.15,.6,1.5],device='cuda'))
    offsets=torch.arange(1-CONTEXT,1,device='cuda')
    checked=time.monotonic()
    def checkpoint(step):
        save(file,dict(signature=signature,weights=net.state_dict(),optimizer=opt.state_dict(),
                       rng=torch.cuda.get_rng_state(),scale=scaler.state_dict(),step=step))
    for n in range(begin,sum(steps)):
        pre=n<steps[0]
        if n==steps[0]:
            opt=torch.optim.AdamW(net.parameters(),lr=.0002,weight_decay=.01)
        i=idx[torch.randint(len(idx),(batch,),device='cuda')]
        positions=i[:,None]+offsets
        # All next-token targets including the final one mature before 2025.
        target=tokens[positions+1] if pre else y[i]
        opt.zero_grad(set_to_none=True)
        with torch.autocast('cuda',dtype=torch.float16):
            error=loss(net,x[positions],target,pre)
        scaler.scale(error).backward()
        scaler.unscale_(opt)
        torch.nn.utils.clip_grad_norm_(net.parameters(),1.)
        scaler.step(opt)
        scaler.update()
        if (n+1)%100==0 or n+1 in [steps[0],sum(steps)]:
            if not torch.isfinite(error):
                raise ValueError('Training diverged')
            checkpoint(n+1)
            print(datetime.now().isoformat(timespec='seconds'),name,n+1,round(error.item(),5),
                  torch.cuda.max_memory_allocated()//1048576,'MiB allocated',flush=True)
            idle=time.monotonic()-checked>45
            guard(idle)
            if idle:
                checked=time.monotonic()
    return net.eval()

@torch.inference_mode()
def predict(net,x,indices,batch):
    out=[]
    offsets=torch.arange(1-CONTEXT,1,device='cuda')
    for start in range(0,len(indices),batch):
        if start%(batch*200)==0:
            guard(idle=start>0 and start%(batch*600)==0)
        pos=torch.as_tensor(indices[start:start+batch],device='cuda')[:,None]+offsets
        with torch.autocast('cuda',dtype=torch.float16):
            out.append(net(x[pos]).float())
    logits=torch.cat(out).cpu().numpy()
    if not np.isfinite(logits).all():
        raise ValueError('Nonfinite logits')
    return logits

def run(smoke=False):
    if not torch.cuda.is_available():
        raise RuntimeError('CUDA required. No CPU fallback.')
    guard(True)
    torch.cuda.set_per_process_memory_fraction(.66)
    print(torch.__version__,torch.version.cuda,torch.cuda.get_device_name(),monitor(),flush=True)
    meta,features,y,(tr,va,te),last=load_data()
    x=torch.from_numpy(features).cuda()
    labels=torch.from_numpy(y).cuda()
    train_idx=torch.from_numpy(tr).cuda()
    steps=(400,1000)
    sig=split_signature()
    report=dict(day=meta['day'],signature=sig,device=torch.cuda.get_device_name(),
                samples=list(map(len,[tr,va,te])),models={},predictions={})
    if smoke:
        net=Transformer().cuda()
        for pre in [True,False]:
            q=x[:CONTEXT][None].expand(8,-1,-1,-1)
            targets=torch.zeros(8,CONTEXT,dtype=torch.long,device='cuda') if pre else labels[:8]
            with torch.autocast('cuda',dtype=torch.float16):
                value=loss(net,q,targets,pre)
            value.backward()
            print('CUDA loss',value.item())
        return
    for name in CONFIGS:
        net=train(name,x,labels,train_idx,sig,steps,64)
        z=predict(net,x,va,192)
        temp,validation=calibrate(y[va],z)
        scale=np.repeat(temp,[2,2,4])
        p=reference.probabilities(predict(net,x,te,192)/scale)
        result=dict(validationBrier=validation,temperature=temp.tolist(),
                    testBrier=reference.metrics(y[te],p),hitsAndTrials=reference.replay(y[te],p,te,last))
        print(name,result,flush=True)
        report['models'][name]=result
        live=reference.probabilities(predict(net,x,last,192)/scale)
        for i,(s,_) in enumerate(meta['included']):
            report['predictions'].setdefault(s,{})[name]=live[i].tolist()
        del net
        torch.cuda.empty_cache()
        guard(True)
    report['champions']=[min(CONFIGS,key=lambda n:report['models'][n]['validationBrier'][j]) for j in range(3)]
    # Compare against V1-F with exactly the same symbols, dates and outcome windows.
    fpath=HERE.parent/'pretrain'/'work'
    if (fpath/'forecast.json').exists() and json.loads((fpath/'forecast.json').read_text())['day']<=meta['day']:
        report['referenceClose']=json.loads((fpath/'forecast.json').read_text())['day']
        for f in ['pretrained','scratch']:
            if not (fpath/(f+'.npz')).exists():
                continue
            with np.load(fpath/(f+'.npz'),allow_pickle=False) as params:
                w=dict(params)
            reference.L=16
            z=np.vstack([reference.model(w,reference.windows(features[:,0],te[k:k+512])) for k in range(0,len(te),512)])
            p=reference.probabilities(z/w['temperature'])
            report.setdefault('fComparison',{})[f]=dict(testBrier=reference.metrics(y[te],p),
                hitsAndTrials=reference.replay(y[te],p,te,last))
    report['peakMiB']=torch.cuda.max_memory_allocated()//1048576
    tmp=WORK/'forecast.tmp'
    tmp.write_text(json.dumps(report,allow_nan=False))
    os.replace(tmp,WORK/'forecast.json')
    print('Saved',report['champions'],report['peakMiB'],'MiB peak allocation',flush=True)

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--smoke',action='store_true')
    run(parser.parse_args().smoke)

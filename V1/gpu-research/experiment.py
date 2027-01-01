"""Separate V1-G architecture experiment. No changes to forward ledgers."""
import hashlib,json,time,os
SEED=int(os.environ.get("V1G_SEED","102"))
from pathlib import Path
from network import Transformer, Block, WORK, torch, nn, F, np, reference, load_data, calibrate, loss
from train import guard, save, split_signature

# architecture, lookback, width, heads, layers
GRID={'control':('attention',128,128,8,4),'large':('attention',128,192,8,6),
      'long':('attention',256,128,8,4),'tcn':('conv',256,128,0,8),
      'patch':('patch',512,192,8,6)}

class Dilated(nn.Module):
    def __init__(self,w,d):
        super().__init__()
        self.norm=nn.LayerNorm(w)
        self.d=d
        self.conv=nn.Conv1d(w,2*w,2,dilation=d)
        self.proj=nn.Linear(w,w)
    def forward(self,x):
        h=self.norm(x).transpose(1,2)
        z=self.conv(F.pad(h,(self.d,0))).transpose(1,2)
        return x+self.proj(F.glu(z,dim=-1))

class Patch(nn.Module):
    def __init__(self,w,h,n):
        super().__init__()
        self.pool=nn.Linear(w*8,w)
        self.layers=nn.Sequential(*[Block(w,h) for _ in range(n)])
        self.norm=nn.LayerNorm(w)
    def forward(self,x):
        b,t,w=x.shape
        z=self.layers(self.pool(x.reshape(b,t//8,8*w)))
        # A block becomes visible only on its final session.
        delayed=F.pad(z.repeat_interleave(8,dim=1),(0,0,7,0))[:,:t]
        return self.norm(x+delayed)

def make(name):
    kind,t,w,h,n=GRID[name]
    net=Transformer(w,h or 1,n if kind=='attention' else 0)
    if t!=128:
        net.position=nn.Parameter(torch.randn(1,t,w)*.02)
    if kind=='conv':
        net.blocks=nn.Sequential(*[Dilated(w,2**k) for k in range(n)],nn.LayerNorm(w))
    if kind=='patch':
        net.blocks=Patch(w,h,n)
    return net

def fit(name,x,y,idx,out):
    torch.manual_seed(SEED)
    net=make(name).cuda()
    ck=out/(name+'.pt')
    if ck.exists():
        net.load_state_dict(torch.load(ck,map_location='cpu',weights_only=True))
        return net.eval()
    offsets=torch.arange(1-GRID[name][1],1,device='cuda')
    tok=torch.bucketize(x[:,0,0].contiguous(),torch.tensor([-1.5,-.6,-.15,.15,.6,1.5],device='cuda'))
    gen=torch.Generator(device='cuda').manual_seed(SEED+1000)
    scaler=torch.amp.GradScaler('cuda')
    for pre,total,lr in [(True,200,.0004),(False,600,.0002)]:
        opt=torch.optim.AdamW(net.parameters(),lr=lr,weight_decay=.01)
        for step in range(total):
            i=idx[torch.randint(len(idx),(48,),device='cuda',generator=gen)]
            pos=i[:,None]+offsets
            opt.zero_grad(set_to_none=True)
            with torch.autocast('cuda',dtype=torch.float16):
                err=loss(net,x[pos],tok[pos+1] if pre else y[i],pre)
            scaler.scale(err).backward()
            scaler.unscale_(opt)
            torch.nn.utils.clip_grad_norm_(net.parameters(),1.)
            scaler.step(opt)
            scaler.update()
            if (step+1)%100==0:
                if not torch.isfinite(err):raise ValueError(name)
                guard(idle=(step+1)%400==0)
                print(name,'pre' if pre else 'fit',step+1,round(err.item(),5),flush=True)
    save(ck,net.state_dict())
    return net.eval()

@torch.inference_mode()
def predict(net,x,i,length):
    parts=[]
    offsets=torch.arange(1-length,1,device='cuda')
    for k in range(0,len(i),128):
        if k%32000==0:guard(idle=k==64000)
        pos=torch.as_tensor(i[k:k+128],device='cuda')[:,None]+offsets
        with torch.autocast('cuda',dtype=torch.float16):
            parts.append(net(x[pos]).float())
    p=torch.cat(parts).cpu().numpy()
    assert np.isfinite(p).all()
    return p

def main():
    guard(True)
    torch.cuda.set_per_process_memory_fraction(.66)
    meta,a,y,splits,last=load_data()
    # Filter by the longest lookback independently for every ticker.
    def common(i):
        starts=np.r_[0,last[:-1]+1][np.searchsorted(last,i)]
        return i[i-starts>=512]
    tr,va,te=map(common,splits)
    assert min(map(len,[tr,va,te]))>1000
    fingerprint=hashlib.sha256(Path(__file__).read_bytes()+split_signature().encode()+str(SEED).encode()).hexdigest()
    out=WORK/'experiments'/(meta['day']+'-'+fingerprint[:10])
    out.mkdir(parents=True,exist_ok=True)
    x=torch.from_numpy(a).cuda()
    labels=torch.from_numpy(y).cuda()
    idx=torch.from_numpy(tr).cuda()
    eligible=np.flatnonzero(np.diff(np.r_[-1,last])>512)
    report=dict(seed=SEED,day=meta['day'],symbols=len(np.unique(np.searchsorted(last,te))),
                samples=list(map(len,[tr,va,te])),grid=GRID,signature=fingerprint,models={})
    print(out,report['samples'],report['symbols'],flush=True)
    for name,(_,length,*_) in GRID.items():
        file=out/(name+'.json')
        if file.exists():
            report['models'][name]=json.loads(file.read_text())
            continue
        guard(True)
        torch.cuda.reset_peak_memory_stats()
        start=time.monotonic()
        net=fit(name,x,labels,idx,out)
        temp,val=calibrate(y[va],predict(net,x,va,length))
        p=reference.probabilities(predict(net,x,te,length)/np.repeat(temp,[2,2,4]))
        live=reference.probabilities(predict(net,x,last[eligible],length)/np.repeat(temp,[2,2,4]))
        forecasts={meta['included'][i][0]:row.tolist() for i,row in zip(eligible,live)}
        (out/(name+'-live.json')).write_text(json.dumps(forecasts,allow_nan=False))
        result=dict(parameters=sum(v.numel() for v in net.parameters()),temperature=temp.tolist(),
            validation=val,brier=reference.metrics(y[te],p),hits=reference.replay(y[te],p,te,last),
            seconds=round(time.monotonic()-start,2),peakMiB=torch.cuda.max_memory_allocated()//1048576)
        np.save(out/(name+'.npy'),p)
        file.write_text(json.dumps(result,allow_nan=False))
        report['models'][name]=result
        print(name,result,flush=True)
        del net
        torch.cuda.empty_cache()
    report['selected']=[min(GRID,key=lambda m:report['models'][m]['validation'][j]) for j in range(3)]
    (out/'results.json').write_text(json.dumps(report,indent=2))
    np.save(out/'dates.npy',np.memmap(WORK/'bars.bin',dtype='<f8',mode='r').reshape(-1,6)[:,0].astype(int))
    np.savez(out/'windows.npz',indices=te,last=last,y=y[te])
    (WORK/'experiment-path.txt').write_text(str(out))
    print('Selected on validation',report['selected'])

if __name__=='__main__':
    main()

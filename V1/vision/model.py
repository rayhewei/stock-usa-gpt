"""V1-I. Train exclusively from rasterized candles, with independent date splits."""
import json, math, time
from pathlib import Path
import numpy as np
import torch
from torch import nn
from torch.nn import functional as F

ROOT = Path(__file__).resolve().parent / "work"
DEVICE = "cuda" if torch.cuda.is_available() else "cpu"
HEADS = ["A+", "A-", "B+", "B-", "C"]


def raster(x, volume=True, average=False):
    # Every candle gets three pixels. Wick runs down the centre, body spans all three.
    o,h,l,c,v = x.unbind(2)
    floor = l.amin(1,keepdim=True)
    scale = 29 / (h.amax(1,keepdim=True)-floor).clamp_min(1e-7)
    def row(p):
        return (30-(p-floor)*scale).round().long().unsqueeze(1)
    y = torch.arange(40,device=x.device)[None,:,None,None]
    center = torch.arange(3,device=x.device)[None,None,None,:] == 1
    def span(a,b):
        return (y >= a[...,None]) & (y <= b[...,None])
    pix = span(row(h),row(l)) & center | span(row(torch.maximum(o,c)),row(torch.minimum(o,c)))
    up = (c>=o)[:,None,:,None]
    extra = torch.zeros_like(pix)
    if volume:
        level = (7*v/v.amax(1,keepdim=True).clamp_min(1)).round()
        extra = (y>=40-level[:,None,:,None]) & (~center | center)
    if average:
        ma = F.avg_pool1d(c[:,None,:],5,1).squeeze(1)
        extra[:,:,4:,:] |= (y==row(ma)[...,None])
    return torch.stack((pix & up,pix & ~up,extra),1).flatten(3).float()


class Net(nn.Module):
    def __init__(self,kind,width):
        super().__init__()
        self.kind=kind
        if kind=="vit":
            self.patch=nn.Conv2d(3,32,(8,15),(8,15))
            self.pos=nn.Parameter(torch.randn(1,width,32)*.03)
            self.body=nn.TransformerEncoderLayer(32,4,64,.1,batch_first=True)
        else:
            self.body=nn.Sequential(nn.Conv2d(3,12,5,2,2),nn.ReLU(),
                nn.Conv2d(12,24,3,2,1),nn.ReLU(),nn.Conv2d(24,32,3,2,1),nn.ReLU(),
                nn.AdaptiveAvgPool2d((2,3)),nn.Flatten(),nn.Linear(192,32),nn.ReLU())
        self.head=nn.Linear(32,5)

    def forward(self,x):
        if self.kind=="vit":
            f=self.body(self.patch(x).flatten(2).transpose(1,2)+self.pos).mean(1)
        else:
            f=self.body(x)
        return self.head(f), F.normalize(f,dim=1)


def labels(data,idx):
    base=data[idx,4]
    def moves(h,t):
        f=idx[:,None]+np.arange(1,h+1)
        return data[f,2].max(1)/base-1>t+1e-10, 1-data[f,3].min(1)/base>t+1e-10
    a=moves(5,.11)
    b=moves(10,.15)
    u,d=moves(5,.15)
    return np.stack((*a,*b,u|d),1).astype('f')


def sample(data,ends,size,seed=381):
    # Entire feature and label interval belongs to its split, never crosses symbols.
    rng=np.random.default_rng(seed)
    starts=np.r_[0,ends[:-1]]
    groups=[]
    for lo,hi,n in [(20150101,20240101,size),(20240101,20260101,4096),(20260101,20270101,4096)]:
        ranges=[]
        for a,b in zip(starts,ends):
            first,last=data[a:b,0].searchsorted([lo,hi])+a
            if last-first>=70:
                ranges.append((first+59,last-10))
        if not ranges:
            raise ValueError("empty time split")
        left,right=np.asarray(ranges).T
        chosen=rng.choice(len(left),n,p=(right-left)/(right-left).sum())
        groups.append(rng.integers(left[chosen],right[chosen]))
    return groups


def fit(data,groups,latest,cfg,seed):
    kind,width,volume,avg=cfg
    torch.manual_seed(seed)
    net=Net(kind,width).to(DEVICE)
    opt=torch.optim.AdamW(net.parameters(),lr=.002)
    def tensor(x):
        return torch.as_tensor(x,device=DEVICE)
    offsets=np.arange(1-width,1)
    def charts(ii):
        return raster(tensor(data[ii[:,None]+offsets,1:].astype('f')),volume,avg)
    train,val,replay=groups
    targets=tensor(labels(data,train))
    for epoch in range(2):
        for rows in np.array_split(np.random.default_rng(seed+epoch).permutation(len(train)),math.ceil(len(train)/192)):
            logits,_=net(charts(train[rows]))
            loss=F.binary_cross_entropy_with_logits(logits,targets[rows])
            opt.zero_grad()
            loss.backward()
            opt.step()
    net.eval()
    with torch.no_grad():
        def infer(ii):
            parts=[net(charts(ii[i:i+192])) for i in range(0,len(ii),192)]
            return [torch.cat(a) for a in zip(*parts)]
        _,bank=infer(train[:4096])
        out=[]
        for ii in (val,replay,latest):
            logits,features=infer(ii)
            neighbors=torch.cat([(f@bank.T).topk(64).indices for f in features.split(256)])
            similar=targets[neighbors].mean(1)
            out.append(torch.stack([logits.sigmoid(),similar,(logits.sigmoid()+similar)/2]).cpu().numpy())
    return out


def validate_screen(info, data, ends):
    last = data[ends - 1, 4:6]
    if (not np.isfinite(last).all()
            or not np.all(last[:, 0] > info.get("minimumClose", np.inf))
            or not np.all(last[:, 1] > info.get("minimumVolume", np.inf))
            or any(info['closes'][symbol] != close or info['volumes'][symbol] != volume
                   for (symbol, _), (close, volume) in zip(info['included'], last))):
        raise ValueError('Stale or ineligible chart inputs. Run prepare.cjs.')


def main():
    torch.set_num_threads(2)
    t=time.time()
    info=json.loads((ROOT/'input.json').read_text())
    names,counts=zip(*info['included'])
    ends=np.cumsum(counts)
    data=np.memmap(ROOT/'bars.bin',dtype='float64',mode='r').reshape(-1,6)
    assert ends[-1]==len(data) and np.all(data[ends-1,0]==int(info['day'].replace('-','')))
    closes=data[ends-1,4]
    validate_screen(info,data,ends)
    prior=ROOT/'experiment.json'
    history=json.loads(prior.read_text()) if prior.exists() else {}
    round_id=history.get('round',0)+1
    rng=np.random.default_rng(7200+round_id)
    groups=sample(data,ends,24576)
    print(DEVICE,info['day'],len(names),'round',round_id,flush=True)
    val,replay=[labels(data,i) for i in groups[1:]]
    configs=[]
    for kind in ['cnn','vit']:
        # Keep the best recipe and mutate one input for the next tournament.
        cfg=history.get(kind,[kind,20 if kind=='vit' else 60,True,False])
        mutant=cfg.copy()
        j=int(rng.integers(1,4))
        mutant[j]=int(rng.choice([x for x in [5,10,20,60] if x!=cfg[j]])) if j==1 else not cfg[j]
        configs.extend([cfg,mutant])
    table=[]
    experiment={'round':round_id}
    for i,cfg in enumerate(configs):
        v,r,p=fit(data,groups,ends-1,cfg,round_id*100+i)
        for mode,vs,rs,ps in zip(['network','similarity','blend'],v,r,p):
            table.append((dict(config=cfg,mode=mode,validation=((vs-val)**2).mean(0).tolist(),
                replay=((rs-replay)**2).mean(0).tolist()),ps))
        print(cfg,round(time.time()-t,1),'seconds',flush=True)
    for kind in ['cnn','vit']:
        experiment[kind]=min((a for a,_ in table if a['config'][0]==kind),key=lambda a:sum(a['validation']))['config']
    winners=np.argmin([a['validation'] for a,_ in table],axis=0)
    pred=np.column_stack([table[i][1][:,j] for j,i in enumerate(winners)])
    if not np.isfinite(pred).all():
        raise ValueError('nonfinite forecasts')
    result=dict(day=info['day'],device=DEVICE,round=round_id,heads=HEADS,winners=winners.tolist(),
                recipes=[a for a,_ in table],scores={s:[float(data[e-1,4]),*row.tolist()] for s,e,row in zip(names,ends,pred)})
    for name,obj in [('scores',result),('experiment',experiment)]:
        tmp=ROOT/(name+'.tmp')
        tmp.write_text(json.dumps(obj,allow_nan=False))
        tmp.replace(ROOT/(name+'.json'))
    print('completed',round(time.time()-t,1),'seconds',winners,flush=True)


if __name__=='__main__':
    main()

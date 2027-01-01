"""Causal price sequence model. Only local tensors and checkpoints are used."""
import sys
from pathlib import Path
import numpy as np
import torch
from torch import nn
from torch.nn import functional as F

HERE=Path(__file__).resolve().parent
WORK=HERE/'work'
sys.path.insert(0,str(HERE.parent/'pretrain'))
import model as reference

CONTEXT=128
CONFIGS={'base':(128,8,4),'compact':(96,4,3)}

class Block(nn.Module):
    def __init__(self,width,heads):
        super().__init__()
        self.heads=heads
        self.norm=nn.LayerNorm(width)
        self.qkv=nn.Linear(width,3*width)
        self.out=nn.Linear(width,width)
        self.ff=nn.Sequential(nn.LayerNorm(width),nn.Linear(width,4*width),
                              nn.GELU(),nn.Dropout(.1),nn.Linear(4*width,width))

    def forward(self,x):
        n,t,w=x.shape
        q,k,v=self.qkv(self.norm(x)).reshape(n,t,3,self.heads,w//self.heads).permute(2,0,3,1,4).unbind()
        a=F.scaled_dot_product_attention(q,k,v,is_causal=True)
        x=x+self.out(a.transpose(1,2).reshape(n,t,w))
        return x+self.ff(x)

class Transformer(nn.Module):
    def __init__(self,width=128,heads=8,depth=4):
        super().__init__()
        self.position=nn.Parameter(torch.randn(1,CONTEXT,width)*.02)
        self.embed=nn.Linear(7,width)
        self.query=nn.Linear(7,16)
        self.keys=nn.Linear(7,16,bias=False)
        self.market=nn.Linear(7,width,bias=False)
        self.blocks=nn.Sequential(*[Block(width,heads) for _ in range(depth)],nn.LayerNorm(width))
        self.token=nn.Linear(width,7)
        self.head=nn.Linear(width,8)

    def forward(self,x,pretrain=False):
        # Attend only to benchmarks from the exact same trading day.
        own=x[:,:,0]
        peers=x[:,:,1:]
        logits=(self.keys(peers)*self.query(own).unsqueeze(2)).sum(-1)/4
        missing=peers[:,:,:,-1]==0
        weights=logits.masked_fill(missing,-1e4).softmax(-1).masked_fill(missing,0)
        market=(weights.unsqueeze(-1)*peers).sum(2)
        h=self.blocks(self.embed(own)+self.market(market)+self.position[:,:own.size(1)])
        return self.token(h) if pretrain else self.head(h[:,-1])

def load_data():
    reference.ROOT=WORK
    reference.L=CONTEXT
    meta,x,y,due,valid,last,date=reference.load()
    context=[x]
    for sym in ['QQQ','IWM']:
        k=next(i for i,(s,*_) in enumerate(meta['included']) if s==sym)
        start=last[k]+1-meta['included'][k][1]
        dates=date[start:last[k]+1]
        j=np.searchsorted(dates,date)
        ok=(j<len(dates))&(dates[j.clip(max=len(dates)-1)]==date)
        peer=np.zeros_like(x)
        peer[ok]=x[start+j[ok]]
        context.append(peer)
    splits=[np.flatnonzero(valid&mask) for mask in (
        due[:,1]<20250101,
        (date>=20250101)&(due[:,1]<20260101),
        (date>=20260101)&(due[:,1]<20270101))]
    if min(map(len,splits))<1000 or not valid[last].all():
        raise ValueError('Insufficient train, validation or test windows')
    return meta,np.stack(context,axis=1),y,splits,last

def loss(net,x,targets,pretrain):
    logits=net(x,pretrain).float()
    if pretrain:
        return F.cross_entropy(logits.flatten(0,1),targets.flatten())
    return F.binary_cross_entropy_with_logits(logits[:,:4],targets[:,:4])+F.cross_entropy(logits[:,4:],targets[:,4:])

def calibrate(y,logits):
    temps=np.array([.75,1.,1.25,1.5,2.])
    errors=np.array([reference.metrics(y,reference.probabilities(logits/t)) for t in temps])
    return temps[errors.argmin(0)],errors.min(0).tolist()

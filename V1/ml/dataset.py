"""Causal shared inputs for S1–S8. Row t includes the completed origin bar."""
from pathlib import Path
import json
import numpy as np

ROOT=Path(__file__).resolve().parent
WORK=ROOT/'work'
HEADS=('A+','A-','B+','B-','C')
HORIZONS=(5,5,10,10,5)
N_FEATURES=16
START=35
TRAIN_END=20241231
DEV_END=20251231

def trailing(x,n):
    return np.lib.stride_tricks.sliding_window_view(np.pad(x,(n-1,0),mode='edge'),n)

def features(b):
    _,op,hi,lo,c,v=b.T
    def lag(n):
        return np.r_[np.full(n,c[0]),c[:-n]]
    ret=np.log(c/lag(1))
    daily=np.log(hi/lo)
    recent=trailing(c,20)
    volume=np.log1p(v)
    values=[ret,np.log(c/lag(5)),np.log(c/lag(20)),trailing(ret,20).std(1),
            (hi-lo)/c,np.log(op/lag(1)),np.log(c/op),volume-trailing(volume,20).mean(1),
            np.log(c/recent.mean(1)),np.log(c/trailing(hi,20).max(1)),
            np.log(c/trailing(lo,20).min(1)),trailing(ret,5).std(1),
            (c-lo)/np.maximum(hi-lo,c*1e-6),trailing(daily,20).mean(1),
            trailing(ret>0,10).mean(1),np.log(c/trailing(c,5).mean(1))]
    x=np.column_stack(values)
    if not np.isfinite(x).all():
        raise ValueError('Nonfinite market features')
    return np.clip(x,-6,6).astype('f4')

def labels(b):
    # Strict crossings on the underlying. Unmatured targets remain undefined.
    y=np.full((len(b),5),np.nan,dtype='f4')
    for h,threshold,j in ((5,.11,0),(10,.15,2)):
        if len(b)<=h:
            continue
        high=np.lib.stride_tricks.sliding_window_view(b[1:,2],h).max(1)
        low=np.lib.stride_tricks.sliding_window_view(b[1:,3],h).min(1)
        up=high/b[:-h,4]-1
        down=1-low/b[:-h,4]
        y[:-h,j]=up>threshold+1e-10
        y[:-h,j+1]=down>threshold+1e-10
        if h==5:
            y[:-h,4]=np.maximum(up,down)>.15+1e-10
    return y

def split(b):
    # Every fit label, including the ten-session horizon, matures inside its split.
    dates=b[:,0]
    origins=np.arange(START,len(b)-10)
    train=origins[dates[origins+10]<=TRAIN_END]
    validation=origins[(dates[origins]>TRAIN_END)&(dates[origins+10]<=DEV_END)]
    test=np.flatnonzero((dates>DEV_END)&(np.arange(len(b))>=START))
    if len(test)==0 or test[-1]!=len(b)-1:
        raise ValueError('Missing current feature row')
    return train,validation,test

def sequences(x,idx):
    return x[idx[:,None]-np.arange(15,-1,-1),:8]

def bars(work=WORK):
    info=json.loads((work/'input.json').read_text())
    block=np.memmap(work/'bars.bin',mode='r',dtype='<f8').reshape(-1,6)
    end=0
    for symbol,n in info['included']:
        start,end=end,end+n
        b=block[start:end]
        if (n<START+1 or len(b)!=n or not np.isfinite(b[-1,4:6]).all()
                or not b[-1,4]>info.get('minimumClose',np.inf) or not b[-1,5]>info.get('minimumVolume',np.inf)
                or b[-1,4]!=info['closes'][symbol] or b[-1,5]!=info['volumes'][symbol]
                or b[-1,0]!=int(info['day'].replace('-','')) or not np.all(np.diff(b[:,0])>0)):
            raise ValueError('Invalid screened inputs for '+symbol)
        yield symbol,b
    if end!=len(block):
        raise ValueError('Unexpected trailing rows')

def build(work=WORK):
    # Reuse short feature blocks instead of materializing all overlapping sequences.
    rng=np.random.default_rng(314)
    layout=[]
    xs,ys,seq=[],[],[]
    with (work/'features.bin').open('wb') as data,(work/'query.bin').open('wb') as queries:
        offset=0
        for symbol,b in bars(work):
            x=features(b)
            train,val,test=split(b)
            y=labels(b)
            if len(train):
                # Capped, uniformly sampled ticker contribution to pooled model fitting.
                eligible=train[::-10]
                idx=rng.choice(eligible,min(20,len(eligible)),replace=False)
                xs.append(x[idx]);ys.append(y[idx]);seq.append(sequences(x,idx))
            x.tofile(data)
            q=np.r_[val,test]
            (q+offset).astype('<i8').tofile(queries)
            layout.append((symbol,len(b),len(train),len(val),len(test)))
            offset+=len(b)
    if not xs:
        raise ValueError('No mature pre-2025 training data')
    np.savez(work/'pool.npz',x=np.concatenate(xs),y=np.concatenate(ys),seq=np.concatenate(seq))
    (work/'layout.json').write_text(json.dumps(layout))
    print('S training rows',sum(map(len,xs)),'tickers',len(layout),'evaluation and current rows',sum(r[3]+r[4] for r in layout),flush=True)

def arrays(work=WORK):
    return (np.memmap(work/'features.bin',mode='r',dtype='<f4').reshape(-1,N_FEATURES),
            np.memmap(work/'query.bin',mode='r',dtype='<i8'))

if __name__=='__main__':
    build()

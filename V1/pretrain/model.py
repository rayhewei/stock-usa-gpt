"""Single-head causal Transformer with a final query and a residual feed-forward block."""
import os
for key in ('OPENBLAS_NUM_THREADS','MKL_NUM_THREADS','OMP_NUM_THREADS'):
    os.environ[key]='1'
import json
from pathlib import Path
import numpy as np

ROOT=Path(__file__).resolve().parent/'work'
L,D=16,16
CATS='ABC'

def features(b):
    _,o,h,l,c,v=b.T
    prev=np.r_[c[0],c[:-1]]
    ret=np.log(c/prev)
    return np.clip(np.column_stack([ret*30,np.abs(ret)*25,np.log(o/prev)*30,
        np.log(h/c)*30,np.log(l/c)*30,np.log((v+1)/np.r_[v[0]+1,v[:-1]+1]),
        np.ones(len(c))]),-5,5).astype('f')

def labels(b):
    # The signal bar is excluded. Keep maturity dates separate by horizon.
    y=np.zeros((len(b),8),'f')
    dates=b[:,0].astype(int)
    due=np.full((len(b),2),99999999)
    for j,(h,t) in enumerate([(5,.11),(10,.15),(5,.15)]):
        hi=np.lib.stride_tricks.sliding_window_view(b[1:,2],h)
        lo=np.lib.stride_tricks.sliding_window_view(b[1:,3],h)
        up=hi/b[:-h,4,None]-1>t+1e-10
        dn=1-lo/b[:-h,4,None]>t+1e-10
        if j<2:
            y[:-h,2*j:2*j+2]=np.c_[up.any(1),dn.any(1)]
            due[:-h,j]=dates[h:]
        else:
            u=np.where(up.any(1),up.argmax(1),h)
            d=np.where(dn.any(1),dn.argmax(1),h)
            y[:-h,4:]=np.eye(4)[np.where(u<d,0,np.where(d<u,1,np.where(u<h,2,3)))]
    return y,due

def softmax(x):
    z=np.exp(x-x.max(-1,keepdims=True))
    return z/z.sum(-1,keepdims=True)

def init(seed=42):
    rng=np.random.default_rng(seed)
    def weight(n,m):
        return (rng.standard_normal((n,m))/np.sqrt(n)).astype('f')
    return dict(embed=weight(7,D),pos=weight(L,D),q=weight(D,D),k=weight(D,D),
        v=weight(D,D),a=weight(D,2*D),b=weight(2*D,D),token=weight(D,7),head=weight(D,8))

def probabilities(z):
    return np.c_[1/(1+np.exp(-np.clip(z[:,:4],-40,40))),softmax(z[:,4:])]

def model(p,x,y=None,head='head'):
    # Only the final position predicts. Every key precedes or equals that position.
    e=x@p['embed']+p['pos']
    q=e[:,-1]@p['q']
    k=e@p['k']
    scale=D**-.5
    w=softmax((k*q[:,None,:]).sum(2)*scale)
    context=(w[:,:,None]*e).sum(1)
    r=e[:,-1]+context@p['v']
    u=np.tanh(r@p['a'])
    z=r+u@p['b']
    logits=z@p[head]
    if y is None:
        return logits
    pred=probabilities(logits) if head=='head' else softmax(logits)
    delta=(pred-y)/len(x)
    g={head:z.T@delta}
    dz=delta@p[head].T
    g['b']=u.T@dz
    du=(dz@p['b'].T)*(1-u*u)
    g['a']=r.T@du
    dr=dz+du@p['a'].T
    g['v']=context.T@dr
    dc=dr@p['v'].T
    dw=(dc[:,None,:]*e).sum(2)
    ds=w*(dw-(dw*w).sum(1,keepdims=True))*scale
    dq=(ds[:,:,None]*k).sum(1)
    dk=ds[:,:,None]*q[:,None,:]
    g['q']=e[:,-1].T@dq
    g['k']=e.reshape(-1,D).T@dk.reshape(-1,D)
    de=w[:,:,None]*dc[:,None,:]+dk@p['k'].T
    de[:,-1]+=dr+dq@p['q'].T
    g['pos']=de.sum(0)
    g['embed']=x.reshape(-1,7).T@de.reshape(-1,D)
    return g

def windows(x,i):
    return x[i[:,None]+np.arange(1-L,1)]

def fit(p,x,y,idx,head,steps):
    rng=np.random.default_rng(91)
    m,v={},{}
    for t in range(1,steps+1):
        i=rng.choice(idx,192)
        for name,g in model(p,windows(x,i),y[i],head).items():
            m[name]=.9*m.get(name,0)+.1*g
            v[name]=.999*v.get(name,0)+.001*g*g
            p[name]-=.002*(m[name]/(1-.9**t))/(np.sqrt(v[name]/(1-.999**t))+1e-8)

def load():
    meta=json.loads((ROOT/'input.json').read_text())
    raw=np.fromfile(ROOT/'bars.bin',dtype='<f8').reshape(-1,6)
    xs,ys,ds,valid,last=[],[],[],[],[]
    start=0
    for sym,n in meta['included']:
        b=raw[start:start+n]
        assert len(b)==n and str(int(b[-1,0]))==meta['day'].replace('-','')
        if (not np.isfinite(b[-1,4:6]).all() or not b[-1,4]>meta.get('minimumClose',np.inf)
                or not b[-1,5]>meta.get('minimumVolume',np.inf)
                or b[-1,4]!=meta['closes'][sym] or b[-1,5]!=meta['volumes'][sym]):
            raise ValueError('Stale or ineligible model inputs. Run prepare.cjs.')
        y,d=labels(b)
        xs.append(features(b));ys.append(y);ds.append(d)
        valid.append(np.arange(n)>=L)
        start+=n
        last.append(start-1)
    assert len(raw)==start
    return meta,np.vstack(xs),np.vstack(ys),np.vstack(ds),np.concatenate(valid),np.array(last),raw[:,0].astype(int)

def metrics(y,p):
    return [round(float(np.mean((a-b)**2)),6) for a,b in [
        (y[:,:2],p[:,:2]),(y[:,2:4],p[:,2:4]),(y[:,7],p[:,7])]]

def replay(y,p,idx,last):
    result=[]
    for j,h in enumerate([5,10,5]):
        scores=p[:,2*j:2*j+2]
        confidence=scores.max(1) if j<2 else 1-p[:,7]
        hit=y[np.arange(len(y)),2*j+scores.argmax(1)] if j<2 else 1-y[:,7]
        end=-1
        wins=n=0
        for k in np.flatnonzero(confidence>=.4):
            if idx[k]<end:
                continue
            n+=1
            wins+=int(hit[k])
            end=min(idx[k]+h,last[np.searchsorted(last,idx[k])]+1)
        result.append([wins,n])
    return result

def run():
    meta,x,y,due,valid,last,date=load()
    train=np.flatnonzero(valid & (due[:,1]<20250101))
    val=np.flatnonzero(valid & (date>=20250101) & (due[:,1]<20260101))
    test=np.flatnonzero(valid & (date>=20260101) & (due[:,1]<20270101))
    if min(map(len,[train,val,test]))<1000:
        raise ValueError('Insufficient history for training, validation or replay')
    tokens=np.eye(7,dtype='f')[np.digitize(np.roll(x[:,0],-1),[-1.5,-.6,-.15,.15,.6,1.5])]
    report={'day':meta['day'],'samples':list(map(len,[train,val,test])),'models':{}}
    live={}
    for name in ['pretrained','scratch']:
        p=init()
        if name=='pretrained':
            fit(p,x,tokens,train,'token',1200)
        fit(p,x,y,train,'head',1400)
        def predict(idx):
            return np.vstack([model(p,windows(x,idx[j:j+512])) for j in range(0,len(idx),512)])
        z=predict(val)
        temps=[.75,1.,1.25,1.5,2.]
        losses=[metrics(y[val],probabilities(z/t)) for t in temps]
        best=np.array(temps)[np.argmin(losses,axis=0)]
        scale=np.repeat(best,[2,2,4])
        testp=probabilities(predict(test)/scale)
        report['models'][name]={'temperature':best.tolist(),'validationBrier':np.min(losses,axis=0).tolist(),
            'testBrier':metrics(y[test],testp),'hitsAndTrials':replay(y[test],testp,test,last)}
        np.savez(ROOT/(name+'.npz'),**p,temperature=scale)
        live[name]=probabilities(predict(last)/scale)
        print(name,report['models'][name],flush=True)
    report['baselineBrier']=metrics(y[test],np.broadcast_to(y[train].mean(0),y[test].shape))
    report['champions']=[min(live,key=lambda m:report['models'][m]['validationBrier'][j]) for j in range(3)]
    report['predictions']={sym:{m:live[m][i].tolist() for m in live} for i,(sym,_) in enumerate(meta['included'])}
    (ROOT/'forecast.json').write_text(json.dumps(report,allow_nan=False))

if __name__=='__main__':
    run()

"""Replay archived V1-F weights on one immutable, shared set of observations."""
import sys,json,hashlib
from pathlib import Path
import numpy as np
here=Path(__file__).resolve().parent
sys.path.insert(0,str(here.parent/'pretrain'))
import model as m
src=here.parent/'supervisor'/'private'
out=here/'work'/'category-c-20261221'
out.mkdir(exist_ok=True)
ids=[50308420654,50461994788,51013860201]
def file(i,key):return src/f'{i}-{key}'
def read(i,key):return json.loads(file(i,key+'.json').read_text())
runs=[read(i,'forecast') for i in ids]
shared=set.intersection(*[set(dict(read(i,'input')['included'])) for i in ids])
dataset=out/'fixed.npz'
if not dataset.exists():
    m.ROOT=here/'work'
    info,x,y,due,valid,last,date=m.load()
    assert info['day']=='2026-12-21'
    keep=np.repeat([s in shared for s,n in info['included']],[n for s,n in info['included']])
    ix=np.flatnonzero(keep & valid & (date>=20260101) & (due[:,1]<=20261217))
    assert (ix-np.r_[0,last[:-1]+1][np.searchsorted(last,ix)]>=16).all()
    np.savez(dataset,x=x,ix=ix,dates=date[ix],last=last,y=y[ix],names=np.array([s for s,n in info['included']]))
with np.load(dataset,allow_pickle=False) as f:
    x,ix,dates,last,y,names=[f[k] for k in ['x','ix','dates','last','y','names']]
symbols=np.searchsorted(last,ix)
groups=[np.flatnonzero(dates==day) for day in np.unique(dates)]
def evaluate(p,mode):
    scores=1-p[:,7];win=1-y[:,7]
    ready=np.zeros(len(last),int); picks=[]
    for g in groups:
        g=g[ix[g]>=ready[symbols[g]]]
        z=g[scores[g]>=.4] if mode=='screen' else g[np.argsort(-scores[g],kind='stable')[:3]]
        ready[symbols[z]]=ix[z]+5
        picks.extend(z)
    return int(win[picks].sum()),len(picks)
lines=['# Category X matched replay','',f'{len(ix):,} common observations from {len(set(symbols))} symbols and {len(groups)} origin dates. All ten-session maturity cutoffs through December 17 use the December 21 local price snapshot.','',
       '| F checkpoint | Original replay | Common 40% screen | Three per date | Move Brier | Mean move score |','|---|---:|---:|---:|---:|---:|']
def fmt(z):
    return f'{100*z[0]/z[1]:.3f}% ({z[0]}/{z[1]})'
probs=[]
for run,i in zip(runs,ids):
    with np.load(file(i,'pretrained.npz'),allow_pickle=False) as w: params=dict(w)
    z=np.vstack([m.model(params,m.windows(x,ix[k:k+512])) for k in range(0,len(ix),512)])
    p=m.probabilities(z/params['temperature'])
    probs.append(p)
    assert evaluate(p,'screen')==tuple(m.replay(y,p,ix,last)[2])
    raw=run['models']['pretrained']['hitsAndTrials'][2]
    lines.append(f"| {run['day']} | {fmt(raw)} | {fmt(evaluate(p,'screen'))} | {fmt(evaluate(p,'rank'))} | {m.metrics(y,p)[2]} | {100*(1-p[:,7]).mean():.3f}% |")
lines+=['','The 40% screen excludes overlapping forecasts per ticker. The equal-frequency ranking forces three eligible picks per date. The same historical data and labels are used for all saved models. The data was reconstructed after the original runs.','']
for k in (1,2):
    a,b=probs[k-1][:,7],probs[k][:,7]
    lines.append(f"{runs[k-1]['day']} to {runs[k]['day']} changed {np.sum((a<=.6)!=(b<=.6))} threshold classifications before overlap control. Mean absolute move-score change was {100*np.mean(np.abs(a-b)):.5f} percentage points.")
lines+=['','Fixed dataset SHA-256 '+hashlib.sha256(dataset.read_bytes()).hexdigest()]
(out/'report.md').write_text('\n'.join(lines)+'\n')
print('\n'.join(lines))

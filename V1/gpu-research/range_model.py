"""Train empirical range forecasts with a fixed split. Calendar offsets are diagnostics only."""
from pathlib import Path
import csv,json,sys,hashlib
import numpy as np
from ticker_replay import HERE,WORK,context,measure,simulate
sys.path.insert(0,str(HERE.parent/'pretrain'))
from model import labels,metrics

def avg(x,n):
    sums=np.r_[0.,np.cumsum(x)]
    return np.r_[np.zeros(n-1),(sums[n:]-sums[:-n])/n]

def bins(b):
    _,o,h,l,c,v=b.T
    prev=np.r_[c[0],c[:-1]]
    tr=(np.maximum(h,prev)-np.minimum(l,prev))/prev
    short,long=avg(tr,5),avg(tr,20)
    # Fixed percentage points. Extra buckets preserve the upper tail.
    level=np.searchsorted([.01,.015,.02,.025,.03,.04,.05,.06,.07,.08,.09,.10,.12,.14,.16,.2,.25,.30],long)
    trend=np.searchsorted([-.10,-.03,.03,.10],c/np.r_[c[:5],c[:-5]]-1)
    shock=np.searchsorted([.75,1.25,1.75],short/np.maximum(long,1e-9))
    return np.column_stack([level,level*20+shock*5+trend])

def fit(b,y,train):
    def counts(k,size):
        ids=b[train,k]
        return np.bincount(ids,minlength=size)[:,None],np.column_stack([np.bincount(ids,weights=col,minlength=size) for col in y[train].T])
    n,total=counts(0,19)
    parent=(total+50*y[train].mean(0,dtype=float))/(n+50)
    n,total=counts(1,380)
    child=(total+100*np.repeat(parent,20,axis=0))/(n+100)
    return parent,child

def phase(folder,ctx,idx,syms,dates,y,rising):
    rows=[]
    for s in np.unique(syms):
        group=np.flatnonzero(syms==s)
        if np.any(np.diff(idx[group])!=1):raise ValueError('Noncontiguous replay')
        for k in range(5):
            ix=group[k::5]
            if not len(ix):continue
            win=1-y[ix,7]
            m=measure(win,rising[ix])
            rows.append(dict(symbol=ctx['names'][s],offset=k,first=int(dates[ix[0]]),last=int(dates[ix[-1]]),
                             **m,passes=m['enough'] and m['above90'] and m['both']))
    with (folder/'calendar-offsets.csv').open('w',newline='') as f:
        writer=csv.DictWriter(f,fieldnames=rows[0])
        writer.writeheader()
        writer.writerows(rows)
    return rows

def run(folder):
    report=json.loads((folder/'results.json').read_text())
    meta=json.loads((WORK/'input.json').read_text())
    if meta['day']!=report['day']:raise ValueError('Snapshot changed')
    with np.load(folder/'windows.npz') as z:
        idx,last,testy=z['indices'],z['last'],z['y']
    ctx=context(folder,report,last)
    if list(ctx['names'])!=[s for s,n in meta['included']]:raise ValueError('Stock order')
    bars=np.memmap(WORK/'bars.bin',dtype='<f8',mode='r').reshape(-1,6)
    dates=bars[:,0].astype(int)
    if not np.array_equal(dates,np.load(folder/'dates.npy')):raise ValueError('Session order')
    starts=np.r_[0,last[:-1]+1]
    X=np.empty((len(bars),2),dtype=int)
    Y=np.empty((len(bars),8),'f')
    due=np.zeros(len(bars),int)
    for start,end in zip(starts,last):
        sl=slice(start,end+1)
        X[sl]=bins(bars[sl])
        Y[sl],d=labels(bars[sl])
        due[sl]=d[:,1]
    if not np.array_equal(Y[idx],testy):raise ValueError('Replay labels changed')
    valid=np.arange(len(bars))-np.repeat(starts,last-starts+1)>=512
    train=np.flatnonzero(valid&(due<20250101))
    val=np.flatnonzero(valid&(dates>=20250101)&(due<20260101))
    if report['samples']!=[len(train),len(val),len(idx)]:raise ValueError('Sample mismatch')
    fixed=WORK/'range-v1.npz'
    if fixed.exists():
        with np.load(fixed,allow_pickle=False) as z:
            tables=z['parent'],z['child']
            locked=z['selected']
    else:
        tables=fit(X,Y,train)
        locked=None
    def predict(ix,k):return tables[k][X[ix,k]]
    validation=[metrics(Y[val],predict(val,k)) for k in range(2)]
    selected=np.argmin(validation,axis=0) if locked is None else locked
    if locked is None:
        tmp=fixed.with_suffix('.tmp.npz')
        np.savez(tmp,parent=tables[0],child=tables[1],selected=selected,day=meta['day'])
        tmp.replace(fixed)
    def final(ix):
        return np.column_stack([predict(ix,int(k))[:,j] for j,k in enumerate(np.repeat(selected,[2,2,4]))])
    test=final(idx)
    liveIdx=last[valid[last]]
    names=np.array(ctx['names'])[valid[last]]
    live={s:p.tolist() for s,p in zip(names,final(liveIdx))}
    signature=hashlib.sha256(b'range-v1'+selected.astype('<i8').tobytes()+b''.join(t.tobytes() for t in tables)).hexdigest()
    (folder/'range-live.json').write_text(json.dumps(dict(day=meta['day'],signature=signature,forecasts=live,selected=selected.tolist()),allow_nan=False))
    np.save(folder/'range-test.npy',test)
    syms=np.searchsorted(last,idx)
    dates=dates[idx]
    groups=[np.flatnonzero(dates==d) for d in np.unique(dates)]
    namesByIndex=np.array(ctx['names'])[syms]
    alphabetical=[g[np.argsort(namesByIndex[g])] for g in groups]
    rising=np.array([ctx['rising'][str(d)] for d in dates])
    offsets=phase(folder,ctx,idx,syms,dates,testy,rising)
    text=['# Range forecast and timing sensitivity','',
          f"Through {meta['day']}. Training through 2024 used {len(train):,} windows. Selection by 2025 Brier error used {len(val):,}. Replay used {len(idx):,} identical 2026 windows. Seed {report['seed']} applies only to the GPU comparator.",'',
          'Level estimates probabilities from the trailing 20-session mean true range divided by the previous close each day. Conditional adds recent range expansion and five-session price momentum with shrinkage toward level probabilities. Both use closing data through the origin only.','',
          '| Category | Model | 2025 Brier | 2026 Brier | 40% screen | Three per day |',
          '|---|---|---:|---:|---:|---:|']
    c=np.load(folder/'control.npy')
    for j,cat in enumerate('ABX'):
        for name,prob,loss in [('GPU control',c,report['models']['control']['validation'][j]),(['Level','Conditional'][selected[j]],test,validation[selected[j]][j])]:
            row=[cat,name,str(loss),str(metrics(testy,prob)[j])]
            for rule in ['screen','top']:
                picks,side=simulate(idx,syms,groups if name=='GPU control' else alphabetical,prob,None,j,rule,False)
                hit=1-testy[picks,7] if j==2 else testy[picks,2*j+side[picks]]
                row.append(f'{100*hit.mean():.2f}% ({int(hit.sum())}/{len(hit)})' if len(hit) else 'No picks')
            text.append('| '+' | '.join(row)+' |')
    text+=['','## Category X calendar sensitivity','',
           'Each offset starts zero to four sessions after the first eligible date and repeats every five sessions. These schedules overlap one another. They are sensitivity checks, not independent experiments. The screen requires 20 dates overall and five in each market regime, with over 90% overall and in each regime. It does not test retirement.','',
           '| Offset | AXTI hits | Rising | Falling | Stocks passing |','|---|---:|---:|---:|---|']
    sets=[]
    for k in range(5):
        rows=[r for r in offsets if r['offset']==k]
        a=next((r for r in rows if r['symbol']=='AXTI'),None)
        passed={r['symbol'] for r in rows if r['passes']}
        sets.append(passed)
        parts=[f"{a['wins']}/{a['n']}",f"{a['risingWins']}/{a['rising']}",f"{a['fallingWins']}/{a['falling']}"] if a else ['—']*3
        text.append('| '+' | '.join([str(k),*parts,', '.join(sorted(passed)) or 'None'])+' |')
    text+=['','Stocks passing on every offset: '+(', '.join(sorted(set.intersection(*sets))) or 'None')+'.','',
           'The 2026 sample was inspected previously. Thresholds and calendar comparisons are exploratory. No paper forecast or alert is qualified by this replay.']
    (folder/'range.md').write_text('\n'.join(text)+'\n',encoding='utf8')
if __name__=='__main__':run(Path(sys.argv[1]))

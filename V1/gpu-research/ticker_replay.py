"""Offline ticker-level audit of frozen GPU experiment outputs. No live inputs written."""
import csv,hashlib,json,sys
from pathlib import Path
import numpy as np

HERE=Path(__file__).resolve().parent
WORK=HERE/'work'
NAMES=['control','large','long','tcn','patch']

def context(folder,report,last):
    file=folder/'regime.json'
    if file.exists():
        ctx=json.loads(file.read_text())
        if ctx['signature']!=report['signature']:raise ValueError('Different run')
        return ctx
    digest=hashlib.sha256()
    for f in [WORK/'input.json',WORK/'bars.bin',HERE/'network.py',HERE/'train.py',HERE.parent/'pretrain'/'model.py']:
        digest.update(f.read_bytes())
    fingerprint=hashlib.sha256((HERE/'experiment.py').read_bytes()+digest.hexdigest().encode()+str(report['seed']).encode()).hexdigest()
    if fingerprint!=report['signature']:raise ValueError('Prices or code changed since experiment')
    meta=json.loads((WORK/'input.json').read_text())
    names,counts=zip(*meta['included'])
    if not np.array_equal(np.cumsum(counts)-1,last):raise ValueError('Ticker index mismatch')
    bench='SPY' if 'SPY' in names else 'QQQ'
    i=names.index(bench)
    b=np.memmap(WORK/'bars.bin',dtype='<f8',mode='r').reshape(-1,6)[last[i]+1-counts[i]:last[i]+1]
    rising={str(int(t)):bool(up) for t,up in zip(b[20:,0],b[20:,4]>=b[:-20,4]) if t>=20260101}
    ctx=dict(names=names,benchmark=bench,rising=rising,signature=fingerprint)
    file.with_suffix('.tmp').write_text(json.dumps(ctx))
    file.with_suffix('.tmp').replace(file)
    return ctx

def capacity(positions,h):
    end=-1
    count=0
    for i in positions:
        if i>=end:
            count+=1
            end=i+h
    return count

def measure(win,rising):
    n=len(win)
    w=int(win.sum())
    r=int(rising.sum())
    rw=int(win[rising].sum())
    return dict(n=n,wins=w,rising=r,risingWins=rw,falling=n-r,fallingWins=w-rw,
                enough=n>=20 and min(r,n-r)>=5,above90=10*w>9*n,
                both=10*rw>9*r and 10*(w-rw)>9*(n-r))

def simulate(idx,syms,groups,prob,p,j,rule,agreement):
    side=prob[:,2*j:2*j+2].argmax(1)
    ix=np.arange(len(idx))
    score=1-prob[:,7] if j==2 else prob[ix,2*j+side]
    if agreement:score=(1-p[:,:,7]).min(0) if j==2 else p[:,ix,2*j+side].min(0)
    ready=np.zeros(syms.max()+1,int)
    picks=[]
    for group in groups:
        ok=group[idx[group]>=ready[syms[group]]]
        take=ok[score[ok]>=.4] if rule=='screen' else ok[np.argsort(-score[ok],kind='stable')[:3]]
        ready[syms[take]]=idx[take]+[5,10,5][j]
        picks.extend(take)
    return np.array(picks,dtype=int),side

def run(folder):
    report=json.loads((folder/'results.json').read_text())
    with np.load(folder/'windows.npz') as z:
        idx,last,y=z['indices'],z['last'],z['y']
    ctx=context(folder,report,last)
    dates=np.load(folder/'dates.npy')[idx]
    rising=np.array([ctx['rising'][str(d)] for d in dates])
    syms=np.searchsorted(last,idx)
    groups=[np.flatnonzero(dates==d) for d in np.unique(dates)]
    if not np.all(np.diff(idx)>0) or not np.all(idx+10<=last[syms]):raise ValueError('Invalid windows')
    for g in groups:
        if len(set(syms[g]))!=len(g):raise ValueError('Duplicate symbol and origin')
    p=np.stack([np.load(folder/(name+'.npy')) for name in NAMES])
    mean=p.mean(0)
    rows=[]
    passed=[]
    for j,c in enumerate('ABC'):
        for name,prob in zip(NAMES+['mean','agreement'],[*p,mean,mean]):
            for rule in ['screen','top']:
                selected,side=simulate(idx,syms,groups,prob,p,j,rule,name=='agreement')
                win=1-y[:,7] if j==2 else y[np.arange(len(idx)),2*j+side]
                if rule=='screen' and name in NAMES:
                    if [int(win[selected].sum()),len(selected)]!=report['models'][name]['hits'][j]:raise ValueError('Replay mismatch')
                by=syms[selected]*2+side[selected]
                for k in np.unique(by):
                    ix=selected[by==k]
                    values=measure(win[ix],rising[ix])
                    # Once a previously qualified overall rate drops to 90% or below, retirement is permanent.
                    size=np.arange(1,len(ix)+1)
                    good=(size>=20)&(10*np.cumsum(win[ix])>9*size)
                    retired=bool(np.any(np.maximum.accumulate(good)&~good))
                    rows.append(dict(category=c,symbol=ctx['names'][k//2],direction=['bull','bear'][k%2],model=name,rule=rule,
                                     **values,retired=retired,passed=values['enough'] and values['above90'] and values['both'] and not retired))
                    if rows[-1]['passed']:
                        sym=ctx['names'][k//2]
                        origins=dates[ix].tolist()
                        eligible=np.flatnonzero(syms==k//2)
                        base=eligible[::[5,10,5][j]]
                        truth=1-y[:,7] if j==2 else y[:,2*j+k%2]
                        passed.append(dict(symbol=sym,category=c,model=name,rule=rule,direction=rows[-1]['direction'],
                            dates=origins,hits=truth[ix].astype(int).tolist(),baselineDates=dates[base].tolist(),
                            baselineHits=truth[base].astype(int).tolist(),sides=y[ix,4:].argmax(1).tolist() if j==2 else []))
    (folder/'ticker-passes.json').write_text(json.dumps(passed))
    with (folder/'ticker-replay.csv').open('w',newline='') as f:
        writer=csv.DictWriter(f,fieldnames=rows[0])
        writer.writeheader()
        writer.writerows(rows)
    lines=['# Historical ticker evidence','',f"Through {report['day']}, seed {report['seed']}, {len(idx):,} windows on {len(groups)} dates. Each series separates symbol, category, model, selection rule and direction. X scores either move, grouped by direction hint.",'',
           f"Regime uses {ctx['benchmark']} versus its close 20 sessions earlier. The last column requires over 90% overall and in each regime, 20 distinct dates overall, at least five in each regime and no retirement. These are replay diagnostics only.",'',
           '| Category | Series | Over 90% | Perfect | At least 20 dates | Also 5 per regime | Above 90% with sufficient dates | Passed |',
           '|---|---:|---:|---:|---:|---:|---:|---:|']
    for c in 'ABC':
        a=[r for r in rows if r['category']==c]
        lines.append('| '+' | '.join(map(str,['X' if c=='C' else c,len(a),sum(r['above90'] for r in a),sum(r['n']==r['wins'] for r in a),sum(r['n']>=20 for r in a),sum(r['enough'] for r in a),sum(r['enough'] and r['above90'] for r in a),sum(r['passed'] for r in a)]))+' |')
    if passed:
        lines+=['','## Historical passes and calendar baseline','','Baseline starts at the first eligible origin and repeats after the full horizon. Dates are grouped by identical ticker, category and origin list. X side counts are bull first, bear first, both on the same day and neither.','',
                '| Ticker | Category | Hint | Model | Rule | Hits | Date set | Baseline | X sides |','|---|---|---|---|---|---:|---:|---:|---|']
        sets={}
        for a in passed:
            group=sets.setdefault((a['symbol'],a['category'],tuple(a['dates'])),len(sets)+1)
            def frac(v):return f'{sum(v)}/{len(v)}'
            sides='/'.join(str(a['sides'].count(i)) for i in range(4)) if a['sides'] else '—'
            lines.append('| '+' | '.join([a['symbol'],'X' if a['category']=='C' else a['category'],a['direction'],a['model'],a['rule'],frac(a['hits']),str(group),frac(a['baselineHits']),sides])+' |')
    lines+=['','## Availability of target moves','','This hindsight upper bound counts stocks with at least 19 nonoverlapping target hits on the same windows. That many wins are necessary for over 90% in 20 trials. Timing is assumed perfect and regime requirements are ignored. No future outcomes enter forecast selection.','',
            '| Target | Symbols tested | Symbols with 19 possible hits | Largest possible hit count |','|---|---:|---:|---:|']
    for label,col,h in [('A bull',0,5),('A bear',1,5),('B bull',2,10),('B bear',3,10),('X either',7,5)]:
        hit=y[:,col]==(0 if col==7 else 1)
        n=[capacity(idx[(syms==s)&hit],h) for s in np.unique(syms)]
        lines.append(f'| {label} | {len(n)} | {sum(x>=19 for x in n)} | {max(n)} |')
    lines+=['','The same price move can appear in several strategies. Multiple comparisons, current membership and prior use of 2026 for research limit interpretation. The CSV includes all series, including failures. No prospective observations are included.']
    (folder/'ticker-replay.md').write_text('\n'.join(lines)+'\n',encoding='utf8')
    print('Ticker replay complete',len(rows),'series')
if __name__=='__main__':run(Path(sys.argv[1]))

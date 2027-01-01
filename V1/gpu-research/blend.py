"""Fixed, untrained pooling rules. Replay only, using saved windows and predictions."""
import json,sys
from pathlib import Path
import numpy as np

def evaluate(folder):
    report=json.loads((folder/'results.json').read_text())
    names=['control','large','long','tcn','patch']
    assert list(report['grid'])==names
    with np.load(folder/'windows.npz') as z:
        idx,last,y=z['indices'],z['last'],z['y']
    dates=np.load(folder/'dates.npy')[idx]
    symbols=np.searchsorted(last,idx)
    assert np.all(idx+10<=last[symbols]) and np.all(np.diff(idx)>0)
    groups=[np.flatnonzero(dates==d) for d in np.unique(dates)]
    p=np.stack([np.load(folder/(m+'.npy')) for m in names])
    assert p.shape==(5,len(idx),8) and np.all((p>=0)&(p<=1)) and np.allclose(p[:,:,4:].sum(2),1)
    mean=p.mean(0)
    # Resample paired dates in circular blocks to retain cross-symbol and short-term dependence.
    n=len(groups)
    starts=np.random.default_rng(102).integers(0,n,(3000,(n+9)//10))
    blocks=((starts[:,:,None]+np.arange(10))%n).reshape(3000,-1)[:,:n]
    text=['# GPU model pooling replay','',f"Close {report['day']}, seed {report['seed']}. {len(idx):,} identical windows, {n} dates.",'',
          'Mean averages all five probability vectors. Agreement uses the mean direction with the lowest member probability for that direction. C ranks the lowest probability of either move. Both rules use the mean for Brier error.','',
          '| Category | Rule | 40% screen | Three per date | Change vs control in pp (95% interval) | Brier |',
          '|---|---|---:|---:|---:|---:|']
    def rate(w,k):
        return f'{100*w/k:.2f}% ({w}/{k})' if k else 'No picks'
    matched=['','## Control at the same daily volume','','| Category | Rule | Rule hits | Control hits | Change in pp (95% interval) |','|---|---|---:|---:|---:|']
    for j,c in enumerate('ABC'):
        for name,prob in [('control',p[0]),('mean',mean),('agreement',mean)]:
            direction=prob[:,2*j:2*j+2].argmax(1)+2*j
            ix=np.arange(len(idx))
            score=1-prob[:,7] if j==2 else prob[ix,direction]
            if name=='agreement':
                score=(1-p[:,:,7]).min(0) if j==2 else p[:,ix,direction].min(0)
            hit=1-y[:,7] if j==2 else y[ix,direction]
            cols=slice(7,8) if j==2 else slice(2*j,2*j+2)
            brier=np.mean((prob[:,cols]-y[:,cols])**2)
            results=[]
            for top in [False,True]:
                ready=np.zeros(len(last),int)
                wins=[]
                sizes=[]
                count=0
                for g in groups:
                    ok=g[idx[g]>=ready[symbols[g]]]
                    pick=ok[np.argsort(-score[ok],kind='stable')[:3]] if top else ok[score[ok]>=.4]
                    if top:assert len(pick)==3
                    ready[symbols[pick]]=idx[pick]+[5,10,5][j]
                    wins.append(int(hit[pick].sum()))
                    count+=len(pick)
                    sizes.append(len(pick))
                results.append(rate(sum(wins),count))
                if not top and name=='control':
                    assert [sum(wins),count]==report['models']['control']['hits'][j]
                    refscore,refhit=score,hit
                if not top and name!='control' and count:
                    ready.fill(0)
                    ref=[]
                    for g,k in zip(groups,sizes):
                        ok=g[idx[g]>=ready[symbols[g]]]
                        take=ok[np.argsort(-refscore[ok],kind='stable')[:k]]
                        assert len(take)==k
                        ready[symbols[take]]=idx[take]+[5,10,5][j]
                        ref.append(int(refhit[take].sum()))
                    diff=np.array(wins)-ref
                    total=np.array(sizes)[blocks].sum(1)
                    valid=total>0
                    lo,hi=np.quantile(100*diff[blocks].sum(1)[valid]/total[valid],[.025,.975])
                    matched.append(f'| {c} | {name} | {results[0]} | {rate(sum(ref),count)} | {100*diff.sum()/count:+.2f} ({lo:+.2f} to {hi:+.2f}) |')
            if name=='control':
                control=np.array(wins)
                change='—'
            else:
                delta=(np.array(wins)-control)*100/3
                low,high=np.quantile(delta[blocks].mean(1),[.025,.975])
                change=f'{delta.mean():+.2f} ({low:+.2f} to {high:+.2f})'
            text.append('| '+' | '.join([c,name,*results,change,f'{brier:.6f}'])+' |')
    text+=matched
    text+=['','The matched control takes the same number of eligible picks on each date as its paired rule using the control ranking, without a minimum score.','Nonoverlap applies separately by method, screen, ticker and category. The interval uses 3,000 paired circular bootstrap samples of ten-date blocks for three picks per day. Intervals are exploratory, with no correction for multiple comparisons or prior examination of 2026. The fixed 40% screen can produce different sample sizes. No live promotion.']
    (folder/'blend.md').write_text('\n'.join(text)+'\n',encoding='utf8')
if __name__=='__main__':evaluate(Path(sys.argv[1]))

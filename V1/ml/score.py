"""Per-ticker fitting and replay. The caller seals only the current close."""
import csv, json, os
os.environ.update(OPENBLAS_NUM_THREADS='1',MKL_NUM_THREADS='1',OMP_NUM_THREADS='1')
from dataset import ROOT,WORK,arrays,bars,labels,split,HEADS,HORIZONS,np
from train import signature
from local_models import local,adapt

PAPER=.40
METHODS=('S1-xgb','S1-lgbm','S2-cat','S2-forest','S3-local','S4-lstm','S4-gru',
         'S4-tcn','S5-regime','S6-auto','S7-calibrated','S8-retrained')

def selected(p):
    a=(p>=PAPER)
    for j in (0,2):
        a[:,j]&=p[:,j]>p[:,j+1]
        a[:,j+1]&=p[:,j+1]>p[:,j]
    return a

def replay(p,y):
    # Count each side separately. A retained origin blocks overlapping calls
    # of the same ticker, model, category and direction.
    signals=selected(p)
    result=[]
    for j,h in enumerate(HORIZONS):
        eligible=0
        wins=n=0
        for i in np.flatnonzero(signals[:,j]&np.isfinite(y[:,j])):
            if i<eligible:
                continue
            eligible=i+h
            wins+=int(y[i,j])
            n+=1
        result.append([wins,n])
    return result

def load_scores(mode,day):
    path=WORK/(mode+'.npz')
    meta=json.loads((WORK/(mode+'.json')).read_text())
    if meta['day']!=day or meta['predictions']!=signature(path) or meta['training']!=signature(
        WORK/'input.json',WORK/'bars.bin',ROOT/'dataset.py',ROOT/'train.py',ROOT/(mode+'.py')):
        raise ValueError('Stale model or revised inputs '+mode)
    with np.load(path) as f:
        return {k:f[k] for k in f.files}

def main():
    info=json.loads((WORK/'input.json').read_text())
    day=info['day']
    feedback=json.loads((WORK/'feedback.json').read_text())
    if feedback['day']!=day:
        raise ValueError('Unmatched settlement day')
    x,query=arrays()
    base={**load_scores('trees',day),**load_scores('temporal',day)}
    scores={}
    counts={k:np.zeros((5,2),dtype=int) for k in METHODS}
    diagnostics=WORK/'diagnostics.jsonl'
    offset=index=0
    with diagnostics.with_suffix('.tmp').open('w') as log,(WORK/'history.tmp').open('w',newline='') as out:
        writer=csv.writer(out)
        writer.writerow(['symbol','category','direction','method','hits','completed','precision','above90'])
        for symbol,b in bars():
            if (ROOT/'PAUSE').exists():
                raise RuntimeError('Paused')
            train,val,test=split(b)
            idx=np.r_[val,test]
            end=index+len(idx)
            if not np.array_equal(query[index:end],offset+idx):
                raise ValueError('Changed query order')
            y=labels(b)
            values={k:v[index:end] for k,v in base.items()}
            if len(train):
                values.update(local(x[offset+train],y[train],x[offset+idx]))
            adapted,diag=adapt(values,y[val],feedback['symbols'].get(symbol,[]))
            values.update(adapted)
            diag.update(symbol=symbol,localTrain=len(train))
            log.write(json.dumps(diag,allow_nan=False)+'\n')
            today={}
            for k,p in values.items():
                if not np.isfinite(p).all() or np.any((p<0)|(p>1)):
                    raise ValueError('Invalid model output '+k)
                today[k]=[round(float(t),8) for t in p[-1]]
                res=replay(p[len(val):],y[test])
                counts[k]+=np.array(res)
                for head,(w,n) in zip(HEADS,res):
                    if n:
                        d='either' if head=='C' else 'bull' if head.endswith('+') else 'bear'
                        writer.writerow([symbol,head[0],d,k,w,n,round(w/n,8),int(w*10>9*n)])
            scores[symbol]=today
            offset+=len(b)
            index=end
            if len(scores)%1000==0:
                print('S3 and S5–S8 tickers',len(scores),flush=True)
    if index!=len(query) or offset!=len(x):
        raise ValueError('Incomplete model inputs')
    diagnostics.with_suffix('.tmp').replace(diagnostics)
    (WORK/'history.tmp').replace(WORK/'history.csv')
    result=dict(day=day,scores=scores,threshold=PAPER,feedback=feedback['hash'],
                evaluation={k:a.tolist() for k,a in counts.items()},heads=list(HEADS))
    (WORK/'scores.tmp').write_text(json.dumps(result,allow_nan=False,separators=(',',':')))
    (WORK/'scores.tmp').replace(WORK/'scores.json')
    print('Scored',len(scores),'symbols using',len(counts),'methods')

if __name__=='__main__':
    main()

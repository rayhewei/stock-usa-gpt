"""Summarize the experiment and independently verify replay totals."""
import json,sys
from pathlib import Path
import numpy as np
folder=Path(sys.argv[1])
report=json.loads((folder/'results.json').read_text())
with np.load(folder/'windows.npz') as z:
    idx,last,y=z['indices'],z['last'],z['y']
raw=np.load(folder/'dates.npy')
dates=raw[idx].astype(int)
symbols=np.searchsorted(last,idx)
assert np.all(idx-np.r_[0,last[:-1]+1][symbols]>=512)
assert (dates>=20260101).all() and (raw[idx+10]<20270101).all()
assert np.all(idx+10<=last[symbols])
groups=[np.flatnonzero(dates==day) for day in np.unique(dates)]
def tally(p,j,top):
    sides=p[:,2*j:2*j+2]
    score=1-p[:,7] if j==2 else sides.max(1)
    hits=1-y[:,7] if j==2 else y[np.arange(len(idx)),2*j+sides.argmax(1)]
    wins=n=0
    ready=np.zeros(len(last),dtype=int)
    for g in groups:
        valid=g[idx[g]>=ready[symbols[g]]]
        if top:
            chosen=valid[np.argsort(-score[valid],kind='stable')[:3]]
            assert len(chosen)==3
        else:
            chosen=valid[score[valid]>=.4]
        ready[symbols[chosen]]=idx[chosen]+[5,10,5][j]
        wins+=int(hits[chosen].sum())
        n+=len(chosen)
    return [wins,n]
def fmt(pair):
    w,n=pair
    return f'{100*w/n:.2f}% ({w}/{n})' if n else 'No picks'
lines=['# V1-G model comparison', '',f"Through {report['day']}. {report['symbols']} symbols contributed {len(idx):,} completed windows over {len(groups)} signal dates.",
       '', 'The same 512-session history requirement applies to all runs. Training used 200 next-return and 600 supervised updates of 48 sequences, with one seed. Longer histories expose the model to more pretraining tokens. Timing includes startup and guard checks. The control ran first and incurred GPU startup cost.','',
       '## Model sizes and resource use','','| Model | Sessions | Parameters | Seconds | Peak tensor MiB |','|---|---:|---:|---:|---:|']
for name,r in report['models'].items():
    lines.append(f"| {name} | {report['grid'][name][1]} | {r['parameters']:,} | {r['seconds']} | {r['peakMiB']} |")
for j,cat in enumerate('ABX'):
    lines+=['','## Category '+cat,'','The lowest 2025 validation error selected **'+report['selected'][j]+'**.','','| Model | 2025 Brier | 2026 Brier | 40% screen | Top three per day |','|---|---:|---:|---:|---:|']
    for name,r in report['models'].items():
        p=np.load(folder/(name+'.npy'))
        assert np.all((p>=0)&(p<=1)) and np.allclose(p[:,4:].sum(1),1)
        assert tally(p,j,False)==r['hits'][j]
        top=tally(p,j,True)
        lines.append(f"| {name} | {r['validation'][j]:.6f} | {r['brier'][j]:.6f} | {fmt(r['hits'][j])} | {fmt(top)} |")
lines+=['','Brier scores measure probability error across all windows. Lower is better. A and B average errors on the two directional outcomes. X scores either move beyond 15% in five sessions. The 40% screen and top-three comparison each exclude overlapping forecasts for the same ticker and category. Top three forces three picks per day, including weak signals.','',
        'The 2026 data has been examined previously. Current ticker membership, shared market exposure and repeated experimentation limit generalization. These results are retrospective. No weights or signals were promoted to the live monitor.']
(folder/'comparison.md').write_text('\n'.join(lines)+'\n',encoding='utf8')
print('\n'.join(lines))

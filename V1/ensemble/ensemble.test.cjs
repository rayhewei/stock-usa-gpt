const test=require('node:test'),assert=require('node:assert/strict')
const {decide,names,status,qualifyingMethods}=require('./consensus.cjs')
const {empty,issue,mature}=require('./ledger.cjs')
const {matrix,ready}=require('./run.cjs')
const {next}=require('../calendar.cjs')
const {replay}=require('./replay.cjs')
const day='2026-03-02'
const model={predict:()=>({adaptive:1,weighted:1,stack:0})}
const pick={symbol:'TEST',category:'A',regime:'rising',close:100,volume:100001,votes:[1,1,0,0]}
const bars=Array.from({length:12},(_,i)=>({date:next(day,i),close:100,high:111,low:89,volume:100001}))
test('all subsets, majority, tied direction and unavailable data',()=>{
 assert.equal(new Set(names).size,15)
 const votes=decide([1,1,-1,null])
 assert.equal(votes.AB,1);assert.equal(votes.ABC,0);assert.equal(votes['majority-ABC'],1)
 assert.equal(votes['majority-ABCD'],0)
 assert.equal(decide([1,-1,1,-1])['majority-ABCD'],0)
 assert.equal(decide([1,2,1,1]).AB,0)
})
test('a dependent confirmation cannot vote twice',()=>{
 const s={A:[[1,0,1,0]],B:[[1,0,1,null]],C:[[1,1,1,1]],dependent:{A:true,B:false}}
 const {rows}=matrix(new Map([['TEST',s]]),new Map([['TEST',bars]]))
 assert.equal(rows[0].volume,bars.at(-1).volume)
 assert.deepEqual(rows[0].votes,[1,0,0,0]);assert.equal(rows[1].label,'missing')
})
test('ballots require the strict volume and close thresholds, but legacy entries still settle',()=>{
 for(const changes of [{close:3},{volume:100000},{volume:undefined}]){
  assert.equal(issue(empty(),day,[{...pick,...changes}],model).issued.length,0)
 }
 const ledger=empty()
 assert.equal(issue(ledger,day,[{...pick,close:4}],model).issued[0].volume,100001)
 delete ledger.open[0].volume
 const data=bars.map(b=>({...b,low:2,high:4,close:b.date===day?4:2,volume:0}))
 mature(ledger,next(day,5),new Map([['TEST',data]]))
 assert.equal(ledger.open.length,0)
 assert.equal(ledger.training.length,1)
})
test('no overlap or duplicate issue, missing data blocks and later repair settles only once',()=>{
 const t=empty()
 issue(t,day,[pick],model)
 assert.throws(()=>issue(t,day,[pick],model))
 assert.equal(issue(t,next(day),[pick],model).issued.length,0)
 mature(t,next(day,5),new Map())
 assert.equal(t.stats['AB/A/1'].missing,1)
 mature(t,next(day,6),new Map([['TEST',bars]]))
 assert.equal(t.stats['AB/A/1'].n,1);assert.equal(t.stats['AB/A/1'].wins,0)
 assert.equal(t.stats['AB/A/1'].missing,0);assert.equal(t.recentMisses[0].reason,'insufficient')
 mature(t,next(day,7),new Map([['TEST',bars]]));assert.equal(t.training.length,1)
})
test('any one valid frozen method qualifies on its own ticker record',()=>{
 const origins=Object.fromEntries(Array.from({length:20},(_,i)=>[next('2025-01-02',i*5),true]))
 const s={n:20,wins:20,dates:20,origins,missing:0,unknown:{n:0,wins:0},rising:{n:10,wins:10},falling:{n:10,wins:10}}
 const row={...pick,decisions:{adaptive:1,AB:1}}
 const own={'TEST/AB/A/1':s,'TEST/adaptive/A/1':s}
 const methods=(r,records)=>qualifyingMethods(r,records).map(x=>x.group).sort()
 assert.deepEqual(methods(row,{'AB/A/1':s,'adaptive/A/1':s}),[])
 assert.deepEqual(methods(row,{'OTHER/AB/A/1':s,'TEST/adaptive/A/1':s}),['adaptive'])
 assert.deepEqual(methods(row,own),['AB','adaptive'])
 const solo={...row,votes:[1,null,0,-1],decisions:{A:1}}
 const single={'TEST/A/A/1':s}
 assert.deepEqual(methods(solo,single),['A'])
 for(const changes of [{votes:[-1,1,1,1]},{regime:'unknown'},{decisions:{}},{category:'B'},{symbol:'OTHER'}])
  assert.deepEqual(methods({...solo,...changes},single),[])
 assert.deepEqual(methods({...row,decisions:{AB:1},votes:[1,0,0,null]},own),[])
 for(const m of ['adaptive','AB']){
  const weak={...s,wins:18,falling:{n:10,wins:8}}
  assert.deepEqual(methods(row,{...own,['TEST/'+m+'/A/1']:weak}),[m==='AB'?'adaptive':'AB'])
 }
 for(const x of [{wins:18},{missing:1},{dates:19},{rising:{n:10,wins:9}},{retired:true}])assert.equal(status({...s,...x}),'research')
})
test('historical periods never accumulate or cross boundaries',()=>{
 const r=bars.map(x=>({...x,date:'2021'})).concat(bars.map(x=>({...x,date:'2025',high:112})),bars)
 const v=r.map(()=>[1,1,-1,0])
 const results=replay(new Map([['X',r]]),new Map([['X',{A:v,B:v,C:v}]]))
 assert.equal(results.length,90)
 const a=results.find(x=>x.category==='A'&&x.group==='AB'&&x.direction===1)
 assert.deepEqual([a.dev,a.validation,a.replay],[[0,2],[2,2],[0,2]])
})
test('C uses either strict barrier through session five in scoring, learning and replay',()=>{
 const {train}=require('./learn.cjs')
 for(const [high,low,wins] of [[115,85,0],[115,84.99,1],[115.01,85,1]]){
  const t=empty(),r={...pick,category:'C'}
  const prices=structuredClone(bars)
  Object.assign(prices[5],{high,low})
  prices[6].low=1
  const data=new Map([['TEST',prices]])
  issue(t,day,[r],model)
  mature(t,next(day,5),data)
  assert.equal(t.stats['AB/C/1'].wins,wins)
  assert.equal(train(t.training,next(day,5)).summary.C.up[0].wins,wins)
  const out=replay(data,new Map([['TEST',{C:[r.votes,...prices.slice(1).map(()=>[])]}]]),['C'])
  assert.deepEqual(out.find(s=>s.group==='AB'&&s.direction===1).replay,[wins,1])
 }
})
test('only ready sources permit a single C addition to a frozen slate',()=>{
 const states=Object.fromEntries([...'ABCD'].map(k=>[k,{day,ledger:{day,cIssued:true}}]))
 assert.ok(ready(states,day))
 assert.ok(!ready(states,next(day)))
 delete states.B.ledger.cIssued
 assert.ok(!ready(states,day))
 delete states.D
 assert.ok(!ready(states,day))
 const t=empty(),r={...pick,category:'C'}
 issue(t,day,[pick],model,false)
 const before=structuredClone(t.open)
 assert.throws(()=>issue(t,day,[pick,r],model))
 assert.throws(()=>issue(t,day,[r],model,false))
 const s={n:20,wins:20,dates:20,rising:{n:10,wins:10},falling:{n:10,wins:10}}
 t.stats['AB/C/1']=s;t.stats['adaptive/C/1']=s
 assert.equal(issue(structuredClone(t),day,[r],model).alerts.length,0)
 const origins=Object.fromEntries(Array.from({length:20},(_,i)=>[next('2025-01-02',i*5),true]))
 for(const m of ['adaptive','AB'])t.byTicker['TEST/'+m+'/C/1']={...s,origins,unknown:{wins:0,n:0},missing:0,sides:{up:12,down:8,both:0,neither:0}}
 const {alerts:[a]}=issue(t,day,[r],model)
 assert.equal(a.bullFirstPct,60)
 assert.deepEqual([a.threshold,a.bullAbove,a.bearBelow],[115,115,85])
 assert.deepEqual(t.open.slice(0,1),before)
 assert.throws(()=>issue(t,day,[r],model))
})


test('ticker evidence starts from frozen decisions and retires after a decline',()=>{
 const t=empty(),data=new Map()
 let d=day
 for(let i=0;i<23;i++){
  const row={...pick,regime:i%2?'rising':'falling'}
  const {alerts}=issue(t,d,[row],model)
  if(i===20)assert.deepEqual(alerts.map(a=>a.group).sort(),['A','AB','B','adaptive','weighted'])
  const end=next(d,5)
  data.set('TEST',Array.from({length:6},(_,k)=>({date:next(d,k),close:100,high:i<20?112:110,low:99})))
  if(!i){
   mature(t,end,new Map())
   assert.equal(t.byTicker['TEST/AB/A/1'].missing,1)
  }
  mature(t,end,data)
  const s=t.byTicker['TEST/AB/A/1']
  assert.equal(s.missing,0)
  assert.equal(s.dates,i+1)
  assert.equal(s.wins,Math.min(20,i+1))
  d=end
 }
 assert.equal(t.byTicker['TEST/AB/A/1'].retired,true)
})


test('ensemble withholds invalid windows from both learning and all ticker scores',()=>{
 for(const edit of [a=>{a[0].close=NaN},a=>{a[0].close=102},a=>{a[4].low=0},a=>{a[3].date=a[2].date},a=>{a[1].high=NaN}]){
  const t=empty(),changed=structuredClone(bars)
  issue(t,day,[pick],model)
  edit(changed)
  mature(t,next(day,5),new Map([['TEST',changed]]))
  assert.equal(t.training.length,0)
  assert.equal(t.open.length,1)
  assert(t.open[0].missingReason)
  for(const s of [...Object.values(t.stats),...Object.values(t.byTicker)]){
   assert.equal(s.n,0);assert.equal(s.missing,1)
  }
  mature(t,next(day,6),new Map([['TEST',bars]]))
  assert.equal(t.training.length,1)
  assert.equal(t.open.length,0)
  assert.equal(t.byTicker['TEST/AB/A/1'].missing,0)
 }
})

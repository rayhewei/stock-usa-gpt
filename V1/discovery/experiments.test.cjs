const assert=require('node:assert/strict'),test=require('node:test')
const {discover,proposal,matches,evaluate,rule}=require('./experiments.cjs')
const {controls}=require('./controls.cjs')
const {select}=require('./run.cjs')
const seed=require('./seed.json'),p=proposal(seed)
const analysis={engines:[{opposite:2}]}
test('admit data only and enforce proposal restrictions',()=>{
 assert.equal(proposal({...seed,conditions:[...seed.conditions].reverse()}).id,p.id)
 for(const change of [{code:'anything'},{paperUrl:'file:///tmp/x'},{conditions:[{field:'future',op:'<=',value:1},seed.conditions[0]]},{direction:0}])assert.throws(()=>proposal({...seed,...change}))
 assert(!matches(p,{residual5:null,relVol:2,spy20:0,vol20:3}))
})
test('novel deterministic offspring within each batch',()=>{
 const parents=discover('initial',[],analysis)
 const second=discover('child',parents,analysis)
 assert.deepEqual(second,discover('child',parents,analysis))
 assert.equal(new Set([...parents,...second].map(r=>r.id)).size,64)
})
test('strict barriers, split boundaries, nonoverlap and held-out ranking',()=>{
 const rows=Array.from({length:3000},(_,i)=>({date:i<1200?'2021':i<2000?'2024':'2026-01',close:100,high:111,low:85}))
 const r=rule(1,[{field:'ret60',op:'>=',value:1}])
 const go=()=>evaluate(new Map([['X',rows]]),new Map([['X',rows.map(()=>({ret60:1}))]]),[r])
 const a=go().find(t=>t.category==='A')
 assert.equal(a.dev.n,239);assert.equal(a.dev.wins,0)
 rows[2000].high=120;rows[2001].high=120
 const b=go().find(t=>t.category==='A')
 assert.equal(b.replay.wins,1);assert.equal(b.validation.wins,0);assert.equal(b.rank,a.rank)
 const prev={day:'2026-12-16',cohort:[]}
 assert.deepEqual(select(prev,[{...a,rank:1}],prev.day),[])
})
test('matched controls exclude signals and require five peers',()=>{
 const data=new Map(),features=new Map()
 for(let n=0;n<6;n++){
  data.set(n,Array.from({length:6},(_,i)=>({date:'2024-01-0'+(i+1),high:n?100:112,low:99,close:100})))
  features.set(n,Array.from({length:6},()=>({vol20:2.5,ret60:n?0:20})))
 }
 const r=rule(1,[{field:'ret60',op:'>=',value:5}])
 assert.equal(controls(data,features,r)[0].liftPP,100)
 data.get(0)[5].low=84
 assert.equal(controls(data,features,r).find(x=>x.category==='C').liftPP,100)
 data.delete(5)
 assert.equal(controls(data,features,r)[0].n,0)
})
test('C independently scores either side and adds only C to a frozen cohort',()=>{
 const rows=Array.from({length:7},()=>({date:'2021',high:115,low:85,close:100}))
 rows[6].high=116
 const r=rule(1,[{field:'ret60',op:'>=',value:1}])
 const go=()=>evaluate(new Map([['X',rows]]),new Map([['X',rows.map(()=>({ret60:1}))]]),[r]).find(t=>t.category==='C')
 assert.deepEqual(go().dev,{n:1,wins:0})
 rows[5].low=84
 assert.deepEqual(go().dev,{n:1,wins:1})
 const prev={day:'2026-12-16',cohort:[{category:'B'}]}
 const tests=['A','B','C'].map(category=>({rule:r,rank:1,category}))
 assert.deepEqual(select(prev,tests,prev.day,true).map(c=>c.category),['B','C'])
 assert.deepEqual(select(prev,tests,prev.day),[{category:'B'}])
})

const test=require('node:test'),assert=require('node:assert/strict')
const {advance,evidence,confirmed,settle}=require('./contest.cjs')
const {next}=require('../calendar.cjs')
const day='2026-12-22'
const alerts=['AXTI','ZZ'].map(symbol=>({day,symbol,category:'A',direction:'bull',close:100}))
const summary={day,alerts,requested:2,scanned:2}
const scores={day,round:1,scores:{AXTI:[100,.9,.1,.6,.1,.7],ZZ:[100,.1,.9,.1,.7,.4]}}
const now=new Date('2026-12-23T01:00Z')
test('same-date forecasts freeze, replay cannot promote, late issue rejected',()=>{
 const slate=advance(null,scores,summary,null,now)
 assert.equal(slate.rows.filter(r=>r.fusion).length,1)
 assert.equal(confirmed(slate,alerts[0]),false)
 assert.equal(advance(slate,{},summary,null,now),slate)
 assert.throws(()=>advance(null,scores,summary,null,new Date('2026-12-23T14:30Z')))
 assert.throws(()=>advance(null,scores,{...summary,scanned:1},null,now))
})
test('strict thresholds, maturity, gaps and C either side',()=>{
 const a={origin:day,base:100,due:next(day,5),category:'C',direction:'either',status:'pending'}
 const bars=Array.from({length:6},(_,i)=>({date:next(day,i),high:115,low:85,close:100}))
 assert.equal(settle(a,next(day,4),()=>bars).status,'pending')
 assert.equal(settle(a,a.due,()=>bars).status,'loss')
 bars[5].low=84.9
 assert.equal(settle(a,a.due,()=>bars).status,'win')
 assert.equal(settle(a,a.due,()=>bars.slice(1)).status,'missing')
})
test('positive paired evidence needed even with perfect precision, missing data blocks',()=>{
 let origin='2025-01-02',rows=[]
 for(let i=0;i<30;i++){
  for(let k=0;k<4;k++)rows.push({category:'A',origin,due:next(origin,5),monitor:true,fusion:k<2,status:k<2?'win':'loss'})
  origin=next(origin,5)
 }
 assert.ok(evidence(rows,'A').pass)
 const slate=advance({day:origin,rows},scores,summary,null,now)
 assert.ok(confirmed(slate,alerts[0]))
 assert.ok(!confirmed(slate,{...alerts[0],close:99}))
 assert.ok(!confirmed(slate,alerts[1]))
 assert.ok(!evidence(rows.map(r=>({...r,status:'win'})),'A').pass)
 rows[0].status='missing'
 assert.ok(!evidence(rows,'A').pass)
 assert.ok(!evidence(rows.slice(4,40),'A').pass)
})
test('peer comparison matches budgets, excludes changed closes and collapses C sides',()=>{
 const {compare}=require('./peers.cjs')
 const r={symbol:'AXTI',origin:day,category:'C',base:100,direction:1}
 const rows=compare('C',{ledger:{entries:[r,{...r,direction:-1},{...r,symbol:'ZZ',base:99}]}},scores)
 assert.equal(rows.filter(p=>p.monitor).length,1)
 assert.equal(rows.filter(p=>p.vision).length,1)
 assert.ok(rows.every(p=>p.category==='C'))
})
test('ineligible cached charts cannot issue or participate in peer comparisons',()=>{
 const {compare}=require('./peers.cjs')
 const mixed={...scores,scores:{...scores.scores,CHEAP:[9,1,0,1,0,1]}}
 assert.throws(()=>advance(null,mixed,summary,null,now),/Ineligible/)
 const entry={symbol:'CHEAP',origin:day,category:'A',base:9,direction:1}
 const rows=compare('C',{ledger:{entries:[entry,{...entry,symbol:'AXTI',base:100}]}},mixed)
 assert.ok(rows.some(r=>r.symbol==='AXTI'&&r.monitor))
 assert.ok(rows.every(r=>r.symbol!=='CHEAP'))
})

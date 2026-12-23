'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {experiment,router,blueprint,priorPlan}=require('./architecture.cjs')
const {Board}=require('../board/store.cjs')
const {discuss}=require('../board/collaborate.cjs')
const rows=Array.from({length:50},(_,i)=>({
 symbol:'TEST'+i,category:'A',trend:i%2?-1:1,votes:{A:1,F:1},calls:{J:{d:1}},stress:false,risk:'normal',market:'rising',volatility:'high'
}))
const issue={hash:'test',slate:{rows,sources:{A:{},F:{}},evolution:{population:[]}}}
test('H rejects unsafe keys and any divergent reply',()=>{
 const samples=rows.map(r=>({r,reply:String(r.trend)}))
 assert(!experiment(samples,['market']).pass)
 assert(experiment(samples,['counterTrend']).pass)
 assert(!experiment(samples.slice(0,5),['counterTrend']).pass)
 assert.throws(()=>experiment(samples,['shell']))
})
test('H groups work while preserving every message and decision for K',()=>{
 const base=new Board(':memory:','local','2026-12-22')
 const actual=new Board(':memory:','local','2026-12-22')
 const decisions=discuss(base,issue,[])
 const result=blueprint(issue,base.today(),{reviewer:'M',partition:['category']})
 assert(!result.trials.filter(t=>t.id==='M').at(-1).pass)
 const route=router(issue,result.selected)
 actual.route=route.handle
 assert.deepEqual(discuss(actual,issue,[]),decisions)
 assert.deepEqual(base.today().map(x=>x.id),actual.today().map(x=>x.id))
 assert.equal(route.stats.reused,146)
 actual.send('architect','supervision','H','K','routing-plan','next',{selected:result.selected})
 assert.deepEqual(priorPlan(actual),{})
 actual.day='2026-12-23'
 assert.deepEqual(priorPlan(actual),result.selected)
 actual.close();base.close()
})
test('H finds all thirty injected handoff faults without changing the board',()=>{
 const {reconcile,faultTest}=require('./reconcile.cjs')
 const b=new Board(':memory:','cloud','2026-12-22')
 discuss(b,issue,[])
 const posts=b.today()
 assert.equal(reconcile(posts).exceptions.length,0)
 assert.deepEqual(faultTest(posts),{status:'passed',injected:30,matched:30,falsePositives:0})
 assert.deepEqual(posts,b.today())
 b.close()
})

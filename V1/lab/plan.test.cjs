const test=require('node:test'),assert=require('node:assert/strict')
const {plan}=require('./run.cjs')
const tests=Array.from({length:8},(_,i)=>({rule:{id:String(i)},rank:1,category:i%2?'A':'B'}))
test('retain cohort within week, rotate without recycling retired rules',()=>{
 const cohort=plan(tests,null,'2026-12-16')
 assert.equal(cohort.length,6)
 const prev={day:'2026-12-16',cohort,ledger:{stats:cohort.map(r=>({...r,status:'retired'}))}}
 assert.deepEqual(plan(tests,prev,'2026-12-17'),cohort)
 const rotated=plan(tests,prev,'2026-12-21')
 assert.deepEqual(rotated.map(x=>x.id),['7','6'])
})

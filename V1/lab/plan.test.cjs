const test=require('node:test'),assert=require('node:assert/strict')
const {plan}=require('./run.cjs')
const tests=Array.from({length:8},(_,i)=>({rule:{id:String(i)},rank:1,category:i%2?'A':'B'}))
test('freeze same-day cohort, rotate without recycling retired rules',()=>{
 const cohort=plan(tests,null,'2026-12-16')
 assert.equal(cohort.length,6)
 const prev={day:'2026-12-16',cohort,ledger:{stats:cohort.map(r=>({...r,status:'retired'}))}}
 assert.deepEqual(plan(tests,prev,'2026-12-16'),cohort)
 const rotated=plan(tests,prev,'2026-12-17')
 assert.deepEqual(rotated.map(x=>x.id),['7','6'])
})

test('migration adds only C without rotating existing rules',()=>{
 const day='2026-12-16'
 const cohort=plan(tests,null,day)
 const prev={day,cohort,ledger:{stats:[]}}
 const all=[...tests,{rule:{id:'C1'},rank:1,category:'C'}]
 assert.deepEqual(plan(all,prev,day),cohort)
 assert.deepEqual(plan(all,prev,day,true).map(r=>r.id),[...cohort.map(r=>r.id),'C1'])
})

'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {next}=require('../calendar.cjs')
const {compare}=require('./compare.cjs')
const {names}=require('./ledger.cjs')

function sample({n=40,kept=20,hits=kept,skippedWins=2}={}){
 let day='2022-01-03'
 return Array.from({length:n},(_,i)=>{
  const origin=day
  day=next(origin,5)
  const hit=i<kept?i<hits:i<kept+skippedWins
  return {kind:'control',origin,due:day,category:'A',symbol:'AAA',method:'TrendPullback',
   direction:-1,policy:'v1',status:hit?'win':'loss',accept:i<kept?names.slice(0,2):[names[1]]}
 })
}
const score=rows=>compare(rows,names)[0]

test('twelve independent comparisons preserve the matched opportunity set and abstentions',()=>{
 const rows=sample(),before=JSON.stringify(rows)
 const all=compare([...rows,{...rows[0],kind:'agent',accept:undefined}],names)
 assert.equal(all.length,12)
 assert.deepEqual(all.map(r=>r.challenger),names)
 const [good,same,abstain]=all
 assert.deepEqual([good.controlN,good.controlWins,good.controlPrecision],[40,22,.55])
 assert.deepEqual([good.n,good.wins,good.coverage,good.precision,good.missedWinners,good.avoidedLosses],[20,20,.5,1,2,18])
 assert(Math.abs(good.lift-.45)<1e-12)
 assert.equal(good.pValue,231/137846528820)
 assert.equal(good.alpha,1/480)
 assert(good.eligible)
 assert(!same.eligible&&same.lift===0)
 assert(!abstain.eligible&&abstain.precision===null&&abstain.lift===null)
 assert.equal(JSON.stringify(rows),before)
})
test('a weak second method, losing peer, different category or direction cannot change a passing ticker',()=>{
 const rows=sample()
 const weak=change=>rows.map(r=>({...r,...change,status:'loss'}))
 const results=compare([...rows,...weak({method:'Second'}),...weak({symbol:'BBB'}),
  ...weak({category:'C',direction:0}),...weak({direction:1})],names)
 assert.deepEqual(results[0],score(rows))
 assert.equal(results.filter(r=>r.eligible).length,1)
 assert.equal(results.length,5*names.length)
})
test('strict 90% boundary, minimum retained calls, coverage and multiple-model correction',()=>{
 assert.deepEqual(score(sample({hits:18})).veto,['precision'])
 assert(score(sample({hits:19})).eligible)
 assert(score(sample({kept:19})).veto.includes('sample'))
 assert(score(sample({n:80,kept:39})).veto.includes('coverage'))
 const weak=score(sample({hits:19,skippedWins:11}))
 assert.equal(weak.pValue,(10*54627300+30045015)/137846528820)
 assert(weak.pValue>.05/24&&weak.pValue<.005)
 assert.deepEqual(weak.veto,['insufficient evidence'])
 assert(score(sample({hits:19,skippedWins:10})).eligible)
})
test('checkpoints reset between looks and never pool across policy changes',()=>{
 const rows=sample({n:80,kept:40})
 assert.equal(score(rows).alpha,1/1440)
 assert(score(rows).eligible)
 const advanced=sample({n:41})
 assert(score(advanced.slice(0,40)).eligible)
 assert(!score(advanced).eligible)
 assert.equal(score(advanced).pValue,null)
 const split=compare(rows.map((r,i)=>i<40?r:{...r,policy:'v2'}),names)
 assert.equal(split.length,24)
 assert(split.every(r=>r.controlN===40&&!r.eligible))
})
test('pending rows do not earn credit and missing rows veto all filters',()=>{
 const rows=sample({n:41})
 rows[40].status='pending'
 assert(score(rows).eligible)
 assert.equal(score(rows).pending,1)
 rows[40].status='missing'
 for(const accept of [[],names]){
  rows[40].accept=accept
  assert(compare(rows,names).every(r=>r.controlN===40&&r.missing===1&&!r.eligible&&r.pValue===null))
 }
})
test('reject duplicate windows, unknown challengers, invalid timing and replay data',()=>{
 const [a,b]=sample()
 const origin=next(a.origin)
 for(const rows of [[a,a],[b,a],[a,{...a,policy:'new'}],[a,{...b,origin,due:next(origin,5)}]])
  assert.throws(()=>compare(rows,names),/overlapping/)
 assert.doesNotThrow(()=>compare([a,b],names))
 assert.doesNotThrow(()=>compare([{...a,category:'B',due:next(a.origin,10)}],names))
 for(const change of [{category:'B'},{direction:0},{due:a.origin},{accept:['unknown']},
  {accept:[names[0],names[0]]},{policy:''},{source:'replay'},{status:'unsettled'}])
  assert.throws(()=>compare([{...a,...change}],names))
 assert.throws(()=>compare([a],[...names,names[0]]))
})

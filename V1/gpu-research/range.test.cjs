'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const {signature,pair}=require('./range.cjs'),{selections}=require('./ticker.cjs')
const {picks}=require('./trials.cjs')
const p=[.5,.2,.4,.1,.3,.2,.1,.4],day='2026-12-21',now=new Date('2026-12-22T11:10Z')
const raw={models:['control'],day,signature:'abcd',issuedAt:'2026-12-22T11:00Z',rows:[['X',100,[p]]]}
const range={signature,day,forecasts:{X:p}}
test('paired rule requires identical stock coverage, source identity and valid probabilities',()=>{
 const join=(r)=>pair(raw,r,raw,day,now)
 assert.deepEqual(join(range),[['X',100,[p,p]]])
 for(const change of [{forecasts:{Y:p}},{forecasts:{X:p,Y:p}},{forecasts:{X:[0]}},{signature:'changed'},{day:'2026-12-18'}]){
  assert.throws(()=>join({...range,...change}))
 }
})
test('only the new range model enters ticker monitoring from the comparison',()=>{
 const rows=pair(raw,range,raw,day,now),models=['control','rangeV1']
 const a=selections('203',[{models,rows,picks:picks(rows,models,[],day)}],{regime:'falling'},day)
 assert.equal(a.length,6)
 assert.ok(a.every(e=>e.model==='rangeV1'&&e.regime==='falling'))
 assert.equal(a.find(e=>e.category==='C').firstSide.bull,.3)
})

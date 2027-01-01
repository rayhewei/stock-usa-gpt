'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {progress}=require('./evidence.cjs')
const day='2026-12-21',audit={day,approved:[]}
function fixture(){
 const group={category:'C',id:'XYZ/Break/bull'}
 const entries=Array.from({length:20},(_,i)=>({...group,origin:'2026-10-'+String(i+1).padStart(2,'0'),regime:i<5?'falling':'rising',status:'win'}))
 return {day,entries,stats:[{...group,status:'qualified',wins:20,n:20,origins:20,pending:0,missing:0}]}
}
test('overall accuracy cannot hide a failing regime',()=>{
 const data=fixture()
 assert.equal(progress(data,audit)[2].methods[0].forwardGate,true)
 data.entries[0].status='loss'
 data.stats[0].wins--
 const row=progress(data,audit)[2].methods[0]
 assert.equal(row.rate,.95)
 assert.equal(row.byRegime.falling.rate,.8)
 assert.equal(row.forwardGate,false)
})
test('pending, missing and repeated dates stay separate',()=>{
 const data=fixture()
 data.entries[0].origin=data.entries[1].origin
 data.entries.push({...data.entries[0],status:'pending',due:'2026-12-29'},{...data.entries[0],status:'missing'})
 Object.assign(data.stats[0],{origins:19,pending:1,missing:1})
 const [a,,c]=progress(data,audit)
 assert.equal(a.rate,null)
 assert.equal(c.dates,19)
 assert.equal(c.n,20)
 assert.equal(c.nextDue,'2026-12-29')
 assert.equal(c.methods[0].forwardGate,false)
})
test('fail on stale audit or inconsistent ledger',()=>{
 const data=fixture()
 assert.throws(()=>progress(data,{...audit,day:'2026-12-18'}),/Mismatched/)
 data.stats[0].wins--
 assert.throws(()=>progress(data,audit),/Ledger mismatch/)
})

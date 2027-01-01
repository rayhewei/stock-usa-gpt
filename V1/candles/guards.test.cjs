'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {exhaustion,levels}=require('./guards.cjs')

const bars=(path=[],base=100)=>[...Array(21).fill(base),...path].map((close,date)=>
 ({date,open:close,high:close+1,low:close-1,close,volume:100}))
const reflect=rows=>rows.map(b=>({...b,low:200-b.high,high:200-b.low,open:200-b.open,close:200-b.close}))

test('extended trend passes while advancing, then a retreat and countertrend move trigger abstention',()=>{
 const rise=bars([101,102,103,104,105,106,107,108,109,110])
 const retreat=bars([101,102,103,104,105,106,107,106,105,104])
 assert.equal(exhaustion(rise,5,1,.11).accept,true)
 for(const d of [1,-1]){
  const r=d===1?retreat:reflect(retreat)
  const result=exhaustion(r,5,d,.11)
  assert.equal(result.accept,false)
  assert.equal(result.reversal,true)
  assert.equal(result.retreatATR,2)
  assert.equal(exhaustion(r,5,-d,.11).accept,true)
  assert.equal(exhaustion(r,5,0,.15).accept,true)
 }
})

test('wick rejection uses the signal bar relative to prior volatility',()=>{
 const r=bars([101,102,103,104,105,106,107,108,109,110])
 r.at(-1).high=116
 const out=exhaustion(r,10,1,.15)
 assert.equal(out.accept,false)
 assert.equal(out.rejection,true)
 assert.equal(out.reversal,false)
 assert.equal(out.extensionATR,8)
 assert.equal(exhaustion(reflect(r),10,-1,.15).rejection,true)
})

test('post-impulse range contraction can also flag an either-direction stall',()=>{
 const r=bars([101,102,103,104,105,106,107,107,107,107])
 for(const b of r.slice(-3))Object.assign(b,{high:107.1,low:106.9})
 for(const [rows,d] of [[r,1],[reflect(r),-1]]){
  assert.equal(exhaustion(rows,5,d,.11).stall,true)
  assert.equal(exhaustion(rows,5,0,.15).accept,false)
 }
})

test('price levels require room for a strict crossing and evaluate C either way',()=>{
 const r=bars([100])
 Object.assign(r[10],{low:89,high:116})
 const out=levels(r,5,-1,.11)
 assert.deepEqual(out,{accept:false,support:89,resistance:116,upOpen:true,downOpen:false})
 assert.equal(levels(r,5,1,.11).accept,true)
 assert.equal(levels(r,5,0,.15).accept,true)
 assert.equal(levels(reflect(r),5,0,.15).accept,true)
 r[10].high=115
 assert.equal(levels(r,5,0,.15).accept,false)
 r[10].low=84
 assert.equal(levels(r,10,-1,.15).accept,true)
})

test('only independently confirmed, unbroken swing zones restrict a path',()=>{
 const r=bars([100,100,100,100,100])
 r[10].high=120
 r[15].high=106
 r[23].high=106.2 // only one confirming bar before the signal
 assert.equal(levels(r,5,1,.11).accept,true)
 r[19].high=106.1
 const out=levels(r,5,1,.11)
 assert.equal(out.resistance,106.1)
 assert.equal(out.accept,false)
 assert.equal(levels(reflect(r),5,-1,.11).accept,false)
 Object.assign(r[21],{high:109,close:108})
 assert.equal(levels(r,5,1,.11).accept,true)
})

test('a signal close beyond the prior range has already broken that boundary',()=>{
 const r=bars([105])
 assert.equal(levels(r,5,1,.11).resistance,null)
 assert.equal(levels(reflect(r),5,-1,.11).support,null)
})

test('invalid bars, duplicate sessions, insufficient history and ineligible prices abstain',()=>{
 const duplicate=bars([100]),corrupt=bars([100]),zero=bars([100])
 duplicate.at(-1).date=20
 corrupt[4].low=NaN
 for(const b of zero)b.low=b.high=b.close
 for(const f of [exhaustion,levels]){
  for(const r of [null,bars(),duplicate,corrupt,zero,bars([3])]){
   assert.equal(f(r,5,1,.11).accept,false)
  }
  const r=bars([100]),copy=structuredClone(r),out=f(r,5,1,.11)
  assert.deepEqual(r,copy)
  assert.deepEqual(JSON.parse(JSON.stringify(out)),out)
 }
})

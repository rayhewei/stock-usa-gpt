'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {legacy}=require('./legacy.cjs')
const {next}=require('../calendar.cjs')
const origin='2026-12-17',due=next(origin,5)
const signal={origin,due,ticker:'ABC',category:'A',direction:'bear',close:100,target:89,method:'TrendPullback',hits:1,completed:1}
const run=(load,asOf=due,records=[signal])=>legacy(origin,{asOf,load,records})
const tape=low=>Array.from({length:6},(_,i)=>({date:next(origin,i),close:100,high:102,low:i?low:50}))
test('legacy evidence stays ungraded and never requests future prices',()=>{
 let calls=0
 const [r]=run(()=>calls++,origin)
 assert.equal(calls,0)
 assert.equal(r.status,'pending')
 assert.equal(r.delivered,true)
 assert.equal(r.level,0)
 assert.equal(r.approved,null)
 assert.equal(r.lower,89)
 assert.equal(r.upper,null)
 assert.deepEqual(r.methods,[{method:signal.method,direction:'bear',hits:1,completed:1}])
})
test('legacy excludes out-of-scope prices, changed dates, targets, and duplicates',()=>{
 const invalid=[{...signal,close:9,target:8.01},{...signal,target:88},{...signal,due:next(due)},{...signal,origin:'2026-12-16'}]
 assert.deepEqual(run(null,origin,invalid),[])
 assert.equal(run(null,origin,[signal,signal]).length,1)
})
test('only a strict move inside the complete window wins and a price revision is unresolved',()=>{
 assert.equal(run(()=>tape(89))[0].status,'loss')
 assert.equal(run(()=>tape(88.99))[0].status,'win')
 assert.equal(run(()=>tape(88).slice(0,-1))[0].status,'missing')
 const changed=tape(85)
 changed[0].close=97
 assert.equal(run(()=>changed)[0].status,'missing')
 assert.equal(run(()=>{throw Error('unavailable')})[0].status,'missing')
})

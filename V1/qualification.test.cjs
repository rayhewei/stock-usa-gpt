'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {above90,historicalTickers}=require('./qualification.cjs')
test('one method strictly above 90% qualifies its ticker, independent of peers and sample display rounding',()=>{
 const row={symbol:'AAA',category:'A',direction:'bull',method:'TrendPullback',wins:10,n:11}
 const weak={...row,wins:9,n:10}
 assert(!above90(9,10))
 assert(!above90(0,0))
 assert(above90(90001,100000))
 const alone=historicalTickers([row])
 assert.equal(alone.length,1)
 assert.deepEqual(historicalTickers([row,{...weak,symbol:'OTHER'},{...weak,method:'OnlineLogit'}]),alone)
 assert.equal(historicalTickers([weak,{...row,symbol:'OTHER'}])[0].symbol,'OTHER')
})
test('multiple good methods count once per ticker and category with independent sample sizes',()=>{
 const row={symbol:'AAA',category:'A',direction:'bull',method:'trend',wins:3,n:3}
 const out=historicalTickers([row,{...row,direction:'bear'},{...row,method:'gap'},
  {...row,category:'C',wins:5,n:5}])
 assert.deepEqual(out.map(r=>[r.category,r.methods,r.atLeastFive,r.records.length]),[['A',2,false,3],['C',1,true,1]])
})

'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {train}=require('./learn.cjs')
const day=n=>new Date(Date.UTC(2025,0,1+n)).toISOString().slice(0,10)
const row={category:'A',symbol:'XYZ',regime:'rising',votes:[1,1,0,null]}
const history=(n,overrides={})=>Array.from({length:n},(_,i)=>({...row,
  origin:day(i),due:day(i+5),up:true,down:false,...overrides}))
test('abstentions, ties and conflicts cannot create agreement',()=>{
  const model=train(history(60),day(70))
  for(const votes of [[2,2,1,null],[1,-1,-1,1],[null,null,0,0],[-1,0,0,2]]){
    const p=model.predict({...row,votes})
    assert.deepEqual([p.weighted,p.stack,p.adaptive],[0,0,0])
    assert.ok(p.weights.every(Number.isFinite))
  }
})
test('honors close and delayed settlement, independent of input order',()=>{
  const records=history(40)
  records[0].settled=day(50)
  const m=train(records,day(30))
  assert.equal(m.summary.A.records,25)
  assert.deepEqual(m.summary,train(records.slice(1,26).reverse(),day(30)).summary)
  assert.equal(train(records,day(50)).summary.A.records,40)
  assert.doesNotThrow(()=>JSON.stringify(m.summary))
})
test('overlapping forecasts cannot train on pending outcomes',()=>{
  const m=train(history(40,{due:day(41)}),day(41))
  assert.deepEqual(m.summary.A.trials.stack,{n:0,wins:0})
  assert.equal(m.summary.A.trials.weighted.n,40)
  assert.equal(m.predict(row).stack,1)
  assert.equal(m.predict({...row,category:'B'}).stack,0)
})
test('ticker and regime shrinkage, repeated agreement discount, horizon isolation',()=>{
  const m=train([...history(50),...history(50,{symbol:'OTHER',regime:'falling',up:false})],day(60))
  const weight=changes=>m.predict({...row,...changes}).weights[0]
  assert.ok(weight({})>weight({symbol:'OTHER'}))
  assert.ok(weight({})>weight({regime:'falling'}))
  assert.ok(weight({})<weight({votes:[1,0,0,0]}))
  assert.equal(weight({category:'B'}),.5)
  assert.equal(m.predict({...row,symbol:'OTHER',regime:'falling'}).weighted,0)
})
test('recent results have greater influence and both events may occur',()=>{
  const records=history(100,{votes:[-1,-1,0,0],down:true})
  const weights=rows=>train(rows,day(110)).predict(rows[0]).weights[0]
  assert.ok(weights(records.map((r,i)=>({...r,down:i>=50})))>
    weights(records.map((r,i)=>({...r,down:i<50}))))
  const m=train(records,day(110))
  assert.equal(m.predict(records[0]).stack,-1)
  assert.ok(m.summary.A.trials.stack.n>=12)
  assert.equal(m.summary.A.down[0].wins,100)
})
test('method selection can switch after matured out-of-sample trials',()=>{
  const rows=history(200).map((r,i)=>({...r,up:i>=45}))
  assert.equal(train(rows,day(20)).summary.A.selected,'weighted')
  const m=train(rows,day(210))
  assert.equal(m.summary.A.selected,'stack')
  assert.equal(m.predict(row).adaptive,m.predict(row).stack)
})
test('losses on other stocks cannot change weights, selection or the live vote',()=>{
  const own=history(20,{votes:[1,1,0,0]}).map((r,i)=>({...r,origin:day(7*i),due:day(7*i+5),regime:i%2?'rising':'falling'}))
  const others=Array.from({length:5},(_,i)=>own.map(r=>({...r,symbol:'OTHER'+i,up:false}))).flat()
  const solo=train(own,day(141)),mixed=train([...own,...others],day(141))
  assert.equal(mixed.summary.A.records,120)
  assert.equal(solo.predict(own[0]).adaptive,1)
  assert.deepEqual(mixed.predict(own[0]),solo.predict(own[0]))
  assert.equal(mixed.predict(others[0]).adaptive,0)
  const fresh={...own[0],symbol:'NEW'}
  assert.deepEqual(mixed.predict(fresh),train([],day(141)).predict(fresh))
})

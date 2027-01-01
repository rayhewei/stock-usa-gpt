'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {next}=require('../calendar.cjs')
const {magnitude}=require('./magnitude.cjs')

function bars(n,high=112,low=98){
 let date='2022-01-03'
 return Array.from({length:n},()=>{
  const bar={date,open:100,high,low,close:100,volume:1000}
  date=next(date)
  return bar
 })
}

test('A and B use signed excursions and strictly exceed their barriers',()=>{
 const a=bars(141)
 const m=magnitude(a,5,1,.11)
 assert.equal(m.accept,true)
 assert.deepEqual(m.up,{p10:.12,p50:.12,p90:.12,hits:24})
 assert.deepEqual(m.down,{p10:.02,p50:.02,p90:.02,hits:0})
 assert.equal(magnitude(a,5,-1,.11).accept,false)
 assert.equal(magnitude(bars(141,101,84),10,-1,.15).accept,true)
 for(const d of [-1,1]){
  assert.equal(magnitude(bars(141,111,89),5,d,.11).accept,false)
  assert.equal(magnitude(bars(141,115,85),10,d,.15).accept,false)
 }
})
test('C combines the maxima inside each window and ignores the side hint',()=>{
 const rows=bars(81,102,98)
 // Six windows hit only up, five only down, one hits both.
 for(let i=0;i<12;i++){
  const r=rows[21+5*i]
  if(i<=6)r.high=118
  if(i>=6)r.low=83
 }
 const m=magnitude(rows,5,0,.15)
 assert.equal(m.n,12)
 assert.equal(m.up.hits,7)
 assert.equal(m.down.hits,6)
 assert.equal(m.either.hits,12)
 assert.equal(m.accept,true)
 assert.deepEqual(magnitude(rows,5,-1,.15),m)
 assert.deepEqual(magnitude(rows,5,1,.15),m)
 assert.deepEqual(magnitude(rows,5,2,.15),m)
 assert.equal(magnitude(rows,5,-1,.11).accept,false)
})
test('only fully observed non-overlapping windows count, with 12 required and 24 retained',()=>{
 const rows=bars(520)
 for(const [h,t] of [[5,.11],[10,.15]]){
  const n=20+12*h
  const short=magnitude(rows.slice(0,n),h,1,t)
  assert.equal(short.n,11)
  assert.equal(short.accept,false)
  const enough=magnitude(rows.slice(0,n+1),h,1,t)
  assert.equal(enough.n,12)
  assert.equal(enough.candidates,12)
  const long=magnitude(rows,h,1,t)
  assert.equal(long.n,24)
  assert.equal(long.candidates,Math.floor((519-20)/h))
 }
})
test('the origin is excluded from its own outcome and future bars cannot enter replay',()=>{
 const rows=bars(90,109,95)
 rows[20].high=119
 rows[80].low=87
 const replay=()=>magnitude(rows.slice(0,81),5,-1,.11)
 const original=replay()
 assert.equal(original.up.hits,0)
 assert.equal(original.down.hits,1)
 for(const r of rows.slice(81))r.high=150
 assert.deepEqual(replay(),original)
})
test('a different volatility regime cannot supply missing analogues',()=>{
 const rows=bars(240,101,99)
 for(const r of rows.slice(-20))r.high=130
 const m=magnitude(rows,5,1,.11)
 assert.equal(m.accept,false)
 assert.ok(m.candidates>=24&&m.n<12)
 assert.equal(m.reason,'insufficient similar windows')
})
test('nearest windows favor the current regime independent of other symbols and share price',()=>{
 const rows=bars(520,106,98)
 // Plenty of more recent examples below the threshold. Similar older
 // conditions should outrank them despite both regimes being in range.
 for(const r of [...rows.slice(0,165),...rows.slice(-20)])r.high=112
 const before=JSON.stringify(rows)
 const m=magnitude(rows,5,1,.11)
 // One match is the very last high-volatility origin before the regime
 // switch. A match selected with knowledge of its outcome would drop it.
 assert.equal(m.up.hits,23)
 assert.equal(magnitude(bars(520,101,98),5,1,.11).accept,false)
 assert.deepEqual(magnitude(rows,5,1,.11),m)
 assert.equal(JSON.stringify(rows),before)
 const scaled=rows.map(r=>({...r,open:50,close:50,high:r.high/2,low:r.low/2}))
 assert.deepEqual(magnitude(scaled,5,1,.11),m)
 assert.deepEqual(JSON.parse(JSON.stringify(m)),m)
})
test('reject malformed prices, missing sessions and invalid requests',()=>{
 const rows=bars(120)
 for(const patch of [{close:0},{high:NaN},{date:rows[1].date},{low:101},{date:'invalid'}]){
  const changed=rows.with(0,{...rows[0],...patch})
  assert.equal(magnitude(changed,5,1,.11).accept,false)
 }
 assert.equal(magnitude(rows.toSpliced(50,1),5,1,.11).accept,false)
 assert.equal(magnitude(rows,5,0,.11).accept,false)
 assert.equal(magnitude(rows,10,1,.11).accept,false)
 assert.equal(magnitude(rows,4,1,.11).accept,false)
 assert.equal(magnitude(rows,5,1,NaN).accept,false)
})

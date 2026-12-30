'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const {advance} = require('./forward.cjs')
const {next} = require('../calendar.cjs')

const origin = '2026-12-17'
const date = i => next(origin,i)
const bars = n => Array.from({length:n+1},(_,i) =>
  ({date:date(i),open:100,high:111,low:85,close:100,volume:100}))
const pick = {id:'test',category:'A',direction:1,symbol:'X'}
const run = (state,i,rows,picks=[]) => advance(state,date(i),new Map([['X',rows]]),picks)

test('freeze forecasts across serialization, allow renewal at expiry, reject backdating',()=>{
  const rows = bars(10)
  const b = {...pick,category:'B',direction:-1}
  const state = run(null,0,rows,[pick,{...pick,direction:-1},b,{...pick,symbol:'missing'}])
  assert.equal(state.entries.length,2)
  assert.deepEqual(run(JSON.parse(JSON.stringify(state)),0,rows,[{...pick,id:'new'}]),state)
  assert.equal(run(state,4,rows,[pick,b]).entries.length,2)
  rows[0].close = 90
  rows[0].high = 200
  rows[6].high = 112
  const a = run(state,5,rows,[pick,b])
  assert.equal(a.entries.length,3)
  assert.equal(a.entries[0].status,'missing')
  assert.equal(a.entries[0].missingReason,'revised_close')
  assert.equal(a.entries[0].base,100)
  rows[0].close=100
  assert.equal(a.entries[1].status,'pending')
  assert.equal(state.entries[0].status,'pending')
  assert.throws(()=>run(a,4,rows),/backdate/)
  const end = run(a,10,rows)
  assert.deepEqual(end.entries.map(e => e.status),['loss','loss','win'])
  assert.equal(end.entries[0].missingReason,undefined)
  assert.equal(end.failures[0].reason,'opposite_move')
  assert.equal(end.failures[1].reason,'below_target')
})

test('missing sessions never shift expiry, even with early hits or later bars',()=>{
  const rows = bars(12)
  rows[1].low = 84
  const state = run(null,0,rows,[{...pick,category:'B',direction:-1}])
  assert.equal(state.entries[0].due,'2027-01-04')
  assert.equal(run(state,9,rows).stats[0].n,0)
  const missing = run(state,12,rows.filter((_,i)=>i!==5))
  assert.equal(missing.stats[0].missing,1)
  assert.equal(missing.stats[0].n,0)
  const fixed = run(missing,12,rows)
  assert.equal(fixed.stats[0].wins,1)
  assert.equal(fixed.entries[0].hit,date(1))
  assert.equal(fixed.entries[0].missingDate,undefined)
})

test('many symbols on one date cannot qualify',()=>{
  const rows = bars(5)
  rows[5].high = 112
  const picks = Array.from({length:25},(_,i)=>({...pick,symbol:'X'+i}))
  const map = new Map(picks.map(p=>[p.symbol,rows]))
  const s = advance(advance(null,origin,map,picks),date(5),map,[]).stats[0]
  assert.equal(s.wins,25)
  assert.equal(s.origins,1)
  assert.equal(s.status,'collecting')
})

test('strict 90% gate, missing data suspension, permanent retirement',()=>{
  const rows = bars(115)
  for (let i=5;i<=90;i+=5) rows[i].high = 112
  rows[105].high = 112
  rows[110].high = 112
  let state = null
  for (let i=0;i<=100;i+=5) state = run(state,i,rows,[pick])
  assert.equal(state.stats[0].rate,.9)
  assert.equal(state.stats[0].status,'collecting')
  state = run(state,105,rows,[pick])
  assert.equal(state.stats[0].status,'qualified')
  state = run(state,110,rows.filter((_,i)=>i!==108),[pick])
  assert.equal(state.stats[0].status,'collecting')
  state = run(state,110,rows)
  assert.equal(state.stats[0].status,'qualified')
  state = run(state,115,rows)
  assert.equal(state.stats[0].status,'retired')
  assert.equal(run(state,115,rows).stats[0].status,'retired')
})


test('C counts either side strictly beyond 15% only in the next five sessions',()=>{
  const rows=bars(6)
  rows[0].low=70
  rows[2].high=115
  rows[6].high=120
  const state=run(null,0,rows,[{...pick,category:'C'}])
  assert.equal(state.entries[0].due,date(5))
  assert.equal(run(state,6,rows).entries[0].status,'loss')
  rows[5].low=84
  const win=run(state,5,rows).entries[0]
  assert.equal(win.direction,1)
  assert.equal(win.hit,date(5))
  assert.equal(win.status,'win')
  rows[1].high=116
  assert.equal(run(state,5,rows).entries[0].hit,date(1))
})

test('legacy ledgers accept C once before the next open, even if the first slate is empty',()=>{
  const data=new Map([['X',bars(1)]])
  const legacy=advance(null,origin,data,[pick,{...pick,category:'B'}])
  delete legacy.cIssued
  const submit=(ledger,picks,minute=29)=>advance(ledger,origin,data,picks,new Date('2026-12-18T14:'+minute+':00Z'))
  const c={...pick,category:'C'}
  const migrated=submit(legacy,[{...pick,id:'other'},c,c])
  assert.deepEqual(migrated.entries.slice(0,2),legacy.entries)
  assert.deepEqual(migrated.entries.map(e=>e.category),['A','B','C'])
  assert.deepEqual(submit(migrated,[{...c,id:'more'}]),migrated)
  assert.deepEqual(submit(submit(legacy,[]),[c]).entries,legacy.entries)
  assert.deepEqual(submit(legacy,[c],30).entries,legacy.entries)
})


test('missing or revised origins never settle until confirmed, across all horizons',()=>{
 for(const category of ['A','B','C']){
  const rows=bars(10)
  rows[1].high=120
  const state=run(null,0,rows,[{...pick,category}])
  for(const suspect of [rows.slice(1),[rows[0],...rows],...[0,NaN,90,100.11,99.89].map(close=>[{...rows[0],close},...rows.slice(1)])]){
   const held=run(state,10,suspect)
   assert.equal(held.stats[0].n,0)
   assert.equal(held.stats[0].missing,1)
   assert.equal(held.entries[0].missingDate,origin)
   const fixed=run(held,10,rows)
   assert.equal(fixed.stats[0].wins,1)
   assert.deepEqual(run(fixed,10,suspect),fixed)
  }
 }
})
test('0.1 percent tolerance uses the frozen base, never a revised target',()=>{
 const rows=bars(5),s=run(null,0,rows,[pick])
 rows[0].close=99.9
 assert.equal(run(s,5,rows).entries[0].status,'loss')
 rows[0].close=100.1
 rows[5].high=111.01
 assert.equal(run(s,5,rows).entries[0].status,'win')
})
test('incorrect expiry and duplicate final bar cannot count as an early win',()=>{
 const rows=bars(6),s=run(null,0,rows,[pick])
 rows[1].high=120
 const bad=structuredClone(s)
 bad.entries[0].due=date(4)
 assert.equal(run(bad,6,rows).entries[0].missingReason,'incorrect_expiry')
 rows.splice(5,0,rows[5])
 assert.equal(run(s,6,rows).entries[0].missingReason,'missing_or_duplicate_session')
})

test('15-session C and D are inclusive, independent of X and frozen on first issue',()=>{
 const rows=bars(16)
 rows[0].high=160
 rows[0].low=40
 rows[16].high=160
 rows[16].low=40
 const picks=['C','C15','D'].map(category=>({...pick,category}))
 const issued=run(null,0,rows,[...picks,...picks])
 assert.deepEqual(issued.entries.map(e=>e.due),[date(5),date(15),date(15)])
 const old=run(null,0,rows,[picks[0]])
 const same=advance(old,origin,new Map([['X',rows]]),picks,new Date('2026-12-17T22:00:00Z'))
 assert.deepEqual(same,old)
 const pending=run(issued,14,rows,picks.slice(1))
 assert.deepEqual(pending.entries.map(e=>e.status),['loss','pending','pending'])
 assert.deepEqual(run(issued,16,rows).entries.map(e=>e.status),['loss','loss','loss'])
 rows[15].high=149.99999
 rows[15].low=50.00001
 assert.equal(run(issued,15,rows).entries[2].firstSide,'neither')
 rows[15].low=50
 const down=run(issued,15,rows)
 assert.deepEqual(down.entries.map(e=>e.status),['loss','loss','win'])
 assert.equal(down.entries[1].reason,'opposite_move')
 assert.equal(down.entries[2].firstSide,'down')
 assert.equal(down.entries[2].hit,date(15))
 const bearish=run(null,0,rows,[{...picks[1],direction:-1}])
 assert.equal(run(bearish,15,rows).entries[0].status,'win')
 rows[15].high=150
 const both=run(issued,15,rows)
 assert.deepEqual(both.entries.map(e=>e.status),['loss','win','win'])
 assert.equal(both.entries[2].firstSide,'both')
 rows[2].high=150
 const missing=run(issued,15,rows.filter((_,i)=>i!==14))
 assert.equal(missing.entries[2].status,'missing')
 assert.equal(missing.stats[2].n,0)
 const repaired=run(missing,15,rows,picks.slice(1))
 assert.equal(repaired.entries[2].firstSide,'up')
 assert.equal(repaired.entries[2].hit,date(2))
 assert.equal(repaired.entries.length,3) // A same-close repair cannot add a late pick.
 assert.deepEqual(run(repaired,15,rows,picks),repaired)
 const renewed=run(issued,15,rows,picks.slice(1))
 assert.equal(renewed.entries.length,5)
 assert.deepEqual(renewed.entries.slice(-2).map(e=>e.origin),[date(15),date(15)])
})

'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {next}=require('../calendar.cjs')
const {move,validEvidence,hitBook}=require('./hit-moves.cjs')
const date=i=>next('2026-11-20',i)
const windowAt=(i,n=5,base=100)=>({origin:date(i),due:date(i+n),base})
const bars=(n,base=100)=>Array.from({length:n+1},(_,i)=>({
 date:date(i),open:base,close:base,low:base,high:base,volume:1000
}))

test('A, B and X exclude exact touches. C and D include them through session 15',()=>{
 for(const [category,n,pct,either,inclusive] of [
  ['A',5,11,false,false],['B',10,15,false,false],['C',5,15,true,false],
  ['C15',15,50,false,true],['D',15,50,true,true]
 ])for(const up of [true,false]){
  const direction=up?'bull':'bear',key=up?'high':'low',sign=up?1:-1
  const r={category,direction:either?'either':direction},w=windowAt(0,n)
  const rows=bars(n+1)
  rows[0][key]=rows[n+1][key]=100+sign*60
  rows[n][key]=100+sign*(pct-.01)
  assert.equal(move(r,w,rows),null)
  rows[n][key]=100+sign*pct
  assert.equal(!!move(r,w,rows),inclusive)
  rows[n][key]=100+sign*(pct+.01)
  const expected={...w,first:w.due,[key+'Date']:w.due,[key+'Pct']:sign*(pct+.01)}
  assert.deepEqual(move(r,w,rows),expected)
  if(!either)assert.equal(move({...r,direction:up?'bear':'bull'},w,rows),null)
 }
})

test('both targets on a single session are one hit with separate signed extremes and dates',()=>{
 const w=windowAt(0,15,40),rows=bars(15,40)
 rows[1].high=60;rows[1].low=20
 rows[3].low=14;rows[8].high=68
 const r={category:'D',direction:'either'}
 assert.deepEqual(move(r,w,rows),{...w,first:date(1),highDate:date(8),highPct:70,lowDate:date(3),lowPct:-65})
 assert.deepEqual(move({category:'C15',direction:'bear'},w,rows),
  {...w,first:date(1),lowDate:date(3),lowPct:-65})
 rows[1].high=40
 assert.equal(move(r,w,rows).first,date(1))
})

test('a hit still needs a complete price window and a matching close',()=>{
 const rows=bars(5),r={category:'A',direction:'bull'},w=windowAt(0)
 rows[1].high=122
 for(const invalid of [rows.slice(0,-1),rows.toSpliced(2,1),rows.toSpliced(3,0,rows[3]),
  rows.with(0,{...rows[0],close:105}),rows.with(4,{...rows[4],high:NaN})]){
  assert.equal(move(r,w,invalid),null)
 }
 assert.equal(move(r,{...w,due:date(6)},rows),null)
})

function fixture(){
 const prices=bars(20),loads=[]
 for(const [i,high] of [[1,120],[8,121],[14,122],[19,123]])prices[i].high=high
 const w=[0,5,10,15].map(i=>windowAt(i))
 const signal=()=>({ticker:'TEST',category:'C',direction:'either',level:1,delivered:true,status:'pending',
  close:100,origin:date(15),due:date(20),methods:[{method:'Breakout',hits:2,completed:2,
   hint:'bull',direction:'either',basis:'historical',delivered:true,forwardHits:1,forwardCompleted:2}]})
 const load=(ticker,day)=>{
  loads.push([ticker,day])
  return prices.filter(x=>x.date<=day)
 }
 const historical=()=>[w[1],w[0]]
 const forward=()=>({hits:1,completed:2,windows:[w[2]]})
 return {w,signal,loads,load,historical,forward}
}
test('issued history, prior forward wins and a later signal win keep separate dates and percentages',()=>{
 const f=fixture(),enrich=hitBook(f),r=f.signal(),m=r.methods[0]
 enrich([r],null,r.origin)
 assert.deepEqual(m.historyMoves.map(x=>[x.origin,x.highPct]),[[date(0),20],[date(5),21]])
 assert.deepEqual(m.forwardMoves.map(x=>[x.origin,x.highPct]),[[date(10),22]])
 assert.equal(r.outcomeMove,undefined)
 assert.equal(validEvidence(r,r.origin),true)
 r.status='win'
 enrich([r],null,date(19))
 assert.equal(r.outcomeMove,undefined)
 enrich([r],null,r.due)
 assert.equal(r.outcomeMove.highPct,23)
 assert.deepEqual(f.loads,[['TEST',r.origin],['TEST',r.due]])
 assert.deepEqual([m.forwardHits,m.forwardCompleted,m.forwardMoves.length],[1,2,1])
 assert.equal(validEvidence(r,r.due),true)
 assert.equal(validEvidence(r,date(19)),false)
 assert.equal(validEvidence({...r,status:'loss'},r.due),false)
 assert.equal(validEvidence({...r,close:105},r.due),false)
})

test('skip partial, overlapping, future or mismatched methods without dropping aggregate evidence',()=>{
 const f=fixture(),[a,b,,future]=f.w
 for(const windows of [[a],[a,a],[a,windowAt(2)],[a,future],[a,{...b,base:150}]]){
  const r=f.signal(),m=r.methods[0]
  hitBook({...f,historical:()=>windows,forward:()=>({hits:1,completed:2,windows:[future]})})([r],null,r.due)
  assert.equal(m.historyMoves,undefined)
  assert.equal(m.forwardMoves,undefined)
  assert.deepEqual([m.hits,m.completed,m.forwardHits,m.forwardCompleted],[2,2,1,2])
 }
 const r=f.signal(),m=r.methods[0]
 hitBook({...f,forward:()=>({...f.forward(),completed:3})})([r],null,r.origin)
 assert.equal(m.forwardMoves,undefined)
 assert.equal(m.historyMoves.length,2)
 m.historyMoves.pop()
 assert.equal(validEvidence(r,r.origin),false)
})

test('reuse verified evidence only for the same signal, method, hint and record',()=>{
 const f=fixture(),old=f.signal()
 hitBook(f)([old],null,old.origin)
 const unavailable=()=>null
 const enrich=hitBook({load:unavailable,historical:unavailable,forward:unavailable})
 const saved=f.signal(),m=saved.methods[0]
 m.forwardHits=m.forwardCompleted=null
 enrich([saved],{rows:[old]},saved.origin)
 assert.deepEqual(saved,old)
 for(const alter of [r=>r.ticker='OTHER',r=>r.level=2,r=>r.methods[0].method='Other',
  r=>r.methods[0].hint='bear',r=>r.methods[0].completed++,r=>r.methods[0].delivered=false]){
  const r=f.signal()
  alter(r)
  enrich([r],{rows:[old]},r.origin)
  assert.equal(r.methods[0].historyMoves,undefined)
  assert.equal(r.methods[0].forwardMoves,undefined)
 }
})

test('forward-only evidence uses its own denominator and never borrows historical hits',()=>{
 const f=fixture(),r=f.signal(),m=r.methods[0]
 r.level=2
 Object.assign(m,{basis:'forward',method:'E/AB',hits:1,completed:2,forwardHits:null,forwardCompleted:null})
 let calls=0
 hitBook({...f,historical:()=>{calls++}})([r],null,r.origin)
 assert.equal(calls,0)
 assert.equal(m.historyMoves,undefined)
 assert.equal(m.forwardMoves[0].highPct,22)
 assert.deepEqual([m.bullPct,m.bearPct,m.bothPct,m.neitherPct],[50,0,0,50])
 assert.equal(validEvidence(r,r.origin),true)
 m.completed=0
 assert.equal(validEvidence(r,r.origin),false)
})

test('X and D recover first sides from original crossing sessions, including ties and misses',()=>{
 for(const [category,n] of [['C',5],['D',15]]){
  const f=fixture(),r=f.signal(),m=r.methods[0]
  const windows=[0,n,2*n].map(i=>windowAt(i,n)),rows=bars(5*n)
  Object.assign(r,{category,origin:date(n*4),due:date(n*5)})
  Object.assign(m,{hits:3,completed:4,forwardHits:0,forwardCompleted:0})
  rows[1].high=151
  rows[2].low=40
  rows[n+1].low=49
  rows[n+3].high=170
  rows[2*n+1].high=151
  rows[2*n+1].low=49
  rows[2*n+2].high=200
  rows[4*n+1].low=1 // after issue
  const options={load:(_,day)=>rows.filter(x=>x.date<=day),historical:()=>windows}
  const enrich=hitBook(options)
  enrich([r],null,r.origin)
  assert.deepEqual([m.bullPct,m.bearPct,m.bothPct,m.neitherPct],[25,25,25,25])
  const prior=structuredClone(r)
  for(const k of ['bullPct','bearPct','bothPct','neitherPct'])delete prior.methods[0][k]
  const cached=structuredClone(prior)
  enrich([cached],{rows:[prior]},r.origin)
  assert.deepEqual(cached,r)
  const conflict=structuredClone(prior)
  conflict.methods[0].bullPct=50
  enrich([conflict],{rows:[prior]},r.origin)
  assert.equal(conflict.methods[0].bearPct,undefined)
  const incomplete=structuredClone(prior)
  rows.splice(n+1,1)
  hitBook(options)([incomplete],{rows:[prior]},r.origin)
  assert.equal(incomplete.methods[0].bullPct,undefined)
 }
})

'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {score,outcome}=require('./scan.cjs')
const {research}=require('./research.cjs')
const {next}=require('./calendar.cjs')
const {counts,rates}=require('./direction.cjs')

function prices(n,start='2026-01-02'){
 let date=start
 return Array.from({length:n},()=>{
  const row={date,open:100,high:101,low:99,close:100,volume:10000}
  date=next(date)
  return row
 })
}
const check=(rows,side,category)=>outcome(rows,0,15,.5,side,category)
test('new directional 50% move is inclusive, side-specific and ends on the fifteenth later session',()=>{
 const r=prices(17)
 r[0].high=r[16].high=155
 r[0].low=r[16].low=45
 r[1].high=149.999
 r[1].low=50.001
 assert.equal(check(r,1,'C15').firstHit,'')
 assert.equal(check(r,-1,'C15').firstHit,'')
 assert.equal(check(r,1,'D').firstHit,'')
 r[15].high=150
 assert.equal(check(r,1,'C15').firstHit,r[15].date)
 assert.equal(check(r,-1,'C15').firstHit,'')
 assert.equal(check(r,-1,'D').firstSide,'up')
 assert.equal(check(r,-1,'D').hintHit,false)
 r[14].low=50
 assert.equal(check(r,-1,'C15').firstHit,r[14].date)
 assert.equal(check(r,1,'D').firstSide,'down')
 assert.equal(check(r,1,'D').hintHit,true)
 r[14].high=150
 assert.equal(check(r,1,'D').firstSide,'both')
})
test('D direction history counts up, down, same-day and neither over completed nonoverlapping windows',()=>{
 const r=prices(67)
 r[1].high=150
 r[16].low=50
 r[37].low=50;r[37].high=150
 r[62].high=160 // The fifth window is still incomplete.
 const sides=counts(),signals=r.map(()=>1)
 const result=score(r,signals,15,.5,1,'2026','2027',e=>sides[e.firstSide||'neither']++,'D')
 assert.deepEqual(result,{w:3,n:4,pct:75})
 assert.deepEqual(rates(sides),{directionN:4,bullFirstPct:25,bearFirstPct:25,bothSameDayPct:25,neitherPct:25})
 assert.deepEqual(score(r,signals,15,.5,1,'2026','2027',undefined,'C15'),{w:2,n:4,pct:50})
 assert.equal(score(r,signals,15,.5,1,'2026',r[15].date,undefined,'D').n,0)
})
test('50% logistic training includes exact hits, learns a distinct two-sided target, and never looks ahead',()=>{
 const rows=prices(410,'2020-01-02')
 for(const row of rows){row.high=150;row.low=50}
 function online(r,category){
  const confidence=[]
  const signals=research(r,15,.5,'2026',.04,.25,confidence,category).at(-1).signals
  return {confidence,signals}
 }
 const c=online(rows,'C15'),d=online(rows,'D')
 assert(c.confidence.at(-1)>.9)
 assert(d.confidence.at(-1)>.9)
 assert.equal(c.signals.at(-1),0)
 assert.notEqual(d.signals.at(-1),0)
 assert.deepEqual(online(rows.slice(0,380),'D').signals,d.signals.slice(0,380))
})

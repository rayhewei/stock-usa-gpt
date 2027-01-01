'use strict'
const assert=require('node:assert/strict'),test=require('node:test')
const {select,measure}=require('./validation.cjs')
const {next}=require('../../calendar.cjs')
const {digest}=require('../../organization/validation.cjs')
const day='2026-12-22',heads=['A+','A-','B+','B-','C']
function table(n=22){
 const scores={}
 for(let i=0;i<n;i++)scores['S'+i]=[100,.99-i/100,.1,.1,.97-i/100,.95-i/100]
 return {day,heads:[...heads],scores}
}
function issue(id='I1',origin=day){
 const parent={day:origin,heads,scores:{AAA:[100,.1,.9,.8,.1,.7]}}
 const child={day:origin,id,heads,scores:{AAA:[100,.9,.1,.1,.8,.7]}}
 const body={id,day:origin,recorded:origin+'T22:00:00Z',...select(child,parent)}
 return {...body,hash:digest(body)}
}
function bars(n=11){
 return Array.from({length:n+1},(_,i)=>({date:next(day,i),close:100,high:111,low:85}))
}
test('equal selection budgets back off recursively around tied cutoffs for both models',()=>{
 const parent=table(),child={...table(),id:'I1'}
 child.scores.S20[1]=child.scores.S19[1]
 parent.scores.S19[1]=parent.scores.S18[1]
 for(const p of Object.values(parent.scores))p[5]=.5
 const before=JSON.stringify([child,parent])
 const results=select(child,parent)
 assert.deepEqual(Object.keys(results),['picks','control'])
 for(const side of Object.values(results)){
  assert.equal(side.filter(r=>r.category==='A').length,18)
  assert.equal(side.filter(r=>r.category==='B').length,20)
  assert.equal(side.filter(r=>r.category==='C').length,0)
  assert.deepEqual(side[0],{symbol:'S0',category:'A',direction:'bull',origin:day,base:100,
   due:next(day,5),score:.99,status:'pending'})
  assert.equal(side.at(-1).direction,'bear')
  assert.equal(side.at(-1).due,next(day,10))
 }
 assert.equal(JSON.stringify([child,parent]),before)
})
test('both sides must match dates, exact closes, canonical heads and complete universe, including unselected rows',()=>{
 for(const mutate of [
  x=>x.id='I7',x=>x.day=next(day),x=>delete x.scores.S21,x=>x.scores.S21[0]=100.001,
  x=>x.heads.reverse(),x=>x.scores.S21.push(.2),x=>x.scores.S21.pop(),
  x=>x.scores.S21[1]=-1,x=>x.scores.S21[2]=Infinity,x=>x.scores.S21[5]=1.1,x=>x.scores.S21[4]=null
 ]){
  const child={...table(),id:'I2'}
  mutate(child)
  assert.throws(()=>select(child,table()))
 }
 const bad=table()
 bad.scores.S20[0]=NaN
 assert.throws(()=>select({...table(),id:'I1'},bad))
})
test('no data reads before maturity, strict barriers and separate A/B/C windows for six independent roles',()=>{
 const records=Array.from({length:6},(_,i)=>issue('I'+(i+1)))
 const before=JSON.stringify(records)
 const pending=measure(records,next(day,4),()=>assert.fail('premature data read'))
 assert.equal(pending.length,18)
 assert.ok(pending.every(x=>x.pending===1&&x.controlPending===1&&!x.n&&x.lift===null&&x.precision===null))
 const prices=bars()
 prices[0].high=200
 prices[6].high=200
 prices[10].low=84.99
 const [a,b,c]=measure(records,next(day,5),()=>prices)
 assert.equal(a.hits,0)
 assert.equal(a.controlHits,1)
 assert.equal(a.lift,-1)
 assert.equal(b.pending,1)
 assert.equal(c.hits,0)
 prices[6].high=111
 prices[5].low=84.99
 const [,matureB,matureC]=measure(records,next(day,10),()=>prices)
 assert.equal(matureB.hits,1)
 assert.equal(matureB.controlHits,0)
 assert.equal(matureC.hits,1)
 assert.equal(matureC.controlHits,1)
 assert.equal(matureC.lift,0)
 assert.equal(JSON.stringify(records),before)
})
test('overlap counts descriptively, only complete disjoint windows enter the paired lift',()=>{
 const records=[issue('I2',next(day,5)),issue('I2'),issue('I2',next(day))]
 const prices=bars()
 for(const b of prices)b.low=100
 prices[2].high=112
 prices[9].low=88
 const a=measure(records,next(day,10),()=>prices)[0]
 assert.equal(a.n,3)
 assert.equal(a.hits,2)
 assert.equal(a.blocks,2)
 assert.equal(a.pairedN,2)
 assert.equal(a.pairedControlN,2)
 assert.equal(a.pairedHits,1)
 assert.equal(a.pairedControlHits,1)
 assert.equal(a.lift,0)
 const parentMissing=issue()
 for(const r of parentMissing.control)r.symbol='BBB'
 const unpaired=measure([parentMissing],next(day,5),s=>s==='BBB'?[]:prices)[0]
 assert.equal(unpaired.controlMissing,1)
 assert.equal(unpaired.n,1)
 assert.equal(unpaired.blocks,0)
 assert.equal(unpaired.lift,null)
 for(const invalid of [prices.slice(1),prices.filter((_,i)=>i!==3),[{...prices[0],close:101},...prices.slice(1)]]){
  const summary=measure([issue()],next(day,5),()=>invalid)[0]
  assert.equal(summary.missing,1)
  assert.equal(summary.controlMissing,1)
  assert.equal(summary.blocks,0)
 }
})
test('reject late or premature issuance, altered rows, duplicate issues, unmatched budgets and inconsistent closes',()=>{
 for(const mutate of [
  r=>r.recorded='2026-12-23T14:30:00Z',r=>r.recorded='2026-12-22T20:59:00Z',r=>delete r.recorded,
  r=>r.picks[0].status='win',r=>r.picks[0].due=day,r=>r.control[0].base=101,
  r=>r.control.pop(),r=>r.picks.push(r.picks[0]),r=>r.control[2].direction='bull'
 ]){
  const r=issue()
  mutate(r)
  assert.throws(()=>measure([r],day,()=>[]))
 }
 assert.throws(()=>measure([issue(),issue()],day,()=>[]),/Duplicate/)
 assert.throws(()=>measure([issue('I2',next(day))],day,()=>[]))
})

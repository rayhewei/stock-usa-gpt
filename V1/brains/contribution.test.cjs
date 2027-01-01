'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const K=require('../organization/validation.cjs'),AI=require('../organization/intelligence.cjs')
const {next}=require('../calendar.cjs')
const {contribution}=require('./contribution.cjs')
const first='2025-03-03'
const row=(symbol,votes,category='A',stress=false)=>({symbol,votes,category,stress})
const find=(rows,id,category='A',policy='p')=>rows.find(x=>x.id===id&&x.category===category&&x.policy===policy)

function fixture(){
 const s={events:[],index:new Map(),day:first},reviewed=[]
 function append(event){
  const data={prev:s.events.at(-1)?.hash||'root',...event}
  s.events.push({...data,hash:K.digest(data)})
  s.index=K.check(s.events)
  s.day=event.day
 }
 function issue(day,items,policy='p',config=true){
  const history=K.history(s.events,policy)
  const rows=AI.combine(items.map(r=>({...r,origin:day,base:100,due:next(day,r.category==='B'?10:5),
   market:'rising',volatility:'normal'})),AI.knowledge(history),[])
  const sources=Object.fromEntries(AI.peers.map(id=>[id,{day,hash:id}]))
  const slate={day,rows,policy,sources,scanned:100,requested:100,dataHash:'fixture',trainedThrough:'',
   recorded:day+'T22:00:00.000Z'}
  if(config)slate.evolution={population:[]}
  append({day,kind:'issue',slate})
 }
 function settle(day,origin,values){
  const outcomes=values.map(([index,up,down=0])=>({index,origin,up,down}))
  append({day,kind:'settle',outcomes})
 }
 function paper(day,id,symbols,category='A',diagnosticOnly=false){
  const picks=s.index.get(day).map(item=>item.r).filter(r=>r.category===category&&symbols.includes(r.symbol))
   .map(r=>({symbol:r.symbol,category,direction:category==='C'?2:(r.calls.J||r.calls.equal).d}))
  reviewed.push({record:{id,day,proposal:{category},trial:{summary:{diagnosticOnly},picks}}})
 }
 return {s,reviewed,issue,settle,paper,report:()=>contribution(s,reviewed)}
}

test('source replay retains identical panels, abstentions and matched outcomes',()=>{
 const {s,issue,settle,report}=fixture()
 issue(first,[
  row('NEW',{A:1,B:1}),row('LOST',{A:-1,B:1,C:1},'A',true),row('BOTH',{A:1,B:1,C:1}),
  row('ELSE',{B:1,C:1}),row('NONE',{A:1}),row('ABSENT',{A:1,I:1}),row('BULL',{A:1,G:1},'B')
 ])
 const waiting=find(report().sources,'A')
 assert.equal(waiting.pending,4)
 assert.equal(waiting.precision,null)
 assert.equal(waiting.matchedDelta,null)
 settle(next(first,5),first,[[0,.12],[1,.14],[2,.11],[3,.16],[4,.25]])
 const before=structuredClone(s)
 const result=report(),a=find(result.sources,'A')
 assert.deepEqual(s,before)
 assert.deepEqual([a.origins,a.panel,a.votes,a.selected,a.baselineSelected],[1,6,5,4,3])
 assert.deepEqual([a.added,a.removed,a.flipped,a.matched],[2,1,0,2])
 assert.deepEqual([a.addedN,a.addedHits,a.removedN,a.removedHits],[1,1,1,1])
 assert.deepEqual([a.matchedN,a.matchedHits,a.matchedBaselineHits,a.matchedDelta],[2,1,1,0])
 assert.deepEqual([a.panelN,a.missing,a.pending,a.n,a.hits,a.gainedWins,a.missedWins],[5,1,0,3,2,1,1])
 assert.equal(a.precision,2/3)
 assert.equal(a.baselinePrecision,2/3)
 assert.equal(a.coverage,4/6)
 assert.equal(find(result.sources,'G','B').pending,1)
 assert.equal(result.liveEnabled,false)
 assert.deepEqual(result.skipped,[])
})

test('only preceding same-policy settlements can affect J weights and direction flips',()=>{
 const {issue,settle,report}=fixture()
 const training=Array.from('ABCDEFGH',symbol=>row(symbol,{A:1,B:-1,C:-1}))
 issue(first,training)
 const cut=next(first,5),testRow=row('XYZ',{A:1,B:-1,C:-1})
 // Half of the settlement occurs after the issue on the same day.
 settle(cut,first,[[0,.12],[1,.12],[2,.12],[3,.12]])
 issue(cut,[testRow])
 settle(cut,first,[[4,.12],[5,.12],[6,.12],[7,.12]])
 issue(next(cut),[testRow])
 issue(next(cut,2),[testRow],'new')
 settle(next(cut,6),next(cut),[[0,.12]])
 const result=report(),a=find(result.sources,'A'),newer=find(result.sources,'A','A','new')
 assert.deepEqual(result.skipped,[])
 assert.equal(a.origins,3)
 assert.equal(a.flipped,1)
 assert.deepEqual([a.flippedN,a.flippedHits,a.flippedBaselineHits],[1,1,0])
 assert.equal(a.gainedWins,1)
 assert.equal(a.matchedHits-a.matchedBaselineHits,1)
 assert.equal(a.matchedDelta,1/a.matchedN)
 assert.equal(newer.origins,1)
 assert.equal(newer.flipped,0)
 assert.equal(newer.precision,null)
})

test('C side changes are not direction flips and C wins require more than 15 percent',()=>{
 const {issue,settle,report,paper}=fixture()
 issue(first,[row('AAA',{A:1,B:-1,E:2},'C'),row('BBB',{A:1,I:1},'C')])
 paper(first,'R',['AAA','BBB'],'C')
 settle(next(first,5),first,[[0,0,.16],[1,.15,.15]])
 const result=report(),source=find(result.sources,'A','C'),role=find(result.roles,'R','C')
 assert.equal(source.flipped,0)
 assert.equal(source.matched,1)
 assert.equal(source.hits,1)
 assert.equal(role.precision,.5)
 assert.equal(role.uniqueHits,1)
})

test('distinct peer selections, unique wins, omissions and missing labels are counted once',()=>{
 const {issue,settle,paper,report}=fixture()
 issue(first,Array.from('ABCDE',s=>row(s,{A:1})))
 paper(first,'P',['A','B','C'])
 paper(first,'Q',['B','D'])
 paper(first,'R',['B','D'])
 paper(first,'H',[],'A',true)
 const before=find(report().roles,'P')
 assert.equal(before.uniquePending,2)
 assert.equal(before.unionPrecision,null)
 settle(next(first,5),first,[[0,.12],[1,.03],[3,.15],[4,.14]])
 const result=report(),p=find(result.roles,'P'),q=find(result.roles,'Q')
 assert.equal(result.roles.length,3)
 assert.deepEqual([p.selected,p.unique,p.overlap,p.uniqueMissing,p.uniquePending],[3,2,1,1,0])
 assert.deepEqual([p.n,p.hits,p.matchedN,p.missedWins,p.gainedWins],[2,1,2,2,0])
 assert.deepEqual([p.uniqueN,p.uniqueHits,p.uniquePrecision,p.overlapPrecision],[1,1,1,0])
 assert.equal(p.baselinePrecision,.75)
 assert.equal(p.otherRolesN,2)
 assert.equal(p.otherRolesPrecision,.5)
 assert.equal(p.unionPrecision,2/3)
 assert.equal(q.unique,0)
 assert.equal(q.uniquePrecision,null)
 assert.equal(q.unionPrecision,q.otherRolesPrecision)
})

test('missing J configuration and incompatible replays stay separate from valid role comparisons',()=>{
 const {s,issue,paper,report}=fixture()
 issue(first,[row('ABC',{A:1})],'fixture',false)
 paper(first,'A',['ABC'])
 issue(next(first),[row('ABC',{A:1,B:1})])
 paper(next(first),'A',['ABC'])
 // Simulate a prior voting policy which the current implementation cannot replay.
 s.events.at(-1).slate.rows[0].calls.J.d=-1
 const result=report()
 assert.equal(result.skipped.length,2)
 assert.deepEqual(result.sources,[])
 assert.equal(result.roles.length,2)
 assert.equal(find(result.roles,'A','A','fixture').pending,1)
 assert.equal(find(result.roles,'A').pending,1)
})

test('a later repair stays missing on an earlier as-of report',()=>{
 const {s,reviewed,issue,paper,settle,report}=fixture()
 issue(first,[row('AAA',{B:1,F:1})])
 paper(first,'P',['AAA'])
 settle(next(first,6),first,[[0,.2]])
 assert.equal(report().roles[0].precision,1)
 const earlier=contribution({...s,day:next(first,5)},reviewed)
 assert.equal(earlier.sources[0].missing,1)
 assert.equal(earlier.roles[0].uniqueMissing,1)
 assert.equal(earlier.roles[0].precision,null)
})

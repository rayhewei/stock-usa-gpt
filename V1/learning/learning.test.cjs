'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const {next}=require('../calendar.cjs')
const {digest}=require('../organization/validation.cjs')
const {Board}=require('../board/store.cjs')
const {roles}=require('../brains/roles.cjs')
const {validate}=require('../brains/llm.cjs')
const {advance,index,experiment}=require('./contest.cjs')
const {memory,measure,investigate}=require('./cases.cjs')
const {assign,open,packet,answer,send,learning}=require('./assign.cjs')
const {originalReview,reviewPaper,protect}=require('./run.cjs')
const {investigate:ownerReview,findings}=require('./investigate.cjs')
const {replaySymbol}=require('./scanner.cjs')
const {compare}=require('./compare.cjs')
const origin='2026-12-17',due=next(origin,5)
function tape(){
 const rows=[]
 for(let date='2025-08-01';date<=due;date=next(date)){
  rows.push({date,open:100,high:103,low:97,close:100,volume:100001})
 }
 return rows
}
const forecast={owner:'A',source:'scanner',symbol:'XYZ',category:'A',method:'TrendPullback',direction:-1,base:100,origin,due}
test('an exact 50% rise misses a bearish C forecast but wins a D forecast for the same ticker',()=>{
 const c={...forecast,category:'C15',due:next(origin,15)},d={...c,category:'D'}
 const bars=Array.from({length:16},(_,i)=>({date:next(origin,i),close:100,low:90,high:i===15?150:100}))
 const miss=measure(c,bars)
 assert.equal(miss.hit,false)
 assert.equal(investigate(c,miss,bars.slice(0,1)).reason,'opposite')
 assert.equal(measure(d,bars).hit,true)
 bars[15].high=149.999
 assert.equal(measure(d,bars).hit,false)
 bars[15].low=50
 assert.equal(measure(c,bars).hit,true)
 assert.equal(measure(d,bars).hit,true)
})
const asOf=(day=origin)=>()=>new Date(day+'T22:30:00Z')
function sample(t){
 const m=memory(':memory:')
 t.after(()=>m.db.close())
 return m
}
test('replay diagnoses each miss once, keeps it separate and preserves the observation',t=>{
 const m=sample(t),rows=tape()
 const lines=[JSON.stringify(['XYZ','A','TrendPullback','bear',origin,100,due,'',-3,'',false]).slice(1,-1)]
 assert.equal(replaySymbol(m,due,'XYZ',rows,lines).added,1)
 assert.equal(replaySymbol(m,due,'XYZ',rows,lines).added,0)
 assert.throws(()=>m.db.exec('DELETE FROM misses'))
 assert.throws(()=>m.db.exec("UPDATE misses SET symbol='ABC'"))
 assert.equal(learning(m.db)(forecast),null)
 const pick={...forecast,origin:due}
 assert.equal(learning(m.db)(pick).experiment,'magnitude')
 for(const changed of [{symbol:'ZZZ'},{direction:1},{category:'B'},{method:'Other'}])
  assert.equal(learning(m.db)({...pick,...changed}),null)
 assert.throws(()=>replaySymbol(m,due,'XYZ',rows,[lines[0].replace(',100,',',90,')]))
 rows.at(-2).low=95
 assert.equal(replaySymbol(m,due,'XYZ',rows,lines).added,1)
 assert.equal(replaySymbol(m,due,'XYZ',rows,lines).added,0)
 assert.equal(m.db.prepare("SELECT count(*) n FROM misses WHERE source='replay'").get().n,1)
})
test('a revised or missing forecast waits for valid data and still settles after falling below the cutoff',t=>{
 const m=sample(t),r={...forecast,source:'monitor'},rows=tape()
 rows.at(-1).low=7;rows.at(-1).close=8
 assert.equal(originalReview(m,due,[r],()=>null).missing.length,1)
 rows.at(-6).close=115
 assert.equal(originalReview(m,due,[r],()=>rows).missing[0].reason,'revised_close')
 rows.at(-6).close=100
 assert.equal(originalReview(m,due,[r],()=>rows).hits,1)
 assert.equal(originalReview(m,due,[r],()=>null).hits,1)
 assert.equal(m.db.prepare('SELECT count(*) n FROM misses').get().n,0)
})
test('Category C uses either side, strict threshold and a completed trading window',()=>{
 const r={...forecast,category:'C',direction:0},rows=tape()
 rows.at(-1).high=115
 assert.equal(measure(r,rows).hit,false)
 rows.at(-1).high=115.01
 assert.equal(measure(r,rows).hit,true)
 rows.at(-1).high=101;rows.at(-1).low=84.99
 assert.equal(measure(r,rows).hit,true)
 assert(measure(r,rows.slice(0,-1)).missing)
})
test('TWLO-like miss records the shortfall and prior barrier as a hypothesis',()=>{
 const rows=tape().slice(0,-5)
 for(const r of rows)Object.assign(r,{open:177,high:180,low:170,close:177})
 rows.at(-1).close=177.18;rows.at(-5).low=164.47
 const a=investigate({...forecast,base:177.18},{up:.02,down:1-168/177.18,last:-.005},rows)
 assert.equal(a.level,164.47);assert.equal(a.experiment,'levels')
 assert(Math.abs(a.shortfall-.05818828)<1e-6)
})
test('prospective choices are causal and frozen, including the guided experiment',t=>{
 const rows=tape(),data=()=>rows.slice(0,-5),events=[],r=forecast
 const lesson={id:1,due:r.origin,origin:'2026-12-01',experiment:'levels'}
 const before=experiment(r,rows,lesson)
 rows.at(-1).low=1
 assert.deepEqual(experiment(r,rows,lesson),before)
 rows.at(-1).low=97
 const issue=advance(events,origin,[r,r],data,()=>lesson,asOf())
 assert.equal(issue.rows.length,1);assert.equal(issue.rows[0].flags.guided,before.flags.levels)
 const same=advance(events,origin,[{...r,symbol:'NEW'}],data,()=>null,asOf())
 assert.equal(same.chain,issue.chain)
 const missing=advance(events,due,[],()=>null,()=>null,asOf(due))
 assert.equal(missing.rows[0].status,'missing')
 assert.equal(compare(missing.rows)[0].n,0)
 const settled=advance(events,due,[],()=>rows,()=>null,asOf(due))
 assert.equal(settled.rows[0].status,'loss')
 const m=sample(t)
 protect(m,events)
 assert.throws(()=>protect(m,events.slice(0,1)))
 for(let i=0;i<2;i++)reviewPaper(m,due,settled.rows,()=>rows)
 assert.equal(m.db.prepare("SELECT count(*) n FROM misses WHERE source='scanner'").get().n,1)
 const total=compare(settled.rows)[0]
 assert.equal(total.n,1);assert.equal(total.wins,0)
 const {replay}=require('./audit.cjs')
 const report={day:due,chain:settled.chain,liveEnabled:false}
 assert.equal(replay(events,report,[total],()=>rows).verified,1)
 assert.throws(()=>replay(events,report,[{...total,wins:1}],()=>rows))
 const revised=structuredClone(rows)
 revised.at(-9).high+=1
 assert.equal(replay(events,report,[total],()=>revised).changes[0].reason,'revised input history')
 assert.equal(advance(events,due,[],()=>null,()=>null,asOf(due)).chain,settled.chain)
 assert.throws(()=>advance(events,origin,[],data,()=>null,asOf()))
 events[0].rows[0].base=10
 assert.throws(()=>index(events))
})
test('replays, boundary price or volume, backdating, changed closes and late runs cannot earn evidence',()=>{
 const events=[],rows=tape().slice(0,-5),data=()=>rows
 for(const volume of [100000,undefined]){
  const thin=()=>[...rows.slice(0,-1),{...rows.at(-1),volume}]
  assert.equal(advance(events,origin,[forecast],thin,()=>null,asOf()).rows.length,0)
 }
 for(const change of [{source:'replay'},{base:3},{base:105},{origin:'2026-12-15'}])
  assert.equal(advance(events,origin,[{...forecast,...change}],data,()=>null,asOf()).rows.length,0)
 const expired=()=>new Date('2026-12-18T14:31:00Z')
 assert.equal(advance(events,origin,[forecast],data,()=>null,expired).rows.length,0)
 assert.throws(()=>advance(events,origin,[forecast],data,()=>null,asOf(due)))
})
test('only a linked owner investigation closes a task and changes the next paper lesson',t=>{
 const m=sample(t),db=m.db,rows=tape()
 const original={...forecast,source:'monitor'}
 originalReview(m,due,[original],()=>rows)
 assign(db,due);assign(db,due)
 assert.equal(open(db).length,1)
 const b=new Board(':memory:','local',due)
 t.after(()=>b.close())
 send(db,b,due);send(db,b,due)
 assert.equal(b.unanswered().length,1)
 b.day=next(due,2);send(db,b,b.day)
 assert.equal(b.today().filter(x=>x.kind==='escalated').length,1)
 const failureReview=packet(open(db)[0])
 const analysis=()=>ownerReview(m,due,()=>rows,new Set(['XYZ']))
 assert.equal(analysis()[0].state,'reviewed')
 assert.equal(analysis()[0].n,1)
 assert.equal(findings(db,open(db)[0]).reviewed,1)
 const input={id:'A',role:roles.A,evidence:{day:due},failureReview}
 const proposal={agent:'A',category:'A',experiment:'trend',relation:'above',threshold:.5,recipient:'K',
  observation:'No continuation',lesson:'Compare exhaustion with unfiltered control',question:'Check retention?',
  hypothesis:'A reversal may follow',falsifier:'No lift',failureTask:failureReview.task,
  failureAnalysis:'The move stalled and could indicate exhaustion.',failureExperiment:'exhaustion',
  failureTest:'Reject if accuracy fails to exceed the control after 40 calls.'}
 const record={id:'A',day:due,inputHash:digest(input),proposal}
 record.hash=digest(record)
 assert.throws(()=>answer(db,{...record,id:'G'},input))
 assert.throws(()=>validate('A',roles.A,{...proposal,failureTest:'done'},input))
 assert.throws(()=>validate('A',roles.A,{...proposal,failureTask:'other'},input))
 assert.equal(open(db).length,1)
 answer(db,record,input);answer(db,record,input)
 send(db,b,b.day)
 assert.equal(open(db).length,0);assert.equal(b.unanswered().length,0)
 assert.equal(learning(db)({...original,origin:due}).experiment,'magnitude')
 assert.equal(learning(db)({...original,origin:next(due)}).experiment,'exhaustion')
})

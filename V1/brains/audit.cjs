'use strict'
// Replay the information available when each role committed its experiment.
// Only the final score may see settlements appended after the original issue.
const assert=require('node:assert/strict'),path=require('node:path')
const K=require('../organization/validation.cjs')
const {roles}=require('./roles.cjs')
const {model,validate}=require('./llm.cjs')
const {feedback}=require('./feedback.cjs')
const {plan,critique}=require('./strategy.cjs')
const {queue}=require('./knowledge.cjs')
const {work,read,evaluate,outcome,memoryFor,inboxLimit}=require('./research.cjs')

function checkRecord(record,previous,now){
 const {hash,...body}=record
 const {id,day,recorded,proposal}=body
 assert(typeof id==='string'&&Object.hasOwn(roles,id),'Unknown research role')
 assert.deepEqual(Object.keys(body).sort(),['day','elapsedMs','id','inputHash','liveEnabled','model',
  'previous','proposal','recorded','source','trial'],'Wrong research record fields')
 assert.equal(K.digest(body),hash,'Changed research record')
 assert.equal(body.previous,previous?.hash||'root','Broken role chain')
 assert(!previous||previous.day<day,'Duplicate or out-of-order role record')
 assert.equal(body.liveEnabled,false,'Research is paper only')
 assert.equal(body.model,model,'Unexpected model')
 assert(Number.isSafeInteger(body.elapsedMs)&&body.elapsedMs>=0,'Invalid elapsed time')
 assert(typeof recorded==='string'&&Date.parse(recorded)<=now&&
  new Date(recorded).toISOString()===recorded&&K.clock(day,recorded),'Outside the forward window')
}

function remember(map,id,record,limit){
 const recent=map.get(id)||[]
 recent.push(record)
 if(recent.length>limit)recent.shift()
 map.set(id,recent)
}

function audit(s,all,dir=work){
 const now=Date.now(),last=new Map(),rounds=new Map()
 for(const record of all){
  const {id,day}=record
  checkRecord(record,last.get(id),now)
  last.set(id,record)
  if(!rounds.has(day))rounds.set(day,new Map())
  rounds.get(day).set(id,record)
 }
 // Check the hash chain once, then advance the prefix in ledger order. A
 // settlement on the same day but after an issue is still unavailable to it.
 assert.deepEqual(K.check(s.events),s.index,'Changed settlement index')
 const prefix=new Map(),policies=new Map(),own=new Map(),mail=new Map()
 const past=[]
 for(const event of s.events){
  const {day,slate}=event
  assert(day<=s.day,'Future ledger entry')
  if(event.kind==='settle'){
   for(const o of event.outcomes)prefix.get(o.origin)[o.index].outcome=o
   continue
  }
  const round=rounds.get(day)
  if(round){
   let history
   const director=require('./director.cjs').load(path.join(dir,'rounds',day),day)
   const priorRecords=past.map(x=>x.record),schedule=plan(day,priorRecords,director)
   for(const entry of past){
    if(!entry.score||entry.score.pending||entry.score.missing||!entry.score.controlN||
     entry.score.controlN<entry.record.trial.summary.available)entry.score=outcome(entry.record,prefix,day)
   }
   // Match the order used by records() for same-day messages.
   for(const id of Object.keys(roles)){
    const record=round.get(id)
    if(!record)continue
    assert.equal(record.source,event.hash,'Wrong K source')
    assert(Date.parse(record.recorded)>=Date.parse(slate.recorded),'Recorded before K issue')
    const input=read(path.join(dir,'rounds',day,id,'input.json'))
    assert.equal(K.digest(input),record.inputHash,'Changed research input')
    assert(input.id===id&&input.evidence.day===day,'Wrong research input')
    assert.equal(input.evidence.director?.hash,director?.hash,'Mismatched director allocation')
    if(input.assignment){
     assert.deepEqual(input.assignment,schedule.assignments[id],'Wrong allocation')
     assert.deepEqual(input.requests,queue(id,priorRecords,day),'Incorrect pending work')
     if(id==='Q'||id==='R'){
      const observed=input.review.docket.map(x=>round.get(x.id))
      assert(observed.every(x=>x&&x.recorded<=record.recorded),'Invalid review timing')
      assert.deepEqual(input.review,critique(observed),'Changed review docket')
     }else assert(!input.review,'Unexpected review access')
    }else assert(!['P','Q','R'].includes(id)&&!input.requests,'Missing assignment')
    validate(id,roles[id],record.proposal,input)
    const {experiment}=record.proposal
    assert(Array.isArray(input.role.experiments)&&input.role.experiments.includes(experiment)&&
     Object.hasOwn(input.experiments,experiment),
     'Experiment outside saved scope')
    const prior=[...(own.get(id)||[]),...(mail.get(id)||[])]
    const expected=memoryFor(id,prior,{day,index:prefix})
    assert.deepEqual(input.memory,expected.memory,'Wrong prior memory')
    assert.deepEqual(input.inbox,expected.inbox,'Wrong prior inbox')
    if(input.feedback)assert.deepEqual(input.feedback,feedback(id,past,day),'Wrong prior research scores')
    if(experiment==='calibration'&&!history){
     // Same policy and origin/row order as K.history, without repeatedly
     // validating the entire ledger for each agent.
     history=[]
     for(const [origin,items] of prefix)if(policies.get(origin)===slate.policy){
      for(const {r,outcome:o} of items)if(o)history.push({r,o})
     }
    }
    const trial=evaluate(record.proposal,slate.rows,history||[],input.evidence.collaboration,slate.sources)
    assert.deepEqual(record.trial,trial,'Trial replay mismatch')
   }
   for(const id of Object.keys(roles)){
    const record=round.get(id)
    if(!record)continue
    remember(own,id,record,5)
    remember(mail,record.proposal.recipient,record,inboxLimit)
    past.push({record})
   }
   rounds.delete(day)
  }
  prefix.set(day,slate.rows.map(r=>({r})))
  policies.set(day,slate.policy)
 }
 assert.equal(rounds.size,0,'Missing K issue')
 return all.map(record=>({record,score:outcome(record,s.index,s.day)}))
}

if(require.main===module){
 const {snapshot,records}=require('./research.cjs')
 const results=audit(snapshot(),records())
 console.log(JSON.stringify({verified:results.length,liveEnabled:false}))
}
module.exports={audit}

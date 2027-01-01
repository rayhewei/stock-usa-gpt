'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const K=require('../organization/validation.cjs'),{next}=require('../calendar.cjs')
const {seal,packet,memoryFor,evaluate}=require('./research.cjs')
const {model}=require('./llm.cjs'),{audit}=require('./audit.cjs')
const first='2025-03-03'
const sign=({hash,...body})=>({...body,hash:K.digest(body)})
function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'v1-audit-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const all=[],events=[]
 const s={events,board:{operations:{meanResponseMs:500},stats:[]},report:{requested:4,scanned:4}}
 function append(event){
  events.push(sign({prev:events.at(-1)?.hash||'root',...event}))
  s.day=event.day
  s.index=K.check(events)
 }
 function issue(day,policy='current'){
  const rows=['A','B','C','D'].map((symbol,i)=>({symbol,origin:day,due:next(day,5),category:'A',base:10,
   votes:{A:1},calls:{equal:{p:.75,d:1}},trend:i<2?.1:-.1}))
  const slate={day,recorded:day+'T22:00:00.000Z',...s.report,sources:{A:{day,hash:'A'}},
   rows,policy,dataHash:'data',trainedThrough:'',market:{}}
  s.history=K.history(events,policy)
  append({day,kind:'issue',slate})
  s.issue=events.at(-1)
 }
 function settle(day,origin){
  const outcomes=[0,1,2,3].map(index=>({origin,index,up:index===1?.11:.12,down:.01}))
  append({kind:'settle',day,outcomes})
 }
 function commit(id='A',experiment='trend'){
  const {memory,inbox}=memoryFor(id,all,s)
  const input=packet(id,s,memory,inbox)
  const proposal={agent:id,observation:'Observed',hypothesis:'Test',experiment,category:'A',relation:'above',
   threshold:.5,falsifier:'Reject',lesson:'Review',recipient:id==='A'?'H':'A',question:'Check?'}
  const response={model,elapsedMs:1000,proposal}
  const record=seal(input,response,s,all.filter(r=>r.id===id).at(-1),new Date(s.day+'T22:01:00.000Z'))
  const file=path.join(dir,'rounds',s.day,id,'input.json')
  fs.mkdirSync(path.dirname(file),{recursive:true})
  fs.writeFileSync(file,JSON.stringify(input),{flag:'wx'})
  all.push(record)
  return {record,input,file}
 }
 return {dir,all,s,issue,settle,commit}
}

test('replay uses archived latency and prior memory, scoring only with the current K index',t=>{
 const {dir,all,s,issue,settle,commit}=fixture(t)
 issue(first)
 const {record:latency}=commit('H','latency')
 const {record}=commit()
 assert.equal(latency.trial.summary.measurement,1/3)
 assert.equal(audit(s,all,dir)[1].score.pending,2)
 const due=next(first,5)
 issue(due)
 const {input}=commit()
 assert.equal(input.memory[0].outcome.missing,2)
 assert.equal(input.inbox[0].from,'H')
 // Late settlement is invisible to the preceding issue even on the same day.
 settle(due,first)
 issue(next(due))
 const later=commit()
 assert.equal(later.input.memory[0].outcome.hits,1)
 delete s.board
 const results=audit(s,all,dir)
 assert.equal(results[0].record,latency)
 assert.equal(results[0].score.controlN,0)
 assert.equal(results[1].record,record)
 assert.deepEqual(results[1].score,{n:2,hits:1,missing:0,pending:0,controlN:4,controlHits:3,missed:2})
 assert.equal(results[2].score.pending,2)
 assert.throws(()=>audit(s,all.slice(1),dir),/prior inbox/)
})

test('calibration excludes future settlements and another policy even when maturity precedes issuance',t=>{
 const {dir,all,s,issue,settle,commit}=fixture(t)
 const days=Array.from({length:6},(_,i)=>next(first,i))
 days.forEach((day,i)=>issue(day,i===0?'old':'current'))
 const cut=next(days.at(-1),5)
 for(const day of days.slice(0,5))settle(cut,day)
 issue(cut)
 const {record}=commit('F','calibration')
 assert.equal(record.trial.summary.missing,4)
 settle(cut,days.at(-1))
 issue(next(cut))
 assert.equal(commit('F','calibration').record.trial.summary.selected,4)
 assert.equal(audit(s,all,dir).length,2)
 const leaked=evaluate(record.proposal,s.index.get(cut).map(x=>x.r),K.history(s.events,'current'))
 assert.equal(leaked.picks.length,4)
 assert.throws(()=>audit(s,[sign({...record,trial:leaked})],dir),/Trial replay/)
})

test('rejects changed inputs, altered proposals, chain breaks and records outside the forward window',t=>{
 const {dir,all,s,issue,commit}=fixture(t)
 issue(first)
 const {record,input,file}=commit()
 issue(next(first))
 const second=commit().record
 assert.equal(audit(s,all,dir).length,2)
 assert.throws(()=>audit(s,[second],dir),/role chain/)
 assert.throws(()=>audit(s,[{...record,model:'changed'}],dir),/Changed research record/)
 for(const change of [{model:'other'},{elapsedMs:-1},{liveEnabled:true},{source:second.source},
  {recorded:first+'T21:59:59.999Z'},{recorded:next(first)+'T14:30:00.000Z'},
  {proposal:{...record.proposal,agent:'F'}},{proposal:{...record.proposal,threshold:2}},
  {trial:{...record.trial,picks:[]}}]){
  assert.throws(()=>audit(s,[sign({...record,...change})],dir))
 }
 fs.writeFileSync(file,JSON.stringify({...input,memory:[{day:next(first)}]}))
 assert.throws(()=>audit(s,all,dir),/Changed research input/)
})

test('the K chain and current settlement index are verified independently of the role hashes',t=>{
 const {dir,all,s,issue,commit}=fixture(t)
 issue(first)
 commit()
 s.index.get(first)[0].outcome={up:1,down:0}
 assert.throws(()=>audit(s,all,dir),/Changed settlement index/)
 s.events[0].slate.rows[0].base=1234
 assert.throws(()=>audit(s,all,dir),/Changed ledger/)
})

test('bounded message history is replayed in role order without leaking outcomes to design roles',t=>{
 const {dir,all,s,issue,commit}=fixture(t)
 for(let i=0;i<7;i++){
  issue(next(first,i))
  commit('H','coverage')
  const {input}=commit('B','trend')
  assert.equal(input.memory.length,Math.min(5,i))
  assert(input.memory.every(m=>!Object.hasOwn(m,'outcome')))
  const {input:other}=commit()
  assert.equal(other.inbox.length,i?2:0)
  if(i)assert(other.inbox.every(q=>q.day===next(first,i-1)))
  // records() reads in canonical role order before the next round starts.
  all.sort((a,b)=>a.day.localeCompare(b.day)||a.id.localeCompare(b.id))
 }
 assert.equal(audit(s,all,dir).length,21)
})

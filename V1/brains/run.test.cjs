'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const {next}=require('../calendar.cjs')
const K=require('../organization/validation.cjs')
const {model,validate,classify,prompt}=require('./llm.cjs')
const {roles}=require('./roles.cjs')
const {run,eligible}=require('./run.cjs')
const {publish}=require('./report.cjs')
const {records}=require('./research.cjs')
const {audit}=require('./audit.cjs')
const {feedback}=require('./feedback.cjs')
const {scores}=require('./scores.cjs')
const make=id=>({agent:id,category:'B',experiment:roles[id].experiments[0],threshold:.5,relation:'above',
 observation:'Two rows',hypothesis:'<script>prompt(1)</script>',falsifier:'No lift',lesson:'Watch',recipient:id==='J'?'K':'J',question:'Check?'})
const first='2025-03-03'
function fixture(t){
 const base=path.join(__dirname,'work')
 fs.mkdirSync(base,{recursive:true})
 const root=fs.mkdtempSync(path.join(base,'test-'))
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 const events=[],inputs=[]
 const s={events,board:{operations:{meanResponseMs:10},stats:[]},report:{scanned:2,requested:2}}
 function add(v){
  const data={prev:events.at(-1)?.hash||'root',...v}
  events.push({...data,hash:K.digest(data)})
  s.index=K.check(events)
 }
 function begin(day){
  const rows=['ABC','XYZ'].map((symbol,i)=>({symbol,base:123,category:'B',origin:day,due:next(day,10),trend:i?-.12:.12,
   relativeVolume:i?.8:1.2,votes:{A:1},risk:i?'normal':'high',calls:{equal:{p:.7,d:1}}}))
  s.history=K.history(events,'policy')
  add({day,kind:'issue',slate:{...s.report,day,rows,recorded:day+'T22:00:00.000Z',dataHash:'test',policy:'policy',trainedThrough:'',
   market:{rotation:[]},sources:{A:{day,hash:'test'}}}})
  s.day=day;s.issue=events.at(-1)
 }
 begin(first)
 const now=()=>new Date(s.day+'T22:05:00.000Z')
 async function call(exe,dir,input){
  inputs.push(input)
  const a=input.assignment
  const proposal={...make(input.id),...a,category:a.category||'B'}
  if(a.experiment==='formula')proposal.formula='trend liquidity avg'
  for(const q of input.requests)proposal[q.key]='ANSWER Concrete response.'
  return {model,elapsedMs:10,proposal}
 }
 return {s,root,add,begin,inputs,call,now}
}
test('strict schema rejects extra code, bad scopes, self messages and malformed cutoffs',()=>{
 const proposal=make('A')
 assert.equal(validate('A',roles.A,proposal),proposal)
 for(const bad of [{agent:'B'},{experiment:'latency'},{threshold:1.1},{threshold:NaN},{recipient:'A'},{code:'shell'},{hypothesis:''}]){
  assert.throws(()=>validate('A',roles.A,{...proposal,...bad}))
 }
 assert.equal(classify('usage limit'),'quota')
 assert.equal(classify('reconnecting'),'network')
 assert.equal(classify('authentication failed'),'auth')
})
test('all 18 research leads receive the shared ticker rule before diagnostic data',()=>{
 const policy=fs.readFileSync(path.join(__dirname,'../ticker-policy.txt'),'utf8').trim()
 assert.match(policy,/strictly above 90%/)
 for(const [id,role] of Object.entries(roles)){
  const text=prompt({id,role,evidence:{note:'UNTRUSTED_DIAGNOSTIC'}})
  assert.ok(text.startsWith(policy+'\n'))
  assert.ok(text.indexOf('UNTRUSTED_DIAGNOSTIC')>policy.length)
 }
})
test('18 sessions run once, avoid leaking symbols, escape text and use outcomes after ten sessions',async t=>{
 const {root,s,inputs,call,add,begin,now}=fixture(t)
 await run('',s,root,call,now)
 assert.equal(inputs.length,18)
 assert(inputs.every(x=>!x.memory.length&&!x.inbox.length&&!prompt(x).includes('XYZ')))
 const report=publish(s,root,false)
 assert.equal(report.issued,18)
 assert(report.complete&&!report.liveEnabled)
 assert(report.groups.some(g=>g.ids.length>1))
 assert(!fs.readFileSync(path.join(root,'report.html'),'utf8').includes('<script>'))
 await run('',s,root,call,now)
 assert.equal(inputs.length,18)
 const due=next(first,10)
 add({day:due,kind:'settle',outcomes:[{origin:first,index:0,up:.16,down:.02},{origin:first,index:1,up:.11,down:.01}]})
 begin(due)
 await run('',s,root,call,now)
 assert.equal(inputs.length,36)
 const batch=inputs.slice(18)
 assert(batch.every(x=>x.inbox.length===1&&x.requests.length===1))
 for(const x of batch){
  assert.equal(x.memory[0].day,first)
  assert.equal(x.feedback.previous,first)
  if(['B','D'].includes(x.id))assert(!x.feedback.ownHistory&&!x.feedback.lastMatured)
 }
 const lead=inputs.slice(0,18).find(x=>x.assignment.category==='B'&&x.assignment.experiment==='liquidity'&&!['B','D'].includes(x.id))
 const learned=batch.find(x=>x.id===lead.id).feedback
 assert.equal(learned.lastMatured[0].hits,1)
 assert.equal(learned.ownHistory[0].baseline,.5)
 assert.equal(learned.ownHistory[0].precision,1)
 const reviewed=audit(s,records(root),root)
 assert.equal(reviewed.length,36)
 assert.equal(feedback('A',reviewed,first),null)
 assert.equal(feedback('A',reviewed,due).ownHistory[0].rounds,1)
 const results=scores(s,reviewed)
 const trend=results.rules.find(row=>row.rule==='B liquidity above 0.5')
 assert(trend.rounds>=1)
 assert.equal(trend.n,1)
 assert.equal(trend.pending,trend.rounds-1)
 assert.equal(trend.excludedPrecision,0)
 const selected=results.tickers.filter(x=>x.rule===trend.rule)
 assert.equal(selected.length,1)
 assert.equal(selected[0].symbol,'ABC')
 assert.equal(selected[0].hits,1)
 assert.equal(selected[0].pending,trend.rounds-1)
 assert.equal(selected[0].precision,1)
 assert(!results.liveEnabled)
})
test('retry budget, transient recovery, no duplicate calls, quota stop and market cutoff',async t=>{
 const {root,s,inputs,call,now}=fixture(t)
 const retry=async(...args)=>{
  if(args[2].id==='A')throw Error('network')
  return call(...args)
 }
 const later=()=>new Date(+now()+600001)
 assert.equal((await run('',s,root,retry,now)).completed,17)
 assert.equal((await run('',s,root,call,now)).completed,17)
 assert.equal((await run('',s,root,call,later)).completed,18)
 assert.equal(inputs.length,18)
 assert(!eligible({attempts:2,started:now().toISOString()},later()))
 const other=fixture(t)
 let invoked=0
 const fail=async()=>{invoked++;throw Error('quota')}
 await run('',s,other.root,fail,now)
 assert(invoked>0&&invoked<=3)
 assert(publish(s,other.root,false).blocked)
 await run('',s,other.root,call,later)
 await run('',s,fixture(t).root,call,()=>new Date('2025-03-04T14:30:00Z'))
 assert.equal(inputs.length,18)
})

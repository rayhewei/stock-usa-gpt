'use strict'
// V1-N tests three independent filters, their intersection and an adaptive
// choice. V1-K validates frozen decisions and owns all forward comparisons.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const K=require('../organization/validation.cjs')
const {spec}=require('../categories.cjs')
const {session}=require('../calendar.cjs')
const {eligible,passesScreen}=require('../universe.cjs')
const {magnitude}=require('../gpu-research/magnitude.cjs')
const {exhaustion,levels}=require('../candles/guards.cjs')
const {validCall,series,measure}=require('./cases.cjs')
const strategies={magnitude,exhaustion,levels}
const policy=K.digest(['contest','cases','compare','assign','../gpu-research/magnitude','../candles/guards','../categories']
 .map(f=>fs.readFileSync(path.join(__dirname,f+'.cjs'),'utf8').replaceAll('\r','')))
const key=r=>JSON.stringify([r.source,r.owner,series(r)])
const identity=r=>JSON.stringify([key(r),r.origin])
function decide(details,focus){
 const flags={}
 for(const name of Object.keys(strategies)){
  assert.equal(typeof details[name]?.accept,'boolean')
  flags[name]=details[name].accept
 }
 assert(Object.hasOwn(strategies,focus))
 return {...flags,combined:Object.values(flags).every(Boolean),guided:flags[focus]}
}
function experiment(r,rows,lesson){
 const {h,t,either}=spec(r.category),d=either?0:r.direction
 const i=rows.findIndex(b=>b.date===r.origin)
 assert(i>=0&&rows[i].close===r.base)
 const history=rows.slice(Math.max(0,i-519),i+1)
 const evidence=Object.fromEntries(Object.entries(strategies).map(([k,f])=>[k,f(history,h,d,t)]))
 const focus=lesson?.experiment||'magnitude'
 return {focus,lesson:lesson||null,evidence,flags:decide(evidence,focus),inputHash:K.digest(history)}
}
function index(events){
 const rows=new Map(),blocked=new Map(),frozen=new Set()
 let previous='root',last='',lastTime=''
 for(const e of events){
  const {hash,...body}=e
  assert.equal(hash,K.digest(body),'Changed shadow evidence')
  assert(e.prev===previous&&e.day>=last&&e.at>=lastTime&&e.day===latestAt(e.at)&&e.liveEnabled===false,'Invalid evidence chain or time')
  if(e.kind==='issue'){
   assert(K.clock(e.day,e.at)&&e.policy&&e.rows.length,'Expired or empty paper issue')
   const batch=new Set()
   for(const r of e.rows){
    assert(validCall(r)&&eligible(r.base)&&r.origin===e.day&&r.source!=='replay'&&!rows.has(identity(r)))
    assert(!frozen.has(r.source+'/'+r.owner+'/'+e.day),'Already frozen')
    assert(!blocked.has(key(r))||blocked.get(key(r))<=r.origin,'Overlapping forecasts')
    assert(!r.lesson||r.lesson.due<=r.origin&&r.lesson.origin<r.origin&&r.lesson.experiment===r.focus)
    assert.deepEqual(r.flags,decide(r.evidence,r.focus),'Changed challenger selection')
    rows.set(identity(r),{...r,status:'pending',policy:e.policy})
    blocked.set(key(r),r.due)
    batch.add(r.source+'/'+r.owner+'/'+e.day)
   }
   for(const b of batch)frozen.add(b)
  }else{
   assert(e.kind==='settle')
   for(const {id,o} of e.results){
    const r=rows.get(id)
    assert(r&&r.status==='pending'&&r.due<=e.day,'Premature or duplicate outcome')
    assert([o.up,o.down,o.last].every(Number.isFinite)&&o.hit===K.won(r,o,r.direction))
    r.status=o.hit?'win':'loss';r.outcome=o
   }
  }
  previous=hash;last=e.day;lastTime=e.at
 }
 return {rows,blocked,frozen,last}
}
function latestAt(at){
 const date=new Date(at)
 const ny=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hourCycle:'h23',hour:'2-digit'}).formatToParts(date).map(p=>[p.type,p.value]))
 let day=[ny.year,ny.month,ny.day].join('-')
 const prior=s=>new Date(Date.parse(s)-86400000).toISOString().slice(0,10)
 if(+ny.hour<16)day=prior(day)
 while(!session(day))day=prior(day)
 return day
}
function append(events,day,at,body){
 const e={day,at:at.toISOString(),prev:events.at(-1)?.hash||'root',liveEnabled:false,...body}
 events.push({...e,hash:K.digest(e)})
}
function advance(events,day,candidates,data,learn,now=()=>new Date()){
 const state=index(events),results=[],missing=[],issues=[],seen=new Set()
 assert(day>=state.last&&day===latestAt(now()),'Cannot backdate a research cycle')
 for(const [id,r] of state.rows){
  if(r.status!=='pending'||r.due>day)continue
  const o=measure(r,data(r.symbol))
  if(o.missing)missing.push({id,reason:o.missing})
  else results.push({id,o})
 }
 if(results.length)append(events,day,now(),{kind:'settle',results})
 if(K.clock(day,now()))for(const r of candidates){
  if(r.source==='replay'||r.origin!==day||!eligible(r.base)||state.frozen.has(r.source+'/'+r.owner+'/'+day)||
     state.blocked.get(key(r))>day||seen.has(key(r)))continue
  assert(validCall(r))
  const rows=data(r.symbol)
  if(rows?.at(-1)?.date!==day||rows.at(-1).close!==r.base||!passesScreen(r.base,rows.at(-1).volume))continue
  const decision=experiment(r,rows,learn(r))
  seen.add(key(r));issues.push({...r,...decision})
 }
 const at=now()
 if(issues.length&&K.clock(day,at))append(events,day,at,{kind:'issue',policy,rows:issues})
 const audited=index(events)
 for(const x of missing)audited.rows.get(x.id).status='missing'
 return {rows:[...audited.rows.values()],missing,settled:results.length,chain:events.at(-1)?.hash||'root'}
}
module.exports={advance,index,experiment,decide,identity,policy}

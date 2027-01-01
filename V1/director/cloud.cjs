'use strict'
// Local read-only mirrors. No GitHub token, notification credentials or writes
// to the producer ledgers. Keep the monitor and its matching audit together.
const assert=require('node:assert/strict')
const z=require('node:zlib')
const {read,save,source}=require('./io.cjs')
const {latest,next}=require('../calendar.cjs')
const {spec}=require('../categories.cjs')
const {eligibleAtIssue}=require('../universe.cjs')
const {above90}=require('../qualification.cjs')
const {pass}=require('../supervisor/gate.cjs')
const {digest}=require('../organization/validation.cjs')
const root='https://raw.githubusercontent.com/rayhewei/stock-usa-gpt/refs/heads/codex/'
const files={monitor:'director/work/cloud-monitor.json.gz',ensemble:'director/work/cloud-ensemble.json.gz'}
const max=16*1024*1024
async function download(get,url,signal){
 const res=await get(url,{signal,redirect:'error',cache:'no-store'})
 if(!res.ok)throw Error('HTTP '+res.status)
 const chunks=[]
 let size=0
 for await(const part of res.body){
  size+=part.length
  assert(size<=max,'Mirror response too large')
  chunks.push(part)
 }
 const b=Buffer.concat(chunks)
 return JSON.parse(b[0]===31&&b[1]===139?z.gunzipSync(b,{maxOutputLength:64*1024*1024}):b)
}
const key=(id,c)=>JSON.stringify([id,c])
function check({kind,day,ledger,audit},wanted){
 assert(day===wanted&&ledger.day===day,'Waiting for current close, found '+String(ledger.day).slice(0,10))
 if(kind==='ensemble'){
  assert(ledger.version===1&&Array.isArray(ledger.open)&&ledger.byTicker,'Invalid ensemble')
  return
 }
 assert(kind==='monitor'&&Array.isArray(ledger.entries)&&Array.isArray(ledger.stats),'Invalid monitor')
 assert(audit?.day===day&&Array.isArray(audit.approved)&&Array.isArray(audit.notifications),'Missing matching audit')
 assert.deepEqual(audit.approved,audit.notifications.filter(x=>x.level===2).map(x=>x.alert),'Approval mismatch')
 const stats=new Map(ledger.stats.map(s=>[key(s.id,s.category),s])),seen=new Set()
 for(const {alert:a,level,forward} of audit.notifications){
  assert([1,2].includes(level)&&a?.day===day&&['bull','bear'].includes(a.direction)&&eligibleAtIssue(a.close,day))
  assert(a.n>=5&&above90(a.wins,a.n)&&a.through===next(day,spec(a.category).h),'Invalid historical alert')
  const id=[a.symbol,a.method,a.direction].join('/'),k=key(id,a.category),s=stats.get(k)
  assert(!seen.has(k)&&s&&s.n===forward?.n&&s.wins===forward.wins&&s.origins===forward.dates,'Inconsistent evidence')
  seen.add(k)
  assert(ledger.entries.some(r=>r.id===id&&r.symbol===a.symbol&&r.category===a.category&&r.origin===day&&
   r.due===a.through&&r.base===a.close&&r.status==='pending'&&r.direction===(a.direction==='bull'?1:-1)),
   'Missing same-day forecast')
  if(level===2)assert(Number.isSafeInteger(a.valN)&&a.valN>=10&&Number.isSafeInteger(a.valWins)&&
   a.valWins>0&&a.valWins<=a.valN&&pass(s,ledger.entries),'Invalid forward approval')
 }
}
function verify(snapshot,kind,day){
 const {hash,...body}=snapshot
 assert(hash===digest(body)&&body.kind===kind,'Changed cloud mirror')
 check(body,day)
 return body
}
async function sync({day=latest(),get=fetch,load=f=>read(source(f),null),store=(f,r)=>save(source(f),r)}={}){
 const signal=AbortSignal.timeout(12000)
 async function fetchFile(location){
  // A stale raw CDN entry or one timed-out connection can be retried once
  // via the same repository and branch with the abbreviated ref spelling.
  const first=AbortSignal.any([signal,AbortSignal.timeout(5000)])
  let body
  try{
   body=await download(get,root+location,first)
   if(body.day===day)return body
  }catch(e){if(signal.aborted)throw e}
  try{return await download(get,root.replace('/refs/heads/','/')+location,signal)}
  catch(e){if(body)return body;throw e}
 }
 const results=await Promise.all(Object.keys(files).map(async kind=>{
  let observedDay=null
  try{
   const [ledger,audit]=await Promise.all(kind==='monitor'?
    [fetchFile('v1-h-monitor/monitor.json.gz'),fetchFile('v1-h-monitor/audit.json')]:
    [fetchFile('v1-ensemble-state/ledger.json.gz')])
   if(/^20\d\d-\d\d-\d\d$/.test(ledger?.day))observedDay=ledger.day
   const body={kind,day,ledger,...(kind==='monitor'?{audit}:{})}
   check(body,day)
   const snapshot={...body,hash:digest(body)},file=files[kind],old=load(file)
   assert(!old||old.day<=day,'Refusing stale replacement')
   if(!old||digest(old)!==digest(snapshot))store(file,snapshot)
   return {kind,day,ok:true}
  }catch(e){return {kind,day,ok:false,observedDay,reason:(e.message+' '+(e.cause?.code||'')).trim().slice(0,90)}}
 }))
 return results
}
if(require.main===module)sync().then(results=>{
 // Diagnostic dates only. A stale response never enters the evidence ledger.
 save(source('director/work/cloud-status.json'),results.map(({kind,day,ok,observedDay})=>({kind,day,ok,observedDay:ok?day:observedDay})))
 console.log(JSON.stringify(results))
 if(results.some(r=>!r.ok))process.exitCode=results.some(r=>r.ok)?2:1
})
module.exports={files,sync,verify}

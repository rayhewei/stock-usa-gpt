'use strict'
// Hosted workflows append only encrypted records to independent branches.
// The desktop decrypts with a local key and has no write token.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {directory,sources,check,receipt}=require('./deliveries.cjs')
const {latest}=require('../calendar.cjs')
const {seal,unseal,envelope,readPrivate}=require('./receipt-crypto.cjs')
const read=file=>fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):[]

function append(previous,event,source,publicKey){
 assert(Array.isArray(previous))
 previous.forEach(envelope)
 check([event],source)
 return [...previous,seal(event,previous.length,previous.at(-1),publicKey)]
}
function decrypt(records,source,key){
 assert(Array.isArray(records))
 const events=[]
 for(const [index,record] of records.entries()){
  const event=unseal(record,source,index,records[index-1],key)
  check([event],source)
  const last=events.at(-1)
  if(last?.day===event.day){
   if(event.kind==='empty'||last.hash===event.hash)continue
   assert(last.kind==='empty','Conflicting deliveries for one close')
  }
  events.push(event)
 }
 return check(events,source)
}
function store(events,source,day,dir=directory){
 check(events,source)
 assert(events.length&&events.at(-1).day<=day,'Invalid latest receipt')
 const file=path.join(dir,source+'.json')
 const old=check(read(file),source)
 assert(old.every((e,i)=>e.hash===events[i]?.hash),'Delivery history changed or rolled back')
 if(old.length===events.length)return
 fs.mkdirSync(dir,{recursive:true})
 const tmp=file+'.'+process.pid+'.tmp'
 fs.writeFileSync(tmp,JSON.stringify(events))
 fs.renameSync(tmp,file)
}
async function sync({repo=process.env.V1_RECEIPTS_REPO||'rayhewei/stock-usa-gpt',day=latest(),dir=directory,get=fetch,key=readPrivate()}={}){
 assert(/^[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+$/.test(repo),'Invalid repository')
 const signal=AbortSignal.timeout(11000)
 const results=await Promise.allSettled(sources.map(async source=>{
  const url='https://raw.githubusercontent.com/'+repo+'/refs/heads/codex/v1-receipts-'+source+'/receipts.json'
  const response=await get(url,{signal})
  assert(response.ok,'Receipt history unavailable')
  const body=await response.text()
  assert(body.length<=32*1024*1024,'Receipt history too large')
  store(decrypt(JSON.parse(body),source,key),source,day,dir)
 }))
 return sources.filter((source,i)=>results[i].status==='rejected')
}
if(require.main===module){
 if(process.argv[2]==='append'){
  const previous=read('prior-receipts.json')
  const events=append(previous,read('delivery-receipt.json'),process.argv[3])
  fs.writeFileSync('receipts.json',JSON.stringify(events))
 }else if(process.argv[2]==='quiet-ensemble'){
  // V1-E normally skips the entire sender when it has no alerts.
  const {day,alerts}=read('results/summary.json')
  if(day===latest()&&Array.isArray(alerts)&&!alerts.length&&require('../lab/forward.cjs').canIssue(day)){
   const event=receipt({day,source:'ensemble',items:[]})
   fs.writeFileSync('delivery-receipt.json',JSON.stringify(event),{flag:'wx'})
  }
 }else sync().then(failed=>{
  if(failed.length){
   console.warn('Receipt history unavailable or stale for '+failed.join(', ')+'. Existing local evidence retained.')
   process.exitCode=1
  }
 }).catch(()=>{console.warn('Receipt synchronization unavailable');process.exitCode=1})
}
module.exports={append,decrypt,store,sync}

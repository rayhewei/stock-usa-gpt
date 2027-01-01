'use strict'
// Supply actual T decisions and itemized delivered signals to V1-L.
// Paper controls, abstentions and an approval without a receipt never enter.
const path=require('node:path')
const {read,work,source}=require('./io.cjs')
const {unpack}=require('./trials.cjs')
const {deliveries}=require('./deliveries.cjs')
const ML=require('../ml/ledger.cjs')
const {digest}=require('../organization/validation.cjs')
const assert=require('node:assert/strict')
function calls(day){
 const items=[]
 function add(source,owner,method,r){
  const {symbol,category,direction,origin,base,due}=r
  items.push({source,owner,method,symbol,category,direction,origin,base,due})
 }
 for(const r of deliveries({day,eligible:new Set()}).rows){
  add('delivered/'+r.level,r.owner,r.method,{...r,symbol:r.ticker,direction:r.hint==='bull'?1:-1})
 }
 const events=read(path.join(work,'trials.json.gz'),[])
 for(const r of unpack(events,day).rows){
  for(const filter of r.accept){
   const owner=filter==='S8-feedback'?'L':filter==='adaptive'?'N':['reversal','closeStrength'].includes(filter)?'C':'A'
   add('director/'+filter,owner,JSON.stringify([r.method,r.policy]),r)
  }
 }
 const agreements=read(path.join(work,'agreements.json.gz'),[])
 if(agreements.length){
  const ml=read(source('ml/work/ledger.json.gz')),state=ML.index(ml)
  const learning=read(source('learning/work/ledger.json.gz'),[])
  const {pairs}=require('./evaluate.cjs').trials({day,ml,learning,state,events:agreements})
  for(const {keep,r,peer,policy} of pairs){
   assert(r.origin<=day)
   if(keep)add('director/agreement','J',JSON.stringify([r.method,peer,policy]),r)
  }
 }
 return items
}
// The learning service calls assign() after each new queue segment, keeping
// delivered failures, scanner replay and specialist misses in separate tasks.
function priority(r){
 if(r.source.startsWith('delivered/'))return 0
 if(['monitor','github-monitor'].includes(r.source))return 1
 if(r.source.startsWith('replay'))return 4
 if(r.source.startsWith('challenger/'))return 3
 return 2
}
function rankBatch(b){
 const data=JSON.parse(b.data)
 assert(digest(data)===b.task)
 return Math.min(...data.reasons.map(priority))
}
function triage(open){
 return [...open].sort((a,b)=>rankBatch(a)-rankBatch(b)||a.lastId-b.lastId)
}
module.exports={calls,priority,triage}

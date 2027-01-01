'use strict'
const fs=require('node:fs'),path=require('node:path')
const {rule}=require('./feedback.cjs')
const {next}=require('../calendar.cjs')
const assert=require('node:assert/strict')
const replyKey=hash=>'reply_'+hash.slice(0,16)
function tickets(records,day){
 const ledger=new Map()
 for(const r of records){
  if(r.day>day)continue
  for(const [key,value] of Object.entries(r.proposal)){
   if(!key.startsWith('reply_'))continue
   const q=ledger.get(key)
   assert(q&&q.created<r.day&&q.owner===r.id&&!q.closed,'Invalid question link')
   const answered=value.startsWith('ANSWER ')
   q.replies.push({day:r.day,record:r.hash,answer:value})
   if(answered)q.closed=r.day
  }
  const key=replyKey(r.hash)
  assert(!ledger.has(key),'Duplicate question id')
  ledger.set(key,{key,source:r.hash,from:r.id,owner:r.proposal.recipient,question:r.proposal.question,
   created:r.day,due:next(r.day),closed:null,replies:[]})
 }
 return [...ledger.values()].map(q=>({...q,status:q.closed?'answered':day>q.due?'overdue':q.replies.length?'deferred':'open',
  escalation:!q.closed&&day>q.due?(q.owner==='H'?'O':'H'):null}))
}
function queue(id,prior,day){
 return tickets(prior.filter(r=>r.day<day),day).filter(q=>q.owner===id&&!q.closed)
  .sort((a,b)=>a.replies.length-b.replies.length||a.created.localeCompare(b.created))
  .slice(0,8).map(({key,from,created,question,status})=>({key,from,created,question,status}))
}
function knowledge(s,reviewed){
 const tasks=tickets(reviewed.map(x=>x.record),s.day)
 const entries=reviewed.map(({record:r,score:x})=>{
  const p=r.proposal,summary=r.trial.summary
  const state=summary.diagnosticOnly?'diagnostic':!summary.selected?'empty':
   x.pending?'pending':x.missing||x.controlN!==summary.available?'incomplete':
   x.n===x.controlN?'no separation':
   x.hits*x.controlN>x.controlHits*x.n?'above baseline':x.hits*x.controlN<x.controlHits*x.n?'below baseline':'tied'
  return {day:r.day,role:r.id,reference:r.hash,category:p.category,method:rule(p),hypothesis:p.hypothesis,
   rejection:p.falsifier,lesson:p.lesson,state,score:x}
 })
 const count=key=>tasks.filter(q=>q.status===key).length
 return {day:s.day,liveEnabled:false,summary:{questions:tasks.length,answered:count('answered'),
  open:count('open'),deferred:count('deferred'),overdue:count('overdue')},tasks,entries}
}
function search(db,terms){
 const match=o=>terms.every(term=>JSON.stringify(o).toLowerCase().includes(term.toLowerCase()))
 return {entries:db.entries.filter(match),tasks:db.tasks.filter(match)}
}
if(require.main===module){
 const db=JSON.parse(fs.readFileSync(path.join(__dirname,'work','knowledge.json')))
 const found=search(db,process.argv.slice(2))
 console.log(JSON.stringify({entries:found.entries.slice(-30),tasks:found.tasks.slice(-30)},null,2))
}
module.exports={tickets,queue,knowledge,search,replyKey}

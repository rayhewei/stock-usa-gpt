'use strict'
const path=require('node:path'),fs=require('node:fs')
const {clock,check,digest}=require('../organization/validation.cjs')
const {feedback}=require('./feedback.cjs')
const {roles}=require('./roles.cjs')
const {work,optional,write,snapshot,packet,seal,records,memoryFor}=require('./research.cjs')
const {invoke}=require('./llm.cjs')
const {plan,critique,core}=require('./strategy.cjs')
const {queue:requests}=require('./knowledge.cjs')
const paused=()=>['PAUSE','../board/PAUSE'].some(f=>fs.existsSync(path.join(__dirname,f)))
const hardStop=new Set(['quota','auth','model error'])
const time=()=>new Date().toISOString()
function eligible(status,now){
 if(!status)return true
 return status.attempts<2&&!hardStop.has(status.error)&&now-Date.parse(status.started)>=600000
}
async function run(exe,s,root=work,call=invoke,now=()=>new Date()){
 const all=records(root)
 const reviewed=all.length?require('./audit.cjs').audit(s,all,root):[]
 const origin={...s,index:check(s.events.slice(0,s.events.indexOf(s.issue)))}
 for(const item of reviewed)if(item.record.day<s.day){
  item.score=require('./research.cjs').outcome(item.record,origin.index,s.day)
 }
 const round=path.join(root,'rounds',s.day)
 const ids=Object.keys(roles)
 const has=id=>all.some(r=>r.day===s.day&&r.id===id)
 const queued=ids.filter(id=>!has(id))
 const director=require('./director.cjs').prepare(round,s.day,root)
 const schedule=plan(s.day,all,director)
 const queue=queued.filter(id=>core.includes(id))
 const currentRecords=all.filter(r=>r.day===s.day)
 const current=id=>optional(path.join(round,id,'status.json'))
 let stopped=queued.some(id=>hardStop.has(current(id)?.error))
 let failures=0,completed=ids.length-queued.length
 async function worker(){
  while(!stopped&&queue.length&&failures<3&&!paused()&&clock(s.day,now())){
   const id=queue.shift(),dir=path.join(round,id)
   const status=path.join(dir,'status.json'),inputFile=path.join(dir,'input.json')
   const old=current(id),cached=optional(path.join(dir,'result.json'))
   if(old?.state==='issued')throw Error('Missing issued record for '+id)
   if(!cached&&!eligible(old,now()))continue
   const {memory,inbox}=memoryFor(id,all,origin)
   const previous=all.filter(r=>r.id===id).at(-1)
   const prepared=packet(id,s,memory,inbox)
   if(director){
    const brief=director.roles[id]
    prepared.evidence.director={hash:director.hash,objective:brief.objective,category:brief.category||null}
   }
   if(root===work){
    const review=require('../learning/assign.cjs').inbox(id,s.day)
    if(review){
     prepared.failureReview=review
     const focus=director?.roles[id]
     if(focus?.task===review.task&&focus.focus?.length&&!['B','D'].includes(id)){
      prepared.evidence.director.priorityFailures=focus.focus
     }
     const findings=optional(path.join(__dirname,'../learning/work/findings.json'))?.[review.task]
     if(findings)prepared.evidence.failureDiagnostics={...findings,scope:'Misses only. A skip can also discard winners. No estimate of lift.'}
    }
   }
   if(id==='I'&&root===work){
    const feedbackFile=path.join(__dirname,'../vision/specialists/report.cjs')
    if(fs.existsSync(feedbackFile)){
     try{
      const lessons=require(feedbackFile).feedback(s.day)
      if(lessons)prepared.evidence.priorVisionSpecialists=lessons
     }catch{console.warn('V1-I specialist handoff failed validation. Parent research remains independent.')}
    }
   }
   if(s.incidents)prepared.evidence.incidents=s.incidents.filter(x=>id==='H'||x.owner===id||x.secondary===id)
   prepared.assignment=schedule.assignments[id]
   prepared.requests=requests(id,all,s.day)
   if(id==='P')prepared.evidence.quality=s.quality?.summary||{status:'unavailable'}
   if(id==='Q'||id==='R')prepared.review=critique(currentRecords)
   if(id==='Q'||id==='H')prepared.evidence.strategy={priority:schedule.priority,priorDistinct:schedule.priorDistinct,load:schedule.load}
   const learning=feedback(id,reviewed,s.day)
   if(learning)prepared.feedback=learning
   const saved=optional(inputFile)
   if(!saved)write(inputFile,prepared,true)
   const input=saved||prepared
   if(digest(input)!==(old?.inputHash||digest(prepared))||old?.source&&old.source!==s.issue.hash)throw Error('Changed research input for '+id)
   const progress={id,day:s.day,inputHash:digest(input),source:s.issue.hash,started:now().toISOString(),attempts:(old?.attempts||0)+(cached?0:1)}
   write(status,{...progress,state:'working'})
   console.log(time(),id,'starting',progress.attempts)
   let response=cached
   if(!response){
    try{response=await call(exe,dir,input)}
    catch(e){
     const error=['quota','auth','network','timeout','model error'].includes(e.message)?e.message:'invalid response'
     write(status,{...progress,finished:time(),state:'failed',error})
     console.error(time(),id,error)
     failures++
     if(hardStop.has(error))stopped=true
     continue
    }
    write(path.join(dir,'result.json'),response,true)
   }
   if(!clock(s.day,now())||paused())return
   const record=seal(input,response,s,previous,now())
   write(path.join(dir,'record.json'),record,true)
   write(status,{...progress,finished:time(),state:'issued',hash:record.hash})
   currentRecords.push(record)
   completed++
   console.log(time(),id,record.proposal.experiment,record.trial.summary.selected)
  }
 }
 async function phase(){
  const jobs=await Promise.allSettled(Array.from({length:3},worker))
  const err=jobs.find(j=>j.status==='rejected')
  if(err)throw err.reason
 }
 await phase()
 if(!stopped&&failures<3){
  queue.push(...queued.filter(id=>!core.includes(id)))
  await phase()
 }
 return {completed,stopped,failures}
}
async function main(){
 if(paused())return
 const exe=process.argv[2]
 if(!exe||!fs.existsSync(exe))throw Error('Codex executable unavailable')
 const s=snapshot()
 if(clock(s.day,new Date())){
  try{await require('./prepare.cjs').prepare(s)}
  catch(e){console.warn('V1-P using previously verified local evidence',e.code||'unavailable')}
 }
 s.quality=require('./quality.cjs').quality(s)
 const health=optional(path.join(__dirname,'../supervisor/private/local.json'))
 if(health?.day===s.day&&Array.isArray(health.incidentAssignments)){
  s.incidents=health.incidentAssignments.filter(x=>x.status==='active').map(({key,owner,secondary,action,episodes})=>
   ({key,owner,secondary,action,episodes}))
 }
 try{console.log(await run(exe,s))}
 finally{require('./report.cjs').publish(s)}
}
if(require.main===module)main().catch(e=>{console.error(e.message.slice(0,180));process.exitCode=1})
module.exports={run,eligible,hardStop,paused}

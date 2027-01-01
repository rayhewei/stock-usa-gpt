'use strict'
const path=require('node:path')
const {work,optional,records,write,snapshot}=require('./research.cjs')
const {roles}=require('./roles.cjs')
const {model}=require('./llm.cjs')
const {hardStop}=require('./run.cjs')
const {clock}=require('../organization/validation.cjs')
const {groups,totals}=require('./feedback.cjs')
const {html}=require('./render.cjs')
const {scores}=require('./scores.cjs')
const fs=require('node:fs')
const {next}=require('../calendar.cjs')
const {spec}=require('../categories.cjs')
function describe(r){
 const p=r.proposal
 return {day:r.day,recorded:r.recorded,model:r.model,hash:r.hash,proposal:p,trial:r.trial.summary}
}
function publish(s,root=work,publishBoard=true){
 const {day}=s,all=records(root)
 const reviewed=all.length?require('./audit.cjs').audit(s,all,root):[]
 const evaluated=scores(s,reviewed)
 const contribution=require('./contribution.cjs').contribution(s,reviewed)
 const notebook=require('./knowledge.cjs').knowledge(s,reviewed)
 const {plan,critique}=require('./strategy.cjs')
 const strategy=plan(day,all,require('./director.cjs').load(path.join(root,'rounds',day),day))
 const currentRecords=all.filter(r=>r.day===day)
 const review=critique(currentRecords)
 const {next:nextSession}=require('../calendar.cjs')
 const nextPlan=plan(nextSession(day),all)
 const quality=s.quality||(root===work?require('./quality.cjs').quality(s):null)
 if(quality)write(path.join(root,'quality.json'),quality)
 write(path.join(root,'contribution.json'),contribution)
 write(path.join(root,'knowledge.json'),notebook)
 const memoryPath=path.join(root,'knowledge.html'),draft=memoryPath+'.'+process.pid+'.tmp'
 fs.writeFileSync(draft,require('./notebook.cjs').notebook(notebook))
 fs.renameSync(draft,memoryPath)
 const assigned=currentRecords.filter(r=>r.id&&optional(path.join(root,'rounds',day,r.id,'input.json'))?.assignment).map(r=>r.id)
 write(path.join(root,'strategy.json'),{day,assigned,assignments:Object.fromEntries(assigned.map(id=>[id,strategy.assignments[id]])),nextPlan,liveEnabled:false})
 write(path.join(root,'critique.json'),{day,review,critic:currentRecords.find(r=>r.id==='R')?.proposal||null,liveEnabled:false})
 write(path.join(root,'scores.json'),evaluated)
 const agents=[]
 for(const id of Object.keys(roles)){
  const own=reviewed.filter(x=>x.record.id===id)
  const current=own.find(x=>x.record.day===day)
  const detail=optional(path.join(root,'rounds',day,id,'status.json'))
  const status=current?'issued':detail?.state||'waiting'
  const rounds=own.map(({record,score})=>({...describe(record),score}))
  const incoming=reviewed.filter(x=>x.record.proposal.recipient===id).map(({record:r})=>({day:r.day,from:r.id,question:r.proposal.question}))
  write(path.join(root,'memory',id+'.json'),{id,day,rounds,incoming})
  agents.push({id,name:roles[id].name,status,attempts:detail?.attempts||0,error:current?null:detail?.error||null,
   completed:rounds.length,incoming:incoming.filter(x=>x.day===day).length,history:totals(own),
   current:current?{...describe(current.record),score:current.score}:null})
 }
 if(publishBoard&&reviewed.length)require('./share.cjs').share(s,reviewed)
 const issued=agents.filter(a=>a.current)
 const complete=issued.length===agents.length
 const todo=agents.filter(a=>!a.current)
 const blocked=!complete&&(!clock(day,new Date())||todo.some(a=>hardStop.has(a.error))||todo.every(a=>a.attempts>=2))
 const report={day,updated:new Date().toISOString(),model,source:s.issue.hash,complete,blocked,
  quality:quality?.summary,requests:notebook.summary,assigned,priority:nextPlan.priority,allocation:nextPlan.load,
  sourceComparisons:contribution.sources.length,roleComparisons:contribution.roles.length,duplicateGroups:review.duplicateGroups,
  groups:groups(all.filter(r=>r.day===day)).map(g=>({...g,due:next(day,spec(g.category).h)})),
  rules:evaluated.rules,
  issued:issued.length,total:agents.length,diagnostics:issued.filter(a=>a.current.trial.diagnosticOnly).length,
  paper:issued.filter(a=>a.current.trial.selected>0).length,liveEnabled:false,agents}
 const dst=path.join(root,'report.html'),temp=dst+'.'+process.pid+'.tmp'
 const organization=require('./organization.cjs').view(report,nextPlan,review,contribution,notebook,quality)
 fs.writeFileSync(temp,html(report,organization))
 fs.renameSync(temp,dst)
 write(path.join(root,'report.json'),report)
 return report
}
if(require.main===module){
 const r=publish(snapshot())
 console.log(r.day,r.issued,'of',r.total,'with',r.paper,'nonempty paper filters,',r.diagnostics,'diagnostics')
}
module.exports={publish}

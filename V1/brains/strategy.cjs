'use strict'
const {roles}=require('./roles.cjs')
const {rule,groups}=require('./feedback.cjs')
const {digest}=require('../organization/validation.cjs')
const ids=Object.keys(roles)
const core=ids.filter(id=>!['P','Q','R'].includes(id))
function plan(day,all,director=null){
 const past=all.filter(r=>r.day<day)
 const byDay=[...new Set(past.map(r=>r.day))].sort()
 const prior=past.filter(r=>r.day===byDay.at(-1))
 const lastQ=past.filter(r=>r.id==='Q').at(-1)
 const recent=past.filter(r=>byDay.slice(-5).includes(r.day))
 const categories=['A','B','C']
 const counts=Object.fromEntries(categories.map(c=>[c,groups(prior).filter(g=>g.category===c).length]))
 const priority=lastQ?.proposal.category||categories.slice().sort((a,b)=>counts[a]-counts[b])[0]
 const turn=byDay.length
 // Reserve three different formula contests, rotating the model designers.
 // The other roles get disjoint (feature, category) assignments.
 const rotation=['B','D','N']
 const formulaIds=['R',rotation[turn%3],rotation[(turn+1)%3]]
 const assignments={},used=new Set()
 const load={A:0,B:0,C:0}
 const reserve=(id,experiment,category)=>{
  const i=ids.indexOf(id)
  const recipient=ids[(i+1+turn%(ids.length-1))%ids.length]
  assignments[id]={experiment,category,recipient}
  if(category){used.add(category+'/'+experiment);load[category]++}
 }
 reserve('P','rejections',null)
 reserve('Q','coverage',null)
 const order=[priority,...categories.filter(c=>c!==priority)]
 formulaIds.forEach((id,i)=>reserve(id,'formula',order[i]))
 const available=id=>roles[id].experiments.filter(e=>!['coverage','latency','formula','calibration','stress'].includes(e))
 const pending=core.filter(id=>!assignments[id]).sort((a,b)=>available(a).length-available(b).length)
 // Resolve the constrained roles first. Avoid assigning a constant stress
 // feature or an untrained calibration bin as a standalone selection test.
 function assign(index){
  if(index===pending.length)return true
  const id=pending[index],choices=[]
  for(const e of available(id))for(const c of categories){
   const key=c+'/'+e
   if(used.has(key))continue
   const same=recent.filter(r=>r.proposal.category===c&&r.proposal.experiment===e)
   // T can bias resource allocation without changing Q's priority, role
   // mandates, blind design briefs or the separate R formula contest.
   const focus=director?.day===day&&director.roles[id]?.category===c?-5:0
   const weight=load[c]*4+(c===priority?-2:0)+same.length+same.filter(r=>r.id===id).length*3+focus
   choices.push({e,c,key,weight,tie:digest([day,id,key])})
  }
  choices.sort((a,b)=>a.weight-b.weight||a.tie.localeCompare(b.tie))
  for(const {e,c,key} of choices){
   reserve(id,e,c)
   if(assign(index+1))return true
   used.delete(key);load[c]--;delete assignments[id]
  }
  return false
 }
 if(!assign(0))throw Error('No nonoverlapping assignment available')
 return {day,priority,priorityFrom:lastQ?.day||'initial coverage',priorDistinct:counts,load,assignments}
}
function critique(records){
 const current=records.filter(r=>core.includes(r.id)).sort((a,b)=>a.id.localeCompare(b.id))
 const cohorts=groups(current)
 const docket=current.map(r=>{
  const {selected,eligible,available,diagnosticOnly}=r.trial.summary
  const peer=cohorts.find(x=>x.ids.includes(r.id))?.ids.filter(id=>id!==r.id)||[]
  const flags=[]
  if(peer.length)flags.push('identical selection')
  if(!diagnosticOnly){
   if(selected<20)flags.push('small selection')
   if(eligible<available)flags.push('incomplete feature')
   if(eligible&&selected/eligible>.9)flags.push('weak separation')
   if(!selected||selected===eligible)flags.push('one-sided test')
  }
  return {id:r.id,hash:r.hash,rule:rule(r.proposal),selected,eligible,available,peer,flags,
   hypothesis:r.proposal.hypothesis.slice(0,350),reject:r.proposal.falsifier.slice(0,250)}
 })
 return {docket,distinct:cohorts.length,duplicateGroups:cohorts.filter(x=>x.ids.length>1).length,
  unissued:core.filter(id=>!current.some(r=>r.id===id))}
}
module.exports={plan,critique,core}

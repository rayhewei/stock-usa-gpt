'use strict'
const {digest}=require('../organization/validation.cjs')
const rule=p=>[p.category,p.experiment,...(p.formula?['('+p.formula+')']:[]),p.relation,p.threshold].join(' ')
function groups(current){
 const groups=new Map()
 for(const r of current){
  if(!r.trial.picks.length)continue
  // Group by actual selections. Different numeric cutoffs can produce the same cohort.
  const key=digest([r.day,r.proposal.category,r.trial.picks])
  if(!groups.has(key))groups.set(key,{category:r.proposal.category,count:r.trial.picks.length,ids:[],rules:[]})
  const g=groups.get(key)
  g.ids.push(r.id)
  if(!g.rules.includes(rule(r.proposal)))g.rules.push(rule(r.proposal))
 }
 return [...groups.values()]
}
// Scores describe changing selection policies, not an independent sample of trades.
function totals(reviewed){
 const rows=new Map()
 for(const {record:r,score:s} of reviewed){
  if(r.trial.summary.diagnosticOnly)continue
  const key=r.proposal.category
  if(!rows.has(key))rows.set(key,{category:key,rounds:0,originsSettled:0,n:0,hits:0,pending:0,missing:0,controlN:0,controlHits:0,missed:0})
  const row=rows.get(key)
  row.rounds++
  if(s.n)row.originsSettled++
  for(const k of ['n','hits','pending','missing','controlN','controlHits','missed'])row[k]+=s[k]
 }
 return [...rows.values()].map(r=>({...r,precision:r.n?r.hits/r.n:null,baseline:r.controlN?r.controlHits/r.controlN:null,
  coverage:r.controlN?r.n/r.controlN:null}))
}
// An exact rule receives one observation per origin and symbol, even if
// multiple language model sessions proposed it independently.
function methods(reviewed){
 const buckets=new Map()
 for(const item of reviewed){
  const r=item.record
  if(r.trial.summary.diagnosticOnly)continue
  const name=rule(r.proposal)
  if(!buckets.has(name))buckets.set(name,new Map())
  buckets.get(name).set(r.day,item)
 }
 return Array.from(buckets,([name,dates])=>{
  const items=[...dates.values()]
  const stats=totals(items)[0]
  const excluded=stats.controlN-stats.n
  return {rule:name,last:items.at(-1).record.day,...stats,excluded,
   excludedPrecision:excluded?stats.missed/excluded:null}
 })
}
function feedback(id,reviewed,day){
 const prior=reviewed.filter(x=>x.record.day<day)
 if(!prior.length)return null
 const previous=prior.at(-1).record.day
 const recent=prior.map(x=>x.record).filter(r=>r.day===previous)
 const own=prior.filter(x=>x.record.id===id)
 const result={previous,priorCohorts:groups(recent)}
 if(!['B','D'].includes(id)){
  result.ownHistory=totals(own)
  result.lastMatured=own.filter(x=>x.score.controlN>0).slice(-5).map(({record:r,score:s})=>({day:r.day,rule:rule(r.proposal),...s}))
  const shared=['H','K','L','N','O','Q','R'].includes(id)
  result.matureRules=methods(shared?prior:own).filter(m=>m.n>0).sort((a,b)=>b.last.localeCompare(a.last))
   .slice(0,shared?10:5).map(({rule,originsSettled,n,hits,controlN,controlHits,missed,missing})=>
    ({rule,originsSettled,n,hits,controlN,controlHits,missed,missing}))
  result.ruleScope=shared?'all roles, deduplicated by rule and date':'own'
 }
 return result
}
module.exports={groups,totals,feedback,rule,methods}

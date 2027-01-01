'use strict'
// V1-K attribution. Inputs have already passed snapshot and audit. This module
// never reads current prices, trains a model, publishes alerts or changes votes.
const K=require('../organization/validation.cjs')
const AI=require('../organization/intelligence.cjs')
const ratio=(hits,n)=>n?hits/n:null
const side=(row,d)=>d&&row.category==='C'?2:d

function start(groups,policy,id,category){
 const key=JSON.stringify([policy,id,category])
 if(!groups.has(key))groups.set(key,{policy,id,category,origins:0,panel:0,panelN:0,panelMissing:0,panelPending:0,
  selected:0,n:0,hits:0,pending:0,missing:0,baselineSelected:0,baselineN:0,baselineHits:0,baselinePending:0,baselineMissing:0,
  added:0,addedN:0,addedHits:0,removed:0,removedN:0,removedHits:0,flipped:0,flippedN:0,flippedHits:0,flippedBaselineHits:0,
  matched:0,matchedN:0,matchedHits:0,matchedBaselineHits:0,gainedWins:0,missedWins:0})
 const result=groups.get(key)
 result.origins++
 return result
}

function compare(g,{r,o,pending},d,b){
 g.panel++
 if(d)g.selected++
 if(b)g.baselineSelected++
 const flipped=d&&b&&side(r,d)!==side(r,b)
 if(d&&b){
  g.matched++
  if(flipped)g.flipped++
 }else if(d)g.added++
 else if(b)g.removed++
 if(!o){
  if(pending){
   g.panelPending++
   if(d)g.pending++
   if(b)g.baselinePending++
  }else{
   g.panelMissing++
   if(d)g.missing++
   if(b)g.baselineMissing++
  }
  return
 }
 g.panelN++
 const hit=Number(Boolean(d)&&K.won(r,o,d)),base=Number(Boolean(b)&&K.won(r,o,b))
 if(d){g.n++;g.hits+=hit}
 if(b){g.baselineN++;g.baselineHits+=base}
 if(d&&b){
  g.matchedN++;g.matchedHits+=hit;g.matchedBaselineHits+=base
  if(flipped){g.flippedN++;g.flippedHits+=hit;g.flippedBaselineHits+=base}
 }else if(d){g.addedN++;g.addedHits+=hit}
 else if(b){g.removedN++;g.removedHits+=base}
 if(hit>base)g.gainedWins++
 if(base>hit)g.missedWins++
}

function finish(g){
 const result={...g,coverage:ratio(g.selected,g.panel),baselineCoverage:ratio(g.baselineSelected,g.panel),
  precision:ratio(g.hits,g.n),baselinePrecision:ratio(g.baselineHits,g.baselineN),
  matchedDelta:ratio(g.matchedHits-g.matchedBaselineHits,g.matchedN)}
 if('unique' in g){
  result.uniquePrecision=ratio(g.uniqueHits,g.uniqueN)
  result.overlapPrecision=ratio(g.hits-g.uniqueHits,g.n-g.uniqueN)
  result.otherRolesPrecision=ratio(g.otherRolesHits,g.otherRolesN)
  result.unionPrecision=ratio(g.otherRolesHits+g.uniqueHits,g.otherRolesN+g.uniqueN)
 }
 return result
}

// J uses additive hit and agreement counts. Merge only settlements already
// encountered in ledger order, including those immediately before an issue.
function learn(learned,origins,event){
 const batches=new Map()
 for(const o of event.outcomes){
  const slate=origins.get(o.origin),r=slate?.rows[o.index]
  if(!r||r.due>event.day)continue
  if(!batches.has(slate.policy))batches.set(slate.policy,[])
  batches.get(slate.policy).push({r,o})
 }
 for(const [policy,batch] of batches){
  const delta=AI.knowledge(batch),prior=learned.get(policy)
  if(!prior){learned.set(policy,delta);continue}
  for(const name of ['table','pairs'])for(const [key,counts] of delta[name]){
   const existing=prior[name].get(key)
   if(existing){existing[0]+=counts[0];existing[1]+=counts[1]}
   else prior[name].set(key,counts)
  }
 }
}

function replayJ(slate,knowledge,panels,sources,skipped){
 const {day,policy,rows}=slate,population=slate.evolution?.population
 if(!Array.isArray(population)){
  skipped.push({day,policy,reason:'No frozen J configuration'})
  return
 }
 // Historical versions can have different voting logic. Compare only on
 // origins where the unmodified replay reproduces the actual frozen J calls.
 const fresh=AI.combine(rows.map(r=>({...r})),knowledge,population)
 if(fresh.some(({calls},i)=>calls.J?.d!==rows[i].calls.J?.d||calls.J?.p!==rows[i].calls.J?.p)){
  skipped.push({day,policy,reason:'Frozen J calls could not be reproduced'})
  return
 }
 for(const [category,panel] of panels){
  for(const id of AI.peers){
   const voted=panel.filter(({r})=>Object.hasOwn(r.votes,id))
   if(!voted.length)continue
   const g=start(sources,policy,id,category)
   g.votes=(g.votes||0)+voted.length
   // Keep the full original category panel, including unchanged calls and
   // abstentions. Never fall back to equal voting when J abstains.
   for(const item of panel){
    const {r}=item,full=r.calls.J?.d
    let without=full
    if(Object.hasOwn(r.votes,id)){
     const votes={...r.votes}
     delete votes[id]
     without=Object.keys(votes).length<2?undefined:AI.combine([{...r,votes}],knowledge,population)[0].calls.J?.d
    }
    compare(g,item,full,without)
   }
  }
 }
}

function paper(policy,panels,records,roles){
 for(const [category,panel] of panels){
  const sets=new Map(),counts=new Map()
  for(const r of records){
   if(r.trial.summary.diagnosticOnly||r.proposal.category!==category)continue
   sets.set(r.id,new Map(r.trial.picks.map(p=>[p.symbol,p.direction])))
  }
  for(const picks of sets.values())for(const symbol of picks.keys())counts.set(symbol,(counts.get(symbol)||0)+1)
  for(const [id,picks] of sets){
   const g=start(roles,policy,id,category)
   if(g.origins===1)Object.assign(g,{unique:0,overlap:0,uniqueN:0,uniqueHits:0,uniqueMissing:0,uniquePending:0,
    otherRolesN:0,otherRolesHits:0})
   for(const item of panel){
    const {r,o,pending}=item,d=picks.get(r.symbol),base=(r.calls.J||r.calls.equal).d
    compare(g,item,d,base)
    // Audited trials only filter J/equal calls. A peer selecting the same
    // symbol always selects the same event, including either direction for C.
    const peer=counts.get(r.symbol)>Number(Boolean(d))
    if(peer&&o){g.otherRolesN++;g.otherRolesHits+=Number(K.won(r,o,base))}
    if(!d)continue
    if(peer){g.overlap++;continue}
    g.unique++
    if(o){g.uniqueN++;g.uniqueHits+=Number(K.won(r,o,d))}
    else if(pending)g.uniquePending++
    else g.uniqueMissing++
   }
  }
 }
}

function contribution(s,reviewed=[]){
 const sources=new Map(),roles=new Map(),skipped=[],origins=new Map(),learned=new Map(),rounds=new Map()
 // A historical as-of view must not use today's repairs to previously missing
 // outcomes. Normal snapshots already have an audited index as of s.day.
 const index=s.index&&s.events.at(-1)?.day<=s.day?s.index:K.check(s.events.filter(e=>e.day<=s.day))
 for(const {record} of reviewed){
  if(!rounds.has(record.day))rounds.set(record.day,[])
  rounds.get(record.day).push(record)
 }
 for(const event of s.events){
  const {day,slate}=event
  if(day>s.day)break
  if(event.kind==='settle'){learn(learned,origins,event);continue}
  origins.set(day,slate)
  const panels=new Map(),items=index.get(day)
  slate.rows.forEach((r,i)=>{
   if(!panels.has(r.category))panels.set(r.category,[])
   const pending=r.due>s.day
   panels.get(r.category).push({r,pending,o:pending?undefined:items?.[i]?.outcome})
  })
  replayJ(slate,learned.get(slate.policy)||AI.knowledge([]),panels,sources,skipped)
  paper(slate.policy,panels,rounds.get(day)||[],roles)
 }
 return {day:s.day,liveEnabled:false,sources:Array.from(sources.values(),finish),roles:Array.from(roles.values(),finish),skipped,
  notes:[
   'Descriptive paper results only. Origins and symbols can overlap. No significance, causal effect or eligibility is inferred.',
   'Sources compare full J with the same frozen panel without one source vote, on dates it voted in that category. Prior knowledge and downstream votes stay fixed.',
   'Roles compare each filter with J or equal voting on the same panel. Unique means no other issued paper role selected that event. Diagnostic proposals are excluded.',
   'Coverage counts issued calls. Precision uses settled calls. Matched delta compares hits only where both called the same event and it settled. Category X ignores side hints.',
   'Added, removed and flipped describe decisions relative to the baseline. Gained and missed wins include changes in coverage and direction.'
  ]}
}
module.exports={contribution}

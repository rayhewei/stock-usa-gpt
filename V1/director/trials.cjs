'use strict'
// Freeze discovery filters and specialist-specific S8 corrections as paper
// experiments. No raw ML score or prior ledger is edited by the director.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs')
const {work,read,save,source}=require('./io.cjs')
const {version,names,key}=require('./discover.cjs')
const {clock,digest}=require('../organization/validation.cjs')
const {spec}=require('../categories.cjs')
const {next,latest}=require('../calendar.cjs')
const {index}=require('../ml/ledger.cjs')
const {measure}=require('../learning/cases.cjs')
const {prices}=require('../learning/scanner.cjs')
const {compare}=require('../ml/compare.cjs')
const policy=digest([version,fs.readFileSync(__filename,'utf8').replaceAll('\r','')])
const variants=[...names,'adaptive']
function corrected(rows,day,eligible,closes){
 const series=new Map(),proposals=[]
 for(const r of rows){
  if(r.kind!=='agent'||!eligible.has(r.symbol))continue
  const id=JSON.stringify([key(r),r.policy])
  if(!series.has(id))series.set(id,{n:0,losses:0,residual:0})
  const prev=series.get(id)
  if(r.outcome&&r.due<=day&&r.settled<=day){
   prev.n++;prev.losses+=Number(!r.outcome.hit)
   prev.residual+=Number(r.outcome.hit)-r.prob
  }
  if(r.origin!==day||closes.get(r.symbol)!==r.base)continue
  // Shrink feedback toward zero with ten pseudo-observations. Include wins
  // and misses from this exact specialist and policy, never peer labels.
  const probability=Math.max(0,Math.min(1,r.prob+prev.residual/(prev.n+10)))
  const {symbol,category,direction,origin,due,base,method}=r
  proposals.push({symbol,category,direction,origin,due,base,method:method+'/'+r.policy,
   prior:{...prev},raw:r.prob,probability,accept:probability>=.4?['S8-feedback']:[]})
 }
 return proposals
}
function unpack(events,day){
 const frozen=new Set(),after=new Map(),rows=[]
 let prev='root',last=''
 for(const event of events){
  const {hash,...body}=event
  const {origin,recorded,lane,controls,policy:stamp}=body
  const batch=lane+'/'+origin
  assert(hash===digest(body)&&body.prev===prev&&body.liveEnabled===false&&stamp,'Changed director evidence')
  assert(!frozen.has(batch)&&clock(origin,recorded)&&origin<=day&&recorded>=last&&
   ['discovery','feedback'].includes(lane),'Invalid or late director issue')
  frozen.add(batch);prev=hash;last=recorded
  for(const r of controls){
   const k=key(r)
   assert(r.origin===origin&&r.due===next(origin,spec(r.category).h)&&require('../universe.cjs').eligibleAtIssue(r.base,origin)&&
    !(after.get(k)>origin),'Overlapping or invalid control')
   after.set(k,r.due)
   rows.push({...r,policy:stamp,lane})
  }
 }
 return {frozen,after,rows,prev}
}
function freeze(events,day,lane,proposals,now){
 const state=unpack(events,day)
 if(state.frozen.has(lane+'/'+day)||!clock(day,now))return
 const controls=proposals.filter(r=>!(state.after.get(key(r))>day))
 const body={prev:state.prev,origin:day,recorded:now.toISOString(),lane,policy,controls,liveEnabled:false}
 const event={...body,hash:digest(body)}
 unpack([...events,event],day)
 events.push(event)
}
function score(rows,day,load){
 const cache=new Map()
 for(const r of rows){
  r.status='pending'
  if(r.due>day)continue
  const id=r.symbol+'/'+r.due
  if(!cache.has(id)){
   try{cache.set(id,load(r.symbol,r.due))}catch{cache.set(id,null)}
  }
  const o=measure(r,cache.get(id))
  r.status=o.missing?'missing':o.hit?'win':'loss'
  r.outcome=o
 }
 const results=[]
 for(const lane of ['discovery','feedback']){
  const group=rows.filter(r=>r.lane===lane)
  const stats=compare(group,lane==='discovery'?variants:['S8-feedback'])
  for(const g of stats)results.push({...g,lane,
   disposition:g.eligible?'independent review':g.controlN>0&&g.controlN%40===0&&!g.missing?'rejected at checkpoint':'collecting'})
 }
 return results
}
function trials({day,eligible,closes,discovered,mlChain,freezeNew=true}){
 const file=path.join(work,'trials.json.gz'),events=read(file,[]),before=events.length
 if(freezeNew&&day===latest()){
  if(discovered)freeze(events,day,'discovery',discovered.proposals,new Date())
  if(mlChain){
   const state=index(read(source('ml/work/ledger.json.gz')))
   assert(state.head===mlChain,'V1-S ledger changed')
   if(state.issues.has(day)){
    const input=corrected(state.rows.values(),day,eligible,closes)
    freeze(events,day,'feedback',input,new Date())
   }
  }
 }
 const {rows,prev,frozen}=unpack(events,day)
 const stats=score(rows,day,prices)
 if(events.length!==before)save(file,events)
 const summary={chain:prev,eligible:stats.filter(g=>g.eligible).length,missing:rows.filter(r=>r.status==='missing').length,
  completed:rows.filter(r=>r.outcome&&!r.outcome.missing).length}
 for(const lane of ['discovery','feedback']){
  const today=rows.filter(r=>r.origin===day&&r.lane===lane)
  summary[lane]={frozen:frozen.has(lane+'/'+day),controls:today.length,selections:today.reduce((n,r)=>n+r.accept.length,0)}
 }
 return {summary,stats,rows}
}
module.exports={corrected,unpack,freeze,score,trials}

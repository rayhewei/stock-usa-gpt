'use strict'

// This is a pure filter on one frozen V1-K slate. The caller owns issuance
// deadlines and settlement. Proposals supply data, never executable predicates.
const {next,session}=require('../calendar.cjs')
const {categories,spec}=require('../categories.cjs')
const {won}=require('../organization/validation.cjs')
const {family}=require('../board/collaborate.cjs')
const {agents}=require('../board/measure.cjs')

const descriptions=Object.freeze({
 formula:'An agent-designed expression evaluated only on normalized, frozen inputs.',
 rejections:'Diagnostic only. Rejected source records divided by accepted, rejected and collapsed records across the whole close. The category indicates follow-up priority.',
 consensus:'Supporting votes divided by all votes plus one. An unopposed single vote scores 0.5. Every Category X vote supports an either-side move.',
 trend:'20-session return aligned with the call. Flat scores 0.5 and +/-20% maps to 1 or 0. Category X uses absolute return divided by 20%. Values are clipped.',
 volatility:'Stock risk flag. High 20-session realized volatility scores 1, normal scores 0.',
 liquidity:'Relative volume v compared with the prior 20 sessions, scaled to v/(1+v). Normal volume scores 0.5. This is a proxy, not an option spread.',
 diversity:'Fraction of five distinct research families supporting the call. C/I and E/F/G each count as one family.',
 disagreement:'Twice the minority directional vote share. A split scores 1, unanimity scores 0. Category X side hints only. Exclude directionless votes.',
 stress:'Market stress flag from SPY and breadth. Stress scores 1, otherwise 0.',
 calibration:'One minus historical absolute calibration error in the same confidence decile, category and source. Requires 20 completed records on five distinct earlier origins.',
 coverage:'Diagnostic only. Fraction of this category’s frozen panel with an original J call. No ticker picks.',
 latency:'Diagnostic only. Timing requires supervisor timestamps unavailable in a frozen ticker panel. No ticker picks.'
})
const describeExperiments=()=>({...descriptions})
const finite=Number.isFinite
const unit=x=>finite(x)&&x>=0&&x<=1
const clip=x=>Math.min(1,Math.max(0,x))
const validDirection=(d,c)=>d===1||d===-1||(c==='C'&&d===2)

function validDay(day){
 if(typeof day!=='string'||!/^20\d\d-\d\d-\d\d$/.test(day)||!finite(Date.parse(day)))return false
 return new Date(day).toISOString().slice(0,10)===day&&session(day)
}
function source(r){
 const id=r.calls?.J?'J':'equal',call=r.calls?.[id]
 if(!validDirection(call?.d,r.category))return null
 return {id,d:call.d,p:call.p}
}
const bin=call=>call.id+'/'+Math.min(9,Math.floor(call.p*10))
function calibration(history,day,category){
 const groups=new Map(),seen=new Set()
 for(const {r,o} of history){
  if(!r||!o||r.category!==category||!validDay(r.origin)||r.origin>=day||
    r.due!==next(r.origin,spec(category).h)||r.due>day||
    (o.origin!==undefined&&o.origin!==r.origin)||
    (o.settled!==undefined&&(!validDay(o.settled)||o.settled>day||o.settled<r.due))||
    !finite(o.up)||!finite(o.down))continue
  const call=source(r),key=r.origin+'/'+r.symbol
  if(!call||!unit(call.p)||seen.has(key))continue
  seen.add(key)
  const k=bin(call)
  if(!groups.has(k))groups.set(k,{n:0,hits:0,total:0,days:new Set()})
  const g=groups.get(k)
  g.days.add(r.origin);g.n++;g.total+=call.p;g.hits+=Number(won(r,o,call.d))
 }
 return groups
}

function feature(name,r,call,groups){
 const either=r.category==='C'
 switch(name){
  case 'gap':return finite(r.gap)?clip(Math.abs(r.gap)/.1):null
  case 'breadth':return clip(Object.keys(r.votes||{}).length/8)
  case 'trend':return finite(r.trend)?clip(either?Math.abs(r.trend)/.2:.5+call.d*r.trend/.4):null
  case 'volatility':return r.risk==='high'?1:r.risk==='normal'?0:null
  case 'liquidity':return finite(r.relativeVolume)&&r.relativeVolume>=0?r.relativeVolume/(1+r.relativeVolume):null
  case 'stress':return typeof r.stress==='boolean'?Number(r.stress):null
  case 'calibration':{
   const g=unit(call.p)&&groups.get(bin(call))
   return g&&g.n>=20&&g.days.size>=5?clip(1-Math.abs(g.hits-g.total)/g.n):null
  }
 }
 const votes=Object.entries(r.votes||{})
 if(!votes.length||votes.some(([id,d])=>!agents.includes(id)||!validDirection(d,r.category)))return null
 const support=votes.filter(([,d])=>either||d===call.d)
 if(name==='consensus')return support.length/(votes.length+1)
 if(name==='diversity')return new Set(support.map(([id])=>family(id))).size/5
 const bulls=votes.filter(([,d])=>d===1).length,bears=votes.filter(([,d])=>d===-1).length
 return bulls+bears?2*Math.min(bulls,bears)/(bulls+bears):null
}

function runTrial(proposal,rows,history=[],sources={}){
 const {experiment,category,threshold,relation}=proposal||{}
 if(typeof experiment!=='string'||!Object.hasOwn(descriptions,experiment)||!categories.includes(category)||
    !unit(threshold)||!['above','below'].includes(relation))throw Error('Invalid paper experiment')
 if(!Array.isArray(rows)||!Array.isArray(history))throw Error('Expected frozen rows and settled history')
 const origin=rows[0]?.origin??null
 if(rows.length&&!validDay(origin))throw Error('Invalid forecast origin')
 const due=origin&&next(origin,spec(category).h),sample=new Map()
 for(const r of rows){
  if(!r||r.origin!==origin)throw Error('Mixed forecast origins')
  if(r.category!==category)continue
  if(typeof r.symbol!=='string'||!/^[A-Z]+(?:[.-][A-Z]+)*$/.test(r.symbol)||
     !(finite(r.base)&&r.base>0)||r.due!==due)throw Error('Invalid frozen forecast')
  if(['outcome','win','settled','firstUp','firstDown','hit'].some(k=>Object.hasOwn(r,k)))throw Error('Outcome in frozen row')
  if(sample.has(r.symbol))throw Error('Duplicate frozen ticker and category')
  sample.set(r.symbol,r)
 }
 const diagnosticOnly=['coverage','latency','rejections'].includes(experiment)
 const summary={experiment,category,threshold,relation,origin,diagnosticOnly,available:sample.size,
  eligible:0,missing:0,selected:0,description:descriptions[experiment]}
 const picks=[],passes=x=>relation==='above'?x>threshold:x<threshold
 if(diagnosticOnly){
  summary.measurement=experiment==='coverage'&&sample.size?
   [...sample.values()].filter(r=>validDirection(r.calls?.J?.d,category)).length/sample.size:null
  if(experiment==='rejections'){
   const counts=Object.values(sources).filter(x=>Number.isInteger(x.accepted)&&Number.isInteger(x.rejected))
   const total=counts.reduce((sum,x)=>sum+x.accepted+x.rejected+(x.collapsed||0),0)
   summary.measurement=total?counts.reduce((sum,x)=>sum+x.rejected,0)/total:null
  }
  summary.matches=summary.measurement===null?null:passes(summary.measurement)
  return {summary,picks}
 }
 const groups=experiment==='calibration'&&origin?calibration(history,origin,category):null
 const formula=experiment==='formula'?require('./formula.cjs').compile(proposal.formula):null
 if(formula)summary.formula=proposal.formula
 for(const r of sample.values()){
  const call=source(r),value=call&&(formula?formula(key=>feature(key,r,call,groups)):feature(experiment,r,call,groups))
  if(!unit(value)){summary.missing++;continue}
  summary.eligible++
  if(passes(value))picks.push({symbol:r.symbol,category,direction:category==='C'?2:call.d,base:r.base,origin,due})
 }
 picks.sort((a,b)=>a.symbol<b.symbol?-1:a.symbol>b.symbol?1:0)
 summary.selected=picks.length
 return {summary,picks}
}
module.exports={runTrial,describeExperiments}

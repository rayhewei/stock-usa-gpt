'use strict'
// V1-K compares each frozen filter against the original scanner decisions.
// A passing checkpoint qualifies for research review only.
const assert=require('node:assert/strict')
const {spec}=require('../categories.cjs')
const {next,session}=require('../calendar.cjs')
const {above90}=require('../qualification.cjs')

function choose(n,k){
 k=Math.min(k,n-k)
 let result=1n
 for(let i=1;i<=k;i++)result=result*BigInt(n-k+i)/BigInt(i)
 return result
}

// One-sided Fisher test on two disjoint groups, retained vs declined calls.
// Conditional on the margins, the null assumes exchangeable outcomes. Serial
// dependence and selection across ticker series can still distort inference.
function testLift(total,hits,kept,wins,family){
 const look=total/40,denom=choose(total,kept)
 // Spend .05 within each control series and policy, split across all S
 // models and looks k by 1/(k*(k+1)). Skipped looks do not recycle alpha.
 const inverse=20*family*look*(look+1)
 let term=choose(hits,wins)*choose(total-hits,kept-wins),tail=term
 for(let i=wins;i<Math.min(hits,kept);i++){
  term=term*BigInt(hits-i)*BigInt(kept-i)/(BigInt(i+1)*BigInt(total-hits-kept+i+1))
  tail+=term
 }
 // Keep the significance comparison exact even for very long histories.
 const shift=n=>Math.max(0,n.toString(2).length-1023)
 const a=shift(tail),b=shift(denom)
 const pValue=Number(tail>>BigInt(a))/Number(denom>>BigInt(b))*2**(a-b)
 return {pValue:Math.max(Number.MIN_VALUE,pValue),alpha:1/inverse,pass:tail*BigInt(inverse)<=denom}
}

function score(base,challenger,{n,wins},family){
 const {controlN,controlWins,missing}=base
 const controlPrecision=controlN?controlWins/controlN:null
 const precision=n?wins/n:null,coverage=controlN?n/controlN:null
 const missedWinners=controlWins-wins,avoidedLosses=controlN-n-missedWinners
 const lift=n?precision-controlPrecision:null,veto=[]
 if(missing)veto.push('missing outcomes')
 if(n<20)veto.push('sample')
 if(2*n<controlN)veto.push('coverage')
 if(!above90(wins,n))veto.push('precision')
 if(wins*controlN<=controlWins*n)veto.push('no lift')
 let alpha=null,pValue=null
 if(!controlN||controlN%40)veto.push('checkpoint')
 else if(!missing){
  const test=testLift(controlN,controlWins,n,wins,family)
  alpha=test.alpha;pValue=test.pValue
  if(!test.pass)veto.push('insufficient evidence')
 }
 return {...base,challenger,n,wins,precision,controlPrecision,coverage,lift,
  missedWinners,avoidedLosses,pValue,alpha,eligible:veto.length===0,veto}
}

function compare(rows,names){
 const valid=s=>typeof s==='string'&&s.trim().length>0
 assert(Array.isArray(names)&&names.length&&names.every(valid),'Invalid challenger list')
 const allowed=new Set(names)
 assert.equal(allowed.size,names.length,'Duplicate challenger')
 const groups=new Map(),dates=new Map(),blocked=new Map()
 for(const row of rows){
  if(row.kind==='agent')continue
  assert((row.kind===undefined||row.kind==='control')&&row.source!=='replay','Expected paper controls')
  const {symbol,category,method,direction,policy,origin,due,status,accept}=row
  const {h,either}=spec(category)
  assert([symbol,method,policy,origin,due].every(valid),'Invalid control identity')
  assert(direction===1||direction===-1||either&&direction===0,'Invalid direction')
  assert(['win','loss','pending','missing'].includes(status),'Invalid settlement status')
  assert(Array.isArray(accept)&&accept.every(s=>allowed.has(s))&&new Set(accept).size===accept.length,'Invalid selection')
  const window=origin+'/'+h
  if(!dates.has(window)){
   assert(/^20\d\d-\d\d-\d\d$/.test(origin)&&origin>='2015-01-01'&&Number.isFinite(Date.parse(origin))&&
    new Date(origin).toISOString().slice(0,10)===origin&&session(origin),'Invalid origin')
   dates.set(window,next(origin,h))
  }
  assert.equal(due,dates.get(window),'Incorrect horizon')
  const series=[symbol,category,method,direction],key=JSON.stringify(series)
  // Never reuse a forecast window, including on a policy transition.
  assert(!blocked.has(key)||origin>=blocked.get(key),'Duplicate, overlapping or backdated control')
  blocked.set(key,due)
  const id=JSON.stringify([...series,policy])
  if(!groups.has(id))groups.set(id,{
   base:{symbol,category,method,direction,policy,controlN:0,controlWins:0,missing:0,pending:0},
   kept:new Map(names.map(name=>[name,{n:0,wins:0}]))
  })
  const {base,kept}=groups.get(id)
  if(status==='pending'||status==='missing'){base[status]++;continue}
  const hit=Number(status==='win')
  base.controlN++;base.controlWins+=hit
  for(const name of accept){
   const stats=kept.get(name)
   stats.n++;stats.wins+=hit
  }
 }
 const result=[]
 for(const {base,kept} of groups.values()){
  for(const [name,stats] of kept)result.push(score(base,name,stats,Math.max(12,names.length)))
 }
 return result
}
module.exports={compare}

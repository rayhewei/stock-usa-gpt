'use strict'
// V1-K paper review. Input is the original sequence of frozen, audited calls
// from contest.cjs. A positive result here cannot enable Slack or live trading.
const assert=require('node:assert/strict')
const {next,session}=require('../calendar.cjs')
const {spec}=require('../categories.cjs')
const {above90}=require('../qualification.cjs')
const names=Object.freeze(['magnitude','exhaustion','levels','combined','guided'])
const interval=40

function choose(n,k){
 k=Math.min(k,n-k)
 let v=1n
 for(let i=1;i<=k;i++)v=v*BigInt(n-i+1)/BigInt(i)
 return v
}
// One-sided Fisher exact test, conditional on baseline wins and calls kept.
// Compare retained outcomes with the disjoint rejected set, not two overlapping
// samples. Validity assumes exchangeable outcomes under the null. Spending
// handles repeated looks, not serial dependence or post-hoc method selection.
function fisher(total,wins,n,hits,look){
 const denominator=choose(total,n),losses=total-wins
 let term=choose(wins,hits)*choose(losses,n-hits),tail=term
 for(let i=hits;i<Math.min(wins,n);i++){
  term=term*BigInt(wins-i)*BigInt(n-i)/(BigInt(i+1)*BigInt(losses-n+i+1))
  tail+=term
 }
 // Within each original series and policy, spend .05 over five challengers
 // and all looks k using 1/(k*(k+1)). Compare integers before displaying p.
 const inverse=20*names.length*look*(look+1)
 const shift=BigInt(Math.max(0,denominator.toString(2).length-1023))
 const pValue=Math.max(Number.MIN_VALUE,Number(tail>>shift)/Number(denominator>>shift))
 return {pValue,alpha:1/inverse,significant:tail*BigInt(inverse)<=denominator}
}
function review(b,c){
 const {name,n,wins}=c
 const precision=n?wins/n:null,coverage=b.n?n/b.n:null
 const lift=n?precision-b.precision:null
 const missedWinners=b.wins-wins,avoidedLosses=b.n-n-missedWinners
 const veto=[]
 if(b.missing)veto.push('missing outcomes')
 if(n<20)veto.push('sample')
 if(2*n<b.n)veto.push('coverage')
 if(!above90(wins,n))veto.push('precision')
 if(!(wins*b.n>b.wins*n))veto.push('no lift')
 // Never carry a previously favorable checkpoint into a later sample.
 let alpha=null,pValue=null
 if(!b.n||b.n%interval)veto.push('checkpoint')
 else if(!b.missing){
  const test=fisher(b.n,b.wins,n,wins,b.n/interval)
  alpha=test.alpha;pValue=test.pValue
  if(!test.significant)veto.push('insufficient evidence')
 }
 return {name,n,wins,precision,coverage,lift,missedWinners,avoidedLosses,
  pValue,alpha,eligible:!veto.length,veto}
}

function compare(rows){
 const groups=new Map(),blocked=new Map(),dates=new Map()
 for(const r of rows){
  const {symbol,category,direction,source,owner,method,policy,origin,due,flags,status}=r
  const {h,either}=spec(category)
  assert([symbol,source,method,policy].every(s=>typeof s==='string'&&s.trim())&&
   (owner===undefined||typeof owner==='string'&&owner.trim())&&source!=='replay','Invalid paper series')
  assert(direction===1||direction===-1||either&&direction===0,'Invalid direction')
  assert(['win','loss','pending','missing'].includes(status),'Invalid status')
  assert(flags&&names.every(k=>typeof flags[k]==='boolean'),'Missing original selection')
  assert(typeof origin==='string'&&typeof due==='string','Invalid dates')
  const window=origin+'/'+h
  if(!dates.has(window)){
   assert(/^20\d\d-\d\d-\d\d$/.test(origin)&&origin>='2015-01-01'&&Number.isFinite(Date.parse(origin))&&
    new Date(origin).toISOString().slice(0,10)===origin&&session(origin),'Invalid origin')
   dates.set(window,next(origin,h))
  }
  assert.equal(due,dates.get(window),'Incorrect trading window')
  const series=[symbol,category,direction,source,owner,method],key=JSON.stringify(series)
  // A policy change starts a new score, never a second copy of an old window.
  assert(!blocked.has(key)||origin>=blocked.get(key),'Duplicate, backdated or overlapping forecast')
  blocked.set(key,due)
  const id=JSON.stringify([...series,policy])
  if(!groups.has(id))groups.set(id,{
   symbol,category,direction,source,owner,method,policy,n:0,wins:0,missing:0,pending:0,
   challengers:names.map(name=>({name,n:0,wins:0}))
  })
  const b=groups.get(id)
  if(status==='missing'||status==='pending'){b[status]++;continue}
  const hit=Number(status==='win')
  b.n++;b.wins+=hit
  for(const c of b.challengers)if(flags[c.name]){c.n++;c.wins+=hit}
 }
 for(const b of groups.values()){
  b.precision=b.n?b.wins/b.n:null
  b.challengers=b.challengers.map(c=>review(b,c))
 }
 return [...groups.values()]
}
module.exports={compare,names}

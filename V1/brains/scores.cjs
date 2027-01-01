'use strict'
const {rule,methods}=require('./feedback.cjs')
const {won}=require('../organization/validation.cjs')
const assert=require('node:assert/strict')

function scores(s,reviewed){
 const policies=new Map(s.events.filter(e=>e.kind==='issue').map(e=>[e.day,e.slate.policy]))
 const seen=new Set(),buckets=new Map(),origins=new Map(),panels=new Map()
 for(const item of reviewed){
  const r=item.record,policy=policies.get(r.day),name=rule(r.proposal)
  if(r.trial.summary.diagnosticOnly)continue
  const key=JSON.stringify([r.day,name])
  if(seen.has(key))continue
  seen.add(key)
  if(!panels.has(policy))panels.set(policy,[])
  panels.get(policy).push(item)
  if(!origins.has(r.day))origins.set(r.day,new Map(s.index.get(r.day).map(x=>[x.r.category+'/'+x.r.symbol,x])))
  for(const pick of r.trial.picks){
   const {symbol,category,direction,due}=pick
   const source=origins.get(r.day).get(category+'/'+symbol)
   assert(source&&source.r.due===due,'Missing forecast in comparison panel')
   const k=JSON.stringify([policy,name,symbol,direction])
   if(!buckets.has(k))buckets.set(k,{policy,rule:name,symbol,direction,n:0,hits:0,missing:0,pending:0})
   const row=buckets.get(k)
   if(due>s.day)row.pending++
   else if(!source.outcome)row.missing++
   else{
    row.n++
    row.hits+=Number(won(source.r,source.outcome,direction))
   }
  }
 }
 const rules=Array.from(panels,([policy,items])=>methods(items).map(m=>({policy,...m}))).flat()
 const tickers=[...buckets.values()].map(row=>({...row,precision:row.n?row.hits/row.n:null}))
 for(const field of ['n','hits','missing','pending']){
  const total=rows=>rows.reduce((sum,row)=>sum+row[field],0)
  assert.equal(total(tickers),total(rules),'Ticker and rule totals disagree')
 }
 return {day:s.day,liveEnabled:false,rules,tickers}
}
module.exports={scores}

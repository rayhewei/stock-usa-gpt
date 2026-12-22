'use strict'
const {next,session}=require('./calendar.cjs')
function clean([date,o,h,l,c,v]){
 if(!/^\d{4}-\d\d-\d\d$/.test(date)||!session(date)||![o,h,l,c,v].every(x=>Number.isFinite(x)&&x>0)||
   h<Math.max(o,c)||l>Math.min(o,c)||!Number.isSafeInteger(Math.round(v))||Math.round(v)<1)throw Error('Invalid history '+date)
 return [date,o,h,l,c,Math.round(v)]
}
function reconcile(old,sa,sina,day){
 const feed=sa.filter(r=>r.t>='2015-01-01'&&r.t<=day).map(r=>clean([r.t,r.o,r.h,r.l,r.c,r.v])).reverse()
 if(feed.length<61||feed.at(-1)[0]!==day)throw Error('Incomplete history')
 const other=new Map()
 for(const r of sina){
  if(r.d<feed[0][0]||r.d>day)continue
  if(other.has(r.d))throw Error('Duplicate confirmation')
  other.set(r.d,clean([r.d,+r.o,+r.h,+r.l,+r.c,+r.v]))
 }
 const cache=new Map(old.map(r=>[r[0],r])),corrected=[],rounding=[]
 let retained=0
 const rows=feed.map((row,i)=>{
  const [date]=row,q=other.get(date),prior=cache.get(date)
  if(i&&next(feed[i-1][0])!==date)throw Error('Session gap '+date)
  if(!q||Math.abs(q[4]/row[4]-1)>.001)throw Error('Close disagreement '+date)
  for(const k of [1,2,3]){
   const diff=Math.abs(q[k]-row[k])
   if(diff>Math.max(.02,row[k]*.001))throw Error('Price disagreement '+date)
   if(diff>row[k]*.001)rounding.push(date)
  }
  if(!prior)return row
  if([1,2,3,4].every(k=>Math.abs(prior[k]/row[k]-1)<=.001)){
   retained++
   return clean(prior)
  }
  if(!(prior[2]===prior[3]&&prior[5]<=1000&&Math.min(row[5],q[5])>100000&&
      [1,2,3,4].every(k=>Math.abs(q[k]/row[k]-1)<=.001)))throw Error('Unresolved cache disagreement '+date)
  corrected.push(date)
  return row
 })
 if(old.length&&retained<Math.min(20,old.length))throw Error('Insufficient confirmed overlap')
 const prefix=old.filter(r=>r[0]<feed[0][0])
 if(prefix.length&&next(prefix.at(-1)[0])!==feed[0][0])throw Error('Cache discontinuity')
 return {rows:prefix.concat(rows),retained,corrected,rounding}
}
function suspicious(rows){
 const recent=rows.slice(-120)
 return recent.length>=20&&recent.filter(r=>r[5]>100000).length>recent.length*.8&&
  recent.filter(r=>r[2]===r[3]&&r[5]<=1000).length>=2
}
async function retrieve(symbol,old,day){
 if(!/^[A-Z.-]+$/.test(symbol))throw Error('Invalid symbol')
 async function json(url){
  const res=await fetch(url,{headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(18000)})
  if(!res.ok)throw Error('History HTTP '+res.status)
  return res.json()
 }
 const [sa,sina]=await Promise.all([
  json('https://api.stockanalysis.com/api/symbol/s/'+symbol+'/history?range=Max'),
  json('https://stock.finance.sina.com.cn/usstock/api/json_v2.php/US_MinKService.getDailyK?symbol='+symbol)])
 return reconcile(old,sa.data,sina,day)
}
module.exports={reconcile,retrieve,suspicious}

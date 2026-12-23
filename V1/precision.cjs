'use strict'
const {next,session}=require('./calendar.cjs')
const {parse}=require('./verify.cjs')
function refine(old,day,s,sa,n){
 if(!old.length||old.at(-1)[0]>day)throw Error('Invalid price cache')
 const days=sa.data.map(r=>r.t).filter(d=>d<=day&&Date.parse(day)-Date.parse(d)<=30*86400000).sort()
 if(new Set(days).size!==days.length||days.at(-1)!==day)throw Error('Stale or duplicate prices')
 const rows=old.slice(),index=new Map(old.map((r,i)=>[r[0],i]))
 const changed=[],added=[],verified=[]
 let overlap=0
 for(const d of days){
  if(!session(d))throw Error('Unexpected session')
  const a=parse('stockAnalysis',sa,s,d),i=index.get(d),prev=old[i]
  const quotes=n?.data?.tradesTable?.rows
  const date=d.slice(5,7)+'/'+d.slice(8)+'/'+d.slice(0,4)
  if(quotes?.filter(r=>r.date===date).length>1)throw Error('Duplicate confirmation')
  const b=quotes?.some(r=>r.date===date)?parse('nasdaq',n,s,d):null
  const fields=['open','high','low','close']
  const values=fields.map(k=>a[k])
  if(b&&Math.abs(a.close/b.close-1)>.001+1e-10)throw Error('Conflicting closes '+d)
  const confirmed=b&&fields.every(k=>Math.abs(a[k]/b[k]-1)<=.001+1e-10)
  if(confirmed)verified.push(d)
  if(prev){
   if(Math.abs(a.close-prev[4])>.00500001)throw Error('Not a rounding difference '+d)
   overlap++
   if(!confirmed||prev[4]>1||!values.some((v,k)=>v!==prev[k+1]))continue
   if(!values.every((v,k)=>Math.abs(v-prev[k+1])<=.00500001))continue
   if(!values.every((v,k)=>v===prev[k+1]||Math.abs(prev[k+1]*100-Math.round(prev[k+1]*100))<1e-8))continue
   rows[i]=[d,...values,prev[5]]
   changed.push(d)
  }else if(d>old.at(-1)[0]){
   if(next(rows.at(-1)[0])!==d||Math.abs(Math.log(a.open/rows.at(-1)[4]))>.27)throw Error('Gap or suspected split '+d)
   rows.push([d,...values,Math.round(a.volume)])
   added.push(d)
  }
 }
 if(overlap<10||rows.at(-1)[0]!==day)throw Error('Insufficient continuous overlap')
 return {rows,precision:{day,changed,added,verified}}
}
async function recent(s,day,old,fund=false){
 const start=new Date(Date.parse(day)-37*86400000).toISOString().slice(0,10)
 async function get(url){
  const res=await fetch(url,{headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(14000)})
  if(!res.ok)throw Error('Quote HTTP '+res.status)
  return res.json()
 }
 const [a,n]=await Promise.all([
  get('https://api.stockanalysis.com/api/symbol/'+(fund?'e':'s')+'/'+s+'/history?range=1M'),
  get('https://api.nasdaq.com/api/quote/'+s+'/historical?assetclass='+(fund?'etf':'stocks')+'&fromdate='+start+'&todate='+day+'&limit=50').catch(()=>null)])
 return refine(old,day,s,a,n)
}
module.exports={recent,refine}

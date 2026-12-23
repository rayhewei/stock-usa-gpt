'use strict'
// V1-K reads frozen decisions and settled price outcomes only. No message handlers here.
const assert=require('node:assert/strict')
const K=require('../organization/validation.cjs')
const {next}=require('../calendar.cjs')
const agents=['A','B','C','D','E','F','G','I']
function seal(issue,scope,at,actions,previous,policy){
 const s=issue.slate
 assert(K.clock(s.day,at)&&Date.parse(s.recorded)<=at.getTime(),'Outside prospective window')
 assert(actions.length===s.rows.length)
 actions.forEach((d,i)=>{if(d!==0)assert(d===s.rows[i].calls.J?.d,'May only confirm or abstain')})
 const record={scope,day:s.day,origin:issue.hash,at:at.toISOString(),actions,previous,policy}
 return {...record,hash:K.digest(record)}
}
function align(events,records,scope){
 const checked=K.check(events),issues=new Map(events.filter(e=>e.kind==='issue').map(e=>[e.day,e]))
 let previous='root',last=''
 const all=[]
 for(const {hash,...record} of records){
  assert(record.scope===scope&&record.previous===previous&&hash===K.digest(record)&&record.day>last,'Invalid collaboration chain')
  const issue=issues.get(record.day)
  assert(issue&&issue.hash===record.origin,'Wrong source slate')
  assert.equal(seal(issue,scope,new Date(record.at),record.actions,previous,record.policy).hash,hash)
  checked.get(record.day).forEach(({r,outcome:o},i)=>{
   all.push({r,o,d:record.actions[i],version:record.policy,source:issue.slate.policy})
  })
  previous=hash;last=record.day
 }
 return all
}
const call=(x,m)=>m==='O'?x.d:m==='J'?x.r.calls.J?.d:x.r.votes[m]
function metrics(rows,model){
 let n=0,hits=0,missed=0,quiet=0,fp=0,brier=0
 for(const x of rows){
  const {r,o}=x,d=call(x,model),move=K.won(r,o,1)||K.won(r,o,-1)
  if(!move)quiet++
  if(!d){if(move)missed++;continue}
  n++
  const hit=K.won(r,o,d)
  if(hit)hits++
  else if(move)missed++
  else fp++
  if(model==='J'||model==='O')brier+=(r.calls.J.p-Number(hit))**2
 }
 return {model,hits,n,missed,precision:n?hits/n:null,coverage:rows.length?n/rows.length:null,
   recall:hits+missed?hits/(hits+missed):null,falsePositiveRate:quiet?fp/quiet:null,
   brier:n&&['J','O'].includes(model)?brier/n:null}
}
function evaluate(all,day,version,source){
 return K.categories.map(category=>{
  const panel=all.filter(x=>x.version===version&&x.source===source&&x.r.category===category)
  const complete=panel.filter(x=>x.o&&x.r.due<=day)
  const missing=panel.filter(x=>!x.o&&x.r.due<=day).length
  const pending=panel.filter(x=>x.r.due>day&&x.d).length
  const comparison=[...agents,'J','O'].map(m=>metrics(complete,m))
  const paired=[],regimes={}
  let until='',zeroDays=0
  for(const origin of [...new Set(complete.map(x=>x.r.origin))].sort()){
   if(origin<until)continue
   const a=complete.filter(x=>x.r.origin===origin)
   const j=metrics(a,'J'),o=metrics(a,'O')
   if(!j.n)continue
   if(!o.n)zeroDays++
   // A fully abstaining session receives zero utility rather than disappearing.
   paired.push({delta:(o.precision??0)-j.precision,j,o})
   const b=regimes[a[0].r.market]??={n:0,hits:0,dates:0}
   b.n+=o.n;b.hits+=o.hits;b.dates+=Number(o.n>0)
   until=next(origin,category==='B'?10:5)
  }
  const sum=(m,k)=>paired.reduce((v,p)=>v+p[m][k],0)
  const blocks=paired.length,lift=blocks?paired.reduce((v,p)=>v+p.delta,0)/blocks:null
  const n=sum('o','n'),hits=sum('o','hits'),baseN=sum('j','n'),baseHits=sum('j','hits')
  const e=[.25,.5,.75,1].reduce((t,b)=>t+paired.reduce((v,p)=>v*(1+b*p.delta),1),0)/4
  const veto=[]
  if(missing)veto.push('unsettled due outcomes')
  if(blocks<20||n<50)veto.push('sample')
  if(!(hits*10>9*n&&comparison.at(-1).precision>.90))veto.push('precision')
  if(!(lift>=.02&&hits*baseN>baseHits*n))veto.push('incremental lift')
  if(!['rising','falling'].every(k=>regimes[k]?.dates>=5&&regimes[k].hits*10>9*regimes[k].n))veto.push('regime coverage')
  if(e<300)veto.push('sequential evidence')
  return {category,comparison,pending,missing,blocks,zeroDays,lift,e,regimes,n,hits,baseN,baseHits,veto,eligible:!veto.length}
 })
}
module.exports={seal,align,evaluate,agents,metrics}

'use strict'
// The research department has no access to order entry or Slack delivery.
const assert=require('node:assert/strict')
const {next,session}=require('../calendar.cjs')
const {eligible}=require('../universe.cjs')
const {spec}=require('../categories.cjs')
const {clock,digest,won}=require('../organization/validation.cjs')
const {measure,investigate}=require('../learning/cases.cjs')
const {above90}=require('../qualification.cjs')
const names=['S1-xgb','S1-lgbm','S2-cat','S2-forest','S3-local','S4-lstm','S4-gru','S4-tcn','S5-regime','S6-auto','S7-calibrated','S8-retrained']
const heads=['A+','A-','B+','B-','C']
const direction=i=>i===4?0:i%2?-1:1
function selected(p,i){
 return p[i]>=.4&&(i===4||p[i]>p[i^1])
}
const series=r=>JSON.stringify([r.kind,r.symbol,r.category,r.method,r.direction])
const identity=r=>JSON.stringify([series(r),r.origin])
function add(events,body){
 const record={prev:events.at(-1)?.hash||'root',...body,liveEnabled:false}
 events.push({...record,hash:digest(record)})
}
function index(events){
 const issues=new Set(),rows=new Map(),after=new Map()
 let last='',prior='root',time=''
 for(const event of events){
  const {hash,...body}=event
  assert(hash===digest(body)&&body.prev===prior&&body.liveEnabled===false,'Changed V1-S history')
  assert(event.day>=last&&session(event.day)&&event.recorded>=time,'Nonchronological evidence')
  if(event.kind==='issue'){
   assert(clock(event.day,event.recorded)&&!issues.has(event.day)&&event.policy&&event.input,'Missing, late or duplicate issue')
   issues.add(event.day)
   for(const r of event.rows){
    assert(r.origin===event.day&&r.due===next(r.origin,spec(r.category).h)&&eligible(r.base))
    assert(!rows.has(identity(r))&&!(after.get(series(r))>r.origin),'Duplicate or overlapping signal')
    assert(r.direction===1||r.direction===-1||r.category==='C'&&r.direction===0)
    if(r.kind==='agent'){
     assert(names.includes(r.method)&&heads[r.head]?.[0]===r.category&&direction(r.head)===r.direction)
     assert(Number.isFinite(r.prob)&&r.prob>=.4&&r.prob<=1)
    }else{
     assert(r.kind==='control'&&Array.isArray(r.accept)&&r.accept.every(n=>names.includes(n)))
     assert(new Set(r.accept).size===r.accept.length)
    }
    after.set(series(r),r.due)
    rows.set(identity(r),{...r,policy:event.policy,status:'pending'})
   }
  }else{
   assert.equal(event.kind,'settle')
   for(const {id,o,diagnosis} of event.outcomes){
    const r=rows.get(id)
    assert(r&&r.status==='pending'&&r.due<=event.day,'Premature or duplicate settlement')
    assert([o.up,o.down,o.last].every(Number.isFinite)&&o.hit===won(r,o,r.direction))
    if(!o.hit)assert(diagnosis?.reason&&Number.isFinite(diagnosis.shortfall))
    Object.assign(r,{status:o.hit?'win':'loss',outcome:o,diagnosis,settled:event.day})
   }
  }
  last=event.day;prior=hash;time=event.recorded
 }
 return {rows,issues,after,last,head:prior}
}
function settle(events,day,data,now=new Date()){
 const state=index(events),outcomes=[],missing=[]
 assert(state.last<=day,'Cannot backdate V1-S')
 for(const [id,r] of state.rows){
  if(r.status!=='pending'||r.due>day)continue
  const bars=data(r.symbol)
  const o=measure(r,bars)
  if(o.missing){missing.push({id,reason:o.missing});continue}
  const i=bars.findIndex(b=>b.date===r.origin)
  const diagnosis=o.hit?null:investigate(r,o,bars.slice(Math.max(0,i-20),i+1))
  outcomes.push({id,o,diagnosis})
 }
 if(outcomes.length)add(events,{day,recorded:now.toISOString(),kind:'settle',outcomes})
 const fresh=index(events)
 for(const item of missing)fresh.rows.get(item.id).status='missing'
 return {...fresh,missing}
}
function feedback(state,day){
 const symbols={}
 for(const r of state.rows.values()){
  if(r.kind!=='agent'||r.method!=='S8-retrained'||!r.outcome||r.settled>day||r.due>day)continue
  ;(symbols[r.symbol]??=[]).push({head:r.head,hit:r.outcome.hit,prob:r.prob})
 }
 return {day,symbols,hash:digest([day,state.head,symbols])}
}
function propose(state,day,scores,controls,closes){
 const rows=[]
 const admit=r=>{if(!(state.after.get(series(r))>day))rows.push(r)}
 for(const [symbol,models] of Object.entries(scores)){
  const base=closes[symbol]
  assert(eligible(base),'Below price screen')
  for(const name of names){
   const p=models[name]
   if(!p&&['S3-local','S5-regime'].includes(name))continue
   assert(p?.length===5&&p.every(x=>Number.isFinite(x)&&x>=0&&x<=1),'Invalid '+name+' output')
   for(let i=0;i<5;i++)if(selected(p,i)){
    const category=heads[i][0]
    admit({kind:'agent',symbol,category,direction:direction(i),head:i,base,origin:day,due:next(day,spec(category).h),method:name,prob:p[i]})
   }
  }
 }
 for(const c of controls){
  const {symbol,category,method,direction,base,due,origin}=c
  if(c.source!=='scanner'||origin!==day||base!==closes[symbol]||!scores[symbol])continue
  const head=category==='C'?4:(category==='A'?0:2)+Number(direction===-1)
  const accept=names.filter(k=>scores[symbol][k]&&selected(scores[symbol][k],head))
  admit({kind:'control',symbol,category,method,direction,base,due,origin,accept})
 }
 return rows
}
function freeze(events,day,rows,meta,now=new Date()){
 const state=index(events)
 if(state.issues.has(day))return false
 assert(day>=state.last&&clock(day,now),'No backdating or late issuance')
 const trial=events.slice()
 add(trial,{...meta,kind:'issue',day,recorded:now.toISOString(),rows})
 index(trial)
 events.push(trial.at(-1))
 return true
}
function stats(rows){
 const buckets=new Map()
 for(const r of rows){
  if(r.kind!=='agent')continue
  const key=JSON.stringify([series(r),r.policy])
  if(!buckets.has(key)){
   const {symbol,category,method,direction,policy}=r
   buckets.set(key,{symbol,category,method,direction,policy,wins:0,n:0,pending:0,missing:0})
  }
  const g=buckets.get(key)
  if(['pending','missing'].includes(r.status))g[r.status]++
  else{g.n++;g.wins+=Number(r.status==='win')}
 }
 return [...buckets.values()].map(g=>({...g,precision:g.n?g.wins/g.n:null,above90:above90(g.wins,g.n)}))
}
module.exports={names,heads,index,settle,propose,freeze,stats,identity,feedback}

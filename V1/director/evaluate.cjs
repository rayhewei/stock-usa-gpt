'use strict'
// V1-K. Read frozen decisions, independently reconstruct the realized windows,
// and score extra calls separately from filters. No score grants live access.
const assert=require('node:assert/strict')
const {read,save,source}=require('./io.cjs')
const {latest}=require('../calendar.cjs')
const {spec,hitChange}=require('../categories.cjs')
const {windowFor}=require('../settlement.cjs')
const {prices}=require('../learning/scanner.cjs')
const {above90}=require('../qualification.cjs')
const {clock,digest}=require('../organization/validation.cjs')
const ML=require('../ml/ledger.cjs')
const contest=require('../learning/contest.cjs')

// X and D score either side, even if a scanner row carries a hint.
const target=r=>JSON.stringify([r.symbol,r.origin,r.category,spec(r.category).either?0:r.direction,r.base,r.due])
const series=r=>JSON.stringify([r.symbol,r.category,r.direction,r.method,r.policy])
const identity=r=>({ticker:r.symbol,category:r.category,direction:r.direction,method:r.method,policy:r.policy})
const counts=()=>({hits:0,completed:0,pending:0,missing:0,disputed:0})
function count(c,status){
 if(status==='win'||status==='loss'){
  c.completed++
  if(status==='win')c.hits++
 }else c[status]++
}
// Descriptive Wilson limits only. Repeated inspection, correlated models and
// searching across many tickers preclude using these intervals for promotion.
function rates(c){
 const {hits,completed:n}=c
 c.above90=above90(hits,n)
 c.accuracy=n?hits/n:null
 c.interval95=null
 if(n){
  const z=1.959963984540054,p=c.accuracy
  const center=p+z*z/(2*n),half=z*Math.sqrt((p*(1-p)+z*z/(4*n))/n),den=1+z*z/n
  c.interval95=[Math.max(0,(center-half)/den),Math.min(1,(center+half)/den)]
 }
 return c
}
function verify(r,day,data){
 if(r.due>day)return 'pending'
 if(!r.outcome||r.status==='pending')return 'missing'
 const {bars}=windowFor(data(r.symbol,r.due),r.origin,r.base,r.category,r.due)
 if(!bars)return 'missing'
 const up=Math.max(...bars.map(b=>b.high/r.base-1))
 const down=Math.max(...bars.map(b=>1-b.low/r.base))
 const last=bars.at(-1).close/r.base-1
 const {either}=spec(r.category)
 const hit=hitChange(either?Math.max(up,down):r.direction===1?up:down,r.category)
 const o=r.outcome
 if(hit!==o.hit||up!==o.up||down!==o.down||last!==o.last)return 'disputed'
 return hit?'win':'loss'
}

// Each experiment conditions one LSTM series on exactly one predeclared peer.
// Keep *all* control IDs, including calls skipped by that peer. A source that
// arrives later can join in a separate timely issue, never a revised one.
const anchor='S4-lstm'
const peers=['S1-xgb','A/scanner','I/standalone']
function inputs(issues,partner,available=partner){
 return issues.filter(e=>e.kind==='issue'&&e.rows.some(available)).map(e=>{
  const calls=e.rows.filter(partner)
  return [e.day,{hash:e.hash,policy:e.policy,at:e.at||e.recorded,rows:e.rows,keys:new Set(calls.map(target))}]
 })
}
function trials({day,eligible,closes,ml,learning,state,events,now}){
 const sources={
  // The full XGB head is scored in every S issue, even on no-pick days.
  'S1-xgb':new Map(inputs(ml,r=>r.kind==='agent'&&r.method==='S1-xgb',()=>true)),
  'A/scanner':new Map(inputs(ml,r=>r.kind==='control')),
  'I/standalone':new Map(inputs(learning,r=>r.source==='vision'&&r.owner==='I'&&r.method==='I/standalone',
    r=>r.source==='vision'&&r.owner==='I'))
 }
 const anchors=new Map(inputs(ml,r=>r.kind==='agent'&&r.method===anchor))
 const seen=new Set(),pairs=[]
 let prev='root',last=''
 function check(e){
  const {hash,...body}=e
  assert(hash===digest(body)&&e.prev===prev&&e.liveEnabled===false&&e.version===1,'Changed V1-T agreement ledger')
  const id=e.day+'/'+e.peer
  assert(peers.includes(e.peer)&&!seen.has(id)&&e.recorded>=last&&clock(e.day,e.recorded),'Duplicate or late agreement')
  const a=anchors.get(e.day),b=sources[e.peer].get(e.day)
  assert(a&&b&&a.hash===e.anchor&&b.hash===e.source&&a.at<=e.recorded&&b.at<=e.recorded,'Missing or later agreement source')
  const policy=digest([e.version,a.policy,b.policy,e.peer])
  const unique=new Set()
  for(const [key,keep] of e.calls){
   const r=state.rows.get(key)
   assert(r&&r.origin===e.day&&r.kind==='agent'&&r.method===anchor&&!unique.has(key),'Invalid control')
   assert.equal(keep,b.keys.has(target(r)),'Changed peer decision')
   unique.add(key)
   pairs.push({r,keep,policy,peer:e.peer})
  }
  assert(unique.size)
  seen.add(id);prev=hash;last=e.recorded
 }
 for(const e of events)check(e)
 if(now&&anchors.has(day)){
  const a=anchors.get(day)
  const rows=a.rows.filter(r=>r.kind==='agent'&&r.method===anchor&&eligible.has(r.symbol)&&closes.get(r.symbol)===r.base)
  for(const peer of peers){
   const b=sources[peer].get(day)
   if(!b||!rows.length||seen.has(day+'/'+peer))continue
   const calls=rows.map(r=>[ML.identity(r),b.keys.has(target(r))])
   const recorded=now().toISOString()
   if(!clock(day,recorded)||a.at>recorded||b.at>recorded)continue
   const body={version:1,day,recorded,prev,anchor:a.hash,source:b.hash,peer,calls,liveEnabled:false}
   const e={...body,hash:digest(body)}
   check(e)
   events.push(e)
  }
 }
 return {pairs,head:prev}
}

function paired(g,control){
 rates(g)
 g.control=control
 g.coverage=control.completed?g.completed/control.completed:null
 g.lift=g.completed?g.accuracy-control.accuracy:null
 g.skippedWins=control.hits-g.hits
 g.avoidedMisses=control.completed-g.completed-g.skippedWins
 return g
}
function analyze({day,eligible,closes,ml,learning,events,now,data}){
 const state=ML.index(ml)
 assert(state.last<=day,'Future V1-S input')
 // V1-L already freezes a guided filter on individual S hypotheses, including
 // those with no matching scanner call. Its signal, due date, price and exact
 // parent policy must match before we compare it on that original window.
 const guided=new Map(),standaloneTests=new Map()
 for(const c of contest.index(learning).rows.values()){
  if(c.source.startsWith('ml/'))guided.set(JSON.stringify([target(c),c.source,c.method]),c)
 }
 const {pairs,head}=trials({day,eligible,closes,ml,learning,state,events,now})
 const rows=[...state.rows.values()]
 const controls=rows.filter(r=>r.kind==='control')
 const keys=new Set(controls.map(target)),distinct=new Set(),matched=new Set()
 const methods=new Map(),filters=new Map(),agreements=new Map()
 const summary={modelCalls:0,controls:controls.length,...counts(),agreementCalls:0,agreementCompleted:0,
  standalonePaired:0,standaloneKept:0}
 const problems=[]
 for(const r of rows){
  r.status=verify(r,day,data)
  if(['missing','disputed'].includes(r.status))problems.push({id:ML.identity(r),reason:r.status})
  const k=series(r)
  if(r.kind==='control'){
   if(!filters.has(k))filters.set(k,{...identity(r),...counts(),kept:{}})
   const group=filters.get(k)
   count(group,r.status)
   for(const name of r.accept)count(group.kept[name]??=counts(),r.status)
   continue
  }
  const key=target(r),match=keys.has(key)
  distinct.add(key)
  if(match)matched.add(key)
  summary.modelCalls++
  count(summary,r.status)
  if(!methods.has(k))methods.set(k,{...identity(r),...counts(),standalone:counts(),matched:counts()})
  const g=methods.get(k)
  count(g,r.status)
  // No same-target scanner control means incremental coverage, not a scanner
  // loss. No precision lift can be inferred from that abstention alone.
  count(match?g.matched:g.standalone,r.status)
  if(!match){
   const c=guided.get(JSON.stringify([key,'ml/'+r.method.split('-')[0],r.method+'/'+r.policy]))
   if(c){
    const id=JSON.stringify([k,c.policy])
    if(!standaloneTests.has(id))standaloneTests.set(id,{...identity(r),method:r.method+' & guided',
     filterPolicy:c.policy,...counts(),control:counts()})
    const trial=standaloneTests.get(id)
    count(trial.control,r.status)
    summary.standalonePaired++
    if(c.flags.guided){
     count(trial,r.status)
     summary.standaloneKept++
    }
   }
  }
 }
 for(const {r,peer,policy,keep} of pairs){
  const method=anchor+' & '+peer,k=series({...r,method,policy})
  if(!agreements.has(k))agreements.set(k,{...identity(r),method,policy,...counts(),control:counts()})
  const g=agreements.get(k)
  count(g.control,r.status)
  if(keep){
   count(g,r.status)
   summary.agreementCalls++
   if(['win','loss'].includes(r.status))summary.agreementCompleted++
  }
 }
 // Counts above cover the issuance ledger, even for symbols that left the
 // screen. Restrict current research and reporting to the current roster.
 const active=map=>[...map.values()].filter(g=>eligible.has(g.ticker))
 const filtered=active(filters).map(({kept,...g})=>{
  const control=rates(g)
  // Omitted candidates retained zero calls. Keep every scanner method intact.
  return {...control,kept:Object.fromEntries(Object.entries(kept).map(([m,c])=>{
   const {control:_,...stats}=paired(c,control)
   return [m,stats]
  }))}
 })
 return {day,chain:state.head,agreementChain:head,liveEnabled:false,
  summary:{...summary,distinct:distinct.size,matched:matched.size,standalone:distinct.size-matched.size},
  methods:active(methods).map(g=>{rates(g.matched);rates(g.standalone);return rates(g)}),
  agreements:active(agreements).map(g=>paired(g,rates(g.control))),
  standaloneTests:active(standaloneTests).map(g=>paired(g,rates(g.control))),filters:filtered,problems}
}

function evaluate({day,eligible,closes,freeze=true}){
 const file=source('director/work/agreements.json.gz')
 const events=read(file,[]),before=events.length
 const ml=read(source('ml/work/ledger.json.gz'),[])
 const learning=read(source('learning/work/ledger.json.gz'),[])
 const cache=new Map()
 function data(symbol,due){
  // A removed or now-ineligible ticker can still have a valid past window.
  if(!cache.has(symbol)){
   try{cache.set(symbol,prices(symbol,day))}
   catch{cache.set(symbol,null)}
  }
  if(cache.get(symbol))return cache.get(symbol)
  try{return prices(symbol,due)}catch{return null}
 }
 if(!closes&&freeze&&day===latest())closes=require('../universe.cjs').universe(day).closes
 const now=freeze&&day===latest()?()=>new Date():null
 const result=analyze({day,eligible,closes,ml,learning,events,now,data})
 if(events.length!==before){
  // Large replays may run through the next open. Never publish a new trial
  // on the strength of a timestamp captured before that replay finished.
  if(!clock(day,new Date()))return analyze({day,eligible,closes,ml,learning,events:events.slice(0,before),data})
  save(file,events)
 }
 return result
}
module.exports={evaluate,analyze,trials,verify}

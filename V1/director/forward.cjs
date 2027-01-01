'use strict'
// Read existing forward records in place. Each ledger has its own denominator.
// Neither a validated record nor a recorded approval proves Slack delivery.
const assert=require('node:assert/strict')
const {source,read}=require('./io.cjs')
const cloud=require('./cloud.cjs')
const {pass}=require('../supervisor/gate.cjs')
const {summarize}=require('../lab/forward.cjs')
const {tickerPass,measures}=require('../ensemble/consensus.cjs')
const {above90}=require('../qualification.cjs')
const {eligibleAtIssue:priced}=require('../universe.cjs')
const {next,session}=require('../calendar.cjs')
const {spec}=require('../categories.cjs')

const files={
 monitor:'supervisor/private/monitor.json.gz','github-monitor':'learning/work/cloud-monitor.json.gz',
 ensemble:'ensemble/output/ledger.json.gz','github-ensemble':'supervisor/private/ensemble-check.json.gz'
}
const validDate=d=>/^20\d\d-\d\d-\d\d$/.test(d)&&new Date(d).toISOString().slice(0,10)===d&&session(d)
const counts=s=>Number.isSafeInteger(s?.n)&&Number.isSafeInteger(s.wins)&&s.wins>=0&&s.n>=s.wins
const key=r=>JSON.stringify([r.id,r.category])
const alertKey=a=>key({id:[a.symbol,a.method,a.direction].join('/'),category:a.category})
const rate=g=>({...g,accuracy:g.completed?g.hits/g.completed:null,above90:above90(g.hits,g.completed)})
function add(map,k,v){
 if(!map.has(k))map.set(k,[])
 map.get(k).push(v)
}
function aligned(rows,day,category){
 let after=''
 for(const r of rows.slice().sort((a,b)=>a.origin.localeCompare(b.origin))){
  assert(validDate(r.origin)&&r.origin<=day&&r.origin>=after)
  after=next(r.origin,spec(category).h)
  assert(r.due===after)
 }
}
function monitor(ledger,{day,eligible,watch,audit,hosted},put,skip){
 assert(Array.isArray(ledger.entries)&&Array.isArray(ledger.stats))
 const groups=new Map(),stats=new Map(),historical=new Map()
 for(const e of ledger.entries)add(groups,key(e),e)
 for(const s of ledger.stats)add(stats,key(s),s)
 if(watch)for(const a of watch)if(a.day===day)add(historical,alertKey(a),a)
 for(const [k,rows] of groups){
  const {id,category,direction,symbol:ticker}=rows[0]
  if(!eligible.has(ticker))continue
  try{
   const [symbol,method,side,...extra]=id.split('/')
   assert(symbol===ticker&&/^[A-Za-z0-9_-]+$/.test(method)&&!extra.length)
   assert([1,-1].includes(direction)&&side===(direction===1?'bull':'bear'))
   aligned(rows,day,category)
   for(const r of rows){
    assert(r.symbol===ticker&&r.direction===direction&&Number.isFinite(r.base)&&r.base>0)
    assert(['win','loss','pending','missing'].includes(r.status))
    assert((r.status==='pending')===(r.due>day))
    if(r.status==='win'||r.status==='loss')assert(validDate(r.settled)&&r.settled>=r.due&&r.settled<=day)
   }
   assert(stats.get(k)?.length===1)
   const [s]=stats.get(k),[actual]=summarize(rows,[s])
   for(const field of ['wins','n','origins','pending','missing','status'])assert.equal(s[field],actual[field])
   const forwardGate=pass(s,rows)
   const [a]=historical.get(k)||[]
   const matched=historical.get(k)?.length===1&&priced(a.close,day)&&counts(a)
   const historicalGate=matched?a.n>=5&&above90(a.wins,a.n):null
   const validationGate=matched?counts({wins:a.valWins,n:a.valN})&&a.valN>=10&&a.valWins>0:null
   const passed=forwardGate&&historicalGate===true&&validationGate===true
   // GitHub publishes evidence only on audited notifications. Require its
   // corresponding Level 2 decision as well. Desktop has a full watch list.
   let approved=null
   if(audit?.day===day&&Array.isArray(audit.approved)){
    const alert=audit.approved.find(r=>alertKey(r)===k)
    if(!alert)approved=false
    else if(passed&&alert.day===day&&alert.close===a.close&&alert.n===a.n&&alert.wins===a.wins&&
      rows.some(r=>r.origin===day&&r.base===a.close&&r.due===alert.through))approved=true
   }
   const validated=passed&&(!hosted||approved===true)
   put({ticker,category,direction,method,hits:s.wins,completed:s.n,pending:s.pending,missing:s.missing,
    forwardGate,historicalGate,validationGate,validated,approved})
  }catch{skip()}
 }
}
function ensemble(ledger,{day,eligible},put,skip){
 assert(ledger.version===1&&ledger.byTicker&&Array.isArray(ledger.open))
 const open=new Map()
 for(const r of ledger.open){
  for(const [m,d] of Object.entries(r.decisions))add(open,[r.symbol,m,r.category,d].join('/'),r)
 }
 for(const id of new Set([...Object.keys(ledger.byTicker),...open.keys()])){
  const [ticker,group,category,side,...extra]=id.split('/'),direction=Number(side)
  if(!eligible.has(ticker))continue
  try{
   assert(!extra.length&&measures.includes(group)&&['1','-1'].includes(side))
   const s=ledger.byTicker[id],rows=open.get(id)||[]
   const missing=rows.filter(r=>r.due<=day).length
   const done=[]
   if(s){
    // A legacy aggregate without origin and regime counts carries no credit.
    assert(s.origins&&counts(s)&&s.n===s.dates&&s.missing===missing)
    const regimes=[s.rising,s.falling,s.unknown]
    assert(regimes.every(counts))
    for(const field of ['wins','n'])assert.equal(regimes.reduce((n,r)=>n+r[field],0),s[field])
    for(const [origin,recorded] of Object.entries(s.origins)){
     const due=next(origin,spec(category).h)
     assert(recorded===true&&due<=day)
     done.push({origin,due})
    }
    assert.equal(done.length,s.n)
   }
   assert(rows.every(r=>Number.isFinite(r.close)&&r.close>0&&r.decisions[group]===direction))
   aligned([...rows,...done],day,category)
   const validated=tickerPass(ledger,ticker,category,direction,group)
   put({ticker,category,direction,method:'E/'+group,hits:s?.wins||0,completed:s?.n||0,
    pending:rows.length-missing,missing,forwardGate:validated,historicalGate:null,validationGate:null,
    validated,approved:null})
  }catch{skip()}
 }
}
function forward({day,eligible},load=file=>read(source(file),null)){
 const methods=[],issues=[],coverage={}
 const optional=f=>{try{return load(f)}catch{return null}}
 const latest=optional('latest.json'),audit=optional('supervisor/private/audit.json')
 const watch=latest?.day===day&&Array.isArray(latest.watch)?latest.watch:null
 const mirrors={}
 for(const [kind,file] of Object.entries(cloud.files)){
  const snapshot=optional(file)
  if(!snapshot)continue
  try{mirrors['github-'+kind]=cloud.verify(snapshot,kind,day)}
  catch{if(kind==='monitor')issues.push('GitHub monitor audit stale or invalid')}
 }
 for(const [name,file] of Object.entries(files)){
  const c=coverage[name]={day:null,status:'missing',methods:0,validated:0,skipped:0}
  const rows=[]
  const put=r=>rows.push(rate({...r,source:name})),skip=()=>c.skipped++
  try{
   const mirror=mirrors[name]
   const ledger=mirror?.ledger||load(file)
   if(!ledger)continue
   c.day=ledger.day
   if(c.day!==day){c.status='stale';continue}
   const params={day,eligible}
   if(name==='monitor')Object.assign(params,{watch,audit})
   if(name==='github-monitor'){
    Object.assign(params,{hosted:true,watch:mirror?.audit.notifications.map(x=>x.alert),audit:mirror?.audit})
    c.historicalCoverage=mirror?'audited notifications only':'unavailable'
   }
   if(name.endsWith('monitor'))monitor(ledger,params,put,skip)
   else ensemble(ledger,params,put,skip)
   c.status=c.skipped?'partial':'current'
   c.methods=rows.length
   c.validated=rows.filter(r=>r.validated).length
   for(const r of rows)methods.push(r)
  }catch{c.status='invalid'}
 }
 for(const name of ['monitor','github-monitor']){
  if(coverage[name].status!=='current')issues.push(name+' evidence '+coverage[name].status)
 }
 if(!watch)issues.push('Current desktop historical watch unavailable')
 if(coverage['github-monitor'].methods&&!mirrors['github-monitor']&&!issues.some(s=>s.includes('GitHub monitor')))
  issues.push('GitHub monitor results lack a matching cloud historical watch and approval audit')
 const e=['ensemble','github-ensemble']
 const observations=optional('director/work/cloud-status.json')
 const observed=Array.isArray(observations)&&observations.find(r=>r.kind==='ensemble'&&r.day===day)?.observedDay
 if(observed)coverage['github-ensemble'].observedDay=observed
 if(!e.some(k=>coverage[k].status==='current')){
  const details=e.map(k=>k+' '+coverage[k].status+' '+(coverage[k].day||'')).join(', ')
  issues.push('V1-E coverage · '+details+(observed?' · remote close '+observed:''))
 }
 return {methods,issues,coverage}
}
module.exports={forward}

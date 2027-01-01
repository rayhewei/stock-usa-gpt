'use strict'
const fs=require('node:fs'),path=require('node:path'),z=require('node:zlib')
const {latest,next}=require('../calendar.cjs')
const {spec}=require('../categories.cjs')
const K=require('./validation.cjs'),AI=require('./intelligence.cjs'),{collect}=require('./sources.cjs')
const {bars}=require('../scan.cjs')
const {universe,minimum,minimumVolume,passesScreen}=require('../universe.cjs')
const work=path.join(__dirname,'work')
const file=name=>path.join(work,name)
const cloud=process.env.GITHUB_ACTIONS==='true'
function save(name,body){
 const tmp=file(name+'.'+process.pid+'.tmp')
 fs.writeFileSync(tmp,body);fs.renameSync(tmp,file(name))
}
function plan(day,sources,now){
 const expected=Object.values(sources).filter(s=>!s.localOnly)
 const available=expected.filter(s=>s.day===day&&s.hash)
 if(!K.clock(day,now))return 'closed'
 if(available.length<3)return 'waiting'
 return available.length===expected.length||now>=Date.parse(next(day)+'T11:00:00Z')?'frozen':'preview'
}
function pricePanel(screen,read=bars,retain=()=>{}){
 const prices=new Map()
 for(const s of screen.symbols){
  let rows
  try{rows=read(s,screen.day)}catch{continue}
  const last=rows.at(-1)
  if(last?.date!==screen.day||!passesScreen(last.close,last.volume)||
     last.close!==screen.closes.get(s)||last.volume!==screen.volumes.get(s))continue
  const f=AI.features(rows)
  if(f)prices.set(s,f)
  retain(s,rows)
 }
 if(!screen.requested||prices.size<.9*screen.requested)throw Error('Insufficient price coverage')
 return prices
}
function document(r){
 const lines=['# V1 research organization · '+r.day,'',r.stage+' · '+r.scanned+' of '+r.requested+' tickers · paper research only','',
 '## Input alignment','','| Agent | Close | Accepted votes | Dropped rows | Combined duplicates |','|---|---|---:|---:|---:|']
 for(const [k,v] of Object.entries(r.sources))lines.push('| '+[k,v.day||(v.localOnly?'Local only':'Unavailable'),v.accepted??'—',v.rejected??'—',v.collapsed??'—'].join(' | ')+' |')
 lines.push('','## J and K · Forward contest','','A preview can change before the next open. Only a frozen forecast can earn credit.','',
 '| Category | J calls | Completed | Hits | Precision | Eligible |','|---|---:|---:|---:|---:|---|')
 for(const s of r.stats.filter(a=>a.model==='J'))lines.push('| '+[s.category,r.counts[s.category],s.n,s.wins,s.n?(100*s.precision).toFixed(1)+'%':'Pending',s.eligible?'Yes':'No'].join(' | ')+' |')
 lines.push('','## L · Error analysis','',r.failures+' observed misses across models and '+r.missing+' missing outcomes.',
 '','## M · Market conditions','',r.market.market+' trend, '+r.market.volatility+' volatility. '+(100*r.market.breadth).toFixed(1)+'% above their close 20 sessions earlier.',
 '','## N · Search','',r.evolution.population.length+' challenger configurations. '+r.evolution.recommendation+'.',
 '','[Measurements and vetoes](report.json) · [Detailed failure review](review.json) · [Paper forecasts](slate.json)')
 return lines.join('\n')+'\n'
}
function lateReview(feedback,data,day){
 for(const item of feedback.failures){
  if(next(item.due,2)>day)continue
  const rows=data(item.symbol)
  if(!rows)continue
  const later=rows.filter(b=>b.date>item.due&&b.date<=next(item.due,2))
 if(later.length!==2||rows.find(r=>r.date===item.origin)?.close!==item.base)continue
  const {t,either}=spec(item.category)
  if(later.some(b=>(either||item.direction===1)&&b.high/item.base-1>t+1e-10||
   (either||item.direction===-1)&&1-b.low/item.base>t+1e-10)){
   item.flags.push('late by one or two sessions')
   if(item.model==='J')feedback.counts.late=(feedback.counts.late||0)+1
  }
 }
}
async function run(){
 const start=Date.now(),day=latest()
 fs.mkdirSync(work,{recursive:true})
 const events=fs.existsSync(file('ledger.json.gz'))?JSON.parse(z.gunzipSync(fs.readFileSync(file('ledger.json.gz')))):[]
 const checked=K.check(events)
 if(events.at(-1)?.day>day)throw Error('Clock moved backwards')
 const old=events.find(e=>e.kind==='issue'&&e.day===day)?.slate
 const policy=old?.policy||require('./replay.cjs').policy
 const saved=new Map()
 const need=new Map()
 for(const items of checked.values())for(const {r,outcome} of items)if((!outcome&&r.due<=day)||outcome&&next(r.due,2)<=day){
  if(!need.has(r.symbol))need.set(r.symbol,new Set())
  need.get(r.symbol).add(r.origin)
 }
 function retain(s,rows){
  const dates=need.get(s)
  if(!dates)return
  const subset=[]
  let end=-1
  for(let i=0;i<rows.length;i++){
   if(dates.has(rows[i].date))end=i+12
   if(i<=end)subset.push(rows[i])
  }
  saved.set(s,subset)
 }
 const screen=old?null:universe(day)
 const sources=old?old.sources:await collect(day,cloud)
 const prices=old?null:pricePanel(screen,bars,retain)
 if(day!==latest())throw Error('Stale session')
 // Settle older calls even when their symbols have left the research universe.
 function data(s){
  if(!saved.has(s)){try{retain(s,bars(s,day))}catch{saved.set(s,null)}}
  return saved.get(s)
 }
 const missing=K.settle(events,day,data)
 const done=K.history(events,policy)
 const feedback=AI.diagnose(done,missing)
 lateReview(feedback,data,day)
 const last=events.findLast(e=>e.kind==='issue'&&e.slate.policy===policy)?.slate
 const evolution=old?.evolution||AI.evolve(day,last?.evolution,done,feedback)
 const market=old?.market||AI.regime(prices)
 const rows=old?.rows||AI.combine(AI.panel(day,prices,sources,market).map(r=>({...r,volume:screen.volumes.get(r.symbol)})),
  AI.knowledge(done),evolution.population)
 const inputs=Object.fromEntries(Object.entries(sources).map(([id,{picks,...meta}])=>[id,meta]))
 const slate=old||{day,sources:inputs,policy,dataHash:K.digest([...prices]),trainedThrough:done.map(x=>x.r.due).sort().at(-1)||'',
    scanned:prices.size,requested:screen.requested,minCloseExclusive:minimum,minVolumeExclusive:minimumVolume,market,evolution,rows}
 let stage=old?'frozen':plan(day,inputs,Date.now())
 if(!old&&stage==='frozen'){
  if(!rows.length||Object.values(inputs).filter(x=>x.accepted>0).length<2)stage='waiting'
  else K.freeze(events,slate)
 }
 K.check(events)
 const stats=K.categories.flatMap(c=>[...K.models,...AI.peers].map(m=>K.audit(done,missing,c,m)))
 const opportunities=AI.allocate(stats,feedback)
 const counts=Object.fromEntries(K.categories.map(c=>[c,rows.filter(r=>r.category===c&&r.calls.J).length]))
 const report={day,stage,policy,scanned:slate.scanned,requested:slate.requested,sources:inputs,market,evolution,
   departments:{J:'adaptive votes',K:'forward audit',L:'miss attribution',M:'market regime',N:'controlled evolution'},
   counts,stats,opportunities,missing:missing.length,failures:feedback.failures.length,recorded:events.find(e=>e.kind==='issue'&&e.day===day)?.slate.recorded,
   chain:events.at(-1)?.hash||'root',elapsedSeconds:(Date.now()-start)/1000,liveEnabled:false}
 save('ledger.json.gz',z.gzipSync(JSON.stringify(events)))
 save('slate.json',JSON.stringify({...slate,stage,recorded:report.recorded},null,2))
 save('review.json',JSON.stringify(feedback,null,2))
 save('report.md',document(report))
 save('report.json',JSON.stringify(report,null,2))
 console.log(day,stage,report.scanned,counts,'eligible',stats.filter(s=>s.eligible).length)
}
module.exports={plan,pricePanel}
if(require.main===module)run().catch(e=>{console.error(e);process.exitCode=1})

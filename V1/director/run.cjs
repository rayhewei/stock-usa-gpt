'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {DatabaseSync}=require('node:sqlite')
const {source,work,read,save}=require('./io.cjs')
const {latest}=require('../calendar.cjs')
const {universe}=require('../universe.cjs')
const {peers}=require('../organization/intelligence.cjs')
const {scanner,mlHistory,qualify,sets,count,csv,plan}=require('./objectives.cjs')
const {snapshot,post,render}=require('./report.cjs')
const file=f=>path.join(work,f)
const paused=()=>['director/PAUSE','board/PAUSE'].some(f=>fs.existsSync(source(f)))
function protect(heads,load){
 for(const [name,hash] of Object.entries(heads)){
  if(!hash||hash==='root')continue
  assert(['trials','agreements'].includes(name)&&load(name).some(e=>e.hash===hash),
   'Prior V1-T '+name+' evidence is missing or rolled back. Restore the ledger before issuance.')
 }
}
function readiness(day,report){
 const missing=[],stale=[],current=[]
 for(const id of peers){
  const r=report?.sources?.[id]
  if(!r?.day)missing.push(id)
  else if(r.day!==day||r.stale||!r.hash)stale.push(id)
  else current.push(id)
 }
 return {stage:report?.day===day?report.stage:'waiting',aligned:current.length,current,stale,missing}
}
function paperResults(evaluation,experiments){
 const out=[]
 if(evaluation){
  for(const [source,rows] of [['S',evaluation.methods],['T-agreement',evaluation.agreements],['S-guided',evaluation.standaloneTests]]){
   for(const g of rows)out.push({...g,source,validated:false})
  }
 }
 for(const g of experiments?.stats||[]){
  if(g.n)out.push({source:'T-'+g.lane,ticker:g.symbol,method:g.method+' + '+g.challenger,policy:g.policy,
   direction:g.direction,category:g.category,hits:g.wins,completed:g.n,validated:false})
 }
 return out
}
function cycle(){
 const day=latest(),u=universe(day),eligible=new Set(u.symbols)
 const heads=read(file('heads.json'),{})
 protect(heads,name=>read(file(name+'.json.gz'),[]))
 const ctx={day,eligible,closes:u.closes},issues=[]
 function attempt(name,fn){
  try{return fn()}catch(e){
   issues.push(name+' · '+e.message.split('\n')[0].slice(0,180))
   console.warn(name,e.message.slice(0,300))
   return null
  }
 }
 const organization=readiness(day,attempt('V1-J',()=>read(source('organization/work/report.json'))))
 if(organization.aligned!==peers.length||organization.stage!=='frozen')issues.push('V1-J '+organization.stage+' · '+organization.aligned+' current inputs')
 const watch=attempt('V1-A',()=>scanner(ctx))
 const discovery=attempt('Historical discovery',()=>require('./discover.cjs').discovery(ctx))
 const evaluation=attempt('V1-K independent evaluation',()=>require('./evaluate.cjs').evaluate({...ctx,freeze:!paused()}))
 if(evaluation?.summary.disputed||evaluation?.summary.missing)issues.push('V1-K has disputed or missing ML outcomes')
 const history=attempt('V1-S',()=>mlHistory(ctx,evaluation?.chain))
 const experiments=attempt('V1-T experiments',()=>require('./trials.cjs').trials({...ctx,
  discovered:discovery,mlChain:evaluation?.chain,freezeNew:!paused()}))
 if(evaluation)heads.agreements=evaluation.agreementChain
 if(experiments)heads.trials=experiments.summary.chain
 save(file('heads.json'),heads)
 if(experiments?.summary.missing)issues.push('Missing experiment outcomes')
 const f=attempt('Forward gates',()=>require('./forward.cjs').forward(ctx))
 const confirmed=require('./deliveries.cjs').deliveries(ctx)
 const ownership=attempt('Failure review',()=>require('./ownership.cjs').ownership(ctx))
 if(confirmed.summary.coverage!=='observed')issues.push('Slack receipts '+confirmed.summary.coverage+' · no inference from approvals')
 if(confirmed.issues.length||confirmed.summary.missing)issues.push('Missing or rejected Slack evidence')
 if(f)issues.push(...f.issues)
 const historical=qualify([...(watch||[]),...(history||[]),...(discovery?.records||[])],eligible)
 const prospective=[...(f?.methods||[]),...paperResults(evaluation,experiments)]
 const groups=sets(historical,prospective,eligible),counts=count(groups)
 const completeHistory=!!(watch&&history&&discovery)
 if(!completeHistory)for(const c of Object.keys(groups)){groups[c].additional=[];counts[c].additional=null}
 const supported=historical.filter(r=>r.completed>=5)
 const original=new Set(supported.filter(r=>r.source!=='T').map(r=>r.ticker))
 const distinctFive=new Set(supported.map(r=>r.ticker)).size
 const report={day,generatedAt:new Date().toISOString(),liveEnabled:false,status:issues.length?'partial':'current',issues,
  distinctFive,newDistinctFive:completeHistory?distinctFive-original.size:null,
  completeHistory,completeForward:!!f&&!f.issues.length,counts,organization,roster:require('../universe.cjs').summary(u),
  discovered:discovery&&{tested:discovery.tested,events:discovery.n,scanned:discovery.scanned,policy:discovery.version},
  sources:f?.coverage,ml:evaluation?.summary,experiments:experiments?.summary,delivery:confirmed.summary,investigations:ownership?.summary,
  plan:plan(day,counts,confirmed.rows,ownership)}
 assert(day===latest()&&!paused(),'Close changed or director paused')
 if(evaluation)save(file('evaluation.json.gz'),evaluation)
 if(experiments)save(file('experiments.json.gz'),experiments)
 if(ownership)save(file('investigations.json.gz'),{day,...ownership})
 save(file('deliveries.json.gz'),{day,...confirmed})
 save(file('historical.csv'),csv(historical))
 save(file('historical-five.csv'),csv(supported))
 save(file('additional.csv'),csv(supported.filter(r=>r.source==='T'&&groups[r.category].additional.includes(r.ticker))))
 save(file('prospective.csv'),csv(prospective))
 save(file('first-moves.json.gz'),{day,generatedAt:report.generatedAt,rows:
  historical.filter(r=>r.category==='D'&&r.source==='T'&&Number.isFinite(r.bullPct))})
 report.changes=snapshot(report,u.symbols,groups)
 attempt('V1-O board',()=>post(report,ownership?.focus))
 report.status=issues.length?'partial':'current'
 save(file('report.md'),render(report))
 save(file('report.json'),report)
 // Publish only after the new report and its CSV evidence agree. Display
 // errors cannot block research, issue new forecasts or affect Slack.
 if(fs.existsSync(source('dashboard/build.cjs'))){
  try{
   const display=require('../dashboard/build.cjs').publish()
   if(display.warnings.length)console.warn('Dashboard evidence gaps',display.warnings)
  }catch(e){console.warn('Dashboard refresh deferred until the next cycle',e.message.slice(0,200))}
 }
 return report
}
function run(){
 if(paused())return
 fs.mkdirSync(work,{recursive:true})
 // SQLite releases the lock on process exit, even after a forced timeout.
 const lock=new DatabaseSync(file('cycle.sqlite'))
 try{
  lock.exec('PRAGMA busy_timeout=10000; BEGIN IMMEDIATE')
  const report=cycle()
  console.log(JSON.stringify({day:report.day,status:report.status,counts:report.counts,issues:report.issues}))
  return report
 }finally{lock.close()}
}
module.exports={run,readiness,paperResults,protect}
if(require.main===module)run()

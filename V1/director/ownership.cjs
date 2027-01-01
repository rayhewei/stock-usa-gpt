'use strict'
const {DatabaseSync}=require('node:sqlite')
const path=require('node:path'),assert=require('node:assert/strict')
const {source,work,read,save}=require('./io.cjs')
const {next}=require('../calendar.cjs')
const {index}=require('../learning/contest.cjs')
const {compare}=require('../learning/compare.cjs')
const {priority,triage}=require('./feedback.cjs')
const {packet}=require('../learning/assign.cjs')
const {digest}=require('../organization/validation.cjs')
const series=r=>JSON.stringify([r.source,r.owner,r.symbol,r.category,r.direction,r.method])
const hypotheses={
 magnitude:'Recent comparable moves may be too small to reach the target.',
 exhaustion:'A reversal may follow the signal.',
 levels:'A nearby prior high or low may interrupt the move.'
}
function follow(miss,answer,candidates,day){
 const proposal=answer&&JSON.parse(answer.response)
 const experiment=proposal?.experiment||miss.experiment
 const evidence=candidates.filter(r=>series(miss)===series(r)&&r.origin>=miss.due&&r.origin>=(miss.logged||miss.due)&&
  (!proposal||r.origin>proposal.day)&&r.origin<=day)
 const studies=compare(evidence).map(g=>{
  const test=g.challengers.find(c=>c.name===experiment)
  const status=test.eligible?'independent review':g.n&&g.n%40===0&&!g.missing?'rejected at checkpoint':'collecting'
  return {policy:g.policy,status,control:g.n,hits:g.wins,pending:g.pending,missing:g.missing,...test}
 })
 const specialist=miss.source.startsWith('ml/')?miss.source.slice(3):miss.source.startsWith('specialist/')?miss.source.slice(11):miss.owner
 return {case:miss.id,sponsor:miss.owner,specialist,source:miss.source,ticker:miss.symbol,category:miss.category,
  method:miss.method,direction:miss.direction,origin:miss.origin,due:miss.due,reason:miss.reason,shortfall:miss.shortfall,
  task:answer?.task||null,response:answer?.record||null,experiment,hypothesis:proposal?.analysis||hypotheses[experiment],
  ownerTest:proposal?.test||null,ownerStatus:proposal?'answered':'open',studies}
}
function ownership({day,eligible}){
 const review=read(source('learning/work/report.json'))
 assert(review.day===day&&!review.liveEnabled&&!review.directorError,review.directorError||'Waiting for V1-L review')
 const events=read(source('learning/work/ledger.json.gz'),[])
 assert((events.at(-1)?.hash||'root')===review.chain,'V1-L settlement changed')
 const bySeries=new Map()
 for(const r of index(events).rows.values()){
  if(!eligible.has(r.symbol))continue
  if(r.due<=day&&r.status==='pending')r.status='missing'
  const id=series(r)
  if(!bySeries.has(id))bySeries.set(id,[])
  bySeries.get(id).push(r)
 }
 // Cache a compact case index. Read new assignments by monotone ID, without
 // copying hundreds of thousands of historical-only misses on each cycle.
 const file=path.join(work,'case-index.json.gz')
 const cache=read(file,{through:0,rows:[]})
 if(cache.through)assert(cache.hash===digest(cache.rows),'Changed case index')
 const db=new DatabaseSync(source('learning/work/memory.sqlite'),{readOnly:true})
 let batches,through
 try{
  db.exec('PRAGMA busy_timeout=4000; BEGIN')
  through=db.prepare('SELECT max(id) id FROM misses').get().id||0
  assert(through>=cache.through,'V1-L memory rollback')
  batches=db.prepare('SELECT b.*,a.response,a.record FROM batches b LEFT JOIN answers a ON b.task=a.task ORDER BY b.lastId').all()
  if(through>cache.through){
   const newRows=db.prepare("SELECT id,owner,category,method,direction,symbol,origin,due,reason,experiment,source,shortfall,logged FROM misses WHERE id>? AND source NOT LIKE 'replay%' ORDER BY id").all(cache.through)
   for(const r of newRows)cache.rows.push(r)
  }
  db.exec('COMMIT')
 }finally{db.close()}
 if(through>cache.through)save(file,{through,rows:cache.rows,hash:digest(cache.rows)})
 const pending=triage(batches.filter(b=>!b.record)),inbox={}
 for(const b of pending)inbox[b.owner]??=packet(b)
 const cases=[],byTask=new Map()
 for(const r of cache.rows){
  if(!eligible.has(r.symbol)||r.logged>day)continue
  const b=batches.find(v=>v.owner===r.owner&&v.firstId<=r.id&&v.lastId>=r.id)
  const item=follow(r,b,bySeries.get(series(r))||[],day)
  cases.push(item)
  if(b){
   if(!byTask.has(b.task))byTask.set(b.task,[])
   byTask.get(b.task).push(item)
  }
 }
 const focus={}
 for(const [owner,p] of Object.entries(inbox)){
  if(['B','D'].includes(owner))continue
  const items=byTask.get(p.task)||[]
  focus[owner]=items.sort((a,b)=>priority(a)-priority(b)||b.due.localeCompare(a.due)||a.case-b.case)
   .slice(0,4).map(({case:id,specialist,source,ticker,category,method,direction,reason,experiment})=>
    ({id,specialist,source,ticker,category,method,direction,reason,experiment}))
 }
 const seen=new Set()
 for(const item of cases)for(const s of item.studies)seen.add(JSON.stringify([item.ticker,item.category,item.method,item.direction,item.source,s.policy,s.name]))
 return {inbox,focus,cases,summary:{recorded:review.cases,openBatches:pending.length,
  overdue:pending.filter(t=>day>next(t.issued)).length,answered:review.answered,activeNonReplay:cases.length,
  deliveredMisses:cases.filter(c=>c.source.startsWith('delivered/')).length,
  linkedToTrial:cases.filter(c=>c.studies.length).length,uniqueTrials:seen.size,
  withMeasuredEvidence:cases.filter(c=>c.studies.some(t=>t.control)).length,
  awaitingOwner:cases.filter(c=>c.ownerStatus==='open').length,
  casesAtReview:cases.filter(c=>c.studies.some(t=>t.eligible)).length,
  casesRejected:cases.filter(c=>c.studies.some(t=>t.status==='rejected at checkpoint')).length}}
}
module.exports={follow,ownership}

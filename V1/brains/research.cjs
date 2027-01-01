'use strict'
const fs=require('node:fs'),path=require('node:path'),z=require('node:zlib')
const assert=require('node:assert/strict')
const {latest}=require('../calendar.cjs')
const K=require('../organization/validation.cjs')
const {replay}=require('../organization/replay.cjs')
const {roles}=require('./roles.cjs')
const {runTrial,describeExperiments}=require('./trials.cjs')
const {validate}=require('./llm.cjs')
const work=path.join(__dirname,'work')
const inboxLimit=Object.keys(roles).length-1
const read=f=>JSON.parse(fs.readFileSync(f))
const optional=f=>fs.existsSync(f)?read(f):null
function write(f,x,once=false){
 fs.mkdirSync(path.dirname(f),{recursive:true})
 const temp=f+'.'+process.pid+'.tmp'
 fs.writeFileSync(temp,JSON.stringify(x,null,2))
 if(once&&fs.existsSync(f))throw Error('Would overwrite '+path.basename(f))
 fs.renameSync(temp,f)
}
function snapshot(){
 const dir=path.join(__dirname,'../organization/work')
 const report=read(path.join(dir,'report.json')),events=JSON.parse(z.gunzipSync(fs.readFileSync(path.join(dir,'ledger.json.gz'))))
 replay(events,report)
 const day=latest()
 if(day!==report.day||report.stage!=='frozen')throw Error('Waiting for frozen organization slate')
 const issue=events.find(e=>e.kind==='issue'&&e.day===day)
 assert(issue&&issue.slate.policy===report.policy&&Date.parse(issue.slate.recorded)<=Date.now(),'Invalid issue')
 const board=optional(path.join(__dirname,'../board/work/report.json'))
 if(!board||board.day!==day||board.stage!=='frozen'||board.source!==report.policy||board.scope!=='local')throw Error('Waiting for frozen local board')
 const index=K.check(events)
 const history=K.history(events.slice(0,events.indexOf(issue)),report.policy)
 return {day,events,issue,index,history,report,board}
}
function packet(id,s,memory=[],inbox=[]){
 const role=roles[id],descriptions=describeExperiments()
 assert(role,'Unknown brain')
 const {day,issue,board,report}=s
 const {rows,sources,market}=issue.slate
 const evidence={day,scanned:report.scanned,requested:report.requested,regime:{market:market.market,volatility:market.volatility,breadth:market.breadth,stress:market.stress}}
 if(sources[id]){
  const {accepted,rejected,collapsed}=sources[id]
  evidence.myInputs={accepted,rejected,collapsed}
 }
 evidence.commonPanel=K.categories.map(category=>{
  const set=rows.filter(r=>r.category===category)
  return {category,n:set.length,ownVotes:set.filter(r=>r.votes[id]).length,
   confirmedByJ:set.filter(r=>r.calls.J).length,highRisk:set.filter(r=>r.risk==='high').length,
   rising:set.filter(r=>r.trend>0).length,louderVolume:set.filter(r=>r.relativeVolume>1).length,
   multipleVotes:set.filter(r=>Object.keys(r.votes).length>=2).length,
   disagreements:set.filter(r=>Object.values(r.votes).includes(1)&&Object.values(r.votes).includes(-1)).length}
 })
 if(['H','O','N','K','L','G','P','Q','R'].includes(id)){
  const {requests,completed,open,escalated,duplicateVotesCollapsed,meanResponseMs}=board.operations
  evidence.collaboration={requests,completed,open,escalated,duplicateVotesCollapsed,meanResponseMs}
  evidence.measurement=board.stats.map(({category,n,hits,missing,blocks,lift})=>({category,n,hits,missing,blocks,lift}))
 }
 if(id==='I'){
  const vision=optional(path.join(__dirname,'../vision/work/scores.json'))
  if(vision?.day===day)evidence.vision={round:vision.round,heads:vision.heads,winnerModes:vision.winners.map(i=>vision.recipes[i].mode)}
 }
 if(id==='M')evidence.rotation=market.rotation.map(([,ret])=>ret)
 const experiments=Object.fromEntries(role.experiments.map(k=>[k,descriptions[k]]))
 if(experiments.latency)experiments.latency='Diagnostic only. Board software meanResponseMs divided by itself plus 1000 milliseconds. No ticker picks.'
 for(const row of evidence.commonPanel){
  row.filterCounts={}
  for(const experiment of role.experiments){
   if(['latency','coverage','formula','rejections'].includes(experiment))continue
   const above=[.25,.5,.75].map(threshold=>runTrial({experiment,threshold,relation:'above',category:row.category},rows,s.history).summary)
   row.filterCounts[experiment]={eligible:above[0].eligible,above25_50_75:above.map(m=>m.selected)}
  }
 }
 return {id,role,evidence,memory:memory.slice(-5),inbox:inbox.slice(-inboxLimit),experiments}
}
function evaluate(proposal,rows,history,operations,sources){
 const result=runTrial(proposal,rows,history,sources)
 if(proposal.experiment==='latency'&&Number.isFinite(operations?.meanResponseMs)){
  const ms=operations.meanResponseMs
  const value=ms/(ms+1000)
  Object.assign(result.summary,{measurement:value,responseMs:ms,matches:proposal.relation==='above'?value>proposal.threshold:value<proposal.threshold,
   description:'Software review handling time divided by itself plus 1000 milliseconds. Diagnostic only.'})
 }
 return result
}
function seal(input,response,s,previous=null,now=new Date()){
 const {day,issue,history}=s
 const proposal=validate(input.id,roles[input.id],response.proposal,input)
 const start=Date.parse(issue.slate.recorded)
 assert(input.evidence.day===day&&K.clock(day,now)&&start<=now.getTime(),'Outside the forward window')
 assert(!previous||previous.day<day,'Already issued or backdated')
 const trial=evaluate(proposal,issue.slate.rows,history,input.evidence.collaboration,issue.slate.sources)
 const body={id:input.id,day,recorded:now.toISOString(),source:issue.hash,previous:previous?.hash||'root',inputHash:K.digest(input),
  model:response.model,elapsedMs:response.elapsedMs,proposal,trial,liveEnabled:false}
 return {...body,hash:K.digest(body)}
}
function outcome(record,index,day){
 const items=index.get(record.day)
 const picks=new Set(record.trial.picks.map(p=>p.symbol))
 let n=0,hits=0,missing=0,pending=0,controlN=0,controlHits=0,missed=0
 for(const {r,outcome:o} of items){
  if(r.category!==record.proposal.category||record.trial.summary.diagnosticOnly)continue
  const chosen=picks.has(r.symbol)
  if(r.due>day){if(chosen)pending++;continue}
  if(!o){if(chosen)missing++;continue}
  const hit=Number(K.won(r,o,(r.calls.J||r.calls.equal).d))
  controlN++;controlHits+=hit
  if(chosen){n++;hits+=hit}else missed+=hit
 }
 return {n,hits,missing,pending,controlN,controlHits,missed}
}
function records(dir=work){
 const root=path.join(dir,'rounds')
 if(!fs.existsSync(root))return []
 const result=[]
 for(const d of fs.readdirSync(root).filter(v=>/^20\d\d-\d\d-\d\d$/.test(v)).sort()){
  for(const id of Object.keys(roles)){
   const f=path.join(root,d,id,'record.json')
   if(fs.existsSync(f)){
    const record=read(f)
    assert(record.id===id&&record.day===d,'Misfiled record')
    result.push(record)
   }
  }
 }
 return result
}
function memoryFor(id,all,s){
 const memory=[],inbox=[]
 for(const r of all){
  if(r.day>=s.day)continue
  const p=r.proposal
  if(r.id===id){
   const m={day:r.day,hypothesis:p.hypothesis,experiment:p.experiment,category:p.category,relation:p.relation,threshold:p.threshold,lesson:p.lesson,selected:r.trial.summary.selected}
   if(p.formula)m.formula=p.formula
   if(!['B','D'].includes(id))m.outcome=outcome(r,s.index,s.day)
   memory.push(m)
  }
  if(p.recipient===id)inbox.push({from:r.id,day:r.day,question:p.question})
 }
 return {memory,inbox:inbox.filter(q=>!memory.length||q.day>=memory.at(-1).day).slice(-inboxLimit)}
}
module.exports={work,read,optional,write,snapshot,packet,evaluate,seal,outcome,records,memoryFor,inboxLimit}

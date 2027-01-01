'use strict'
// Descriptive same-date, same-budget contests. These never promote a model.
const fs=require('node:fs'),path=require('node:path'),z=require('node:zlib')
const {latest}=require('../calendar.cjs'),{canIssue}=require('../lab/forward.cjs')
const {contests,settle,load}=require('./contest.cjs')
const work=path.join(__dirname,'work')
const peers={A:'research',B:'b',C:'candles',D:'discovery',E:'ensemble',F:'f',G:'gpu'}
async function source(id){
 if(id==='G')return JSON.parse(fs.readFileSync(path.join(__dirname,'../gpu-research/work/state.json')))
 const file=id==='E'?'ledger.json.gz':'state.json'
 const r=await fetch('https://raw.githubusercontent.com/rayhewei/stock-usa-gpt/codex/v1-'+peers[id]+'-state/'+file,
  {signal:AbortSignal.timeout(15000)})
 if(!r.ok)throw Error('HTTP '+r.status)
 const body=Buffer.from(await r.arrayBuffer())
 return JSON.parse(id==='E'?z.gunzipSync(body):body)
}
function compare(id,agent,score){
 const day=score.day
 const {eligible}=require('../universe.cjs')
 score={...score,scores:Object.fromEntries(Object.entries(score.scores).filter(([,p])=>eligible(p[0])))}
 if(!Object.keys(score.scores).length)return []
 const rows=id==='E'?agent.open:agent.ledger.entries
 const alerts=[]
 for(const r of rows){
  const d=id==='E'?r.decisions.adaptive:r.direction
  if(r.origin!==day||![1,-1].includes(d)||!['A','B','C'].includes(r.category))continue
  if(id==='G'&&r.id!=='adaptive-G')continue
  alerts.push({day,category:r.category,symbol:r.symbol,direction:d===1?'bull':'bear',close:r.base??r.close})
 }
 const n=Object.keys(score.scores).length
 const picks=contests(score,{day,requested:n,scanned:n,alerts})
 const covered=new Set(picks.filter(p=>p.monitor).map(p=>p.category))
 return picks.filter(p=>covered.has(p.category)).map(p=>({...p,peer:id}))
}
function totals(rows){
 const closed=rows.filter(p=>['win','loss'].includes(p.status))
 return {wins:closed.filter(p=>p.status==='win').length,n:closed.length,
   pending:rows.filter(p=>p.status==='pending').length,missing:rows.filter(p=>p.status==='missing').length}
}
async function main(){
 const file=path.join(work,'peers.json.gz')
 const score=require('./work/scores.json'),day=latest(),frozen=load()
 if(day!==score.day||day!==frozen?.day||score.round!==frozen.round)throw Error('Waiting for frozen slate')
 const {symbols,closes}=require('../universe.cjs').universe(day),allowed=new Set(symbols)
 score.scores=Object.fromEntries(Object.entries(score.scores).filter(([s,p])=>allowed.has(s)&&closes.get(s)===p[0]))
 const ledger=fs.existsSync(file)?JSON.parse(z.gunzipSync(fs.readFileSync(file))):{rows:[],dates:{}}
 const {bars}=require('../scan.cjs')
 const cache=new Map()
 ledger.rows=ledger.rows.map(r=>settle(r,day,s=>{
  if(!cache.has(s)){try{cache.set(s,bars(s))}catch{cache.set(s,[])}}
  return cache.get(s)
 }))
 const status=ledger.dates[day]??={}
 await Promise.all(Object.keys(peers).map(async id=>{
  if(status[id]?.recorded||!canIssue(day))return
  try{
   const a=await source(id)
   if(a.day!==day){status[id]={waiting:true,last:a.day};return}
   const picks=compare(id,a,score)
   if(!canIssue(day))return
   status[id]={recorded:new Date().toISOString(),matched:picks.filter(p=>p.monitor).length}
   ledger.rows.push(...picks)
  }catch(e){status[id]={error:e.message.slice(0,120)}}
 }))
 const results=[]
 for(const peer of Object.keys(peers))for(const c of ['A','B','C']){
  const rows=ledger.rows.filter(p=>p.peer===peer&&p.category===c)
  if(!rows.length)continue
  results.push({peer,category:c,agent:totals(rows.filter(p=>p.monitor)),vision:totals(rows.filter(p=>p.vision)),fusion:totals(rows.filter(p=>p.fusion))})
 }
 fs.writeFileSync(file+'.tmp',z.gzipSync(JSON.stringify(ledger)))
 fs.renameSync(file+'.tmp',file)
 fs.writeFileSync(path.join(work,'peers.json'),JSON.stringify({day,status,results},null,2))
 console.log(day,status)
}
module.exports={compare}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1})

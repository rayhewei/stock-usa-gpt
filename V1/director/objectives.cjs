'use strict'
const fs=require('node:fs'),assert=require('node:assert/strict')
const {source,read}=require('./io.cjs')
const {above90}=require('../qualification.cjs')
const {categories,monitorCategories,spec}=require('../categories.cjs')
const {names}=require('../ml/ledger.cjs')
const side=d=>d==='bull'?1:d==='bear'?-1:d==='either'?0:d
function scanner({day,eligible,closes}){
 const panel=require('../fifteen.cjs').withStudy(read(source('latest.json')))
 assert(panel.day===day&&read(source('summary.json')).day===day,'Waiting for current scanner watch')
 const records=[]
 for(const r of panel.watch){
  if(!eligible.has(r.symbol))continue
  assert(r.day===day&&r.close===closes.get(r.symbol)&&['bull','bear'].includes(r.direction),'Stale scanner watch')
  records.push({source:'A',ticker:r.symbol,category:r.category,method:r.method,direction:side(r.direction),
   hits:r.wins,completed:r.n,active:r.active,...(r.category==='D'?require('../direction.cjs').firstMove(r):{})})
 }
 return records
}
function mlHistory({day,eligible,closes},chain){
 const report=read(source('ml/work/report.json')),input=read(source('ml/work/input.json'))
 assert(report.day===day&&report.stage==='frozen'&&report.history&&report.chain===chain&&input.day===day,'Waiting for V1-S history')
 const lines=fs.readFileSync(source('ml/work/history.csv'),'utf8').trimEnd().split(/\r?\n/)
 assert.equal(lines.shift(),'symbol,category,direction,method,hits,completed,precision,above90')
 const rows=[]
 for(const line of lines){
  const [ticker,category,d,method,w,n,,above]=line.split(',')
  if(!eligible.has(ticker))continue
  assert(input.closes[ticker]===closes.get(ticker)&&names.includes(method)&&above90(+w,+n)===(above==='1'),'Stale V1-S historical record')
  if(above==='1')rows.push({source:'S',ticker,category,direction:side(d),method,hits:+w,completed:+n,policy:report.policy})
 }
 for(const c of categories){
  const a=rows.filter(r=>r.category===c)
  assert(unique(a).length===report.history[c].tickers&&unique(a.filter(r=>r.completed>=5)).length===report.history[c].five,'V1-S historical counts changed')
 }
 return rows
}
function qualify(rows,eligible){
 return rows.filter(r=>eligible.has(r.ticker)&&monitorCategories.includes(r.category)&&r.method&&
  (r.direction===1||r.direction===-1||spec(r.category).either&&r.direction===0)&&above90(r.hits,r.completed))
}
const unique=rows=>[...new Set(rows.map(r=>r.ticker))].sort()
function sets(history,forward,eligible){
 const qualified=qualify(history,eligible),prospective=qualify(forward,eligible)
 return Object.fromEntries(monitorCategories.map(c=>{
  const h=qualified.filter(r=>r.category===c),p=prospective.filter(r=>r.category===c)
  const five=h.filter(r=>r.completed>=5)
  const prior=new Set(five.filter(r=>r.source!=='T').map(r=>r.ticker))
  return [c,{historical:unique(h),five:unique(five),
   additional:unique(five.filter(r=>r.source==='T'&&!prior.has(r.ticker))),
   prospective:unique(p),validated:unique(p.filter(r=>r.validated===true)),
   approved:unique(p.filter(r=>r.approved===true&&r.validated===true))}]
 }))
}
function count(groups){
 return Object.fromEntries(Object.entries(groups).map(([c,values])=>[c,
  Object.fromEntries(Object.entries(values).map(([name,tickers])=>[name,tickers.length]))]))
}
function csv(rows){
 const fields=['category','ticker','source','method','direction','hits','completed','accuracy','atLeastFive','validated','approved','policy']
 const quote=v=>'"'+String(v??'').replaceAll('"','""')+'"'
 return [fields.join(','),...rows.map(r=>{
  const data={...r,accuracy:r.completed?(100*r.hits/r.completed).toFixed(4)+'%':'',atLeastFive:r.completed>=5,
   direction:spec(r.category).either?(r.direction===0?'either':'either (hint '+(r.direction===1?'bull':'bear')+')'):r.direction===1?'bull':'bear'}
  return fields.map(k=>quote(data[k])).join(',')
 })].join('\n')+'\n'
}
function plan(day,counts,delivered,ownership){
 // Six design slots, five additional evaluation slots and three alert
 // review slots. The other four leads retain scientific and process oversight.
 const history=[...categories].sort((a,b)=>counts[a].five-counts[b].five)
 const forward=[...categories].sort((a,b)=>(counts[b].five-counts[b].validated)-(counts[a].five-counts[a].validated))
 const priorities=Object.fromEntries(categories.map(c=>[c,new Set(delivered.filter(r=>r.eligible&&r.status==='loss'&&r.category===c).map(r=>r.signal)).size]))
 const alerts=[...categories].sort((a,b)=>priorities[b]-priorities[a]||counts[a].validated-counts[b].validated)
 const objectives=['Discover additional historical methods above 90%, prioritizing five or more completed predictions.',
  'Accumulate independent prospective evidence and preserve the validation requirements.',
  'Investigate confirmed Slack misses and test improvements on later frozen controls.']
 const roles={}
 for(const [index,ids] of ['ABCDFI','EGJMN','LOS8','HKPQR'].entries()){
  const members=index===2?['L','O','S8']:[...ids]
  const order=[history,forward,alerts,history][index]
  members.forEach((id,j)=>{
   const focus=ownership?.focus?.[id]
   const category=focus?.[0]?.category||order[[0,1,2,0,0,1][j]]
   roles[id]={objective:objectives[index]||'Audit ownership, evidence quality, uncertainty and research allocation.',
    category,focus:focus||[],task:ownership?.inbox?.[id]?.task}
   if(['B','D'].includes(id))roles[id]={objective:objectives[0],topic:'Independent historical discovery with a fixed prospective test.'}
  })
 }
 return {day,objectives,history,forward,alerts,roles,priority:history[0]}
}
module.exports={scanner,mlHistory,qualify,sets,count,csv,plan}

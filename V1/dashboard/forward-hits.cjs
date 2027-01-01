'use strict'
// A Slack method's prior forward history comes from its own GitHub ledger.
// The alert's subsequent outcome is a separate observation.
const assert=require('node:assert/strict')
const path=require('node:path')
const {work,read}=require('../director/io.cjs')
const {files,verify}=require('../director/cloud.cjs')
const {next,session}=require('../calendar.cjs')
const {spec,hitChange}=require('../categories.cjs')
const {summarize}=require('../lab/forward.cjs')
const {measures}=require('../ensemble/consensus.cjs')
const {originClose,windowFor}=require('../settlement.cjs')
const {prices}=require('../learning/scanner.cjs')

const valid=d=>/^20\d\d-\d\d-\d\d$/.test(d)&&session(d)&&new Date(d).toISOString().slice(0,10)===d
function result(windows,completed,hits,n){
 assert(windows.length===hits&&completed===n)
 return {hits,completed,windows}
}

function monitor({day,ledger,audit},r,m,side,d){
 const id=[r.ticker,m.method,side].join('/')
 const same=x=>x.id===id&&x.category===r.category
 const entries=ledger.entries.filter(same).sort((a,b)=>a.origin.localeCompare(b.origin))
 const stats=ledger.stats.filter(same)
 assert(stats.length===1&&entries.length)
 const [tally]=summarize(entries,[])
 for(const key of ['wins','n','origins','pending','missing'])assert.equal(stats[0][key],tally[key])
 const windows=[]
 let after='',issued=false,completed=0
 for(const e of entries){
  const {origin,due,base,status,settled}=e
  assert(e.symbol===r.ticker&&e.direction===d&&Number.isFinite(base)&&base>0)
  assert(valid(origin)&&origin>=after&&origin<=day&&due===next(origin,spec(r.category).h))
  after=due
  if(origin===r.origin){
   assert(base===r.close&&due===r.due)
   issued=true
  }
  assert(['pending','missing','win','loss'].includes(status)&&(status==='pending')===(due>day))
  if(status==='pending'||status==='missing')continue
  assert(valid(settled)&&settled>=due&&settled<=day)
  // Repairs after the signal cannot retroactively enter its track record.
  if(settled>r.origin)continue
  completed++
  if(status==='win')windows.push({origin,due,base})
 }
 assert(issued)
 if(m.forwardHits!=null||m.forwardCompleted!=null)
  return result(windows,completed,m.forwardHits,m.forwardCompleted)
 // Receipts omit monitor forward counts. Require a uniquely linked, verified
 // receipt and ledger entry. Where available, also reconcile the issue audit.
 assert(m.evidence?.includes('Monitor receipt')&&!m.evidence.includes('Ensemble receipt'))
 if(day===r.origin){
  const row=audit.notifications.find(({alert:a,level})=>a.symbol===r.ticker&&a.category===r.category&&
   a.method===m.method&&a.direction===side&&a.close===r.close&&a.n===m.completed&&a.wins===m.hits&&level===r.level)
  return result(windows,completed,row.forward.wins,row.forward.n)
 }
 return {hits:windows.length,completed,windows}
}

function ensemble({day,ledger},r,m,d,load){
 const group=m.method.slice(2)
 assert(measures.includes(group)&&m.basis==='forward'&&r.level===2)
 const s=ledger.byTicker[[r.ticker,group,r.category,d].join('/')]
 const origins=Object.keys(s.origins).sort()
 assert(s.n===s.dates&&s.n===origins.length)
 const same=e=>e.symbol===r.ticker&&e.category===r.category
 const open=ledger.open.filter(e=>same(e)&&e.origin===r.origin&&e.decisions[group]===d)
 if(open.length)assert(open.length===1&&open[0].close===r.close&&open[0].due===r.due&&!s.origins[r.origin])
 else assert(s.origins[r.origin]===true)
 // byTicker identifies the exact group's calls. The ensemble training rows
 // retain settlement dates and sides, but no entry price. Recheck both sides
 // against the shared bars before returning any reconstructed base.
 const rows=load(r.ticker,r.origin)
 assert(originClose(rows,r.origin)===r.close)
 const outcomes=new Map()
 for(const e of ledger.training.filter(same)){
  assert(!outcomes.has(e.origin))
  outcomes.set(e.origin,e)
 }
 const windows=[]
 const {either,h}=spec(r.category)
 let after='',completed=0
 for(const origin of origins){
  if(origin>=r.origin)break
  const due=next(origin,h),out=outcomes.get(origin)
  assert(s.origins[origin]===true&&valid(origin)&&origin>=after&&due<=r.origin)
  assert(out?.due===due&&valid(out.settled)&&out.settled>=due&&out.settled<=day)
  after=due
  if(out.settled>r.origin)continue
  const base=originClose(rows,origin),{bars}=windowFor(rows,origin,base,r.category,due)
  assert(bars&&bars.some(b=>hitChange(b.high/base-1,r.category))===out.up&&
   bars.some(b=>hitChange(1-b.low/base,r.category))===out.down)
  completed++
  if(either?out.up||out.down:d===1?out.up:out.down)windows.push({origin,due,base})
 }
 return result(windows,completed,m.hits,m.completed)
}

function forwardBook({dir=work,load=prices}={}){
 const mirrors=new Map()
 function mirror(kind){
  if(!mirrors.has(kind)){
   mirrors.set(kind,null)
   const snapshot=read(path.join(dir,path.basename(files[kind])),null)
   if(snapshot&&valid(snapshot.day))mirrors.set(kind,verify(snapshot,kind,snapshot.day))
  }
  return mirrors.get(kind)
 }
 return function forward(r,m){
  if(!m?.delivered||!r?.level)return null
  try{
   const {either,h}=spec(r.category)
   const side=m.hint||(either?null:r.direction)
   assert(['bull','bear'].includes(side)&&r.direction===(either?'either':side))
   const kind=m.method.startsWith('E/')?'ensemble':'monitor',d=side==='bull'?1:-1
   const snapshot=mirror(kind)
   assert(snapshot&&valid(r.origin)&&r.origin<=snapshot.day&&r.due===next(r.origin,h))
   return kind==='monitor'?monitor(snapshot,r,m,side,d):ensemble(snapshot,r,m,d,load)
  }catch{return null}
 }
}
module.exports={forwardBook}

'use strict'
// Read-only with respect to all model outputs and alert ledgers.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {latest,next,session}=require('../calendar.cjs')
const {categories,categoryLabel,spec}=require('../categories.cjs')
const {summarize,canIssue}=require('../lab/forward.cjs')
const {pass}=require('../supervisor/gate.cjs')
const {signal}=require('../pretrain/run.cjs')
const {disputed}=require('./check-origin.cjs')
const {bars}=require('../scan.cjs')
const {eligible,universe}=require('../universe.cjs')
const {outcome,blendModels,pool}=require('./trials.cjs')
const rawModels=['control','large','long','tcn','patch']
const key=e=>e.id+'|'+e.category
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'))
const digest=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')
function save(f,data){
 const text=JSON.stringify(data)
 if(fs.existsSync(f)&&fs.readFileSync(f,'utf8')===text)return
 fs.writeFileSync(f+'.tmp',text)
 fs.renameSync(f+'.tmp',f)
}
function clock(day,iso,now){
 const issued=new Date(iso)
 if(!session(day)||!Number.isFinite(+issued)||issued>now||!canIssue(day,issued))return false
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hourCycle:'h23',hour:'2-digit'}).formatToParts(issued).map(p=>[p.type,p.value]))
 const date=[parts.year,parts.month,parts.day].join('-')
 return date>day||date===day&&+parts.hour>=16
}
function market(data,day,closes){
 for(const symbol of ['SPY','QQQ']){
  const rows=data(symbol)
  if(!rows||rows.length<21)continue
  if(rows.at(-1).date!==day||rows.at(-1).close!==closes.get(symbol))throw Error('Benchmark changed '+symbol)
  const from=rows.at(-21),to=rows.at(-1)
  if(next(from.date,20)!==day||!(from.close>0&&to.close>0))throw Error('Invalid benchmark')
  return {symbol,from:from.date,previous:from.close,close:to.close,regime:to.close>=from.close?'rising':'falling'}
 }
 throw Error('No benchmark')
}
function select(seed,raw,blend,benchmark,now,allowed){
 const origin=raw.day
 if(origin!==blend.day||raw.signature!==blend.signature||raw.issuedAt!==blend.sourceIssuedAt||
    !clock(origin,raw.issuedAt,now)||!clock(origin,blend.issuedAt,now)||!canIssue(origin,now)||
    raw.models.join()!==rawModels.join()||blend.models.join()!==blendModels.join()||
    raw.rows.length!==blend.rows.length||raw.rows.some((r,i)=>JSON.stringify(pool(r))!==JSON.stringify(blend.rows[i])))throw Error('Unmatched or late forecasts')
 return selections(seed,[raw,blend],benchmark,origin,allowed)
}
function selections(seed,sources,benchmark,origin,allowed){
 const entries=[],seen=new Set()
 for(const source of sources){
  const map=new Map(source.rows.map(r=>[r[0],r]))
  if(map.size!==source.rows.length)throw Error('Duplicate ticker')
  for(const [j,category] of categories.entries())for(const [k,model] of source.models.entries()){
   if(![...rawModels,'mean','agreement','rangeV1'].includes(model))continue
   if(source.models.includes('rangeV1')&&model!=='rangeV1')continue
   if(source.models.includes('mean')&&model==='control')continue
   for(const rule of ['top','screen'])for(const symbol of source.picks[j][k][rule]){
    const [,base,v]=map.get(symbol)
    if(!eligible(base)||allowed&&!allowed(symbol,base))continue
    const {direction,score}=signal(v[k],j)
    const id=[seed,model,rule,symbol,direction===1?'bull':'bear'].join('/')
    const e={id,seed,model,rule,symbol,base,direction,category,origin,due:next(origin,spec(category).h),
      regime:benchmark.regime,status:'pending',score}
    if(!(base>0)||seen.has(key(e)))throw Error('Invalid or duplicate pick')
    if(j===2)e.firstSide={bull:v[k][4],bear:v[k][5],sameBar:v[k][6],neither:v[k][7]}
    seen.add(key(e));entries.push(e)
   }
  }
 }
 return entries
}
function settle(e,day,data){
 if(e.due>day||['win','loss'].includes(e.status))return e
 if(disputed(e.origin,e.symbol,e.base))return {...e,status:'missing',missingReason:'origin review'}
 const rows=data(e.symbol)||[],hit=outcome(rows,e.origin,e.base,e.category)
 if(!hit)return {...e,status:'missing'}
 const win=e.category==='C'?hit[0]||hit[1]:hit[e.direction===1?0:1]
 const result={...e,status:win?'win':'loss',settled:day}
 delete result.missingReason
 if(e.category==='C'){
  result.side='neither'
  for(const row of rows){
   if(row.date<=e.origin||row.date>e.due)continue
   const up=row.high/e.base-1>.15+1e-10,down=1-row.low/e.base>.15+1e-10
   if(up||down){result.side=up&&down?'sameBar':up?'bull':'bear';break}
  }
 }
 return result
}
function evidence(entries,previous){
 const groups=new Map()
 for(const e of entries){
  if(!groups.has(key(e)))groups.set(key(e),[])
  groups.get(key(e)).push(e)
 }
 return summarize(entries,previous).map(s=>{
  const rows=groups.get(key(s)),done=rows.filter(e=>['win','loss'].includes(e.status))
  const split=regime=>{
   const r=done.filter(e=>e.regime===regime)
   return {dates:new Set(r.map(e=>e.origin)).size,wins:r.filter(e=>e.status==='win').length,n:r.length}
  }
  const stats={...s,rising:split('rising'),falling:split('falling'),forwardGate:pass(s,rows)}
  if(s.category==='C'){
   const clear=done.filter(e=>['bull','bear'].includes(e.side))
   stats.firstSide={correct:clear.filter(e=>e.side===(e.direction===1?'bull':'bear')).length,n:clear.length,
    sameBar:done.filter(e=>e.side==='sameBar').length,neither:done.filter(e=>e.side==='neither').length}
  }
  return stats
 })
}
function reportText(state,report){
 const rows=['# GPU paper forecasts through '+state.day,'',
 'Selections can overlap across seeds, models and screens. Counts do not represent independent trades. Only symbols selected by a screen appear here. The paper gate alone cannot authorize an alert.','',
 '| Category | Distinct symbols | Pending | Of which in price review | Hits / settled | Missing | Next maturity | Passing forward gate |',
 '|---|---:|---:|---:|---:|---:|---|---:|']
 for(const r of report)rows.push('| '+[categoryLabel(r.category),r.symbols,r.pending,r.originReview,r.settled?r.wins+' / '+r.settled:'—',r.missing,r.due||'—',r.forwardGate.length].join(' | ')+' |')
 rows.push('','## Evidence by method','','Each series separates seed, model, selection rule, ticker and predicted direction. A dash means no settled observations. Category X requires either move. Its side score uses only cases with a clear first side. Same-day crossings of both targets are ambiguous.','',
 '| Category | Series | Hits / settled | Dates | Rising | Falling | Pending | Missing | Correct first side | Both same day | Neither | Forward gate |',
 '|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|')
 const frac=r=>r?.n?r.wins+'/'+r.n:'—'
 for(const s of [...state.stats].sort((a,b)=>Number(b.forwardGate)-Number(a.forwardGate)||b.origins-a.origins||a.category.localeCompare(b.category)||a.id.localeCompare(b.id))){
  const d=s.firstSide
  rows.push('| '+[categoryLabel(s.category),s.id,frac(s),s.origins,frac(s.rising),frac(s.falling),s.pending,s.missing,d?.n?d.correct+'/'+d.n:'—',d?.sameBar??'—',d?.neither??'—',s.forwardGate?'passed':s.status==='retired'?'retired':'not passed'].join(' | ')+' |')
 }
 return rows.join('\n')+'\n'
}
function run(){
 const root=path.join(__dirname,'work','prospective'),day=latest()
 if(!fs.existsSync(root))return
 const file=path.join(root,'tickers.json')
 const state=fs.existsSync(file)?read(file):{entries:[],stats:[],sources:{}}
 if(state.day>day)throw Error('Cannot backdate ticker ledger')
 const control=require('./calendar_control.cjs')
 const calendarFile=path.join(root,'calendar-control.json')
 const calendar=fs.existsSync(calendarFile)?read(calendarFile):{dates:{},entries:[]}
 const cache=new Map()
 function data(s){
  if(!cache.has(s)){try{cache.set(s,bars(s,day))}catch{cache.set(s,null)}}
  return cache.get(s)
 }
 // A frozen trial may precede a same-day eligibility change. Filter new
 // ticker and control calls only. Earlier issues still settle below.
 let current
 function allowed(symbol,close){
  if(!current){
   const screen=universe(day)
   current=new Map(screen.symbols.map(s=>[s,screen.closes.get(s)]))
  }
  return current.get(symbol)===close
 }
 function addControl(raw,seed){
  const rows=raw.rows.filter(([s,c])=>allowed(s,c))
  if(rows.length)control.freeze(calendar,{...raw,rows},seed,new Date(),clock)
 }
 for(const seed of fs.readdirSync(root).filter(s=>/^\d+$/.test(s))){
  const a=path.join(root,seed,day+'.json'),b=path.join(root,'blend-v1-'+seed,day+'.json')
  if(!fs.existsSync(a)||!fs.existsSync(b))continue
  const k=day+'/'+seed,hash=digest(a)+digest(b)
  if(state.sources[k]){
   if(state.sources[k].hash!==hash)throw Error('Source forecast changed '+k)
   if(!calendar.dates[day]&&canIssue(day))addControl(read(a),seed)
   continue
  }
  if(!canIssue(day))continue
  const raw=read(a),blend=read(b)
  if(raw.day!==day)throw Error('Unexpected date')
  const benchmark=market(data,day,new Map(raw.rows.map(([s,c])=>[s,c])))
  const additions=select(seed,raw,blend,benchmark,new Date(),allowed)
  if(!canIssue(day))throw Error('Issue window closed')
  addControl(raw,seed)
  state.entries.push(...additions)
  state.sources[k]={hash,benchmark,recorded:new Date().toISOString()}
 }
 for(const folder of fs.readdirSync(root).filter(s=>/^range-v1-\d+$/.test(s))){
  const seed=folder.split('-').at(-1),source=state.sources[day+'/'+seed],file=path.join(root,folder,day+'.json')
  if(!source||!fs.existsSync(file))continue
  const hash=digest(file)
  if(source.rangeHash){
   if(hash!==source.rangeHash)throw Error('Range forecast changed')
   continue
  }
  if(!canIssue(day))continue
  const raw=read(path.join(root,seed,day+'.json')),range=read(file)
  if(range.signature!==require('./range.cjs').signature||range.day!==day||!clock(day,range.issuedAt,new Date())||
     range.models.join()!=='control,rangeV1'||raw.issuedAt!==range.sourceIssuedAt||range.rows.length!==raw.rows.length||
     range.rows.some(([s,b,p],i)=>s!==raw.rows[i][0]||b!==raw.rows[i][1]||p[0].join()!==raw.rows[i][2][0].join()))throw Error('Unmatched range source')
  state.entries.push(...selections(seed,[range],source.benchmark,day,allowed))
  source.rangeHash=hash
 }
 state.day=day
 state.entries=state.entries.map(e=>settle(e,day,data))
 state.stats=evidence(state.entries,state.stats)
 const report=categories.map(category=>{
  const rows=state.entries.filter(e=>e.category===category),stats=state.stats.filter(s=>s.category===category)
  const pending=rows.filter(e=>e.status==='pending')
  return {category,symbols:new Set(rows.map(e=>e.symbol)).size,pending:pending.length,originReview:pending.filter(e=>disputed(e.origin,e.symbol,e.base)).length,
   due:pending.map(e=>e.due).sort()[0]||null,missing:rows.filter(e=>e.status==='missing').length,
   settled:stats.reduce((n,s)=>n+s.n,0),wins:stats.reduce((n,s)=>n+s.wins,0),
   forwardGate:stats.filter(s=>s.forwardGate).map(s=>s.id)}
 })
 save(file,state)
 if(calendar.anchor){
  calendar.entries=calendar.entries.map(e=>settle(e,day,data))
  save(calendarFile,calendar)
  save(path.join(root,'calendar-comparison.json'),{day,anchor:calendar.anchor,series:control.compare(calendar,state.entries)})
 }
 save(path.join(root,'ticker-summary.json'),{day,report})
 const md=path.join(root,'ticker-evidence.md'),text=reportText(state,report)
 if(!fs.existsSync(md)||fs.readFileSync(md,'utf8')!==text){
  fs.writeFileSync(md+'.tmp',text)
  fs.renameSync(md+'.tmp',md)
 }
 console.log(JSON.stringify(report))
}
module.exports={select,selections,clock,market,settle,evidence}
if(require.main===module)run()

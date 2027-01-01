'use strict'
// Read only the producer's checked audit and sanitized delivery records. The
// dashboard never sends, decrypts, changes a forecast or promotes a method.
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const {latest,next,session}=require('../calendar.cjs')
const {targets,spec}=require('../categories.cjs')
const {above90}=require('../qualification.cjs')
const {eligible}=require('../universe.cjs')
const {won}=require('../organization/validation.cjs')
const {windowFor}=require('../settlement.cjs')
const {prices}=require('../learning/scanner.cjs')
const {work,read}=require('../director/io.cjs')
const {verify,files}=require('../director/cloud.cjs')
const {sources,check}=require('../director/deliveries.cjs')

function validDay(day){
 return /^20\d\d-\d\d-\d\d$/.test(day)&&Number.isFinite(Date.parse(day))&&
  new Date(day).toISOString().slice(0,10)===day&&session(day)
}
const pct=x=>Number.isFinite(x)&&x>=0&&x<=100?x:null

// Only the pre-receipt reconciliations checked against the actual Slack DM
// use this format. Neither a desktop .sent file nor a scanner pick suffices.
const header='closeDate,ticker,category,level,slackDelivered,method,hits,completed,historicalEitherDirectionAccuracyPct,bullishFirstPct,bearishFirstPct,neitherPct,close,aboveUSD,belowUSD,through,forwardHits,forwardCompleted'
function reconciled(file,day){
 const lines=fs.readFileSync(file,'utf8').trim().split(/\r?\n/)
 assert(lines.shift()===header&&lines.length)
 return lines.map(line=>{
  const fields=line.split(',')
  assert(fields.length===18&&fields.every(x=>x.trim().length))
  const [origin,ticker,category,level,sent,method,hits,n,rate,bull,bear,neither,close,upper,lower,due,fw,fn]=fields
  const target=targets(+close,category)
  assert(origin===day&&category==='C'&&/^[A-Z]+(?:[.-][A-Z]+)*$/.test(ticker)&&/^[a-zA-Z0-9_-]+$/.test(method))
  assert(['yes','no'].includes(sent)&&['1','2'].includes(level)&&eligible(+close)&&due===next(day,spec(category).h))
  assert(target.bullAbove===+upper&&target.bearBelow===+lower&&above90(+hits,+n)&&+n>=5)
  assert(Math.abs(+rate-100*hits/n)<.006&&[bull,bear,neither].every(x=>pct(+x)!==null)&&+bull+(+bear)+(+neither)<=100.2)
  assert([+fw,+fn].every(Number.isSafeInteger)&&+fw>=0&&+fw<=+fn)
  return {ticker,category,level:+level,close:+close,method,hits:+hits,completed:+n,
   bullPct:+bull,bearPct:+bear,neitherPct:+neither,forwardHits:+fw,forwardCompleted:+fn,
   approved:true,delivered:sent==='yes',source:'Verified Slack history'}
 })
}
function fromAudit({alert:a,level,forward}){
 return {ticker:a.symbol,category:a.category,hint:a.direction,level,close:a.close,method:a.method,
  hits:a.wins,completed:a.n,bullPct:a.bullFirstPct,bearPct:a.bearFirstPct,
  bothPct:a.bothSameDayPct,neitherPct:a.neitherPct,forwardHits:forward.wins,
  forwardCompleted:forward.n,approved:true,source:'GitHub audit'}
}
function fromReceipt(item,source){
 return {ticker:item.ticker,category:item.category,hint:item.hint,level:item.level,close:item.base,
  method:item.method,hits:item.wins,completed:item.n,delivered:true,...item.first,
  source:source==='ensemble'?'Ensemble receipt':'Monitor receipt'}
}
function settle(r,asOf,load,bars){
 if(!r.delivered)return null
 if(r.due>asOf)return 'pending'
 const id=r.ticker+'/'+r.due
 if(!bars.has(id)){
  try{bars.set(id,load(r.ticker,r.due))}catch{bars.set(id,null)}
 }
 const w=windowFor(bars.get(id),r.origin,r.close,r.category,r.due)
 if(!w.bars)return 'missing'
 const up=Math.max(...w.bars.map(x=>x.high/r.close-1)),down=Math.max(...w.bars.map(x=>1-x.low/r.close))
 return won(r,{up,down},r.direction==='bull'?1:-1)?'win':'loss'
}

// Group signals but keep distinct methods and side hints. Evidence from one
// ticker or method cannot alter another method's hit count or qualification.
function merge(day,items,receiptSources,asOf,load){
 const groups=new Map(),bars=new Map()
 for(const x of items){
  const {ticker,category,hint,level,close,method,hits,completed}=x
  const direction=spec(category).either?'either':hint
  if(!eligible(close)||!above90(hits,completed)||completed<5||!['bull','bear','either'].includes(direction))continue
  const key=[ticker,category,direction,level,close].join('/')
  if(!groups.has(key)){
   const {bullAbove,bearBelow}=targets(close,category)
   const upper=direction==='bear'?null:bullAbove,lower=direction==='bull'?null:bearBelow
   groups.set(key,{ticker,category,direction,level,origin:day,due:next(day,spec(category).h),close,upper,lower,methods:[]})
  }
  const r=groups.get(key)
  let m=r.methods.find(v=>v.method===method&&v.hits===hits&&v.completed===completed&&(!v.hint||!hint||v.hint===hint))
  if(!m){
   m={method,hits,completed,direction,hint:hint||null,approved:null,delivered:null,
    basis:method.startsWith('E/')?'forward':'historical',evidence:[]}
   r.methods.push(m)
  }
  m.hint??=hint??null
  for(const field of ['bullPct','bearPct','bothPct','neitherPct'])m[field]??=pct(x[field])
  for(const field of ['forwardHits','forwardCompleted'])m[field]??=x[field]??null
  if(x.approved)m.approved=true
  if(x.delivered===true||x.delivered===false&&m.delivered===null)m.delivered=x.delivered
  for(const name of x.evidence||[x.source])if(!m.evidence.includes(name))m.evidence.push(name)
 }
 for(const r of groups.values()){
  // A complete accepted digest establishes which methods appeared. Without
  // that digest or a manual reconciliation, an approval has unknown delivery.
  for(const m of r.methods){
   if(m.approved&&m.delivered===null&&receiptSources.monitor==='accepted')m.delivered=false
  }
  r.methods.sort((a,b)=>Number(!!b.delivered)-Number(!!a.delivered)||b.completed-a.completed||b.hits-a.hits||a.method.localeCompare(b.method))
  r.approved=r.methods.some(m=>m.approved)?true:null
  r.delivered=r.methods.some(m=>m.delivered)?true:r.methods.every(m=>m.delivered===false)?false:null
  r.source=[...new Set(r.methods.flatMap(m=>m.evidence))].join(' · ')
  r.status=settle(r,asOf,load,bars)
 }
 return [...groups.values()]
}

// Build once for the whole refresh. The GitHub mirror contains one close at a
// time. Passing a saved prior day preserves approvals when that mirror advances
// and allows a late receipt to confirm an already archived signal.
function signalBook({asOf=latest(),dir=work,load=prices,extraReceipts=null}={}){
 assert(validDay(asOf))
 const byDay=new Map(),errors=[]
 function entry(day){
  if(!byDay.has(day))byDay.set(day,{items:[],sources:{},audit:false})
  return byDay.get(day)
 }
 try{
  const mirror=read(path.join(dir,path.basename(files.monitor)),null)
  if(mirror&&mirror.day<=asOf){
   assert(validDay(mirror.day))
   const {audit}=verify(mirror,'monitor',mirror.day)
   const record=entry(mirror.day)
   record.items.push(...audit.notifications.map(fromAudit))
   record.audit=true
  }
 }catch{errors.push('GitHub audit failed verification.')}
 for(const file of fs.existsSync(dir)?fs.readdirSync(dir):[]){
  const day=/^slack-signals-(20\d\d-\d\d-\d\d)\.csv$/.exec(file)?.[1]
  if(!day||!validDay(day)||day>asOf)continue
  try{
   const items=reconciled(path.join(dir,file),day),record=entry(day)
   record.items.push(...items)
   record.sources.monitor='verified'
   record.audit=true
  }catch{errors.push('Skipped invalid Slack reconciliation for '+day+'.')}
 }
 for(const source of sources){
  try{
   let events=check(read(path.join(dir,'receipts',source+'.json'),[]),source)
   if(extraReceipts){
    try{
     const extra=check(read(path.join(extraReceipts,source+'.json'),[]),source)
     const common=Math.min(events.length,extra.length)
     for(let i=0;i<common;i++)assert.equal(events[i].hash,extra[i].hash)
     if(extra.length>events.length)events=extra
    }catch{errors.push('Skipped inconsistent web receipt history for '+source+'.')}
   }
   for(const event of events){
    if(event.day>asOf)continue
    const record=entry(event.day)
    record.sources[source]=event.kind
    for(const item of event.items)record.items.push(fromReceipt(item,source))
   }
  }catch{errors.push('Skipped invalid '+source+' receipt history.')}
 }
 function get(day,prior){
  assert(validDay(day)&&day<=asOf,'Expected a completed US session')
  const data=byDay.get(day),items=[]
  if(prior?.day!==day)prior=null
  for(const row of prior?.rows||[]){
   if(row.origin!==day||row.due!==next(day,spec(row.category).h))continue
   for(const m of row.methods)items.push({...m,ticker:row.ticker,category:row.category,close:row.close,level:row.level})
  }
  const receiptSources={monitor:null,ensemble:null,...prior?.receiptSources,...data?.sources}
  const auditAvailable=!!(data?.audit||prior?.auditAvailable)
  const rows=merge(day,items.concat(data?.items||[]),receiptSources,asOf,load)
  const observed=sources.filter(s=>receiptSources[s])
  const coverage=observed.length===sources.length&&!rows.some(r=>r.delivered===null)?'observed':observed.length?'partial':'unavailable'
  const notes=errors.slice()
  if(!auditAvailable)notes.push('No matching GitHub approval audit.')
  if(coverage==='unavailable')notes.push('Slack delivery is unknown for this close.')
  if(coverage==='partial')notes.push('Some Slack delivery evidence is unavailable.')
  if(receiptSources.monitor==='verified')notes.push('Monitor delivery was checked against the Slack message.')
  if(rows.some(r=>r.status==='missing'))notes.push('Some completed price windows could not be verified.')
  return {day,rows,coverage,notes,receiptSources,auditAvailable}
 }
 return {days:[...byDay.keys()].sort(),get}
}
const signals=(day,{prior,...options}={})=>signalBook(options).get(day,prior)
const signalDays=options=>signalBook(options).days
module.exports={signals,signalDays,signalBook}

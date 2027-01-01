'use strict'
// Publish a local, static viewer. Its only inputs are completed research
// reports, already recorded approvals and verified delivery evidence.
const fs=require('node:fs'),path=require('node:path'),z=require('node:zlib')
const {DatabaseSync}=require('node:sqlite')
const {createHash}=require('node:crypto')
const assert=require('node:assert/strict')
const {session,next,latest}=require('../calendar.cjs')
const {above90}=require('../qualification.cjs')
const {save,source,read}=require('../director/io.cjs')
const home=path.join(__dirname,'work')
const manifestPrefix='window.__STOCK_DAYS__='
const validDay=day=>/^20\d\d-\d\d-\d\d$/.test(day)&&new Date(day).toISOString().slice(0,10)===day&&session(day)
const stamp=str=>createHash('sha256').update(str).digest('hex').slice(0,24)
const serialize=obj=>JSON.stringify(obj).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029')
const distinct=rows=>new Set(rows.map(r=>r.ticker))
function panel(rows,studied=[]){
 const keys=['A','B','C',...['C15','D'].filter(c=>studied.includes(c)||rows.some(r=>r.category===c))]
 const qualified=rows.filter(r=>r.methods.some(m=>above90(m.hits,m.completed)))
 const five=qualified.filter(r=>r.methods.some(m=>m.completed>=5&&above90(m.hits,m.completed)))
 const validated=rows.filter(r=>r.forward.some(m=>m.validated&&above90(m.hits,m.completed)))
 const forward=rows.filter(r=>r.forward.some(m=>above90(m.hits,m.completed)))
 function summary(list){
  return {total:distinct(list).size,...Object.fromEntries(keys.map(c=>[c,distinct(list.filter(r=>r.category===c)).size]))}
 }
 return {all:summary(qualified),five:summary(five),forward:summary(forward),validated:summary(validated),
  members:[...distinct(five)].sort()}
}
function loadIndex(file){
 if(!fs.existsSync(file))return []
 const raw=fs.readFileSync(file,'utf8').trim()
 assert(raw.startsWith(manifestPrefix)&&raw.endsWith(';'),'Unrecognized dashboard history')
 const index=JSON.parse(raw.slice(manifestPrefix.length,-1))
 assert(index.version===1&&index.days.every(d=>validDay(d.day)))
 return index.days
}
function saveDay(dir,day,q,prev){
 assert(validDay(day)&&Array.isArray(q.rows))
 const json=JSON.stringify(q.rows),rev=stamp(json)
 const file=path.join(dir,'sessions',day+'.js')
 if(prev?.revision!==rev||!fs.existsSync(file)){
  const data=z.gzipSync(json,{level:4}).toString('base64')
  save(file,'window.__STOCK_PANEL__='+serialize({day,rev,data})+';\n')
 }
 return {day,revision:rev,scope:q.scope,coverageId:q.coverageId,complete:q.complete,notes:q.notes||[],...panel(q.rows,q.studied)}
}
function markChanges(days){
 for(let i=0;i<days.length;i++){
  const cur=days[i],prev=days[i-1]
  cur.changes=null
  if(!cur.members||!prev?.members||cur.scope!==prev.scope||!cur.coverageId||cur.coverageId!==prev.coverageId||next(prev.day)!==cur.day)continue
  if((!cur.complete||!prev.complete)&&cur.scope!=='V1-A only')continue
  const before=new Set(prev.members),today=new Set(cur.members)
  cur.changes={day:prev.day,added:cur.members.filter(t=>!before.has(t)),removed:prev.members.filter(t=>!today.has(t))}
 }
}
function build({dir=home,report=read(source('director/work/report.json')),asOf=latest(),
 adapter=require('./qualifications.cjs'),book=require('./signals.cjs').signalBook({asOf}),
 legacy=require('./legacy.cjs').legacy,now=new Date(),enrich=require('./hit-moves.cjs').hitBook()}={}){
 assert(report.liveEnabled===false&&validDay(report.day)&&report.day<=asOf)
 const file=path.join(dir,'manifest.js')
 const prior=loadIndex(file),before=new Map(prior.map(d=>[d.day,d]))
 const days=[],warnings=[]
 const available=new Set(adapter.days())
 const all=new Set([...available,...before.keys(),...book.days,report.day])
 for(const day of [...all].filter(d=>validDay(d)&&d<=asOf).sort()){
  const old=before.get(day)
  let screen,item=old?{...old}:{day,scope:'Signals only',complete:false,notes:[]}
  // A prior session's V1-T method detail cannot be reconstructed from a
  // newer model. Archive it on its own day. Never downgrade a complete study.
  if(available.has(day)&&(!old?.coverageId||!old?.revision||day===report.day||!fs.existsSync(path.join(dir,'sessions',day+'.js')))){
   try{
    const q=adapter.qualifications(day)
    if(q.complete||!old?.complete){
     item=saveDay(dir,day,q,old)
     screen=q.screen
    }
    else warnings.push(day+' · showing last complete qualification snapshot')
   }catch(e){warnings.push(day+' · '+e.message.slice(0,130))}
  }
  if(screen||day===report.day){
   const s=screen??(old?.roster?.minimumVolume?old.roster:report.roster)
   item.roster={above:s.above,total:s.total,missing:s.missing,...(s.minimumVolume?
    {minimum:s.minimum,minimumVolume:s.minimumVolume,optionable:s.optionable,lowVolume:s.lowVolume,atOrBelow:s.atOrBelow}:{})}
  }
  if(day===report.day){
   item.researchAt=report.generatedAt
   item.completeForward=report.completeForward
   item.aligned=report.organization.aligned
  }
  try{
   const prev=old?.signals
   const data=book.get(day,prev?{...prev,rows:prev.rows.filter(r=>r.level!==0)}:undefined)
   assert(Array.isArray(data.rows))
   const priorLegacy=legacy(day)
   if(priorLegacy.length){
    for(const r of priorLegacy)if(!data.rows.some(s=>s.ticker===r.ticker&&s.category===r.category&&s.direction===r.direction&&s.delivered))data.rows.push(r)
    data.notes.push('Legacy Slack messages predate notification levels. Only verified signals with an origin close above $9 are included.')
    if(data.coverage==='unavailable')data.coverage='partial'
   }
   // Include delayed confirmations and legacy receipts. Never let missing
   // price evidence suppress a new delivery or modify the forecast.
   item.signals=data
   try{enrich(data.rows,prev,asOf)}
   catch{warnings.push(day+' · Some hit prices could not be verified.')}
  }catch(e){
   item.signals=old?.signals||{rows:[],coverage:'unavailable',notes:[]}
   warnings.push(day+' · Slack data unavailable · '+e.message.slice(0,110))
  }
  if(item.revision||item.signals.rows.length||item.signals.coverage!=='unavailable'||day===report.day)days.push(item)
 }
 markChanges(days)
 const manifest={version:1,asOf,generatedAt:now.toISOString(),warnings,days}
 save(file,manifestPrefix+serialize(manifest)+';\n')
 return {days:days.length,latest:days.at(-1)?.day,qualified:days.at(-1)?.five?.total,warnings}
}
function publish(){
 fs.mkdirSync(home,{recursive:true})
 const lock=new DatabaseSync(path.join(home,'publish.sqlite'))
 try{
  lock.exec('PRAGMA busy_timeout=5000; BEGIN IMMEDIATE')
  const book=require('./signals.cjs').signalBook({extraReceipts:path.join(home,'web-receipts')})
  return build({book})
 }finally{lock.close()}
}
module.exports={publish,build,loadIndex,panel,markChanges}
if(require.main===module)console.log(JSON.stringify(publish()))

'use strict'
// Only the latest director tables have method-level evidence. Prior scanner
// snapshots retain their own prices and watch records. Never relabel a new
// model run as a historical forecast for an earlier date.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {read}=require('../director/io.cjs')
const {session,latest}=require('../calendar.cjs')
const {monitorCategories,spec}=require('../categories.cjs')
const {firstMove}=require('../direction.cjs')
const {withStudy}=require('../fifteen.cjs')
const {eligibleAtIssue,tickers,lastClose}=require('../universe.cjs')
const {priceFile}=require('../price-file.cjs')
const {above90}=require('../qualification.cjs')
const base=path.resolve(__dirname,'..')
const valid=day=>/^20\d\d-\d\d-\d\d$/.test(day)&&Number.isFinite(Date.parse(day))&&
 new Date(day).toISOString().slice(0,10)===day&&session(day)
const header='category,ticker,source,method,direction,hits,completed,accuracy,atLeastFive,validated,approved,policy'

function snapshots(root){
 const folder=path.join(root,'history'),files=new Map()
 if(fs.existsSync(folder))for(const name of fs.readdirSync(folder)){
  const match=/^(20\d\d-\d\d-\d\d)-[a-f0-9]{12}\.json$/.exec(name)
  if(!match||!valid(match[1]))continue
  const file=path.join(folder,name),time=fs.statSync(file).mtimeMs
  if(!files.has(match[1])||files.get(match[1]).time<time)files.set(match[1],{file,time})
 }
 // The active panel is large. Read just its date while indexing the archive.
 const file=path.join(root,'latest.json')
 if(fs.existsSync(file)){
  const fd=fs.openSync(file,'r'),buf=Buffer.alloc(256)
  try{fs.readSync(fd,buf)}finally{fs.closeSync(fd)}
  const day=/"day"\s*:\s*"([^"]+)"/.exec(buf.toString())?.[1]
  if(valid(day))files.set(day,{file,time:fs.statSync(file).mtimeMs})
 }
 return files
}
function days({root=base,asOf=latest()}={}){
 return [...snapshots(root).keys()].filter(d=>d<=asOf).sort()
}
function methodRow(source,method,category,direction,hits,completed,policy){
 if(!monitorCategories.includes(category))return null
 const c=spec(category).either
 const hint=c?/^(?:either \(hint )?(bull|bear)\)?$/.exec(direction)?.[1]:undefined
 if(!source||!method||!above90(hits,completed)||
   (c?!hint&&direction!=='either':!['bull','bear'].includes(direction)))return null
 const row={source,method,direction:c?'either':direction,hits,completed}
 if(hint)row.hint=hint
 if(policy)row.policy=policy
 return row
}
function table(file,forward,add){
 const lines=fs.readFileSync(file,'utf8').trimEnd().split(/\r?\n/)
 assert.equal(lines.shift(),header)
 for(const line of lines){
  // director/objectives.cjs always double-quotes every scalar field.
  const cols=line.match(/"(?:[^"]|"")*"/g)
  assert(cols?.length===12&&cols.join(',')===line,'Invalid director row')
  const [category,ticker,source,method,direction,h,n,,,validated,,policy]=cols.map(v=>v.slice(1,-1).replaceAll('""','"'))
  const item=methodRow(source,method,category,direction,Number(h),Number(n),policy)
  if(!item)continue
  if(forward)item.validated=validated==='true'
  add(ticker,category,item,forward)
 }
}
function assemble(day,panel,roster,ml,load){
 const rows=new Map(),closes=new Map()
 function price(symbol,close){
  if(!roster.has(symbol))return
  if(!eligibleAtIssue(close,day)||closes.has(symbol)&&closes.get(symbol)!==close)closes.set(symbol,null)
  else closes.set(symbol,close)
 }
 for(const r of panel.snapshot)if(r.day===day)price(r.symbol,r.close)
 if(ml?.day===day)for(const [symbol,close] of Object.entries(ml.closes||{}))price(symbol,close)
 function add(ticker,category,item,forward=false){
  if(!item||!roster.has(ticker)||!/^[A-Z]+(?:[.-][A-Z]+)*$/.test(ticker))return
  // A forward-only ticker can be absent from both research panels.
  if(!closes.has(ticker)&&load)price(ticker,load(ticker))
  const close=closes.get(ticker)
  if(!eligibleAtIssue(close,day))return
  const key=category+'/'+ticker
  if(!rows.has(key))rows.set(key,{ticker,category,close,methods:[],forward:[],additional:false})
  rows.get(key)[forward?'forward':'methods'].push(item)
 }
 return {rows,add,closes}
}
function director(day,root,panel,roster,work,report){
 const files=['historical.csv','prospective.csv','sessions/'+day+'.json.gz','report.json'].map(f=>path.join(work,f))
 const stamp=()=>files.map(f=>fs.statSync(f).mtimeMs)
 const before=stamp()
 // run.cjs publishes report.json last. An interrupted refresh can leave CSVs
 // for a different trading date next to an older report.
 assert(before.every(t=>t<=before.at(-1)))
 const evidence=read(files[2])
 assert(report.day===day&&evidence.day===day&&report.liveEnabled===false&&evidence.liveEnabled===false)
 assert.deepEqual(evidence.counts,report.counts)
 const active=new Set(evidence.roster.filter(s=>roster.has(s)))
 const ml=read(path.join(root,'ml/work/input.json'),null)
 const {rows,add,closes}=assemble(day,panel,active,ml,s=>lastClose(path.join(root,'../StockData',priceFile(s)),day))
 table(files[0],false,add)
 table(files[1],true,add)
 for(const c of monitorCategories){
  if(!evidence.groups[c]&&['C15','D'].includes(c))continue
  const g=evidence.groups[c],found={historical:new Set(),five:new Set(),prospective:new Set(),validated:new Set(),additional:new Set()}
  for(const r of rows.values())if(r.category===c){
   if(r.methods.length)found.historical.add(r.ticker)
   const supported=r.methods.filter(m=>m.completed>=5)
   if(supported.length){
    found.five.add(r.ticker)
    if(report.completeHistory&&supported.every(m=>m.source==='T')){
     r.additional=true
     found.additional.add(r.ticker)
    }
   }
   if(r.forward.length)found.prospective.add(r.ticker)
   if(r.forward.some(m=>m.validated))found.validated.add(r.ticker)
  }
  for(const [k,set] of Object.entries(found)){
   assert.deepEqual(set,new Set(g[k].filter(s=>active.has(s))),'Mismatched director '+k)
   assert(evidence.counts[c][k]===g[k].length||k==='additional'&&!report.completeHistory)
  }
 }
 // A completed 15-day study may arrive between director cycles. Use only
 // exact ticker/method/hint records and leave the earlier alert slate intact.
 for(const r of panel.watch){
  if(!['C15','D'].includes(r.category)||r.day!==day||r.close!==closes.get(r.symbol))continue
  const item=methodRow('A',r.method,r.category,r.direction,r.wins,r.n)
  if(!item)continue
  const stored=rows.get(r.category+'/'+r.symbol)?.methods.find(x=>x.source==='A'&&x.method===r.method&&
   (x.hint||x.direction)===r.direction&&x.hits===r.wins&&x.completed===r.n)
  if(r.category==='D')Object.assign(stored||item,firstMove(r))
  if(!stored)add(r.symbol,r.category,item)
 }
 const t=read(path.join(work,'first-moves.json.gz'),null)
 if(t?.day===day&&typeof report.generatedAt==='string'&&report.generatedAt&&t.generatedAt===report.generatedAt){
  const lookup=new Map(t.rows.map(r=>[JSON.stringify([r.ticker,r.method,r.direction,r.hits,r.completed]),r]))
  for(const r of rows.values())if(r.category==='D')for(const m of r.methods)if(m.source==='T'&&['bull','bear'].includes(m.hint)){
   const s=lookup.get(JSON.stringify([r.ticker,m.method,m.hint==='bull'?1:-1,m.hits,m.completed]))
   if(s)Object.assign(m,{bullPct:s.bullPct,bearPct:s.bearPct,bothPct:s.bothPct,neitherPct:s.neitherPct})
  }
 }
 assert.deepEqual(stamp(),before)
 const notes=[]
 if(!report.completeHistory)notes.push('Historical research feeds are incomplete.')
 if(!report.completeForward)notes.push('Forward evidence is incomplete.')
 return {rows:[...rows.values()],scope:report.completeHistory?'V1-A, S & T':'V1-T partial',
  complete:!!report.completeHistory,forwardComplete:!!report.completeForward,notes}
}
function qualifications(day,{root=base,asOf=latest()}={}){
 assert(valid(day)&&day<=asOf,'Expected a completed US trading day')
 const file=snapshots(root).get(day)?.file
 if(!file)return {rows:[],scope:'Unavailable',complete:false,forwardComplete:false,notes:['No saved qualification snapshot for this close.']}
 const panel=withStudy(read(file),root)
 assert(panel.day===day&&Array.isArray(panel.watch)&&Array.isArray(panel.snapshot),'Invalid scanner panel')
 const covered=new Set(panel.snapshot.map(r=>r.category))
 const studied=monitorCategories.filter(c=>covered.has(c))
 const coverageId=[panel.priceScreen?.total??panel.requested??'unknown',studied.join('')].join('/')+
  (panel.priceScreen?.minimumVolume?'/P'+panel.priceScreen.minimum+'V'+panel.priceScreen.minimumVolume:'')
 const roster=day===asOf?new Set(tickers(path.resolve(root,'..'))):new Set(panel.snapshot.map(r=>r.symbol))
 const work=path.join(root,'director/work'),report=read(path.join(work,'report.json'),null)
 const screen=panel.priceScreen?.minimumVolume?panel.priceScreen:undefined
 const notes=[]
 if(report?.day===day){
  try{
   // A director run may have used an earlier intraday price refresh.
   if(screen)assert(Object.keys(screen).every(k=>report.roster?.[k]===screen[k]))
   const result=director(day,root,panel,roster,work,report)
   if(panel.supplemental)result.notes.push('C and D are historical research only for this close. No new alerts were issued.')
   return {...result,coverageId,studied,screen}
  }
  catch{notes.push('Director tables do not match this close. Showing the scanner snapshot.')}
 }
 const {rows,add,closes}=assemble(day,panel,roster)
 for(const r of panel.watch){
  if(r.day!==day||r.close!==closes.get(r.symbol))continue
  const item=methodRow('A',r.method,r.category,r.direction,r.wins,r.n)
  if(item&&r.category==='D')Object.assign(item,firstMove(r))
  add(r.symbol,r.category,item)
 }
 notes.push('Only V1-A historical records are available for this close.')
 if(!panel.snapshot.some(r=>r.category==='C'))notes.push('The scanner did not cover Category X on this date.')
 if(panel.supplemental)notes.push('C and D are historical research only for this close. No new alerts were issued.')
 return {rows:[...rows.values()],scope:'V1-A only',complete:false,forwardComplete:false,coverageId,studied,screen,notes}
}
module.exports={qualifications,days}

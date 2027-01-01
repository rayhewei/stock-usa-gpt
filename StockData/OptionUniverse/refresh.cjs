'use strict'
// Build the optionability screen independently from the price/volume screen.
// Preserve all names in StockTicker.txt so a symbol can re-enter.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const {latest,session}=require('../../V1/calendar.cjs')
const dir=__dirname,roster=path.resolve(dir,'../../StockTicker.txt')
const header='symbol,exchange,ETF,matchingOCCRoot,OCC,Cboe,Nasdaq'
const urls=day=>({
 occ:'https://marketdata.theocc.com/daily-delo-download?reportDate='+day+'&format=txt',
 cboe:'https://www.cboe.com/us/options/symboldir/equity_index_options/?download=csv',
 nasdaq:'https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqtraded.txt',
 options:'https://www.nasdaqtrader.com/dynamic/SymDir/options.txt'
})
function read(file){return fs.readFileSync(file,'utf8')}
function replace(file,data){
 const tmp=file+'.'+process.pid+'.tmp'
 fs.writeFileSync(tmp,data,{flag:'wx'})
 fs.renameSync(tmp,file)
}
function parts(text){return text.trimEnd().split(/\r?\n/)}
function directory(text,day,start){
 const rows=parts(text)
 assert(rows.shift()?.startsWith(start),'Unexpected Nasdaq header')
 const m=/^File Creation Time: (\d{4})(\d{4})\d\d:\d\d/.exec(rows.pop())
 assert(m&&m[2]+m[1]===day,'Nasdaq directory date differs from requested session')
 return rows
}
function build(day,data){
 const listed=new Map()
 for(const line of directory(data.nasdaq,day,'Nasdaq Traded|Symbol|')){
  const v=line.split('|')
  if(v[7]==='N'&&v[3]&&['Y','N'].includes(v[5]))listed.set(v[1],v)
 }
 // OCC/Cboe often remove the dot between a ticker and its share class.
 // An exact exchange symbol always takes priority over a class alias.
 const aliases=new Map()
 for(const [s,security] of listed)if(/^[A-Z]+\.[A-Z]$/.test(s)&&!(/\.[UWR]$/.test(s)&&/\b(?:units?|warrants?|rights?)\b/i.test(security[2]))){
  const key=s.replace('.','')
  if(!listed.has(key))aliases.set(key,aliases.has(key)?null:s)
 }
 const sources=new Map(),standard=new Set(),unlisted=new Set()
 function add(raw,k){
  const s=aliases.get(raw)||raw
  if(!listed.has(s)){if(k==='OCC')unlisted.add(raw);return}
  assert(/^[A-Z]+(?:[.-][A-Z]+)*$/.test(s),'Unmapped share class '+s)
  if(!sources.has(s))sources.set(s,new Set())
  sources.get(s).add(k)
  return s
 }
 for(const line of parts(data.occ)){
  const [root,ticker,,,,type]=line.split('\t')
  if(type!=='EU')continue
  const s=add(ticker,'OCC')
  if(s&&root===ticker)standard.add(s)
 }
 const rows=parts(data.cboe)
 assert(rows.shift().startsWith('Company Name, Stock Symbol,'),'Unexpected Cboe header')
 for(const line of rows){
  const symbol=/^"(?:[^"]|"")*","([^"]+)"/.exec(line)?.[1]
  assert(symbol,'Invalid Cboe row')
  add(symbol,'Cboe')
 }
 for(const line of directory(data.options,day,'Root Symbol|Options Closing Type|')){
  const [,,,date,,symbol,,pending]=line.split('|')
  if(pending!=='N')continue
  const [m,d,y]=date.split('/')
  if(y+m+d>day)add(symbol,'Nasdaq')
 }
 const names=[...sources.keys()].sort()
 const flags=['OCC','Cboe','Nasdaq']
 const counts=Object.fromEntries(flags.map(k=>[k,names.filter(s=>sources.get(s).has(k)).length]))
 const lines=names.map(s=>[s,listed.get(s)[3],listed.get(s)[5],standard.has(s)?'Y':'N',...flags.map(k=>sources.get(s).has(k)?'Y':'N')].join(','))
 const ETFs=names.filter(s=>listed.get(s)[5]==='Y').length
 return {names,counts,ETFs,unmatched:[...unlisted].sort(),csv:[header,...lines].join('\n')+'\n'}
}
async function download(folder,day,key,url){
 const file=path.join(folder,key)
 if(fs.existsSync(file))return
 const reply=await fetch(url,{headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(300000)})
 assert(reply.ok,key+' HTTP '+reply.status)
 const b=Buffer.from(await reply.arrayBuffer())
 const disposition=reply.headers.get('content-disposition')
 if(key==='occ')assert(disposition?.includes(day),'OCC file date differs from requested session')
 assert(b.length>10000,'Incomplete '+key+' directory')
 if(key==='options'||key==='nasdaq'){
  const date=day.slice(4)+day.slice(0,4)
  assert(b.subarray(-100).toString().includes('File Creation Time: '+date),'Incorrect date for '+key)
 }
 replace(file+'.json',JSON.stringify({url,date:new Date().toISOString(),lastModified:reply.headers.get('last-modified'),disposition})+'\n')
 replace(file,b)
}
async function refresh({day=latest().replaceAll('-',''),offline=false}={}){
 const sessionDate=day.slice(0,4)+'-'+day.slice(4,6)+'-'+day.slice(6)
 assert(/^20\d{6}$/.test(day)&&session(sessionDate)&&new Date(sessionDate).toISOString().slice(0,10)===sessionDate&&sessionDate<=latest(),'Expected a completed trading date')
 const folder=path.join(dir,'snapshots',day)
 const sources=urls(day)
 if(!offline){
  fs.mkdirSync(folder,{recursive:true})
  await Promise.all(Object.entries(sources).map(([k,url])=>download(folder,day,k,url)))
 }
 const data={},fingerprints={}
 for(const [k,url] of Object.entries(sources)){
  const file=path.join(folder,k)
  const raw=fs.readFileSync(file)
  const metadata=JSON.parse(read(file+'.json'))
  assert(metadata.url===url&&(k!=='occ'||metadata.disposition?.includes(day)),'Unexpected '+k+' metadata')
  fingerprints[k]={url,sha256:createHash('sha256').update(raw).digest('hex')}
  data[k]=raw.toString('utf8')
 }
 const {names,counts,ETFs,unmatched,csv}=build(day,data)
 assert(names.length>5000&&['SPX','VIX'].every(s=>!names.includes(s))&&counts.OCC>5000&&counts.Cboe>4000&&counts.Nasdaq>2000,'Incomplete option directories')
 const current=path.join(dir,'active.json')
 if(fs.existsSync(current))assert(JSON.parse(read(current)).day<=day,'Refusing to replace newer option directories')
 const original=read(roster)
 const old=new Set(original.trim().split(/\s+/).filter(Boolean)),active=new Set(names)
 const added=names.filter(s=>!old.has(s)),retained=[...old].filter(s=>!active.has(s))
 const nl=original.includes('\r\n')?'\r\n':'\n'
 const append=added.length?(original.endsWith('\n')?'':nl)+added.join(nl)+nl:''
 const originalFile=path.join(folder,'StockTicker.before.txt')
 if(!fs.existsSync(originalFile))fs.writeFileSync(originalFile,original,{flag:'wx'})
 const prior=new Set(read(originalFile).trim().split(/\s+/))
 const report={day,total:old.size+added.length,optionable:names.length,ETFs,nonETF:names.length-ETFs,
  additions:names.filter(s=>!prior.has(s)),retained:retained.length,matched:counts,unmatchedOCC:unmatched.length}
 const manifest=JSON.stringify({...report,sources:fingerprints},null,2)+'\n'
 assert(original===read(roster),'Ticker roster changed during refresh')
 if(append)replace(roster,original+append)
 for(const [name,body] of Object.entries({'universe.csv':csv,'retained.txt':retained.join('\n')+'\n',
   'unmatched-occ.txt':unmatched.join('\n')+'\n','active.json':manifest})){
  for(const dest of [path.join(folder,name),path.join(dir,name)]){
   if(!fs.existsSync(dest)||read(dest)!==body)replace(dest,body)
  }
 }
 // Keep the version-controlled copy for hosted runs out of the price cache.
 const tracked=path.resolve(dir,'../../V1/optionable.csv')
 if(!fs.existsSync(tracked)||read(tracked)!==csv)replace(tracked,csv)
 return report
}
module.exports={refresh,build}
if(require.main===module){
 const [arg,...rest]=process.argv.slice(2)
 assert(!rest.length&&(!arg||/^--snapshot=20\d{6}$/.test(arg)),'Use refresh.cjs [--snapshot=YYYYMMDD]')
 refresh(arg?{day:arg.slice(11),offline:true}:{}).then(r=>console.log(JSON.stringify(r))).catch(e=>{console.error(e.message);process.exitCode=1})
}

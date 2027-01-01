'use strict'
// Execute from any working directory. Prices stay inside this audit folder.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {next,session}=require('../../../../V1/calendar.cjs')
const {lastBar,passesScreen}=require('../../../../V1/universe.cjs')
const {priceFile}=require('../../../../V1/price-file.cjs')
const {reconcile}=require('../../../../V1/verified-history.cjs')
const {day,pending}=require('./start.json')
const file=(...s)=>path.join(__dirname,...s)
const roster=new Map(fs.readFileSync(file('../../snapshots/20261231/universe.csv'),'utf8').trim().split(/\r?\n/).slice(1).map(l=>{const [s,,type]=l.split(',');return [s,type==='Y']}))
const universePath=file('../../../../V1/coverage.json')
const offline=process.argv.includes('--offline')
const clean=x=>+String(x).replace(/[$,]/g,'')
const read=(file,other=null)=>fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):other
const save=(f,b)=>{const t=f+'.'+process.pid+'.tmp';fs.writeFileSync(t,b);fs.renameSync(t,f)}
const fmt=d=>{const [m,date,y]=d.split('/');return y+'-'+m+'-'+date}
function parse(symbol,k,raw){
 const data=raw?.data
 if(k==='nasdaq'){
  assert(data?.symbol===symbol&&data.tradesTable.rows?.length)
  return data.tradesTable.rows.map(r=>[fmt(r.date),...[r.open,r.high,r.low,r.close,r.volume].map(clean)]).reverse()
 }
 assert(Array.isArray(data)&&data.length)
 return data.map(r=>[r.t,r.o,r.h,r.l,r.c,r.v]).reverse()
}
function valid(r){
 if(!Array.isArray(r)||r.length!==6)return false
 const [d,o,h,l,c,v]=r
 return /^20\d\d-\d\d-\d\d$/.test(d)&&session(d)&&[o,h,l,c].every(x=>Number.isFinite(x)&&x>0)&&
   l<=Math.min(o,c)+.001&&h>=Math.max(o,c)-.001&&Number.isFinite(v)&&v>=0
}
async function bars(s,k){
 const fund=roster.get(s)
 const url=k==='nasdaq'?'https://api.nasdaq.com/api/quote/'+s+'/historical?assetclass='+(fund?'etf':'stocks')+'&fromdate=2015-01-01&todate='+day+'&limit=5000':
   'https://api.stockanalysis.com/api/symbol/'+(fund?'e':'s')+'/'+s+'/history?range=Max'
 const out=file('raw',s==='VXZ'&&k==='nasdaq'?s+'-nasdaq-etf-2015-01-01.json':s+'-'+k+'.json')
 const load=()=>parse(s,k,read(out).response).filter(r=>r[0]<=day)
 if(fs.existsSync(out)){
  const result=load()
  if(offline||result.at(-1)?.[0]===day)return result
 }
 if(offline)return []
 let error
 for(let i=0;i<2;i++)try{
  const response=await fetch(url,{headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(20000)})
  assert(response.ok,'HTTP '+response.status)
  const raw=await response.json(),rows=parse(s,k,raw).filter(r=>r[0]<=day)
  save(out,JSON.stringify({url,downloaded:new Date(),response:raw}))
  return rows
 }catch(e){error=e}
 console.warn(s,k,error?.cause?.code||error?.message?.slice(0,25))
 return []
}
function evidence(local,other){
 if(!valid(local)||!valid(other)||local[0]!==other[0])return false
 if(Math.abs(local[4]/other[4]-1)>.001)return false
 return [1,2,3].every(i=>Math.abs(local[i]-other[i])<=Math.max(.02,.001*local[i]))&&
  Math.abs(local[5]-other[5])<=Math.max(5,.001*local[5])
}
function pricesAgree(local,other){
 return valid(local)&&valid(other)&&local[0]===other[0]&&Math.abs(local[4]/other[4]-1)<=.001&&
  [1,2,3].every(i=>Math.abs(local[i]-other[i])<=Math.max(.02,.001*local[i]))
}
function writeCsv(s,rows){
 save(file('eligible',priceFile(s)),['date,open,high,low,close,volume',...rows.map(r=>r.join(','))].join('\n')+'\n')
}
function score({symbol:s,group},a,b){
 const item={symbol:s,group}
 const an=a.at(-1),bn=b.at(-1)
 const matched=r=>valid(r)&&r[0]===day
 const test=r=>matched(r)&&r[4]>3&&r[5]>100000
 const matchedA=matched(an)&&Number.isSafeInteger(an[5]),matchedB=matched(bn)
 const verified=matchedA&&matchedB&&test(an)===test(bn)&&pricesAgree(an,bn)
 const pass=verified&&passesScreen(an[4],an[5])
 const status=verified?(pass?'eligible':'outside'):(test(an)||test(bn))?'review-eligible':'unresolved'
 Object.assign(item,{status,naDay:an?.[0],naClose:an?.[4],naVolume:an?.[5],saDay:bn?.[0],saClose:bn?.[4],saVolume:bn?.[5],
  sameScreen:matchedA&&matchedB&&test(an)===test(bn),nearVolume:evidence(an,bn)})
 if(s==='ET'&&!matchedA&&matchedB){
  const stock=read(file('raw','ET-stockanalysis.json')),sina=read(file('raw','ET-sina.json'))
  if(stock&&sina){
   const {rows}=reconcile([],stock.response.data,sina.response,day)
   const x=rows.at(-1),q=sina.response.find(y=>y.d===day)
   if(passesScreen(x[4],x[5])&&passesScreen(+q.c,+q.v)){
    Object.assign(item,{status:'eligible',comparison:'StockAnalysis+Sina',secondaryClose:+q.c,secondaryVolume:+q.v,
     checked:rows.length,first:rows[0][0],ohlcDifferences:0})
    writeCsv(s,rows)
   }
  }
 }
 // Some low-volume ETNs have OHLC rounded to cents but a closing
 // price at greater precision. Independently exclude a ticker when
 // both providers still place it below the same threshold.
 if(!verified&&matchedA&&bn?.[0]===day&&bn[4]>0&&Number.isFinite(bn[5])&&bn[5]>=0&&
   Math.abs(an[4]/bn[4]-1)<=.001&&an[5]<=100000&&bn[5]<=100000){
  item.status='outside'
  item.comparison='Nasdaq+StockAnalysis rounded low liquidity'
  item.sameScreen=true
 }
 if(pass){
  const map=new Map(b.map(r=>[r[0],r]))
  let i=a.length-1
  while(i>=0&&a[i][0]>='2015-01-01'&&valid(a[i])&&Number.isSafeInteger(a[i][5])&&(i===a.length-1||next(a[i][0])===a[i+1][0]))i--
  const rows=a.slice(i+1)
  const overlap=rows.filter(r=>map.has(r[0]))
  const bad=overlap.filter(r=>!evidence(r,map.get(r[0])))
  const recent=rows.filter(r=>r[0]>='2026-01-01'&&!evidence(r,map.get(r[0])))
  const closeDiff=overlap.filter(r=>Math.abs(r[4]/map.get(r[0])[4]-1)>.001)
  const ohlc=overlap.filter(r=>!pricesAgree(r,map.get(r[0])))
  Object.assign(item,{comparison:'Nasdaq+StockAnalysis',naRows:rows.length,first:rows[0]?.[0],checked:overlap.length,disagreements:bad.length,recentIssues:recent.length,closeIssues:closeDiff.length,ohlcDifferences:ohlc.length})
  if(rows.length)writeCsv(s,rows)
 }
 return item
}
async function scan(){
 for(const name of ['raw','eligible','checks'])fs.mkdirSync(file(name),{recursive:true})
 const work=pending.slice(),records=[]
 async function run(){
  while(work.length){
   const info=work.shift(),{symbol:s}=info
   assert(roster.has(s)&&/^[A-Z.-]+$/.test(s))
   const [a,b]=await Promise.all([bars(s,'nasdaq'),bars(s,'stockanalysis')])
   const item=score(info,a,b)
   save(file('checks',s+'.json'),JSON.stringify(item)+'\n')
   records.push(item)
   if(info.group==='missing'&&item.status!=='outside')console.log(s,item.status,item.naClose,item.naVolume,item.naRows,item.recentIssues)
  }
 }
 await Promise.all(Array.from({length:6},run))
 const coverage=read(universePath)
 const record=records.map(r=>{
  const f=file('../../../',priceFile(r.symbol)),bar=lastBar(f,day),meta=coverage[r.symbol]
  return {...r,localClose:bar?.close,localVolume:bar?.volume,localStatus:bar?(passesScreen(bar.close,bar.volume)?meta?.status==='error'?'coverage-error':'eligible':'outside'):'missing'}
 }).sort((a,b)=>a.symbol.localeCompare(b.symbol))
 const keys=[...new Set(record.flatMap(Object.keys))]
 save(file('exceptions.csv'),[keys.join(','),...record.map(r=>keys.map(k=>r[k]).join(','))].join('\n')+'\n')
 const stats={}
 for(const r of record){
  const k=r.group+'-'+r.status
  stats[k]=(stats[k]||0)+1
 }
 const need=record.filter(r=>r.status.endsWith('eligible')&&r.localStatus!=='eligible').map(r=>r.symbol)
 console.log(JSON.stringify({stats,need}))
}
scan().catch(e=>{console.error(e);process.exitCode=1})

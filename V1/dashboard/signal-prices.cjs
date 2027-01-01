'use strict'
// When a delivery arrived before a usable local price file, recover a
// date-specific copy for replay. Never replace a live scanner input.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {session,next}=require('../calendar.cjs')
const {priceFile}=require('../price-file.cjs')
const {prices}=require('../learning/scanner.cjs')
const {historical}=require('./historical-hits.cjs')
const root=path.resolve(__dirname,'../../StockData')
const dayOk=d=>/^20\d\d-\d\d-\d\d$/.test(d)&&session(d)&&new Date(d).toISOString().slice(0,10)===d
const fields=['open','high','low','close']
function file(symbol,day,dir){
 assert(dayOk(day))
 return path.join(dir,'SignalHistory',day,priceFile(symbol))
}
function valid(b){
 return dayOk(b.date)&&fields.every(k=>Number.isFinite(b[k])&&b[k]>0)&&Number.isSafeInteger(b.volume)&&b.volume>=0&&
  b.low<=Math.min(b.open,b.close)+.001&&b.high>=Math.max(b.open,b.close)-.001
}
function signalPrices(symbol,day,dir=root){
 const f=file(symbol,day,dir)
 if(!fs.existsSync(f))return prices(symbol,day,{full:true})
 const [header,...lines]=fs.readFileSync(f,'utf8').trimEnd().split(/\r?\n/)
 assert.equal(header,'date,open,high,low,close,volume')
 const rows=[]
 for(const line of lines){
  const [date,...values]=line.split(','),[open,high,low,close,volume]=values.map(Number)
  const b={date,open,high,low,close,volume}
  assert(values.length===5&&values.every(x=>x.trim())&&valid(b)&&(!rows.length||next(rows.at(-1).date)===date))
  rows.push(b)
 }
 assert.equal(rows.at(-1)?.date,day)
 return rows
}
function confirmed(r,nasdaq,other){
 assert(nasdaq.symbol===r.ticker&&Array.isArray(other))
 const history=new Map(other.map(x=>[x.t,x]))
 assert.equal(history.size,other.length)
 const rows=[]
 for(const x of [...nasdaq.tradesTable.rows].reverse()){
  const [m,d,y]=x.date.split('/'),date=[y,m,d].join('-')
  if(date<'2015-01-01'||date>r.origin)continue
  const b={date}
  for(const k of [...fields,'volume'])b[k]=Number(String(x[k]).replace(/[$,]/g,''))
  // Some listings have an initial quote without any recorded volume.
  if(!rows.length&&x.volume==='N/A')continue
  assert(valid(b)&&(!rows.length||next(rows.at(-1).date)===b.date))
  if(date>='2026'){
   const q=history.get(date)
   assert(q&&fields.every(k=>Number.isFinite(q[k[0]])&&Math.abs(q[k[0]]/b[k]-1)<=.001))
  }
  rows.push(b)
 }
 assert(rows.at(-1)?.date===r.origin&&rows.at(-1).close===r.close)
 return rows
}
function needsHistory(r,m){
 return m.basis!=='forward'&&(m.delivered===true||r.level===0&&m.delivered===undefined)&&m.hits>0&&!Array.isArray(m.historyMoves)
}
function missing(r){
 return r.delivered===true&&require('../universe.cjs').eligibleAtIssue(r.close,r.origin)&&r.methods.some(m=>needsHistory(r,m))
}
async function recover(days,{dir=root,get=fetch}={}){
 const requests=days.flatMap(d=>d.signals.rows).filter(missing)
 if(!requests.length)return 0
 const funds=new Set(fs.readFileSync(path.join(dir,'OptionUniverse','universe.csv'),'utf8').split(/\r?\n/)
  .map(line=>line.split(',')).filter(a=>a[2]==='Y').map(a=>a[0]))
 let saved=0
 const stop=AbortSignal.timeout(47000)
 async function json(url){
  const res=await get(url,{headers:{'User-Agent':'Mozilla/5.0'},redirect:'error',
   signal:AbortSignal.any([stop,AbortSignal.timeout(20000)])})
  assert(res.ok)
  return (await res.json()).data
 }
 for(const r of requests){
  if(stop.aborted)break
  try{
   const {ticker:s,origin:day}=r
   const dest=file(s,day,dir),fund=funds.has(s)
   if(fs.existsSync(dest))continue
   const [nasdaq,other]=await Promise.all([
    json('https://api.nasdaq.com/api/quote/'+s+'/historical?assetclass='+(fund?'etf':'stocks')+'&fromdate=2015-01-01&todate='+day+'&limit=5000'),
    json('https://api.stockanalysis.com/api/symbol/'+(fund?'e':'s')+'/'+s+'/history?range=Max')])
   const rows=confirmed(r,nasdaq,other)
   if(!r.methods.some(m=>needsHistory(r,m)&&historical(r,m,()=>rows)?.length))continue
   fs.mkdirSync(path.dirname(dest),{recursive:true})
   const temp=dest+'.'+process.pid+'.tmp'
   fs.writeFileSync(temp,['date,open,high,low,close,volume',...rows.map(b=>[b.date,b.open,b.high,b.low,b.close,b.volume].join(','))].join('\n')+'\n')
   fs.renameSync(temp,dest)
   saved++
  }catch{/* Retry missing evidence at the next scheduled refresh. */}
 }
 return saved
}
module.exports={signalPrices,confirmed,recover,missing}

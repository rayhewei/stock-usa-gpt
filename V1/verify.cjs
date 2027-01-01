'use strict'
const fs=require('node:fs')
const {eligible,passesScreen,screened,tickers,optionable}=require('./universe.cjs')
const {execFile}=require('node:child_process')
const curl=require('node:util').promisify(execFile)
const number=x=>Number(String(x).replace(/[$,]/g,''))
function bar(open,high,low,close,volume){
 const [o,h,l,c,v]=[open,high,low,close,volume].map(number)
 if(![o,h,l,c,v].every(x=>Number.isFinite(x)&&x>0)||h<Math.max(o,c)||l>Math.min(o,c))throw Error('invalid OHLCV')
 return {open:o,high:h,low:l,close:c,volume:v}
}
function parse(provider,json,symbol,day){
 if(provider==='nasdaq'){
  const data=json.data,[y,m,d]=day.split('-')
  if(data?.symbol!==symbol)throw Error('wrong symbol')
  const r=data.tradesTable.rows.find(r=>r.date===[m,d,y].join('/'))
  if(!r)throw Error('session missing')
  return bar(r.open,r.high,r.low,r.close,r.volume)
 }
 const r=provider==='sina'?json.find(x=>x.d===day):json.data.find(x=>x.t===day)
 if(!r)throw Error('session missing')
 return bar(r.o,r.h,r.l,r.c,r.v)
}
async function request(url,attempt){
 if(attempt===0){
  const res=await fetch(url,{headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(10000)})
  if(!res.ok)throw Error('HTTP '+res.status)
  return res.json()
 }
 const r=await curl('curl',['-fsSL','--compressed','--max-time','12','-A','Mozilla/5.0',url],{maxBuffer:5000000,windowsHide:true})
 return JSON.parse(r.stdout)
}
async function lookup(provider,symbol,day,errors){
 const start=new Date(Date.parse(day)-7*86400000).toISOString().slice(0,10)
 const urls=provider==='nasdaq'?['stocks','etf'].map(kind=>'https://api.nasdaq.com/api/quote/'+symbol+'/historical?assetclass='+kind+'&fromdate='+start+'&todate='+day+'&limit=8'):
 provider==='stockAnalysis'?['s','e'].map(kind=>'https://api.stockanalysis.com/api/symbol/'+kind+'/'+symbol+'/history?range=1M'):
 ['https://stock.finance.sina.com.cn/usstock/api/json_v2.php/US_MinKService.getDailyK?symbol='+symbol]
 for(const url of urls)for(let i=0;i<2;i++){
  try{return parse(provider,await request(url,i),symbol,day)}
  catch(e){errors.push({provider,attempt:i+1,reason:e.code||e.cause?.code||e.message.slice(0,80)})}
 }
 return null
}
function assess(close,sources,history,alerts){
 const quotes=Object.values(sources).filter(Boolean)
 if(!eligible(close)||quotes.some(q=>!eligible(q.close)))return 'review'
 if(quotes.some(q=>Math.abs(q.close/close-1)>.001+1e-10))return 'review'
 if(quotes.length<2)return 'unavailable'
 const gap=alerts.filter(a=>a.method==='GapFollowThrough')
 if(gap.length){
  if(!history?.length||history.at(-1).date!==gap[0].day)return 'unavailable'
  const {research}=require('./research.cjs')
  for(const q of quotes){
   if(Math.abs(q.open/history.at(-1).open-1)>.001+1e-10)return 'review'
   const rows=history.slice(0,-1).concat({...q,date:gap[0].day})
   for(const a of gap){
    const {h,t}=require('./categories.cjs').spec(a.category)
    const signal=research(rows,h,t,'2026',.04,.25,null,a.category).find(r=>r.name===a.method).signals.at(-1)
    if(signal!==(a.direction==='bull'?1:-1))return 'review'
   }
  }
 }
 return 'matched'
}
function deliveryScreen(day,ensemble=false,base){
 // The separate GitHub ensemble publishing job receives only its frozen
 // ballots. Check that volume against the current option list and roster.
 if(ensemble){
  let listed,roster
  try{listed=optionable(base);roster=new Set(tickers(base))}
  catch{return ()=>false}
  return a=>a.day===day&&listed.has(a.symbol)&&roster.has(a.symbol)&&passesScreen(a.close,a.volume)
 }
 return a=>{
  try{return a.day===day&&screened(a.symbol,day,a.close,base)}
  catch{return false}
 }
}
async function main(){
 process.chdir(__dirname)
 const {day,alerts,source}=JSON.parse(fs.readFileSync('summary.json'))
 if(day!==require('./calendar.cjs').latest())throw Error('Stale scan')
 const allowed=alerts.filter(deliveryScreen(day,source==='ensemble'))
 const queue=[...new Set(allowed.map(a=>a.symbol))],checks=[]
 async function worker(){
  while(queue.length){
   const symbol=queue.shift(),items=allowed.filter(a=>a.symbol===symbol),close=items[0].close,errors=[]
   if(!/^[A-Z.-]+$/.test(symbol)||!Number.isFinite(close)||close<=0||items.some(a=>a.close!==close||a.day!==day))throw Error('Invalid quote request')
   const [nasdaq,stockAnalysis]=await Promise.all(['nasdaq','stockAnalysis'].map(p=>lookup(p,symbol,day,errors)))
   const sources={nasdaq,stockAnalysis}
   if(!nasdaq||!stockAnalysis)sources.sina=await lookup('sina',symbol,day,errors)
   const history=items.some(a=>a.method==='GapFollowThrough')?require('./scan.cjs').bars(symbol,day):null
   const status=assess(close,sources,history,items)
   checks.push({symbol,day,close,nasdaq:nasdaq?.close??null,stockAnalysis:stockAnalysis?.close??null,sources,status,errors})
  }
 }
 await Promise.all(Array.from({length:4},worker))
 checks.sort((a,b)=>a.symbol.localeCompare(b.symbol))
 fs.writeFileSync('quote-check.json',JSON.stringify({day,checks},null,2))
 for(const c of checks)console.log(c.symbol,c.status,Object.keys(c.sources).filter(k=>c.sources[k]).join(', '),c.errors.length+' failed requests')
}
module.exports={assess,parse,deliveryScreen}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1})

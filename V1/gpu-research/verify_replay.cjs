'use strict'
const fs=require('node:fs'),path=require('node:path')
const {parse}=require('../verify.cjs'),{next}=require('../calendar.cjs')
function verify(folder,symbol){
 const read=file=>JSON.parse(fs.readFileSync(path.join(folder,file),'utf8'))
 const picks=read('ticker-passes.json').filter(r=>r.symbol===symbol&&r.category==='C')
 if(!picks.length)throw Error('No Category X series')
 const day=read('results.json').day,prices={}
 const local=fs.readFileSync(path.join(__dirname,'../../StockData',require('../price-file.cjs').priceFile(symbol)),'utf8').trim().split(/\r?\n/).slice(1)
 for(const line of local){
  const [d,o,h,l,c]=line.split(',')
  if(d>='2026-01-01'&&d<=day)prices[d]={high:+h,low:+l,close:+c}
 }
 const sources={local:prices},checks={}
 for(const provider of ['nasdaq','stockAnalysis']){
  const {url,json}=read(symbol+'-'+provider+'.json')
  if(!url.includes('/'+symbol+'/'))throw Error('Symbol mismatch')
  const rows={}
  for(const date of Object.keys(prices))rows[date]=parse(provider,json,symbol,date)
  sources[provider]=rows
  const gaps=Object.keys(prices).filter(d=>Math.abs(rows[d].close/prices[d].close-1)>.001+1e-10)
  checks[provider]={url,bars:Object.keys(rows).length,close:rows[day].close,closeDisagreements:gaps}
 }
 const results=picks.map(p=>{
  const counts={}
  for(const [provider,rows] of Object.entries(sources)){
   const sides=[0,0,0,0],different=[]
   p.dates.forEach((d,i)=>{
    const date=String(d).replace(/^(....)(..)(..)$/,'$1-$2-$3'),base=rows[date].close
    let side=3
    for(let k=1;k<=5;k++){
     const r=rows[next(date,k)]
     const up=r.high/base-1>.15+1e-10,dn=1-r.low/base>.15+1e-10
     if(up||dn){side=up&&dn?2:up?0:1;break}
    }
    sides[side]++
    if(side!==p.sides[i]||+(side!==3)!==p.hits[i])different.push(date)
   })
   counts[provider]={sides,different}
  }
  return {model:p.model,rule:p.rule,calendarMatches:p.dates.join()===p.baselineDates.join(),counts}
 })
 const report={day,symbol,checks,results}
 fs.writeFileSync(path.join(folder,symbol+'-verification.json'),JSON.stringify(report,null,2))
 console.log(JSON.stringify({checks,series:results.map(r=>[r.model,r.calendarMatches,...Object.values(r.counts).map(v=>v.different.length)])}))
}
if(require.main===module)verify(process.argv[2],process.argv[3])

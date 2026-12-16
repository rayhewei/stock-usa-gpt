const fs=require('node:fs')
process.chdir(__dirname)
const {day,alerts}=JSON.parse(fs.readFileSync('summary.json'))
const start=new Date(Date.parse(day)-7*86400000).toISOString().slice(0,10)
const [y,m,d]=day.split('-')
const queue=[...new Set(alerts.map(r=>r.symbol))],checks=[]
async function worker(){
 while(queue.length){
 const symbol=queue.shift(),close=alerts.find(r=>r.symbol===symbol).close
 let quote=null
 for(const kind of ['stocks','etf']){
 try {
 const url='https://api.nasdaq.com/api/quote/'+symbol+'/historical?assetclass='+kind+'&fromdate='+start+'&todate='+day+'&limit=8'
 const res=await fetch(url,{headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(12000)})
 const data=(await res.json()).data
 if(data?.symbol!==symbol)continue
 const row=data.tradesTable.rows.find(r=>r.date===[m,d,y].join('/'))
 const value=Number(row.close.replace(/[$,]/g,''))
 if(value>0){quote=value;break}
 }catch{}
 }
 let second=null
 for(const kind of ['s','e']){
 try{
 const res=await fetch('https://api.stockanalysis.com/api/symbol/'+kind+'/'+symbol+'/history?range=1M',{signal:AbortSignal.timeout(12000)})
 const v=(await res.json()).data.find(x=>x.t===day)?.c
 if(v>0){second=v;break}
 }catch{}
 }
 checks.push({symbol,day,close,nasdaq:quote,stockAnalysis:second,status:[quote,second].some(x=>x&&Math.abs(x/close-1)>.001)?'review':quote===null||second===null?'unavailable':'matched'})
 }
}
Promise.all(Array.from({length:4},worker)).then(()=>{
 checks.sort((a,b)=>a.symbol.localeCompare(b.symbol))
 fs.writeFileSync('quote-check.json',JSON.stringify({day,checks},null,2))
 console.log('Nasdaq and Stock Analysis comparisons',checks.length,'requiring review',checks.filter(x=>x.status!=='matched'))
})



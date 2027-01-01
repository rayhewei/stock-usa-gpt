'use strict'
const path=require('node:path'),fs=require('node:fs')
const {parse}=require('../verify.cjs')
const work=path.join(__dirname,'work')
function classify(base,a,b){
 const valid=x=>Number.isFinite(x)&&x>0
 const matches=(x,y)=>Math.abs(x/y-1)<=.001+1e-10
 if(!valid(base)||!valid(a)||!valid(b))return 'unavailable'
 if(!matches(a,b))return 'disagreement'
 return matches(a,base)&&matches(b,base)?'verified':'revised'
}
async function check(day,symbol,base){
 const start=new Date(Date.parse(day)-7*86400000).toISOString().slice(0,10)
 const feeds={nasdaq:'https://api.nasdaq.com/api/quote/'+symbol+'/historical?assetclass=stocks&fromdate='+start+'&todate='+day+'&limit=8',stockAnalysis:'https://api.stockanalysis.com/api/symbol/s/'+symbol+'/history?range=1M'}
 const result={day,symbol,base}
 await Promise.all(Object.entries(feeds).map(async ([key,url])=>{
  try{
   const r=await fetch(url,{headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(10000)})
   if(!r.ok)throw Error('Unavailable')
   result[key]=parse(key,await r.json(),symbol,day).close
  }catch{result[key]=null}
 }))
 result.status=classify(base,result.nasdaq,result.stockAnalysis)
 return result
}
async function main(){
 const {day,closes}=JSON.parse(fs.readFileSync(path.join(work,'input.json')))
 const file=path.join(work,'origin-'+day+'.json')
 const report=fs.existsSync(file)?JSON.parse(fs.readFileSync(file)):{}
 const queue=Object.entries(closes).filter(([s,c])=>c<1&&/^[A-Z.-]+$/.test(s)&&(!report[s]||report[s].base!==c||['unavailable','disagreement'].includes(report[s].status)))
 async function worker(){
  while(queue.length){
   const [s,c]=queue.shift()
   report[s]=await check(day,s,c)
  }
 }
 await Promise.all([worker(),worker(),worker()])
 fs.writeFileSync(file+'.tmp',JSON.stringify(report,null,2))
 fs.renameSync(file+'.tmp',file)
 console.log(day,Object.keys(report).length,'sub-dollar checks',Object.values(report).filter(x=>x.status!=='verified').map(x=>[x.symbol,x.status]))
}
const cache=new Map()
function disputed(day,symbol,base){
 if(base>=1)return false
 if(!cache.has(day)){
  const file=path.join(work,'origin-'+day+'.json')
  cache.set(day,fs.existsSync(file)?JSON.parse(fs.readFileSync(file)):{})
 }
 const q=cache.get(day)[symbol]
 return !!q&&q.day===day&&q.base===base&&['revised','disagreement'].includes(q.status)
}
module.exports={classify,disputed}
if(require.main===module)main()

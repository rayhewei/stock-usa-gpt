'use strict'
const fs=require('node:fs'),path=require('node:path'),z=require('node:zlib')
const {digest,clock}=require('./validation.cjs')
const ids={A:'research',B:'b',C:'candles',D:'discovery',E:'ensemble',F:'f',G:'gpu',I:'vision'}
async function source(id,day,cloud){
 if(id==='G'&&cloud)return {localOnly:true}
 let raw
 const file=id==='E'?'ledger.json.gz':id==='I'?'report.json':'state.json'
 if(id==='G'||id==='I'&&!cloud){
  raw=fs.readFileSync(path.join(__dirname,'..',id==='G'?'gpu-research':'vision','work',file))
 }else{
  const url='https://raw.githubusercontent.com/rayhewei/stock-usa-gpt/codex/v1-'+ids[id]+'-state/'+file
  const response=await fetch(url,{signal:AbortSignal.timeout(25000)})
  if(!response.ok)throw Error('HTTP '+response.status)
  raw=Buffer.from(await response.arrayBuffer())
 }
 const a=JSON.parse(id==='E'?z.gunzipSync(raw):raw)
 if(a.day!==day)return {day:a.day,stale:true}
 if(id==='I'&&(!clock(day,a.recorded)||Date.parse(a.recorded)>Date.now()))throw Error('Untimely vision record')
 if(!['I','E'].includes(id)&&a.ledger.day!==day)throw Error('Mismatched ledger')
 const rows=id==='E'?a.open:id==='I'?a.picks:a.ledger.entries
 const picks=[]
 for(const r of rows){
  if(r.origin!==day||id==='I'&&!r.vision||id==='G'&&r.id!=='adaptive-G'||id==='F'&&r.id!=='adaptive-F')continue
  if(r.status&&r.status!=='pending')continue
  const direction=id==='E'?r.decisions.adaptive:id==='I'?({bull:1,bear:-1,either:2})[r.direction]:r.direction
  if(![1,-1,2].includes(direction))continue
  picks.push({symbol:r.symbol,origin:r.origin,category:r.category,due:r.due,base:r.base??r.close,direction})
 }
 return {day,hash:digest(picks),picks}
}
async function collect(day,cloud){
 return Object.fromEntries(await Promise.all(Object.keys(ids).map(async id=>{
  try{return [id,await source(id,day,cloud)]}catch(e){return [id,{error:e.code||e.message.slice(0,90)}]}
 })))
}
module.exports={collect}

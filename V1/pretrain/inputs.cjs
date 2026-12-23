'use strict'
const fs=require('node:fs'),path=require('node:path')
const {latest}=require('../calendar.cjs')
const {universe,eligible,minimum}=require('../universe.cjs')

// Stream complete histories for the screened symbols. Never remove individual
// training bars just because their historical close was below today's floor.
function prepare(root,minHistory,required=[],source={}){
 const day=latest(),dir=path.join(root,'work')
 const {symbols,requested,missing}=source.scope||universe(day)
 const bars=source.bars||require('../scan.cjs').bars
 const included=[],excluded=Object.fromEntries(missing.map(s=>[s,'Missing current close'])),closes={}
 fs.mkdirSync(dir,{recursive:true})
 const temp=path.join(dir,'bars.bin.'+process.pid+'.tmp')
 const index=path.join(dir,'input.json.'+process.pid+'.tmp')
 try{
  const fd=fs.openSync(temp,'w')
  try{
   for(const symbol of symbols){
    let rows
    try{
     rows=bars(symbol,day)
     if(rows.length<minHistory)throw Error('Short history')
     if(rows.at(-1).date!==day||!eligible(rows.at(-1).close))throw Error('Ineligible latest close')
    }catch(e){excluded[symbol]=e.message;continue}
    const buf=new Float64Array(rows.length*6)
    rows.forEach(({date,open,high,low,close,volume},i)=>buf.set([+date.replaceAll('-',''),open,high,low,close,volume],6*i))
    fs.writeFileSync(fd,buf)
    included.push([symbol,rows.length])
    closes[symbol]=rows.at(-1).close
   }
  }finally{fs.closeSync(fd)}
  if(!included.length||included.length<requested*.9||required.some(s=>!Object.hasOwn(closes,s))||latest()!==day)
   throw Error('Invalid close, benchmark or coverage '+included.length+'/'+requested)
  const input={day,included,excluded,requested,closes,minimumClose:minimum}
  fs.writeFileSync(index,JSON.stringify(input))
  fs.renameSync(temp,path.join(dir,'bars.bin'))
  fs.renameSync(index,path.join(dir,'input.json'))
  console.log(day,included.length,'of',requested)
  return input
 }finally{
  for(const f of [temp,index])if(fs.existsSync(f))fs.unlinkSync(f)
 }
}

// A model can finish after the ticker list or the latest close was revised.
// A changed universe needs another training pass, never a partial publication.
function modelRows(input,predictions){
 const {day,included,closes}=input
 const allowed=new Set(universe(day).symbols)
 const {bars}=require('../scan.cjs')
 if(!closes||Object.keys(predictions).length!==included.length)throw Error('Stale model inputs')
 const data=new Map()
 for(const [s] of included){
  if(!allowed.has(s)||!eligible(closes[s])||!Object.hasOwn(predictions,s))throw Error('Ineligible model input '+s)
  const rows=bars(s,day)
  if(rows.at(-1).close!==closes[s])throw Error('Price changed during training for '+s)
  data.set(s,rows)
 }
 return data
}
module.exports={prepare,modelRows}

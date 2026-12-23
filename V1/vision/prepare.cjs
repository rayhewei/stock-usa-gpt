const fs=require('fs'),path=require('path')
const {bars}=require('../scan.cjs'),{latest}=require('../calendar.cjs')
const dir=path.join(__dirname,'work'),day=latest()
fs.mkdirSync(dir,{recursive:true})
const symbols=[...new Set(fs.readFileSync('../StockTicker.txt','utf8').trim().split(/\s+/))]
const included=[],excluded={},tmp=path.join(dir,'bars.tmp')
const fd=fs.openSync(tmp,'w')
try{
 for(const symbol of symbols){
  let rows
  try{rows=bars(symbol,day);if(rows.length<60)throw Error('Under 60 sessions')}
  catch(e){excluded[symbol]=e.message;continue}
  const buf=new Float64Array(rows.length*6)
  rows.forEach(({date,open,high,low,close,volume},i)=>buf.set([+date.replaceAll('-',''),open,high,low,close,volume],i*6))
  fs.writeFileSync(fd,buf)
  included.push([symbol,rows.length])
 }
}finally{fs.closeSync(fd)}
if(included.length<symbols.length*.9||latest()!==day)throw Error('Invalid close or inadequate coverage '+included.length)
fs.renameSync(tmp,path.join(dir,'bars.bin'))
fs.writeFileSync(path.join(dir,'input.json'),JSON.stringify({day,included,excluded,requested:symbols.length}))
console.log(day,included.length,'of',symbols.length)

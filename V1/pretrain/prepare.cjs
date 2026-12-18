'use strict'
const fs=require('node:fs'),path=require('node:path')
const {bars}=require('../scan.cjs'),{latest}=require('../calendar.cjs')
const day=latest(),dir=path.join(__dirname,'work')
fs.mkdirSync(dir,{recursive:true})
const symbols=[...new Set(fs.readFileSync('../StockTicker.txt','utf8').trim().split(/\s+/))]
const excluded={},included=[]
const fd=fs.openSync(path.join(dir,'bars.bin'),'w')
for(const symbol of symbols){
 let rows
 try{rows=bars(symbol,day);if(rows.length<61)throw Error('Short history')}
 catch(e){excluded[symbol]=e.message;continue}
 const buf=new Float64Array(rows.length*6)
 rows.forEach(({date,open,high,low,close,volume},i)=>buf.set([+date.replaceAll('-',''),open,high,low,close,volume],6*i))
 fs.writeFileSync(fd,buf)
 included.push([symbol,rows.length])
}
fs.closeSync(fd)
if(included.length<symbols.length*.9)throw Error('Insufficient coverage')
fs.writeFileSync(path.join(dir,'input.json'),JSON.stringify({day,included,excluded}))
console.log(day,included.length,'of',symbols.length)

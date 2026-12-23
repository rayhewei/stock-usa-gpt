'use strict'
const fs=require('node:fs'),path=require('node:path')
const {latest,session}=require('./calendar.cjs')
const {priceFile}=require('./price-file.cjs')

const minimum=9
const eligible=close=>Number.isFinite(close)&&close>minimum
const root=path.resolve(__dirname,'..')
function tickers(base=root){
 return [...new Set(fs.readFileSync(path.join(base,'StockTicker.txt'),'utf8').trim().split(/\s+/).filter(Boolean))]
}

// Only the final regular-session bar determines membership. The researcher
// still validates the full history, including older bars at lower prices.
function lastClose(file,day){
 let fd
 try{
  fd=fs.openSync(file,'r')
  const size=fs.fstatSync(fd).size
  const chunk=Buffer.alloc(Math.min(size,1024))
  if(fs.readSync(fd,chunk,0,chunk.length,size-chunk.length)!==chunk.length)return null
  const line=chunk.toString('utf8').trimEnd().split('\n').at(-1)
  const [date,...fields]=line.split(',')
  if(date!==day||fields.length!==5||fields.some(v=>!v.trim()||!Number.isFinite(+v)))return null
  const [o,h,l,c,v]=fields.map(Number)
  if(Math.min(o,h,l,c)<=0||l>Math.min(o,c)+.001||h<Math.max(o,c)-.001||v<0)return null
  return c
 }catch(e){
  if(e.code==='ENOENT')return null
  throw e
 }finally{if(fd!==undefined)fs.closeSync(fd)}
}

function universe(day=latest(),base=root){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!session(day))throw Error('Expected a US trading session')
 const all=tickers(base),symbols=[],below=[],missing=[],closes=new Map()
 for(const symbol of all){
  const close=lastClose(path.join(base,'StockData',priceFile(symbol)),day)
  if(close===null){missing.push(symbol);continue}
  closes.set(symbol,close)
  if(eligible(close))symbols.push(symbol)
  else below.push(symbol)
 }
 // Unknown closes must count against coverage. An outage must not improve it.
 return {day,all,symbols,below,missing,closes,requested:all.length-below.length}
}
module.exports={minimum,eligible,tickers,lastClose,universe}
if(require.main===module){
 const {day,all,symbols,below,missing,requested}=universe()
 console.log(JSON.stringify({day,total:all.length,above:symbols.length,atOrBelow:below.length,missing:missing.length,requested}))
}

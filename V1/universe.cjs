'use strict'
const fs=require('node:fs'),path=require('node:path')
const {latest,session}=require('./calendar.cjs')
const {priceFile}=require('./price-file.cjs')

const minimum=3,minimumVolume=100000
const eligible=close=>Number.isFinite(close)&&close>minimum
// Prior receipts and frozen paper forecasts retain their original price
// rule. Current membership always comes from the option directory and bar.
const eligibleAtIssue=(close,day)=>day<'2026-12-31'?Number.isFinite(close)&&close>9:eligible(close)
const passesScreen=(close,volume)=>eligible(close)&&Number.isSafeInteger(volume)&&volume>minimumVolume
const root=path.resolve(__dirname,'..')
function tickers(base=root){
 return [...new Set(fs.readFileSync(path.join(base,'StockTicker.txt'),'utf8').trim().split(/\s+/).filter(Boolean))]
}

// The retained roster also contains names without a current option listing.
// Hosted workflows keep their directory outside the restored price cache.
function optionFile(base=root){
 const local=path.join(base,'StockData','OptionUniverse','universe.csv')
 const tracked=path.join(base,'V1','optionable.csv')
 return fs.existsSync(local)&&!(process.env.GITHUB_ACTIONS==='true'&&fs.existsSync(tracked))?local:tracked
}
function optionable(base=root){
 const [header,...rows]=fs.readFileSync(optionFile(base),'utf8').trimEnd().split(/\r?\n/)
 if(header!=='symbol,exchange,ETF,matchingOCCRoot,OCC,Cboe,Nasdaq'||!rows.length)throw Error('Missing option listing evidence')
 const listed=new Set()
 for(const row of rows){
  const [symbol,exchange,etf,rootMatch,...venues]=row.split(',')
  if(!/^[A-Z]+(?:[.-][A-Z]+)*$/.test(symbol)||!exchange||listed.has(symbol)||venues.length!==3||
    ![etf,rootMatch,...venues].every(x=>x==='N'||x==='Y')||!venues.includes('Y'))throw Error('Invalid option listing '+symbol)
  listed.add(symbol)
 }
 return listed
}
// Require both observations on the same completed daily bar. Older bars
// remain available for training and outstanding settlements.
function lastBar(file,day){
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
  if(Math.min(o,h,l,c)<=0||l>Math.min(o,c)+.001||h<Math.max(o,c)-.001||!Number.isSafeInteger(v)||v<0)return null
  return {close:c,volume:v}
 }catch(e){
  if(e.code==='ENOENT')return null
  throw e
 }finally{if(fd!==undefined)fs.closeSync(fd)}
}
const lastClose=(file,day)=>lastBar(file,day)?.close??null
function screened(symbol,day,close,base=root){
 if(!eligible(close)||!tickers(base).includes(symbol)||!optionable(base).has(symbol))return false
 const b=lastBar(path.join(base,'StockData',priceFile(symbol)),day)
 return b?.close===close&&passesScreen(close,b.volume)
}

function universe(day=latest(),base=root){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!session(day))throw Error('Expected a US trading session')
 const all=tickers(base),symbols=[],below=[],thin=[],inactive=[],missing=[],closes=new Map(),volumes=new Map()
 const listed=optionable(base)
 for(const symbol of all){
  if(!listed.has(symbol)){inactive.push(symbol);continue}
  const bar=lastBar(path.join(base,'StockData',priceFile(symbol)),day)
  if(!bar){missing.push(symbol);continue}
  const {close,volume}=bar
  closes.set(symbol,close)
  volumes.set(symbol,volume)
  if(!eligible(close))below.push(symbol)
  else if(!passesScreen(close,volume))thin.push(symbol)
  else symbols.push(symbol)
 }
 // Unknown closes must count against coverage. An outage must not improve it.
 return {day,all,symbols,below,thin,inactive,missing,closes,volumes,requested:symbols.length+missing.length}
}
function summary({all,symbols,below,thin,inactive,missing}){
 return {minimum,minimumVolume,total:all.length,optionable:all.length-inactive.length,above:symbols.length,
  atOrBelow:below.length,lowVolume:thin.length,unlisted:inactive.length,missing:missing.length}
}
module.exports={minimum,minimumVolume,eligible,eligibleAtIssue,passesScreen,tickers,lastClose,lastBar,universe,screened,optionable,optionFile,summary}
if(require.main===module){
 const u=universe()
 console.log(JSON.stringify({day:u.day,...summary(u),requested:u.requested}))
}

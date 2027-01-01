'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {next,session}=require('../calendar.cjs')
const {eligible,tickers}=require('../universe.cjs')
const {priceFile}=require('../price-file.cjs')
const {spec}=require('../categories.cjs')
const {won,digest}=require('../organization/validation.cjs')
const root=path.resolve(__dirname,'..')
const read=f=>fs.readFileSync(path.join(root,f),'utf8')
const after=new Map()
function following(day){
 if(!after.has(day))after.set(day,next(day))
 return after.get(day)
}
function prices(symbol,day,{full=false}={}){
 const text=read('../StockData/'+priceFile(symbol)).trimEnd().split(/\r?\n/)
 assert.equal(text[0].toLowerCase(),'date,open,high,low,close,volume')
 // Keep enough bars for the entire scanner replay and the longest challenger.
 // A historical OnlineLogit replay needs the scanner's entire training period.
 const start=full?1:Math.max(1,text.findIndex(s=>s.startsWith('2026-'))-520)
 const rows=[]
 for(const line of text.slice(start)){
  const [date,...v]=line.split(','),[open,high,low,close,volume]=v.map(Number)
  if(full&&date<'2015')continue
  if(date>day)break
  if(!/^20\d\d-\d\d-\d\d$/.test(date)||v.length!==5||!v.every(x=>x.trim()&&Number.isFinite(+x))||
     low<=0||low>Math.min(open,close)+.001||high<Math.max(open,close)-.001||volume<0||
     (rows.length?following(rows.at(-1).date)!==date:!session(date)))throw Error('Invalid bars for '+symbol+' on '+date)
  rows.push({date,open,high,low,close,volume})
 }
 assert.equal(rows.at(-1)?.date,day,'Stale bars for '+symbol)
 return rows
}
// These are the scanner's fixed, JSON-escaped scalar fields. Reject changed formats.
function table(name,header){
 const lines=read(name).trimEnd().split(/\r?\n/)
 assert.equal(lines.shift(),header)
 return lines
}
function groupEvents(){
 const groups=new Map()
 for(const line of table('events.csv','symbol,category,method,direction,date,close,through,firstHit,extremePct,firstSide,hintHit')){
  const symbol=line.split(',',1)[0].slice(1,-1)
  if(!groups.has(symbol))groups.set(symbol,[])
  groups.get(symbol).push(line)
 }
 return groups
}
function replaySymbol(mem,day,symbol,rows,lines){
 const index=new Map(rows.map((b,i)=>[b.date,i]))
 let hits=0,added=0
 for(const line of lines){
  const [name,category,method,side,origin,base,due,firstHit]=JSON.parse('['+line+']')
  const {h}=spec(category),i=index.get(origin),direction=side==='bull'?1:-1
  assert(name===symbol&&['bear','bull'].includes(side)&&rows[i]?.close===base&&rows[i+h]?.date===due&&due<=day,'Stale event '+name+' '+origin)
  const o={up:-Infinity,down:-Infinity,last:rows[i+h].close/base-1}
  for(let j=i+1;j<=i+h;j++){
   o.up=Math.max(o.up,rows[j].high/base-1)
   o.down=Math.max(o.down,1-rows[j].low/base)
  }
  const r={symbol,category,method,direction,origin,due,base,owner:'A',source:'replay'}
  assert.equal(won(r,o,direction),!!firstHit,'Scanner outcome mismatch for '+symbol+' '+origin)
  if(firstHit)hits++
  else{
   const prior=rows.slice(Math.max(0,i-20),i+1)
   try{added+=mem.record(r,o,prior,day)}
   catch(e){
    // A revised replay must never rewrite a diagnosis or block unrelated tickers.
    if(!e.message.includes('Revised failure requires review'))throw e
    const source='replay-revision/'+digest([base,o]).slice(0,16)
    added+=mem.record({...r,source},o,prior,day)
   }
  }
 }
 return {hits,added}
}
function scan(mem,day,load=prices){
 const summary=JSON.parse(read('summary.json'))
 assert(summary.day===day&&summary.scanned>0,'Waiting for latest close scan')
 const roster=new Set(tickers()),closes=new Map()
 for(const line of table('universe.csv','symbol,status,first,last,rows,reason,close')){
  if(!line.includes(',"scanned",'))continue
  const [s,status,,last,,,close]=JSON.parse('['+line+']')
  assert(status==='scanned'&&roster.has(s)&&last===day&&eligible(close),'Invalid screening row')
  closes.set(s,close)
 }
 assert.equal(closes.size,summary.scanned)
 const active=[],coverage=summary.scanned/summary.requested
 let expected=0,expectedHits=0
 for(const line of table('scores.csv','symbol,category,method,direction,valWins,valN,valPct,testWins,testN,testPct,monitorWins,monitorN,active,selected,directionN,bullFirstPct,bearFirstPct,bothSameDayPct,neitherPct')){
  const [symbol,category,method,side,,,,hits,n,,,,current]=JSON.parse('['+line+']')
  assert(closes.has(symbol)&&['bull','bear'].includes(side))
  expected+=n;expectedHits+=hits
  if(current&&coverage>=.9)active.push({owner:'A',source:'scanner',symbol,category,method,direction:side==='bull'?1:-1,
   base:closes.get(symbol),origin:day,due:next(day,spec(category).h)})
 }
 const groups=groupEvents()
 let total=0,hits=0,added=0
 for(const [s,lines] of groups){
  assert(closes.has(s))
  const rows=load(s,day)
  assert.equal(rows.at(-1).close,closes.get(s),'Close changed since scan '+s)
  // Unchanged symbol histories can be reused across repeated supervisor cycles.
  const key='replay/'+s,hash=digest([lines,rows.slice(-300)])
  const prior=JSON.parse(mem.get(key)||'null')
  if(prior?.hash===hash)hits+=prior.hits
  else{
   // Recheck the exact prior slice before skipping an unchanged prefix.
   const previous=prior?.through&&rows.findIndex(x=>x.date===prior.through)
   const delta=previous>=0&&previous!==undefined&&prior.through<day?
    lines.reduce((out,line)=>{(line.split(',',8)[6].slice(1,-1)<=prior.through?out.old:out.fresh).push(line);return out},{old:[],fresh:[]}):null
   const reuse=delta&&digest([delta.old,rows.slice(Math.max(0,previous-299),previous+1)])===prior.hash
   const r=replaySymbol(mem,day,s,rows,reuse?delta.fresh:lines)
   if(reuse)r.hits+=prior.hits
   mem.set(key,JSON.stringify({hash,hits:r.hits,through:day}))
   added+=r.added;hits+=r.hits
  }
  total+=lines.length
 }
 assert(total===expected&&hits===expectedHits,'Inconsistent scanner evidence')
 return {day,total,hits,misses:total-hits,added,coverage,active}
}
module.exports={scan,prices,replaySymbol,root}

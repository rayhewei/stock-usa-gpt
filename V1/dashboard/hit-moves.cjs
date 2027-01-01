'use strict'
// Read-only evidence for delivered signals. A price move never qualifies a
// ticker or changes how the monitor settles a forecast.
const {spec,hitChange}=require('../categories.cjs')
const {next,session}=require('../calendar.cjs')
const {windowFor}=require('../settlement.cjs')
const {signalPrices}=require('./signal-prices.cjs')
const {counts,rates,firstMove}=require('../direction.cjs')

function date(d){
 return typeof d==='string'&&/^20\d\d-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&
  new Date(d).toISOString().slice(0,10)===d&&session(d)
}
const validPrice=p=>Number.isFinite(p)&&p>0
const count=n=>Number.isSafeInteger(n)&&n>=0
const delivered=(r,m)=>m.delivered===true||r.level===0&&m.delivered===undefined
const signedPct=x=>+(x*100).toFixed(8)

// Record a single window even when an either-side forecast crosses twice.
// On that row each qualifying side has its own extreme and session date.
function move(r,{origin,due,base},rows){
 const {either}=spec(r.category)
 if(!date(origin)||!date(due)||!validPrice(base))return null
 const {bars}=windowFor(rows,origin,base,r.category,due)
 if(!bars)return null
 const item={origin,due,base}
 let up=0,down=0
 for(const b of bars){
  const high=b.high/base-1,low=1-b.low/base
  if((either||r.direction==='bull')&&high>up&&hitChange(high,r.category)){
   item.first??=b.date
   up=high
   item.highDate=b.date
   item.highPct=signedPct(high)
  }
  if((either||r.direction==='bear')&&low>down&&hitChange(low,r.category)){
   item.first??=b.date
   down=low
   item.lowDate=b.date
   item.lowPct=signedPct(-low)
  }
 }
 return item.first?item:null
}

// Check archived evidence and signed uploads against the exact side,
// maturity date, denominators and original close. Never borrow later wins.
function validMove(r,x){
 if(!x||!date(x.origin)||!date(x.due)||!validPrice(x.base)||!date(x.first)||
    x.first<=x.origin||x.first>x.due||next(x.origin,spec(r.category).h)!==x.due)return false
 const {either,t,inclusive}=spec(r.category)
 let found=false
 for(const [side,sign,key] of [['bull',1,'high'],['bear',-1,'low']]){
  const d=x[key+'Date'],v=x[key+'Pct']
  if(d===undefined&&v===undefined)continue
  if(!date(d)||d<x.first||d>x.due||!Number.isFinite(v)||(!either&&r.direction!==side)||
     (inclusive?sign*v<t*100:sign*v<=t*100)||v<=-100)return false
  found=true
 }
 return found
}
function validList(r,list,n){
 if(!count(n)||!Array.isArray(list)||list.length!==n)return false
 let through=''
 for(const x of list){
  if(!validMove(r,x)||x.due>r.origin||x.origin<through)return false
  through=x.due
 }
 return true
}
function validEvidence(r,asOf){
 if(r.outcomeMove!==undefined&&(!r.delivered||r.status!=='win'||r.due>asOf||
    !validMove(r,r.outcomeMove)||r.outcomeMove.base!==r.close||
    r.outcomeMove.origin!==r.origin||r.outcomeMove.due!==r.due))return false
 for(const m of r.methods){
  const isForward=m.basis==='forward'
  if(m.historyMoves===undefined&&m.forwardMoves===undefined)continue
  if(!r.delivered||!delivered(r,m)||r.origin>asOf)return false
  if(m.historyMoves!==undefined&&(isForward||!count(m.completed)||m.hits>m.completed||!validList(r,m.historyMoves,m.hits)))return false
  if(m.forwardMoves!==undefined){
   const n=isForward?m.hits:m.forwardHits,completed=isForward?m.completed:m.forwardCompleted
   if(!count(completed)||completed<n||!validList(r,m.forwardMoves,n))return false
  }
 }
 return true
}

const sameRow=(a,b)=>a.ticker===b.ticker&&a.category===b.category&&a.origin===b.origin&&a.due===b.due&&
 a.direction===b.direction&&a.close===b.close&&a.level===b.level
const sameMethod=(a,b)=>a.method===b.method&&a.direction===b.direction&&a.hint===b.hint&&
 a.basis===b.basis&&a.hits===b.hits&&a.completed===b.completed
// Older receipts can lack the split even though the exact winning windows
// were verified. Read the first crossing bar, never the later extreme date.
function recoverSides(r,m,saved,bars){
 if(!spec(r.category).either||!count(m.completed)||!m.completed||!count(m.hits)||m.hits>m.completed)return
 const keys=['bullPct','bearPct','bothPct','neitherPct']
 if(keys.every(k=>m[k]!=null))return
 const matches=split=>keys.every(k=>m[k]==null||m[k]===split[k])
 if(saved&&keys.every(k=>Number.isFinite(saved[k]))&&matches(saved)){
  for(const k of keys)m[k]=saved[k]
  return
 }
 const list=m.basis==='forward'?m.forwardMoves:m.historyMoves
 if(!validList(r,list,m.hits))return
 const rows=bars(r.ticker,r.origin)
 if(rows?.at(-1)?.date!==r.origin||rows.at(-1).close!==r.close)return
 const sides=counts()
 sides.neither=m.completed-m.hits
 for(const x of list){
  const {bars:window}=windowFor(rows,x.origin,x.base,r.category,x.due)
  if(!window)return
  let found=false
  for(const b of window){
   const up=hitChange(b.high/x.base-1,r.category),down=hitChange(1-b.low/x.base,r.category)
   if(!up&&!down)continue
   if(b.date!==x.first)return
   sides[up&&down?'both':up?'up':'down']++
   found=true
   break
  }
  if(!found)return
 }
 const split=firstMove({...rates(sides),n:m.completed,wins:m.hits})
 if(matches(split))Object.assign(m,split)
}
function hitBook({load=signalPrices,historical=require('./historical-hits.cjs').historical,
 forward=require('./forward-hits.cjs').forwardBook({load})}={}){
 const cache=new Map()
 function bars(symbol,asOf){
  const key=symbol+'/'+asOf
  if(!cache.has(key)){
   try{cache.set(key,load(symbol,asOf))}catch{cache.set(key,null)}
  }
  return cache.get(key)
 }
 function collect(r,windows,hits){
  if(!Array.isArray(windows)||windows.length!==hits)return
  const list=[]
  for(const w of windows){
   if(w.due>r.origin)return
   const x=move(r,w,bars(r.ticker,r.origin))
   if(!x)return
   list.push(x)
  }
  list.sort((a,b)=>a.origin.localeCompare(b.origin))
  if(validList(r,list,hits))return list
 }
 function enrichMethod(r,m,saved){
  if(m.basis!=='forward'){
   if(validList(r,saved?.historyMoves,m.hits))m.historyMoves=saved.historyMoves
   else try{
    const list=collect(r,historical(r,m,bars),m.hits)
    if(list)m.historyMoves=list
   }catch{/* No verifiable replay for this method. */}
  }
  const isForward=m.basis==='forward'
  let hits=isForward?m.hits:m.forwardHits,completed=isForward?m.completed:m.forwardCompleted
  if(!isForward&&hits==null&&completed==null&&validList(r,saved?.forwardMoves,saved?.forwardHits)){
   m.forwardHits=hits=saved.forwardHits
   m.forwardCompleted=completed=saved.forwardCompleted
  }
  if(hits===0&&count(completed)){m.forwardMoves=[];return}
  if(validList(r,saved?.forwardMoves,hits)&&(isForward||completed===saved.forwardCompleted)){
   m.forwardMoves=saved.forwardMoves
   return
  }
  try{
   const result=forward(r,m)
   if(!result||!count(result.hits)||!count(result.completed)||result.hits>result.completed||
      hits!=null&&hits!==result.hits||completed!=null&&completed!==result.completed)return
   const list=collect(r,result.windows,result.hits)
   if(!list)return
   if(!isForward){m.forwardHits=result.hits;m.forwardCompleted=result.completed}
   m.forwardMoves=list
  }catch{/* Keep aggregate evidence even when the ledger cannot be replayed. */}
 }
 return function enrich(rows,prior,asOf){
  for(const r of rows){
   if(!r.delivered||!Array.isArray(r.methods)||r.origin>asOf)continue
   const old=prior?.rows?.find(s=>s.delivered&&sameRow(s,r))
   for(const m of r.methods){
    if(!delivered(r,m))continue
    const saved=old?.methods.find(x=>sameMethod(x,m)&&delivered(r,x))
    enrichMethod(r,m,saved)
    recoverSides(r,m,saved,bars)
   }
   if(r.status==='win'&&r.due<=asOf){
    const x=move(r,{origin:r.origin,due:r.due,base:r.close},bars(r.ticker,r.due))
    if(x&&validMove(r,x))r.outcomeMove=x
   }
  }
 }
}
module.exports={move,hitBook,validEvidence}

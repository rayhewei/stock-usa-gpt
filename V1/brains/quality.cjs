'use strict'
// P is an offline observer. A discrepancy produces a review item only.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {load,expected}=require('./prepare.cjs')
const {digest,categories}=require('../organization/validation.cjs')
const {spec}=require('../categories.cjs'),{next}=require('../calendar.cjs')
const read=f=>{try{return JSON.parse(fs.readFileSync(f))}catch{return null}}
const count=(rows,key)=>rows.reduce((m,x)=>{m[x[key]]=(m[x[key]]||0)+1;return m},{})
const positive=x=>Number.isFinite(x)&&x>0
const cents=(x,y)=>positive(x)&&positive(y)&&x!==y&&+x.toFixed(2)===y

// Reproduce J's exact comparisons and count opposite A/B votes as one
// rejected group plus n-1 combined rows. C can keep a two-sided group.
function reconcile(day,id,picks,prices,slate){
 const rejected=[],duplicates=[],groups=new Map(),accepted=new Map()
 picks.forEach((row,index)=>{
  const {symbol,category,base,origin,due,direction}=row,local=prices.get(symbol)?.base
  const reason=!positive(local)?'missing-price':!positive(base)?'invalid-base':base!==local?'close-conflict':
   !categories.includes(category)?'invalid-category':origin!==day?'wrong-origin':
   due!==next(day,spec(category).h)?'wrong-due':
   ![1,-1,2].includes(direction)||direction===2&&category!=='C'?'invalid-direction':null
  if(reason){
   const detail={id,row:index+1,symbol,category,base,local,reason}
   if(reason==='close-conflict')Object.assign(detail,{deltaPct:+(100*(base/local-1)).toFixed(5),
    centRoundingConsistent:cents(base,local)||cents(local,base)})
   if(reason==='wrong-due')Object.assign(detail,{due,expected:next(day,spec(category).h)})
   if(reason==='wrong-origin')detail.origin=origin
   if(reason==='invalid-direction')detail.direction=direction
   rejected.push(detail)
   return
  }
  const key=symbol+'/'+category
  if(!groups.has(key))groups.set(key,{id,symbol,category,rows:[],directions:[]})
  const g=groups.get(key)
  g.rows.push(index+1);g.directions.push(direction)
 })
 for(const [key,g] of groups){
  const mixed=new Set(g.directions).size>1
  const direction=mixed?2:g.directions[0],reject=mixed&&g.category!=='C'
  if(g.rows.length>1)duplicates.push({...g,mixed,retainedDirection:reject?null:direction})
  if(reject)rejected.push({...g,reason:'opposing-directions'})
  else accepted.set(key,direction)
 }
 const meta=slate.sources[id],collapsed=picks.length-accepted.size-rejected.length
 const frozen=slate.rows.filter(r=>r.votes[id])
 const matches=meta.accepted===accepted.size&&meta.rejected===rejected.length&&meta.collapsed===collapsed&&
  frozen.length===accepted.size&&frozen.every(r=>accepted.get(r.symbol+'/'+r.category)===r.votes[id]&&r.base===prices.get(r.symbol)?.base)
 return {matches,rejected,duplicates}
}
function monitor(day,root,prices,slate){
 const scan=read(path.join(root,'latest.json')),q=read(path.join(root,'quote-check.json'))
 const aligned=scan?.day===day&&scan.requested===slate.requested&&scan.scanned===slate.scanned&&
  Array.isArray(scan.excluded)&&scan.excluded.length===slate.requested-slate.scanned&&
  scan.excluded.every(x=>x?.symbol&&!prices?.has(x.symbol))&&new Set(scan.excluded.map(x=>x.symbol)).size===scan.excluded.length
 const quotes=q?.day===day&&Array.isArray(q.checks)&&q.checks.every(x=>x?.day===day&&x.symbol&&positive(x.close)&&
  ['matched','review','unavailable'].includes(x.status))&&new Set(q.checks.map(x=>x.symbol)).size===q.checks.length
 const issues=[]
 if(quotes)for(const x of q.checks){
  const local=prices?.get(x.symbol)?.base,changed=!!prices&&x.close!==local
  if(x.status==='matched'&&!changed)continue
  const providers=Object.fromEntries(Object.entries(x.sources||{}).filter(([,v])=>positive(v?.close)).map(([k,v])=>[k,v.close]))
  const values=Object.values(providers),agree=values.length>=2&&new Set(values).size===1
  issues.push({symbol:x.symbol,status:x.status,monitorClose:x.close,frozenClose:local,providers,
   agreesAtHigherPrecision:agree&&cents(values[0],x.close),monitorPriceChanged:changed,
   action:changed?'Reconcile the monitor origin with the frozen panel':
    agree&&cents(values[0],x.close)?'Check full decimal precision upstream and repeat independent verification':
    'Recheck provider dates, corporate actions and OHLC values through the monitor'})
 }
 return {scanAligned:!!aligned,excluded:aligned?scan.excluded.map(({symbol,reason,last,rows})=>({symbol,reason,last,rows})):[],
  quotesCurrent:!!quotes,checks:quotes?q.checks.length:null,issues}
}
function quality(s,{dir,root=path.resolve(__dirname,'..')}={}){
 const {day,issue,report}=s,{hash,...body}=issue,{slate}=issue
 assert(day===issue.day&&day===slate.day&&report.day===day&&report.stage==='frozen'&&
  issue.kind==='issue'&&digest(body)===hash,'Invalid or stale frozen issue')
 const c=load(s,dir),ids=expected(s),prices=c.panel?new Map(c.panel.prices):null
 const sources={},rejected=[],duplicates=[]
 let accepted=0,dropped=0,collapsed=0,reconciled=0
 for(const id of ids){
  const meta=slate.sources[id],source=c.sources[id]
  accepted+=meta.accepted;dropped+=meta.rejected;collapsed+=meta.collapsed
  const status=source?'matched':c.status[id]||'unavailable'
  sources[id]={status,accepted:meta.accepted,rejected:meta.rejected,collapsed:meta.collapsed}
  if(!source||!prices)continue
  const result=reconcile(day,id,source.picks,prices,slate)
  if(!result.matches){sources[id].status='replay-mismatch';continue}
  reconciled++
  sources[id].reasons=count(result.rejected,'reason')
  rejected.push(...result.rejected);duplicates.push(...result.duplicates)
 }
 const check=monitor(day,root,prices,slate)
 const exclusions=new Map(check.excluded.map(x=>[x.symbol,x]))
 const missing=(c.panel?.missing||check.excluded).map(x=>({...x,monitorReason:exclusions.get(x.symbol)?.reason}))
 const missingBySymbol=new Map(missing.map(x=>[x.symbol,x]))
 const missingPrices=rejected.filter(x=>x.reason==='missing-price')
 for(const x of missingPrices){
  const detail=missingBySymbol.get(x.symbol)
  x.cause=detail?.reason||'outside-universe'
  if(x.cause==='short-history')x.additionalBarsNeeded=Math.max(0,61-detail.rows)
  if(detail?.monitorReason)x.monitorReason=detail.monitorReason
 }
 const inputs=accepted+dropped+collapsed,conflicts=rejected.filter(x=>x.reason==='close-conflict')
 const summary={inputs,accepted,rejected:dropped,collapsed,rejectedFraction:inputs?dropped/inputs:null,
  expectedSources:ids.length,verifiedSources:Object.keys(c.sources).length,pricePanelVerified:!!prices,reconciledSources:reconciled,
  explainedRejected:rejected.length,unexplainedRejected:dropped-rejected.length,rejectionReasons:count(rejected,'reason'),
  missingPriceCauses:count(missingPrices,'cause'),uniqueMissingPrices:new Set(missingPrices.map(x=>x.symbol)).size,
  uniqueCloseConflicts:new Set(conflicts.map(x=>x.symbol)).size,
  centRoundingConsistent:conflicts.filter(x=>x.centRoundingConsistent).length,
  missingTickers:slate.requested-slate.scanned,shortHistory:c.panel?missing.filter(x=>x.reason==='short-history').length:null,
  missingReasons:c.panel?count(missing,'reason'):null,
  duplicateGroups:duplicates.length,opposingGroups:duplicates.filter(d=>d.mixed).length,
  quoteChecks:check.checks,quoteReviews:check.quotesCurrent?check.issues.length:null,
  quotesAgreeWithHigherPrecision:check.quotesCurrent?check.issues.filter(x=>x.agreesAtHigherPrecision).length:null}
 return {day,issue:hash,liveEnabled:false,summary,cache:c.state,sources,missing,rejected,duplicates,
  monitor:{scanAligned:check.scanAligned,quotesCurrent:check.quotesCurrent,issues:check.issues},
  actions:{
   'missing-price':'Check exclusion reasons and history coverage before the next handoff.',
   'short-history':'Require at least 61 consecutive bars. Recheck after more trading sessions.',
   'stale':'Confirm the symbol is still listed and check data freshness before requesting an update.',
   'missing-file':'Inspect acquisition exclusions and verify any disputed history across providers before backfill.',
   'close-conflict':'Compare full precision, adjustments, symbol and session at source and in StockData. Keep mismatches excluded.',
   'opposing-directions':'Inspect contradictory votes within the same agent. Count each agent only once.',
   'replay-mismatch':'Inspect policy and snapshot versions before attributing any row-level causes.',
   'unavailable':'Recapture matching sources. Do not substitute a different close.'}}
}
module.exports={quality}
if(require.main===module){
 const {snapshot,work,write}=require('./research.cjs')
 const q=quality(snapshot())
 write(path.join(work,'quality.json'),q)
 console.log(q.day,q.cache,q.summary)
}

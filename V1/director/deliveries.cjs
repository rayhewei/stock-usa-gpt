'use strict'
// A supervisor approval, a paper forecast, a successful job, or a desktop
// notification cannot establish which lines Slack actually accepted.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {next,session}=require('../calendar.cjs')
const {spec,targets,monitorCategories}=require('../categories.cjs')
const {firstMove}=require('../direction.cjs')
const {above90}=require('../qualification.cjs')
const {eligibleAtIssue:inScope}=require('../universe.cjs')
const {clock,digest,won}=require('../organization/validation.cjs')
const {windowFor}=require('../settlement.cjs')
const sources=['monitor','ensemble']
const directory=path.join(__dirname,'work','receipts')
const validDay=d=>/^20\d\d-\d\d-\d\d$/.test(d)&&new Date(d).toISOString().slice(0,10)===d&&session(d)
const identity=r=>[r.ticker,r.category,r.method,r.hint].join(':')

// This is called only after acceptance or a clean, empty notification run.
// Discard all message content, recipient information and Slack identifiers.
function receipt({day,source,response,items,now=new Date()}){
 const accepted=items.length>0
 if(accepted){
  assert(response?.ok===true&&/^D[A-Z0-9]+$/.test(response.channel)&&/^\d{10}\.\d{1,6}$/.test(response.ts))
  now=new Date(Number(response.ts)*1000)
 }else assert(response==null)
 const unique=new Map()
 for(const {alert:a,level,line} of items){
  const {symbol:ticker,category,direction:hint,close:base,through:due,wins,n}=a
  assert(a.day===day)
  const target=targets(base,category)
  if(spec(category).either)assert(a.bullAbove===target.bullAbove&&a.bearBelow===target.bearBelow)
  else assert(Math.abs(a.threshold-(hint==='bull'?target.bullAbove:target.bearBelow))<.000001)
  if(source==='ensemble')assert(typeof a.group==='string'&&a.group)
  const method=source==='ensemble'?'E/'+a.group:a.method
  const r={line,ticker,category,method,hint,level,base,due,wins,n}
  if(category==='D')r.first=firstMove(a)
  const key=identity(r),prior=unique.get(key)
  if(category==='C'){
   // X receipts predate first-move fields. Keep delivery evidence even if
   // the alert lacks a verified split for this exact method and sample.
   if(a.directionN===n){
    try{r.first=firstMove(a)}catch{/* Incomplete legacy distribution. */}
   }
   if(prior&&(prior.first||r.first)){
    prior.first??=r.first
    r.first??=prior.first
   }
  }
  if(prior)assert.deepEqual(prior,r)
  unique.set(key,r)
 }
 const body={day,source,kind:accepted?'accepted':'empty',recorded:now.toISOString().slice(0,16)+':00.000Z',items:[...unique.values()]}
 const result={...body,hash:digest(body)}
 check([result],source)
 return result
}

// Verify the source-specific history before either caching or scoring it.
function check(events,source){
 assert(sources.includes(source)&&Array.isArray(events))
 let previous
 for(const e of events){
  const {hash,...body}=e
  assert(digest(body)===hash&&e.source===source&&validDay(e.day))
  assert(Object.keys(body).sort().join(',')==='day,items,kind,recorded,source')
  assert(typeof e.recorded==='string'&&new Date(e.recorded).toISOString()===e.recorded&&clock(e.day,e.recorded))
  assert(Array.isArray(e.items)&&e.kind===(e.items.length?'accepted':'empty'))
  // An empty run can precede a successful same-close quote recheck.
  if(previous)assert(e.day>previous.day||e.day===previous.day&&previous.kind==='empty'&&e.kind==='accepted'&&e.recorded>=previous.recorded)
  const methods=new Set(),lines=new Map()
  for(const r of e.items){
   assert(monitorCategories.includes(r.category))
   const hasFirst=r.category==='D'||(r.category==='C'&&Object.hasOwn(r,'first'))
   assert(Object.keys(r).sort().join(',')===(hasFirst?'base,category,due,first,hint,level,line,method,n,ticker,wins':'base,category,due,hint,level,line,method,n,ticker,wins'))
   if(hasFirst){
    const f=r.first
    assert(f&&typeof f==='object')
    assert.deepEqual(f,firstMove({n:r.n,wins:r.wins,directionN:r.n,bullFirstPct:f.bullPct,
     bearFirstPct:f.bearPct,bothSameDayPct:f.bothPct,neitherPct:f.neitherPct}))
   }
   assert(typeof r.ticker==='string'&&/^[A-Z]+(?:[.-][A-Z]+)*$/.test(r.ticker)&&inScope(r.base,e.day))
   assert(typeof r.method==='string'&&(source==='ensemble'?/^E\/[a-zA-Z0-9_-]+$/:/^[a-zA-Z0-9_-]+$/).test(r.method))
   assert(['bull','bear'].includes(r.hint)&&[1,2].includes(r.level)&&(source!=='ensemble'||r.level===2))
   assert(r.n>=5&&above90(r.wins,r.n)&&r.due===next(e.day,spec(r.category).h))
   assert(Number.isSafeInteger(r.line)&&r.line>=0&&!methods.has(identity(r)))
   methods.add(identity(r))
   const key=[r.ticker,r.category,spec(r.category).either?'either':r.hint,r.level,r.base].join(':')
   if(lines.has(r.line))assert.equal(lines.get(r.line),key)
   lines.set(r.line,key)
  }
  assert([...lines.keys()].every(n=>n<lines.size))
  previous=e
 }
 return events
}
function counts(rows){
 const delivered=rows.length,completed=rows.filter(r=>r.hit!==null).length,hits=rows.filter(r=>r.hit).length
 const pending=rows.filter(r=>r.status==='pending').length
 return {delivered,completed,hits,misses:completed-hits,pending,missing:delivered-completed-pending,accuracy:completed?hits/completed:null}
}
function deliveries({day,eligible,dir=directory,load=require('../learning/scanner.cjs').prices}){
 assert(validDay(day)&&eligible instanceof Set)
 const rows=[],issues=[],bars=new Map(),observedThrough={},currentDay={}
 let receipts=0,messages=0
 for(const source of sources){
  currentDay[source]='unobserved'
  observedThrough[source]=null
  const file=path.join(dir,source+'.json')
  if(!fs.existsSync(file))continue
  let events
  try{events=check(JSON.parse(fs.readFileSync(file,'utf8')),source)}
  catch{issues.push({source,issue:'invalid_receipt_history'});continue}
  for(const e of events){
   if(e.day>day)continue
   receipts++
   observedThrough[source]=e.day
   if(e.day===day)currentDay[source]=e.kind
   if(e.kind==='empty')continue
   messages++
   for(const item of e.items){
    const {ticker,category,method,hint,level,base,due,line}=item
    const signal=[source,e.day,line].join('/'),direction=spec(category).either?'either':hint
    const r={id:signal+'/'+identity(item),signal,source,owner:source==='ensemble'?'E':'A',
     ticker,category,method,direction,hint,level,origin:e.day,base,due,eligible:eligible.has(ticker),
     hitsAtIssue:item.wins,completedAtIssue:item.n,status:'pending',hit:null}
    rows.push(r)
    if(day<due)continue
    // Keep evaluating an issued forecast if its symbol later exits the screen.
    const key=ticker+'/'+due
    if(!bars.has(key)){
     try{bars.set(key,load(ticker,due))}catch{bars.set(key,null)}
    }
    const w=windowFor(bars.get(key),e.day,base,category,due)
    if(!w.bars){
     r.status='missing'
     r.reason=bars.get(key)?w.missingReason:'unavailable_prices'
     continue
    }
    const up=Math.max(...w.bars.map(b=>b.high/base-1)),down=Math.max(...w.bars.map(b=>1-b.low/base))
    r.hit=won(r,{up,down},hint==='bull'?1:-1)
    r.status=r.hit?'win':'loss'
    r.up=up;r.down=down
   }
  }
 }
 // One line can name several methods. Count each delivered line exactly once
 // for notification accuracy and retain a separate row for each owner.
 const lines=[...new Map(rows.map(r=>[r.signal,r])).values()]
 const coverage=!receipts?'unavailable':sources.every(s=>observedThrough[s]===day)?'observed':'partial'
 const summary={coverage,observedThrough,currentDay,receipts,messages,...counts(lines),
  levels:Object.fromEntries([1,2].map(level=>[level,counts(lines.filter(r=>r.level===level))])),issues:issues.length}
 return {summary,rows,issues}
}
module.exports={deliveries,receipt,check,directory,sources}

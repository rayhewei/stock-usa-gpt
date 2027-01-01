'use strict'
// V1-K. A paper comparison with the same parent, market close and capacity.
// Only the caller reads the ledger and supplies validated, chronological bars.
const assert=require('node:assert/strict')
const {clock}=require('../../organization/validation.cjs')
const {next,session}=require('../../calendar.cjs')
const {categories,spec}=require('../../categories.cjs')
const {settle}=require('../contest.cjs')
const heads=['A+','A-','B+','B-','C'],budget=20
const specialist=id=>typeof id==='string'&&/^I[1-6]$/.test(id)
const ticker=s=>typeof s==='string'&&/^[A-Z][A-Z0-9]*(?:[.-][A-Z0-9]+)*$/.test(s)
const positive=x=>Number.isFinite(x)&&x>0
const probability=x=>Number.isFinite(x)&&x>=0&&x<=1
const validDay=d=>typeof d==='string'&&/^20\d\d-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&
 new Date(d).toISOString().slice(0,10)===d&&session(d)
function universe(model){
 if(model.heads!==undefined)assert.deepEqual(model.heads,heads,'Expected canonical head order')
 const rows=model.scores
 assert(rows&&typeof rows==='object'&&!Array.isArray(rows),'Expected score map')
 const symbols=Object.keys(rows).sort()
 assert(symbols.length,'Empty universe')
 for(const s of symbols){
  const p=rows[s]
  assert(ticker(s)&&Array.isArray(p)&&p.length===6&&positive(p[0])&&
   heads.every((_,i)=>probability(p[i+1])),'Invalid close or five-head prediction')
 }
 return symbols
}
function rank(scores,symbols,category,origin){
 const due=next(origin,spec(category).h),i={A:1,B:3,C:5}[category]
 return symbols.map(symbol=>{
  const p=scores[symbol]
  // Match the incumbent vision contest's deterministic side tie rule.
  const direction=category==='C'?'either':p[i]>=p[i+1]?'bull':'bear'
  return {symbol,category,direction,origin,base:p[0],due,score:p[i+Number(direction==='bear')],status:'pending'}
 }).sort((a,b)=>b.score-a.score||a.symbol.localeCompare(b.symbol))
}
function select(child,parent){
 const {day,id}=child
 assert(specialist(id)&&validDay(day)&&day===parent.day,'Invalid specialist or close')
 const symbols=universe(child)
 assert.deepEqual(symbols,universe(parent),'Universe mismatch')
 for(const s of symbols)assert.equal(child.scores[s][0],parent.scores[s][0],'Close mismatch')
 const picks=[],control=[]
 for(const c of categories){
  const a=rank(child.scores,symbols,c,day),b=rank(parent.scores,symbols,c,day)
  // Find the largest common quota that splits no tied score group on either side.
  let n=Math.min(budget,symbols.length)
  while(n>0&&n<symbols.length&&(a[n-1].score===a[n].score||b[n-1].score===b[n].score))n--
  picks.push(...a.slice(0,n));control.push(...b.slice(0,n))
 }
 return {picks,control}
}
function checkRows(rows,day,bases){
 assert(Array.isArray(rows),'Expected frozen rows')
 const seen=new Set()
 for(const r of rows){
  const key=r.category+'/'+r.symbol
  assert(ticker(r.symbol)&&categories.includes(r.category)&&positive(r.base)&&probability(r.score)&&
   r.origin===day&&r.due===next(day,spec(r.category).h)&&r.status==='pending'&&
   (r.category==='C'?r.direction==='either':['bull','bear'].includes(r.direction)),'Invalid frozen pick')
  assert(!seen.has(key),'Duplicate pick')
  seen.add(key)
  if(bases.has(r.symbol))assert.equal(r.base,bases.get(r.symbol),'Inconsistent same-day close')
  bases.set(r.symbol,r.base)
 }
}
function result(rows,day,data){
 let n=0,hits=0,pending=0,missing=0
 for(const row of rows){
  const {status}=settle(row,day,data)
  if(status==='pending')pending++
  else if(status==='missing')missing++
  else {n++;hits+=Number(status==='win')}
 }
 return {n,hits,pending,missing,precision:n?hits/n:null}
}
function summarize(id,category,days){
 const total=(side,k)=>days.reduce((n,x)=>n+x[side][k],0)
 const n=total('a','n'),hits=total('a','hits'),controlN=total('b','n'),controlHits=total('b','hits')
 // Overall precision is descriptive. Lift uses complete matched cohorts only,
 // weighted by origin date. Future windows (origin, due] may share an endpoint.
 let after='',blocks=0,pairedN=0,pairedHits=0,pairedControlHits=0,delta=0
 for(const {origin,due,a,b} of days){
  if(origin<after||!a.n||a.pending||a.missing||b.pending||b.missing)continue
  assert.equal(a.n,b.n)
  pairedN+=a.n;pairedHits+=a.hits;pairedControlHits+=b.hits
  delta+=a.precision-b.precision
  after=due;blocks++
 }
 return {id,category,n,hits,precision:n?hits/n:null,pending:total('a','pending'),missing:total('a','missing'),
  controlN,controlHits,controlPrecision:controlN?controlHits/controlN:null,
  controlPending:total('b','pending'),controlMissing:total('b','missing'),
  blocks,pairedN,pairedHits,pairedPrecision:pairedN?pairedHits/pairedN:null,
  pairedControlN:pairedN,pairedControlHits,pairedControlPrecision:pairedN?pairedControlHits/pairedN:null,
  lift:blocks?delta/blocks:null,liveEnabled:false}
}
function measure(records,day,data){
 assert(validDay(day)&&Array.isArray(records),'Invalid evaluation session')
 const seen=new Set(),byID=new Map(),bases=new Map(),cache=new Map()
 let last=''
 function bars(symbol){
  if(!cache.has(symbol))cache.set(symbol,data(symbol))
  return cache.get(symbol)
 }
 for(const r of [...records].sort((a,b)=>a.day.localeCompare(b.day))){
  assert(specialist(r.id)&&validDay(r.day)&&r.day<=day&&typeof r.hash==='string'&&r.hash,'Invalid issue')
  assert(typeof r.recorded==='string'&&Number.isFinite(Date.parse(r.recorded))&&clock(r.day,r.recorded),'Outside forward window')
  const key=r.id+'/'+r.day
  assert(!seen.has(key),'Duplicate specialist issue');seen.add(key)
  if(r.day!==last){bases.clear();cache.clear();last=r.day}
  checkRows(r.picks,r.day,bases);checkRows(r.control,r.day,bases)
  if(!byID.has(r.id))byID.set(r.id,{A:[],B:[],C:[]})
  for(const c of categories){
   const a=r.picks.filter(p=>p.category===c),b=r.control.filter(p=>p.category===c)
   assert(a.length===b.length&&a.length<=budget,'Unmatched budget')
   if(a.length)byID.get(r.id)[c].push({origin:r.day,due:a[0].due,a:result(a,day,bars),b:result(b,day,bars)})
  }
 }
 return [...byID.keys()].sort().flatMap(id=>categories.map(c=>summarize(id,c,byID.get(id)[c])))
}
module.exports={select,measure}

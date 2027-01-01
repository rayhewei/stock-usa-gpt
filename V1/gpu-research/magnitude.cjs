'use strict'
// V1-F/G paper challenger. Supply one ticker's bars through the forecast close.
// The caller owns the universe, issue clock and settlement. No ledger is read.
const {session,next}=require('../calendar.cjs')
const {isEither}=require('../categories.cjs')
const maxBars=520,lookback=20,minNeighbors=12,maxNeighbors=24

// Cache only the calendar, never prices, examples or outcomes from other calls.
const successors=new Map()
function valid(rows){
 let expected
 for(const r of rows){
  if(!r||typeof r.date!=='string'||(expected&&r.date!==expected))return false
  if(!successors.has(r.date)){
   if(!/^20\d\d-\d\d-\d\d$/.test(r.date)||!Number.isFinite(Date.parse(r.date))||
     new Date(r.date).toISOString().slice(0,10)!==r.date||!session(r.date))return false
   successors.set(r.date,next(r.date))
  }
  expected=successors.get(r.date)
  const {low,high,open,close}=r
  if(!Number.isFinite(low)||!Number.isFinite(high)||!Number.isFinite(open)||!Number.isFinite(close)||
    Math.min(low,open,close)<=0||low>Math.min(open,close)+.001||high<Math.max(open,close)-.001||low>high)return false
 }
 return true
}

// Range and momentum are computed separately at each historical origin.
// Volatility is dimensionless so nominal price drift does not determine matches.
function context(rows,i){
 let sum=0,recent=0
 for(let j=i;j>i-lookback;j--){
  const {high,low}=rows[j],prev=rows[j-1].close
  const range=(Math.max(high,prev)-Math.min(low,prev))/prev
  sum+=range
  if(j>i-5)recent+=range
 }
 const vol=Math.max(1e-6,sum/lookback)
 const trend=k=>Math.log(rows[i].close/rows[i-k].close)/(vol*Math.sqrt(k))
 return {vol,shock:recent/(5*vol),week:trend(5),month:trend(20)}
}

function distribution(values,t){
 values.sort((a,b)=>a-b)
 const quantile=p=>+values[Math.ceil(values.length*p)-1].toFixed(8)
 // Same strict crossing and floating point tolerance as the main scanner.
 const hits=values.filter(v=>v>t+1e-10).length
 return {p10:quantile(.1),p50:quantile(.5),p90:quantile(.9),hits}
}

function magnitude(rows,h,d,t){
 const either=isEither(h,t)
 const skip=reason=>({accept:false,reason,n:0,candidates:0})
 if(!Array.isArray(rows)||!(either||(h===5&&t===.11)||(h===10&&t===.15))||
   !(either?[-1,0,1,2]:[-1,1]).includes(d))return skip('invalid inputs')
 if(rows.length>maxBars)rows=rows.slice(-maxBars)
 if(rows.length<=lookback||!valid(rows))return skip('missing or invalid history')
 const end=rows.length-1,current=context(rows,end),matches=[]
 // Use disjoint outcome windows, the latest ending on the known origin close.
 // Discard regimes more than a factor of two away in 20-day true range.
 for(let i=end-h;i>=lookback;i-=h){
  const past=context(rows,i),scale=Math.log2(past.vol/current.vol)
  if(Math.abs(scale)>1)continue
  const distance=scale**2+(past.shock-current.shock)**2+
    (past.week-current.week)**2+(past.month-current.month)**2
  if(Number.isFinite(distance))matches.push({i,distance})
 }
 matches.sort((a,b)=>a.distance-b.distance||b.i-a.i)
 const n=Math.min(maxNeighbors,matches.length),candidates=Math.floor((end-lookback)/h)
 if(n<minNeighbors)return {accept:false,reason:'insufficient similar windows',n,candidates}
 const up=[],down=[],both=[]
 for(let k=0;k<n;k++){
  const {i}=matches[k],base=rows[i].close
  let high=base,low=base
  for(let j=i+1;j<=i+h;j++){
   high=Math.max(high,rows[j].high)
   low=Math.min(low,rows[j].low)
  }
  const rise=high/base-1,fall=1-low/base
  if(!Number.isFinite(rise)||!Number.isFinite(fall))return skip('invalid range')
  up.push(rise);down.push(fall);both.push(Math.max(rise,fall))
 }
 // Positive fractional excursions. The empirical spread describes outcomes,
 // not a confidence interval or a prospective accuracy claim. In C a window
 // reaching both barriers counts only once, regardless of the directional hint.
 const estimates={up:distribution(up,t),down:distribution(down,t),either:distribution(both,t)}
 const target=either?'either':d===1?'up':'down'
 const accept=estimates[target].hits*2>n
 return {accept,reason:accept?'majority exceeded target':'no majority above target',n,candidates,...estimates}
}
module.exports={magnitude}

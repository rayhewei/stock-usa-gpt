'use strict'
const {next}=require('../calendar.cjs')
const {features,generate,signal}=require('../lab/discover.cjs')
const references=generate('candles-v1-ensemble',[],12)
const week=d=>Math.floor((Date.parse(d)/86400000+3)/7)
function weekly(rows){
 const candles=[],ends=[]
 let bar
 for(const [i,r] of rows.entries()){
  if(!bar)bar={...r}
  else{
   bar.date=r.date;bar.high=Math.max(bar.high,r.high);bar.low=Math.min(bar.low,r.low)
   bar.close=r.close;bar.volume+=r.volume
  }
  if(week(next(r.date))!==week(r.date)){
   // Discard the first potentially truncated listing week.
   if(week(r.date)!==week(rows[0].date)){candles.push(bar);ends.push(i)}
   bar=null
  }
 }
 return {candles,ends}
}
function contexts(rows,detect){
 const {candles,ends}=weekly(rows),weeklySignals=detect(candles)
 const f=features(rows)
 let w=-1
 return rows.map((r,i)=>{
  if(i===ends[w+1])w++
  const weeklyHits=ends[w]===i?weeklySignals[w]:[]
  const weekSide=w>=0?Math.sign(candles[w].close-candles[w].open):0
  if(!f[i])return {weeklyHits,weekSide}
  const votes=references.reduce((sum,a)=>sum+signal(a,f[i]),0)
  let low=Infinity,high=0
  for(let j=i-20;j<i;j++){low=Math.min(low,rows[j].low);high=Math.max(high,rows[j].high)}
  return {weeklyHits,weekSide,trend:Math.sign(rows[i-1].close-rows[i-20].close),
   volume:f[i][11]>=1.5,nearLow:Math.abs(r.low/low-1)<=.02,nearHigh:Math.abs(r.high/high-1)<=.02,
   a:Math.sign(votes)}
 })
}
function filters(ctx,d,b){
 const list=['plain']
 if(ctx.volume)list.push('volume')
 if(ctx.trend===d)list.push('trend')
 if(ctx.trend===-d)list.push('countertrend')
 if(d>0?ctx.nearLow:ctx.nearHigh)list.push('level')
 if(ctx.weekSide===d)list.push('weekly')
 if(ctx.a===d)list.push('A')
 if(b===d)list.push('B')
 if(b===d&&ctx.a===d)list.push('A+B')
 return list
}
module.exports={weekly,contexts,filters,references}

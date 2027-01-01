'use strict'
// Reconstruct only the historical record that accompanied a signal. Later
// predictions cannot enter this set. The caller independently prices each win.
const {next}=require('../calendar.cjs')
const {spec,hitChange}=require('../categories.cjs')
const {counts,rates}=require('../direction.cjs')
const {research}=require('../research.cjs')
const {prices}=require('../learning/scanner.cjs')
const {eligible}=require('../universe.cjs')

function historical(r,m,load=prices){
 try{
  const {ticker,origin,category,close,due,direction}=r
  const {h,t,either}=spec(category)
  const hint=m.hint||direction
  if(!eligible(close)||due!==next(origin,h)||!['bull','bear'].includes(hint)||
     (either?direction!=='either':direction!==hint)||m.direction&&m.direction!==direction||
     m.basis&&m.basis!=='historical'||!Number.isSafeInteger(m.completed)||m.completed<0||
     !Number.isSafeInteger(m.hits)||m.hits<0||m.hits>m.completed)return null
  const rows=load(ticker,origin,{full:true}),last=rows.length-1
  if(rows[last]?.date!==origin||rows[last].close!==close)return null
  // Use the production signal generator with its original training cutoff.
  // Importing the scanner CLI directly would change the working directory.
  const d=hint==='bull'?1:-1
  const signals=research(rows,h,t,'2026',.04,.25,null,category).find(x=>x.name===m.method)?.signals
  if(signals?.[last]!==d)return null
  const wins=[],sides=counts()
  let completed=0
  // The same method and side can signal again at the prior window's close.
  for(let i=0;i<last;i++){
   if(rows[i].date<'2026'||signals[i]!==d)continue
   if(i+h>last)return null // An overlapping issue would not have been active.
   const base=rows[i].close
   completed++
   let side='neither'
   for(let j=i+1;j<=i+h;j++){
    const up=(either||d===1)&&hitChange(rows[j].high/base-1,category)
    const down=(either||d===-1)&&hitChange(1-rows[j].low/base,category)
    if(!up&&!down)continue
    side=up&&down?'both':up?'up':'down'
    wins.push({origin:rows[i].date,due:rows[i+h].date,base})
    break
   }
   sides[side]++
   i+=h-1
  }
  if(completed!==m.completed||wins.length!==m.hits)return null
  if(either){
   const a=rates(sides)
   if(m.bullPct!=null&&a.bullFirstPct!==m.bullPct||m.bearPct!=null&&a.bearFirstPct!==m.bearPct||
      m.bothPct!=null&&a.bothSameDayPct!==m.bothPct||m.neitherPct!=null&&a.neitherPct!==m.neitherPct)return null
  }
  return wins
 }catch{return null} // A stale or revised input must not create a plausible partial history.
}
module.exports={historical}

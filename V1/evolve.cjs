// Compare continually refitted models separately from the fixed 2026 benchmark.
const {research}=require('./research.cjs')
module.exports=function evolve(rows,h,t,score,symbol,category){
 const variants=[]
 for(const step of [.01,.04,.1]){
  const confidence=[]
  const raw=research(rows,h,t,'9999',step,.25,confidence,category).at(-1).signals
  for(const floor of [.25,.4,.55]){
  const signals=raw.map((v,i)=>confidence[i]>=floor?v:0)
  for(const d of [1,-1]){
   const recent=score(rows,signals,h,t,d,rows[Math.max(0,rows.length-504)].date,'9999',undefined,category)
   const forward=score(rows,signals,h,t,d,'2026-12-15','9999',undefined,category)
   variants.push({symbol,category,step,floor,direction:d===1?'bull':'bear',recentWins:recent.w,recentN:recent.n,forwardWins:forward.w,forwardN:forward.n,active:signals.at(-1)===d,leader:false})
  }
 }
 }
 const rank=x=>(x.recentWins+1)/(x.recentN+4)
 const best=variants.filter(x=>x.recentN>=10).sort((a,b)=>rank(b)-rank(a))[0]
 if(best)best.leader=true
 return variants
}



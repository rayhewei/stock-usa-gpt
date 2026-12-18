'use strict'
const {categories,spec}=require('../categories.cjs')
const {names,decide}=require('./consensus.cjs')
function replay(data,signals,active=categories){
 const result=[]
 for(const category of active){
  const {h,t,either}=spec(category)
  const tables=names.map(group=>[1,-1].map(d=>({category,group,direction:d,dev:[0,0],validation:[0,0],replay:[0,0]})))
  const cache=new Map()
  for(const [symbol,r] of data){
   const vs=signals.get(symbol)[category]
   if(vs.length!==r.length)throw Error('Signal alignment '+symbol)
   let start=0
   for(const [period,cut] of [['dev','2022'],['validation','2026'],['replay','2026-12-17']]){
    let end=start
    while(end<r.length&&r[end].date<cut)end++
    const ready=new Int32Array(15)
    for(let i=start;i+h<end;i++){
     const v=vs[i]
     if(!v||!v.some(d=>d===1||d===-1))continue
     const code=v.map(x=>x===null?'x':x).join(',')
     if(!cache.has(code)){
      const a=decide(v)
      cache.set(code,names.flatMap((g,k)=>a[g]?[[k,a[g]]]:[]))
     }
     let up=false,down=false
     for(let j=i+1;j<=i+h;j++){
      if(r[j].high/r[i].close-1>t+1e-10)up=true
      if(1-r[j].low/r[i].close>t+1e-10)down=true
     }
     for(const [k,d] of cache.get(code)){
      if(i<ready[k])continue
      ready[k]=i+h
      const s=tables[k][d>0?0:1][period]
      s[1]++;if(either?up||down:d===1?up:down)s[0]++
     }
    }
    start=end
   }
  }
  result.push(...tables.flat())
 }
 return result
}
module.exports={replay}

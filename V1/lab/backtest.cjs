'use strict'
const {signal,features}=require('./discover.cjs')
const {categories,spec}=require('../categories.cjs')
const A=spec('A'),B=spec('B'),C=spec('C')
const periods=['development','validation','replay']
const empty=()=>({wins:0,n:0,bull:0,bullWins:0})
function lower({wins:w,n}){
 if(!n)return 0
 const p=w/n,z=1.96
 return (p+z*z/(2*n)-z*Math.sqrt((p*(1-p)+z*z/(4*n))/n))/(1+z*z/n)
}
function evaluate(data,rules){
 const tests=rules.flatMap(rule=>categories.map(category=>({rule,category,development:empty(),validation:empty(),replay:empty()})))
 const current=new Map()
 for(const [symbol,rows] of data){
  const f=features(rows)
  current.set(symbol,f.at(-1))
  const ranges=[]
  let j=0
  for(const end of ['2022','2026','2026-12-17']){
   const start=j
   while(j<rows.length&&rows[j].date<end)j++
   ranges.push([start,j])
  }
  // Reuse each signal and all barrier labels for all non-overlapping trials.
  const flags=new Uint8Array(rows.length)
  for(let i=0;i+A.h<rows.length;i++){
   const base=rows[i].close
   for(let j=1;j<=B.h&&i+j<rows.length;j++){
    const r=rows[i+j],up=r.high/base-1,down=1-r.low/base
    if(j<=A.h){
     if(up>A.t+1e-10)flags[i]|=1
     if(down>A.t+1e-10)flags[i]|=2
    }
    if(j<=C.h&&Math.max(up,down)>C.t+1e-10)flags[i]|=16
    if(up>B.t+1e-10)flags[i]|=4
    if(down>B.t+1e-10)flags[i]|=8
   }
  }
  for(let z=0;z<tests.length;z+=categories.length){
   const a=tests[z],b=tests[z+1],c=tests[z+2]
   for(let k=0;k<3;k++){
    const [start,end]=ranges[k]
    let readyA=start,readyB=start
    for(let i=start;i+A.h<end;i++){
     const d=signal(a.rule,f[i])
     if(!d)continue
     const bull=d===1,mask=bull?1:2
     if(i>=readyA){
      count(a[periods[k]],bull,flags[i]&mask)
      // A and C share the same signal and five-session exclusion window.
      count(c[periods[k]],bull,flags[i]&16)
      readyA=i+A.h
     }
     if(i>=readyB&&i+B.h<end){
      count(b[periods[k]],bull,flags[i]&(mask<<2))
      readyB=i+B.h
     }
     i=Math.max(i,Math.min(readyA,readyB)-1)
    }
   }
  }
 }
 function count(s,bull,hit){
  s.n++;if(bull)s.bull++
  if(hit){s.wins++;if(bull)s.bullWins++}
 }
 for(const t of tests)t.rank=t.development.n>=100&&t.validation.n>=50?
  Math.min(lower(t.development),lower(t.validation)):0
 return {tests:tests.sort((a,b)=>b.rank-a.rank||a.rule.id.localeCompare(b.rule.id)),current}
}
module.exports={evaluate,lower}

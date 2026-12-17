'use strict'
const {signal,features}=require('./discover.cjs')
const periods=['development','validation','replay']
const empty=()=>({wins:0,n:0,bull:0,bullWins:0})
function lower({wins:w,n}){
 if(!n)return 0
 const p=w/n,z=1.96
 return (p+z*z/(2*n)-z*Math.sqrt((p*(1-p)+z*z/(4*n))/n))/(1+z*z/n)
}
function evaluate(data,rules){
 const tests=rules.flatMap(rule=>['A','B'].map(category=>({rule,category,development:empty(),validation:empty(),replay:empty()})))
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
  // Reuse each signal and both barrier labels for all non-overlapping trials.
  const flags=new Uint8Array(rows.length)
  for(let i=0;i+5<rows.length;i++){
   const base=rows[i].close
   for(let j=1;j<=10&&i+j<rows.length;j++){
    const r=rows[i+j],up=r.high/base-1,down=1-r.low/base
    if(j<=5){
     if(up>.11+1e-10)flags[i]|=1
     if(down>.11+1e-10)flags[i]|=2
    }
    if(up>.15+1e-10)flags[i]|=4
    if(down>.15+1e-10)flags[i]|=8
   }
  }
  for(let z=0;z<tests.length;z+=2){
   const a=tests[z],b=tests[z+1]
   for(let k=0;k<3;k++){
    const [start,end]=ranges[k]
    let readyA=start,readyB=start
    for(let i=start;i+5<end;i++){
     const d=signal(a.rule,f[i])
     if(!d)continue
     const bull=d===1,mask=bull?1:2
     if(i>=readyA){
      count(a[periods[k]],bull,flags[i]&mask)
      readyA=i+5
     }
     if(i>=readyB&&i+10<end){
      count(b[periods[k]],bull,flags[i]&(mask<<2))
      readyB=i+10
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

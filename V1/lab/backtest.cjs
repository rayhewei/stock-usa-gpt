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
  for(const test of tests){
   const h=test.category==='A'?5:10,t=h===5?.11:.15
   for(let k=0;k<3;k++){
    const [start,end]=ranges[k],s=test[periods[k]]
    for(let i=start;i+h<end;i++){
     const d=signal(test.rule,f[i])
     if(!d)continue
     const base=rows[i].close
     s.n++;if(d===1)s.bull++
     for(let b=i+1;b<=i+h;b++){
      if((d===1?rows[b].high/base-1:1-rows[b].low/base)>t+1e-10){
       s.wins++;if(d===1)s.bullWins++;break
      }
     }
     i+=h-1
    }
   }
  }
 }
 for(const t of tests)t.rank=t.development.n>=100&&t.validation.n>=50?
  Math.min(lower(t.development),lower(t.validation)):0
 return {tests:tests.sort((a,b)=>b.rank-a.rank||a.rule.id.localeCompare(b.rule.id)),current}
}
module.exports={evaluate,lower}

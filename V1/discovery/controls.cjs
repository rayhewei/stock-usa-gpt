'use strict'
// Same-day peer comparison. Use 1 percentage point volatility bins, excluding matches.
const {categories,spec}=require('../categories.cjs')
const {matches}=require('./experiments.cjs')
function controls(data,features,rule,selected=categories){
 const result=[]
 for(const category of selected){
  const {h,t,either}=spec(category),bins=new Map()
  for(const [symbol,rows] of data){
   const fs=features.get(symbol)
   let ready=0
   for(let i=0;i+h<rows.length;i++){
    const {date,close}=rows[i]
    if(date<'2022'||rows[i+h].date>='2026'||!Number.isFinite(fs[i].vol20))continue
    const group=date+'/'+Math.floor(fs[i].vol20)
    let b=bins.get(group)
    if(!b){b={n:0,w:0,cn:0,cw:0};bins.set(group,b)}
    const match=matches(rule,fs[i])
    if(match&&i<ready)continue
    let hit=0
    for(let j=i+1;j<=i+h;j++){
     const up=rows[j].high/close-1,down=1-rows[j].low/close
     if((either?Math.max(up,down):rule.direction===1?up:down)>t+1e-10){hit=1;break}
    }
    if(match){b.n++;b.w+=hit;ready=i+h}
    else{b.cn++;b.cw+=hit}
   }
  }
  let n=0,wins=0,expected=0
  for(const b of bins.values())if(b.cn>=5){n+=b.n;wins+=b.w;expected+=b.n*b.cw/b.cn}
  result.push({category,n,wins,peerRate:n?expected/n:null,liftPP:n?100*(wins-expected)/n:null})
 }
 return result
}
module.exports={controls}

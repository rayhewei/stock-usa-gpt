'use strict'
const {categories,spec}=require('../categories.cjs')
const {filters}=require('./context.cjs')
const {lower}=require('../lab/backtest.cjs')
const empty=()=>({n:0,wins:0})
const record=()=>({dev:empty(),val:empty(),replay:empty()})
function section(rows,i,h){
 if(i+h>=rows.length)return ''
 const origin=rows[i].date,end=rows[i+h].date
 if(end<'2022')return 'dev'
 if(origin>='2022'&&end<'2026')return 'val'
 if(origin>='2026'&&end<'2026-12-17')return 'replay'
 return ''
}
function labels(rows,h,t){
 return rows.map((r,i)=>{
  const part=section(rows,i,h)
  if(!part)return null
  let up=false,down=false
  for(let j=i+1;j<=i+h;j++){
   if(rows[j].high/r.close-1>t+1e-10)up=true
   if(1-rows[j].low/r.close>t+1e-10)down=true
  }
  return {part,up,down}
 })
}
const rank=(r,minDev,minVal)=>r.dev.n>=minDev&&r.val.n>=minVal?Math.min(lower(r.dev),lower(r.val)):0
function scoreSymbol(symbol,rows,ctx,daily,motifs,refB,global,active){
 const local=new Map()
 const targets=categories.map(category=>{
  const {h,t,either}=spec(category)
  return {category,h,either,values:labels(rows,h,t)}
 })
 function emit(i,kind,hit){
  const {direction:d,name}=hit
  for(const {category,h,either,values} of targets){
   const label=values[i]
   if(!label&&i!==rows.length-1)continue
   const side=d>0?'bull':'bear'
   for(const filter of filters(ctx[i],d,refB[2*i+(h===10?1:0)])){
    const id=[kind,name,side,filter].join('/')
    const key=category+'/'+id
    let recordHere=local.get(key)
    if(!recordHere){
     let overall=global.get(key)
     if(!overall){
      overall={key,id,name,kind,side,filter,category,...record()}
      global.set(key,overall)
     }
     recordHere={overall,...record(),ready:0,lastPart:null}
     local.set(key,recordHere)
    }
    if(!label){
     if(!active.has(key))active.set(key,new Map())
     active.get(key).set(symbol,{symbol,id,category,direction:d,prior:rank(recordHere,5,3)})
     continue
    }
    if(recordHere.lastPart===label.part&&i<recordHere.ready)continue
    recordHere.ready=i+h;recordHere.lastPart=label.part
    for(const s of [recordHere[label.part],recordHere.overall[label.part]]){
     s.n++;if(either?(label.up||label.down):d>0?label.up:label.down)s.wins++
    }
   }
  }
 }
 for(let i=20;i<rows.length;i++){
  for(const hit of daily[i])emit(i,'daily',hit)
  for(const hit of ctx[i].weeklyHits)emit(i,'weekly',hit)
  for(const hit of motifs[i])emit(i,'motif',hit)
 }
 return categories.map(category=>{
  let best=null,top=0
  for(const r of local.values()){
   if(r.overall.category!==category)continue
   const value=rank(r,5,3)
   if(value>top){top=value;best=r}
  }
  return {symbol,category,id:best?.overall.id||'',dev:best?.dev||empty(),val:best?.val||empty(),replay:best?.replay||empty(),
   active:!!best&&!!active.get(best.overall.key)?.has(symbol)}
 })
}
module.exports={rank,labels,scoreSymbol}

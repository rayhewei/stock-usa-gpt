'use strict'
const {createHash}=require('node:crypto')
const schema=require('./proposal.schema.json')
const {lower}=require('../lab/backtest.cjs')
const {categories,spec}=require('../categories.cjs')
const targets=categories.map(spec)
const allowed=schema.properties.conditions.items.properties.field.enum
const digest=s=>createHash('sha256').update(s).digest('hex')
const cross=allowed.filter(x=>!['ret5','ret20','vol20','relVol'].includes(x))
function rule(direction,conditions){
 const sorted=conditions.map(({field,op,value})=>({field,op,value})).sort((a,b)=>a.field.localeCompare(b.field)||a.op.localeCompare(b.op)||a.value-b.value)
 return {id:digest(JSON.stringify([direction,sorted])).slice(0,20),direction,conditions:sorted}
}
function proposal(p){
 if(!p||Object.keys(p).sort().join()!==[...schema.required].sort().join())throw Error('Unexpected fields')
 for(const [key,v] of Object.entries(p)){
  if(['direction','conditions'].includes(key))continue
  if(typeof v!=='string'||!v.trim()||v.length>450||/[\u0000-\u001f<>]|xox[bap]-|sk-[a-zA-Z0-9]{12}/i.test(v))throw Error('Unsafe text')
  if(key.endsWith('Url')){
   const url=new URL(v)
   if(url.protocol!=='https:'||url.username||url.password||url.port||url.search||url.hash||!url.hostname.includes('.')||/[()\s]/.test(v))throw Error('Invalid reference')
  }else if(/https?:/i.test(v))throw Error('Embedded URL')
 }
 if(!/^[A-Za-z0-9 -]{1,70}$/.test(p.topic)||![1,-1].includes(p.direction))throw Error('Invalid topic or direction')
 if(!Array.isArray(p.conditions)||p.conditions.length<2||p.conditions.length>4)throw Error('Invalid conditions')
 for(const c of p.conditions)if(!c||Object.keys(c).sort().join()!=='field,op,value'||!allowed.includes(c.field)||!['<=','>='].includes(c.op)||!Number.isFinite(c.value)||Math.abs(c.value)>10000)throw Error('Invalid predicate')
 if(new Set(p.conditions.map(c=>c.field)).size!==p.conditions.length)throw Error('Use distinct features')
 if(!p.conditions.some(c=>cross.includes(c.field)))throw Error('No new domain')
 return {...p,...rule(p.direction,p.conditions)}
}
const levels={ret5:[-8,-4,4,8],ret20:[-15,-7,7,15],ret60:[-25,-10,10,25],ret120:[-30,-15,15,30],vol20:[2,3,4,5],relVol:[.8,1.2,1.5,2],spy20:[-3,0,3],qqq20:[-5,0,5],iwm20:[-4,0,4],breadth:[.25,.4,.6,.75],rank20:[.1,.25,.75,.9],relative20:[-10,-5,5,10],beta60:[.5,1,1.5,2],residual5:[-8,-4,4,8],dispersion:[1,2,3,4],season:[3,6,9]}
function discover(seed,parents,analysis,count=32){
 let state=parseInt(digest(seed).slice(0,8),16)
 const pick=xs=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return xs[Math.floor(state/4294967296*xs.length)]}
 const used=new Set(parents.map(x=>x.id)),out=[]
 const mistakes=analysis.engines.reduce((n,a)=>n+(a.opposite||0),0)
 const predicate=field=>({field,op:pick(['>=','<=']),value:pick(levels[field])})
 for(let tries=0;out.length<count&&tries<10000;tries++){
  const parent=parents.length&&out.length%2?pick(parents):null
  let conditions=parent?[...parent.conditions]:[predicate(cross[(out.length/2|0)%cross.length]),predicate(pick(['vol20','ret5','ret20','relVol']))]
  if(parent){
   const i=pick(conditions.map((_,i)=>i))
   conditions[i]=predicate(conditions[i].field)
  }else if(out.length%4===0)conditions.push(predicate(pick(['beta60','rank20','dispersion','breadth'])))
  if(new Set(conditions.map(x=>x.field)).size!==conditions.length)continue
  const candidate=rule(parent?(mistakes&&out.length%5===0?-parent.direction:parent.direction):pick([1,-1]),conditions)
  if(!used.has(candidate.id)){used.add(candidate.id);out.push(candidate)}
 }
 if(out.length!==count)throw Error('Search stalled')
 return out
}
function matches(r,f){
 return !!f&&r.conditions.every(c=>Number.isFinite(f[c.field])&&(c.op==='>='?f[c.field]>=c.value:f[c.field]<=c.value))
}
const empty=()=>({wins:0,n:0})
function evaluate(data,features,rules){
 const tests=rules.flatMap(rule=>categories.map(category=>({rule,category,dev:empty(),validation:empty(),replay:empty(),active:[]})))
 for(const [symbol,rows] of data){
  const f=features.get(symbol),flags=categories.map(()=>new Uint8Array(rows.length))
  for(let i=0;i+5<rows.length;i++){
   for(let j=1;j<=10&&i+j<rows.length;j++){
    const u=rows[i+j].high/rows[i].close-1,d=1-rows[i+j].low/rows[i].close
    for(let k=0;k<targets.length;k++){
     const {h,t}=targets[k]
     if(j<=h)flags[k][i]|=(u>t+1e-10?1:0)|(d>t+1e-10?2:0)
    }
   }
  }
  let start=0
  for(const [period,end] of [['dev','2022'],['validation','2026'],['replay','2026-12-17']]){
   let stop=start
   while(stop<rows.length&&rows[stop].date<end)stop++
   for(let k=0;k<tests.length;k+=categories.length){
    const r=tests[k].rule,mask=r.direction===1?1:2
    const ready=categories.map(()=>start)
    for(let i=start;i+5<stop;i++){
     if(!matches(r,f[i]))continue
     for(let m=0;m<targets.length;m++){
      const {h,either}=targets[m]
      if(i<ready[m]||i+h>=stop)continue
      const s=tests[k+m][period]
      s.n++
      if(flags[m][i]&(either?3:mask))s.wins++
      ready[m]=i+h
     }
     i=Math.max(i,Math.min(...ready)-1)
    }
   }
   start=stop
  }
  for(const t of tests)if(matches(t.rule,f.at(-1)))t.active.push(symbol)
 }
 for(const t of tests)t.rank=t.dev.n>=100&&t.validation.n>=50?Math.min(lower(t.dev),lower(t.validation)):0
 return tests.sort((a,b)=>b.rank-a.rank||a.rule.id.localeCompare(b.rule.id))
}
module.exports={proposal,discover,rule,matches,evaluate,digest}

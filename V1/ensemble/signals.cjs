'use strict'
const {categories,spec}=require('../categories.cjs')
const lab=require('../lab/discover.cjs')
const {encode}=require('../ai-research/evaluate.cjs')
const {simulate}=require('../ai-research/sandbox.cjs')
const seed=require('../ai-research/seed.json')
const {detect}=require('../candles/patterns.cjs')
const {contexts,filters}=require('../candles/context.cjs')
const {scan}=require('../candles/miner.cjs')
const {features}=require('../discovery/features.cjs')
const {matches}=require('../discovery/experiments.cjs')

const unavailable=Object.freeze([null,null,null,null])
// Pool repeated immutable tuples across dates and symbols.
const pool=[]
function tuple(a,b,c,d){
 // Base five digits represent -1, 0, 1, 2 and null after adding one.
 const key=((a??3)+1)*125+((b??3)+1)*25+((c??3)+1)*5+(d??3)+1
 return pool[key]??=Object.freeze([a,b,c,d])
}
function combine(v,d){
 if(!d)return v
 return v&&d!==v?2:d
}

function rulesFor(states,category){
 const cohort=engine=>(states[engine]?.cohort||[]).filter(r=>r.category===category)
 const A=cohort('A').map(({id,rule})=>({id,rule,description:rule.description||id}))
 const B=(states.B?.candidates||[]).filter(c=>!c.archived&&!c.error&&
  c.history?.some(h=>h.category===category&&h.admitted)&&
  !states.B.ledger?.stats?.some(s=>s.category===category&&s.id===c.id&&s.status==='retired')
 ).map(c=>({id:c.id,p:c.p,description:c.p.family}))
 const C=cohort('C').map(({id})=>{
  const [kind,name,side,filter]=id.split('/')
  return {id,kind,name,d:side==='bull'?1:-1,filter,dependent:['A','B','A+B'].includes(filter),description:id}
 })
 const D=cohort('D').map(({id,rule})=>({id,rule,description:rule.conditions.map(c=>c.field+c.op+c.value).join(' & ')}))
 return {A,B,C,D}
}

// C uses the original fixed reference models, independent of today's A/B cohorts.
async function modelsFor(rules,data){
 const models=new Map()
 for(const {B,C} of rules){
  for(const r of B)models.set(r.p.body,r.p)
  if(C.some(r=>r.filter==='B'||r.filter==='A+B'))models.set(seed.body,seed)
 }
 const output=new Map()
 if(models.size&&data.size){
  const sets=Array.from(data.values(),encode)
  for(const [body,p] of models)output.set(body,await simulate(p,sets,180000))
 }
 return output
}

function candle(r,hits,ctx,b){
 for(const hit of hits){
  if(hit.name===r.name&&hit.direction===r.d&&filters(ctx,r.d,b).includes(r.filter))return r.d
 }
 return 0
}

// Frozen cohorts provide descriptive replay only. No paper ledger selection,
// outcome labels, or per-rule top-three exposure limits enter the signals.
async function build(states,data,active=categories){
 const rules=active.map(c=>rulesFor(states,c))
 const models=await modelsFor(rules,data)
 const excluded={
  A:new Set(Object.keys(states.A?.excluded||{})),
  B:new Set(states.B?.excluded),C:new Set(states.C?.excluded),D:new Set(states.D?.excluded)
 }
 // Preserve historical observations, but exclude unavailable closes from D's peer set.
 const peers=new Map(data)
 for(const s of excluded.D)if(data.has(s))peers.set(s,data.get(s).slice(0,-1))
 const cross=rules.some(r=>r.D.length)?features(peers):null
 const useC=rules.some(r=>r.C.length)
 const result=new Map()
 let index=0
 for(const [symbol,rows] of data){
  const j=index++,last=rows.length-1
  const out={details:{},dependent:{}}
  const f=states.A?lab.features(rows):null
  const factors=cross?.get(symbol)
  const ctx=useC?contexts(rows,detect):null
  const daily=useC?detect(rows):null
  const motifs=useC?scan(rows,states.C.held||[]):null
  const ref=models.get(seed.body)?.[j]
  for(const [k,category] of active.entries()){
   const slot=spec(category).h===5?0:1
   out.dependent[category]=false
   const series=out[category]=Array(rows.length).fill(unavailable)
   const {A,B,C,D}=rules[k]
   const compiled=B.map(r=>models.get(r.p.body)[j])
   const details=out.details[category]=[]
   function record(engine,{id,description},direction){
    details.push({engine,id,description,direction:excluded[engine].has(symbol)?null:direction})
   }
   if(last<120){
    for(const [engine,list] of Object.entries(rules[k]))for(const r of list)record(engine,r,null)
    continue
   }
   for(let i=120;i<=last;i++){
    let a=states.A?0:null,b=states.B?0:null,c=states.C?0:null,d=states.D?0:null
    for(const r of A){
     const v=lab.signal(r.rule,f[i])
     a=combine(a,v)
     if(i===last)record('A',r,v)
    }
    for(let n=0;n<B.length;n++){
     const v=compiled[n][2*i+slot]
     b=combine(b,v)
     if(i===last)record('B',B[n],v)
    }
    let independent=false
    for(const r of C){
     const hits=r.kind==='daily'?daily[i]:r.kind==='weekly'?ctx[i].weeklyHits:motifs[i]
     const v=candle(r,hits,ctx[i],ref?.[2*i+slot])
     c=combine(c,v)
     if(v&&!r.dependent)independent=true
     if(i===last)record('C',r,v)
    }
    let available=0
    for(const r of D){
     const f=factors[i]
     const valid=f&&r.rule.conditions.every(x=>Number.isFinite(f[x.field]))
     const v=!valid?null:matches(r.rule,f)?r.rule.direction:0
     if(valid)available++
     d=combine(d,v)
     if(i===last)record('D',r,v)
    }
    if(D.length&&!available)d=null
    if(i===last){
     if(excluded.A.has(symbol))a=null
     if(excluded.B.has(symbol))b=null
     if(excluded.C.has(symbol))c=null
     if(excluded.D.has(symbol))d=null
     out.dependent[category]=(c===1||c===-1)&&!independent
    }
    series[i]=tuple(a,b,c,d)
   }
  }
  result.set(symbol,out)
 }
 return result
}
module.exports={build}

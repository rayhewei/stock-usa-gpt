'use strict'
const fs=require('node:fs'),path=require('node:path')
const {latest,next}=require('../calendar.cjs'),{canIssue}=require('../lab/forward.cjs')
const {bars}=require('../scan.cjs'),{spec}=require('../categories.cjs')
const {signal}=require('../pretrain/run.cjs')
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'))
const {windowFor}=require('../settlement.cjs')
const {disputed}=require('./check-origin.cjs')
const {passesScreen}=require('../universe.cjs')
const {validateInput}=require('../pretrain/inputs.cjs')
function outcome(rows,day,base,c){
 const {h,t}=spec(c)
 const {bars:w}=windowFor(rows,day,base,c,next(day,h))
 if(!w)return null
 return [w.some(r=>r.high/base-1>t+1e-10),w.some(r=>1-r.low/base>t+1e-10)]
}
const blendModels=['control','mean','agreement','controlForMean','controlForAgreement']
function pool([symbol,base,p]){
 if(p.length!==5)throw Error('Expected five forecasts')
 for(const row of p)signal(row,2)
 const avg=p[0].map((_,i)=>p.reduce((sum,r)=>sum+r[i],0)/5)
 const floors=[0,1,2].map(j=>{
  const side=signal(avg,j).direction===1?0:1
  return Math.min(...p.map(row=>j===2?1-row[7]:row[2*j+side]))
 })
 return [symbol,base,[p[0],avg,avg,p[0],p[0]],floors]
}
function picks(rows,models,history,day){
 return [...'ABC'].map((c,j)=>models.map((m,k)=>{
  const ranked=rows.map(([s,,v,floors])=>({s,score:m==='agreement'?floors[j]:signal(v[k],j).score}))
    .sort((a,b)=>b.score-a.score||a.s.localeCompare(b.s))
  const chosen={}
  for(const key of ['top','screen']){
   const blocked=new Set(history.filter(h=>next(h.day,spec(c).h)>day).flatMap(h=>h.picks[j][k][key]))
   const eligible=ranked.filter(r=>!blocked.has(r.s))
   if(key==='screen'&&m.startsWith('controlFor')){
    const partner=m==='controlForMean'?'mean':'agreement'
    const i=models.indexOf(partner)
    if(i<0)throw Error('Missing paired rule')
    const blockedRule=new Set(history.filter(h=>next(h.day,spec(c).h)>day).flatMap(h=>h.picks[j][i].screen))
    const n=rows.filter(([s,,v,f])=>!blockedRule.has(s)&&(partner==='mean'?signal(v[i],j).score:f[j])>=.4).length
    if(eligible.length<n)throw Error('Incomplete matched control')
    chosen[key]=eligible.slice(0,n).map(r=>r.s)
   }else chosen[key]=(key==='top'?eligible.slice(0,3):eligible.filter(r=>r.score>=.4)).map(r=>r.s)
  }
  return chosen
 }))
}
function summarize(stats,models){
 return [...'ABC'].flatMap(category=>models.map(model=>{
  const groups=stats.filter(g=>g.category===category&&g.model===model)
  const n=groups.reduce((n,g)=>n+g.n,0)
  const scores={category,model,dates:groups.length,n,brier:n?groups.reduce((n,g)=>n+g.n*g.brier,0)/n:null}
  for(const key of ['screen','top']){
   const rows=groups.flatMap(g=>g[key]),wins=rows.reduce((n,r)=>n+r.win,0)
   scores[key]={wins,picks:rows.length,rate:rows.length?wins/rows.length:null}
  }
  return scores
 }))
}
function differences(stats){
 return [...'ABC'].flatMap(category=>['mean','agreement'].map(rule=>{
  const control=rule==='mean'?'controlForMean':'controlForAgreement'
  const groups=stats.filter(g=>g.model===rule&&g.category===category)
  let n=0,wins=0,baseline=0,dates=0
  for(const g of groups){
   const ref=stats.find(r=>r.model===control&&r.category===category&&r.day===g.day)
   if(!ref||ref.screen.length!==g.screen.length)throw Error('Unmatched daily count')
   if(g.screen.length)dates++
   n+=g.screen.length
   wins+=g.screen.reduce((s,r)=>s+r.win,0)
   baseline+=ref.screen.reduce((s,r)=>s+r.win,0)
  }
  return {category,rule,control,dates,n,wins,baseline,changePP:n?100*(wins-baseline)/n:null}
 }))
}
function main(out){
 const info=read(path.join(out,'results.json')),day=latest()
 const root=path.join(__dirname,'work'),input=read(path.join(root,'input.json'))
 if(info.day!==day||input.day!==day)throw Error('Stale trial')
 validateInput(input)
 const store=path.join(root,'prospective',String(info.seed))
 fs.mkdirSync(store,{recursive:true})
 const models=Object.keys(info.grid),p=models.map(m=>read(path.join(out,m+'-live.json')))
 const symbols=Object.keys(p[0])
 const data=new Map()
 for(const s of symbols){
  const b=bars(s,day)
  const last=b.at(-1)
  if(!passesScreen(last.close,last.volume)||input.closes[s]!==last.close||
     input.volumes[s]!==last.volume)throw Error('Revised or ineligible data '+s)
  data.set(s,b)
  for(const obj of p)signal(obj[s],2)
 }
 const rows=symbols.map(s=>[s,input.closes[s],p.map(obj=>obj[s])])
 const original=record(store,day,models,info,data,rows)
 if(models.join()!=='control,large,long,tcn,patch')throw Error('Unexpected pooling members')
 const paired=path.join(root,'prospective','blend-v1-'+info.seed)
 fs.mkdirSync(paired,{recursive:true})
 const source=original?read(original):null
 if(source&&(source.signature!==info.signature||source.models.join()!==models.join()))throw Error('Frozen source mismatch')
 record(paired,day,blendModels,info,data,source?.rows.map(pool),source?.issuedAt)
}
function record(store,day,models,info,data,rows,sourceIssuedAt){
 const file=path.join(store,day+'.json')
 if(rows&&!fs.existsSync(file)&&canIssue(day)){
  if(rows.some(([s,close])=>{
   const last=data.get(s)?.at(-1)
   return last?.date!==day||last.close!==close||!passesScreen(close,last.volume)
  }))throw Error('Ineligible or revised trial bar')
  const frozen={issuedAt:new Date().toISOString(),day,models,signature:info.signature,sourceIssuedAt,rows}
  const history=fs.readdirSync(store).filter(f=>/^20[0-9-]+\.json$/.test(f)&&f<day+'.json'&&next(f.slice(0,10),10)>day).map(f=>read(path.join(store,f)))
  frozen.picks=picks(frozen.rows,models,history,day)
  if(!canIssue(day))throw Error('Forecast window closed during selection')
  fs.writeFileSync(file+'.tmp',JSON.stringify(frozen))
  fs.renameSync(file+'.tmp',file)
 }
 const stats=[],pending=[],missing=[]
 for(const f of fs.readdirSync(store).filter(f=>/^20[0-9-]+\.json$/.test(f)).sort()){
  const old=read(path.join(store,f))
  if(old.models.join()!==models.join())throw Error('Model roster changed')
  for(const [j,c] of [...'ABC'].entries()){
   if(next(old.day,spec(c).h)>day){pending.push([old.day,c]);continue}
   const settledFile=path.join(store,'settled-'+old.day+'-'+c+'.json')
   if(fs.existsSync(settledFile)){stats.push(...read(settledFile));continue}
   const matched=[]
   for(const [s,base,v] of old.rows){
    if(!data.has(s)){try{data.set(s,bars(s,day))}catch{}}
    const hit=disputed(old.day,s,base)?null:outcome(data.get(s)||[],old.day,base,c)
    if(hit)matched.push([s,hit,v])
    else missing.push([old.day,c,s])
   }
   if(!matched.length||matched.length!==old.rows.length)continue
   const group=models.map((m,k)=>{
    const ranked=matched.map(([s,[up,dn],v])=>{
     const {direction,score}=signal(v[k],j)
     const win=+(j===2?up||dn:direction===1?up:dn)
     const err=j===2?(score-win)**2:((v[k][2*j]-Number(up))**2+(v[k][2*j+1]-Number(dn))**2)/2
     return {s,score,win,err}
    }).sort((a,b)=>b.score-a.score||a.s.localeCompare(b.s))
    return {day:old.day,category:c,model:m,n:ranked.length,brier:ranked.reduce((n,r)=>n+r.err,0)/ranked.length,top:ranked.filter(r=>old.picks[j][k].top.includes(r.s)),screen:ranked.filter(r=>old.picks[j][k].screen.includes(r.s))}
   })
   fs.writeFileSync(settledFile,JSON.stringify(group))
   stats.push(...group)
  }
 }
 const audit={asOf:day,seed:info.seed,frozen:fs.existsSync(file),pending,missing,comparison:summarize(stats,models),stats}
 if(models===blendModels)audit.matched=differences(stats)
 fs.writeFileSync(path.join(store,'summary.json'),JSON.stringify(audit,null,2))
 console.log('Matched prospective windows',day,path.basename(store),rows?.length,stats.length,'settled groups',pending.length,'pending',audit.frozen)
 return audit.frozen?file:null
}
module.exports={outcome,picks,summarize,pool,blendModels,record,differences}
if(require.main===module)main(path.resolve(process.argv[2]))

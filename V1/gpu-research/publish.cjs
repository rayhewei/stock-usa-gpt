'use strict'
const fs=require('node:fs'),path=require('node:path')
const {modelRows}=require('../pretrain/inputs.cjs'),{latest,next}=require('../calendar.cjs')
const {spec,targets,categories}=require('../categories.cjs')
const {advance,canIssue}=require('../lab/forward.cjs')
const {signal}=require('../pretrain/run.cjs')
const dir=path.join(__dirname,'work')
const file=f=>path.join(dir,f)
const read=f=>JSON.parse(fs.readFileSync(file(f),'utf8'))
const write=(name,data)=>{
 fs.writeFileSync(file(name+'.tmp'),data)
 fs.renameSync(file(name+'.tmp'),file(name))
}
function choose(stats,category,fallback){
 const candidates=['base','compact'].map(id=>stats.find(s=>s.category===category&&s.id===id))
 if(!candidates.every(s=>s&&s.origins>=20&&!s.missing))return fallback
 return candidates.filter(s=>s.status!=='retired').sort((a,b)=>(b.wins+1)/(b.n+2)-(a.wins+1)/(a.n+2))[0]?.id
}
async function ensemble(day){
 for(const root of [path.join(__dirname,'../ensemble/output'),path.join(__dirname,'../pretrain/work')]){
  try{
   const get=f=>JSON.parse(fs.readFileSync(path.join(root,f+'.json'),'utf8'))
   if(get('summary').day===day)return get('issued')
  }catch{}
 }
 try{
  const url='https://api.github.com/repos/rayhewei/stock-usa-gpt/contents/issued.json?ref=codex/v1-ensemble-state'
  const resp=await fetch(url,{headers:{Accept:'application/vnd.github.raw+json'},signal:AbortSignal.timeout(20000)})
  if(resp.ok)return await resp.json()
 }catch{}
 return []
}
function benchmark(f){
 const result=['| Model | Category | Hits | Trials | Hit rate | Brier score |','|---|---|---:|---:|---:|---:|']
 for(const [id,m] of Object.entries({...f.models,...f.fComparison})){
  m.hitsAndTrials.forEach(([w,n],j)=>result.push('| '+[id,categories[j],w,n,n?(100*w/n).toFixed(2)+'%':'—',m.testBrier[j]].join(' | ')+' |'))
 }
 return result
}
async function run(){
 const f=read('forecast.json'),input=read('input.json'),{day}=input
 const state=fs.existsSync(file('state.json'))?read('state.json'):null
 if(f.day!==day||latest()!==day||state?.day>day)throw Error('Stale research')
 if(state?.day===day)return console.log('Already issued '+day)
 const data=modelRows(input,f.predictions)
 const votes=new Map()
 for(const r of await ensemble(day)){
  if(r.origin===day&&[1,-1].includes(r.decisions?.adaptive)&&data.get(r.symbol)?.at(-1).close===r.close)
   votes.set(r.symbol+'/'+r.category,r.decisions.adaptive)
 }
 const rows=[],picks=[],selected={}
 for(const [j,category] of categories.entries()){
  const champ=selected[category]=choose(state?.ledger.stats||[],category,f.champions[j])
  for(const [symbol,b] of data){
   const e=votes.get(symbol+'/'+category),close=b.at(-1).close
   const levels=targets(close,category),through=next(day,spec(category).h)
   const add=(id,direction)=>picks.push({symbol,id,category,direction})
   if(e)add('E-only',e)
   for(const model of ['base','compact']){
    const p=f.predictions[symbol][model],s=signal(p,j)
    const active=s.score>=.4
    if(active)add(model,s.direction)
    if(model!==champ)continue
    if(active)add('adaptive-G',s.direction)
    if(active&&s.direction===e)add('E+G',e)
    rows.push([symbol,category,day,close,through,levels.bullAbove,levels.bearBelow,model,s.direction>0?'bull':'bear',
      ...[s.score,s.bull,s.bear,...(j===2?p.slice(6):[null,null])].map(v=>v===null?'':(100*v).toFixed(2)),
      active,active&&s.direction===e])
   }
  }
 }
 const eligible=canIssue(day)&&latest()===day
 const lines=['# V1-G local GPU research for '+day,'',data.size+' symbols. '+f.device+'. Peak tensor allocation '+f.peakMiB+' MiB.',
  '', '## 2026 replay on common windows','',...benchmark(f),'',
  'Base and compact are V1-G. Pretrained and scratch are V1-F when matching checkpoints are available. The paper screen uses 40%. Lower Brier scores indicate smaller probability errors.',
  '', '## Forward paper results','']
 const out=['symbol,category,day,close,through,above,below,model,hint,scorePct,bullPct,bearPct,bothSameDayPct,neitherPct,screened,agreementWithE',...rows.map(r=>r.join(','))].join('\n')+'\n'
 if(eligible){
  const {disputed}=require('./check-origin.cjs')
 const settlement=require('../lab/inputs.cjs').settlementRows(state?.ledger?.entries||[],day,data)
 for(const e of state?.ledger?.entries||[]){
  if(!['pending','missing'].includes(e.status)||!disputed(e.origin,e.symbol,e.base))continue
  const rows=settlement.get(e.symbol)
  if(rows)settlement.set(e.symbol,rows.map(r=>r.date===e.origin?{...r,close:NaN}:r))
 }
 const ledger=advance(state?.ledger||null,day,settlement,picks)
  lines.push('V1-E matches available for '+votes.size+' ticker/category pairs. No live alerts.','',
   '| Strategy | Category | New | Hits | Settled | Dates | Status |','|---|---|---:|---:|---:|---:|---|')
  for(const s of ledger.stats){
   const n=ledger.entries.filter(r=>r.origin===day&&r.id===s.id&&r.category===s.category).length
   lines.push('| '+[s.id,s.category,n,s.wins,s.n,s.origins,s.status].join(' | ')+' |')
  }
  write(day+'.csv',out)
  write('state.json',JSON.stringify({day,signature:f.signature,selected,ledger}))
 }else lines.push('Next session already started. Retrospective only. No entries recorded.')
 write('predictions.csv',out)
 write('report.md',lines.join('\n')+'\n')
 console.log(lines.join('\n'))
}
module.exports={choose,benchmark}
if(require.main===module)run().catch(e=>{console.error(e);process.exitCode=1})

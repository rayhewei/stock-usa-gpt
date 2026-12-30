'use strict'
const fs=require('node:fs'),path=require('node:path')
const {modelRows}=require('./inputs.cjs'),{latest,next}=require('../calendar.cjs')
const {spec,targets,categories,categoryLabel}=require('../categories.cjs')
const {advance,canIssue}=require('../lab/forward.cjs')
const root=path.join(__dirname,'work')
const read=f=>JSON.parse(fs.readFileSync(path.join(root,f+'.json'),'utf8'))
const exists=f=>fs.existsSync(path.join(root,f+'.json'))
const write=(name,s)=>fs.writeFileSync(path.join(root,name),s)
function signal(p,j){
 if(p.length!==8||p.some(x=>!Number.isFinite(x)||x<0||x>1)||Math.abs(p.slice(4).reduce((a,b)=>a+b)-1)>1e-5)throw Error('Invalid probabilities')
 const bull=p[2*j],bear=p[2*j+1],score=j===2?1-p[7]:Math.max(bull,bear)
 return {bull,bear,score,direction:bull>=bear?1:-1}
}
function select(stats,category,fallback){
 const candidates=['pretrained','scratch'].map(id=>stats.find(s=>s.id===id&&s.category===category))
 if(!candidates.every(s=>s&&s.origins>=20&&!s.missing))return fallback
 return candidates.filter(s=>s.status!=='retired').sort((a,b)=>(b.wins+1)/(b.n+2)-(a.wins+1)/(a.n+2))[0]?.id
}
function run(){
 const input=read('input'),{day}=input,f=read('forecast')
 const prior=exists('state')?read('state'):null
 if(day!==latest()||f.day!==day||prior?.day>day)throw Error('Stale inputs')
 if(prior?.day===day)return console.log('Forecast already frozen')
 if(!canIssue(day))throw Error('Next session open')
 const data=modelRows(input,f.predictions)
 const aligned=exists('summary')&&exists('issued')&&read('summary').day===day
 const votes=new Map()
 if(aligned)for(const r of read('issued')){
  if(r.origin===day&&r.decisions.adaptive&&data.get(r.symbol)?.at(-1).close===r.close)
   votes.set(r.symbol+'/'+r.category,r.decisions.adaptive)
 }
 const stats=prior?.ledger.stats||[],picks=[],rows=[],selected={}
 for(const [j,category] of categories.entries()){
  const id=selected[category]=select(stats,category,f.champions[j])
  for(const [symbol,b] of data){
   const close=b.at(-1).close,levels=targets(close,category)
   const e=votes.get(symbol+'/'+category)
   const pick=(id,direction)=>picks.push({symbol,id,category,direction})
   if(e)pick('E-only',e)
   for(const model of ['pretrained','scratch']){
    const p=f.predictions[symbol][model],s=signal(p,j)
    if(s.score>=.4)pick(model,s.direction)
    if(model!==id)continue
    const active=s.score>=.4,agree=active&&e===s.direction
    if(active)pick('adaptive-F',s.direction)
    if(agree)pick('E+F',s.direction)
    rows.push([symbol,category,day,close,next(day,spec(category).h),levels.bullAbove,levels.bearBelow,model,
     s.direction>0?'bull':'bear',...([s.score,s.bull,s.bear,...(j===2?p.slice(6):[null,null])].map(x=>x===null?'':(100*x).toFixed(2))),active,!!agree])
   }
  }
 }
 if(latest()!==day||!canIssue(day))throw Error('Close changed during evaluation')
 const settlement=require('../lab/inputs.cjs').settlementRows(prior?.ledger?.entries||[],day,data)
 const ledger=advance(prior?.ledger||null,day,settlement,picks)
 const issued=ledger.entries.filter(e=>e.origin===day)
 const lines=['# V1-F paper research for '+day,'',data.size+' symbols. V1-E matched forecasts available for '+votes.size+' ticker/category pairs.',
 '','## 2026 retrospective results','','|Category|Training|Hits|Trials|Hit rate|Brier score|Constant baseline Brier|',
 '|---|---|---:|---:|---:|---:|---:|']
 for(const [j,c] of categories.entries())for(const [name,m] of Object.entries(f.models)){
  const [w,n]=m.hitsAndTrials[j]
  lines.push('|'+[categoryLabel(c),name,w,n,n?(100*w/n).toFixed(2)+'%':'—',m.testBrier[j],f.baselineBrier[j]].join('|')+'|')
 }
 lines.push('','Lower Brier scores mean smaller probability errors. The 40% screen is for paper research. Category X uses the first crossing and counts either side as a hit.',
 '','## Frozen forward results','','|Category|Strategy|New|Hits|Settled|Dates|Status|','|---|---|---:|---:|---:|---:|---|')
 for(const s of ledger.stats)lines.push('|'+[categoryLabel(s.category),s.id,issued.filter(e=>e.category===s.category&&e.id===s.id).length,s.wins,s.n,s.origins,s.status].join('|')+'|')
 lines.push('','No Slack delivery from V1-F. Forward results are separate from historical model selection.','')
 const {predictions,...results}=f
 write('report.md',lines.join('\n'))
 write('predictions.csv',['symbol,category,day,close,through,above,below,model,hint,scorePct,bullPct,bearPct,bothSameDayPct,neitherPct,screened,agreementWithE',...rows.map(r=>r.join(','))].join('\n')+'\n')
 write('state.tmp',JSON.stringify({day,selected,results,aligned,ledger}))
 fs.renameSync(path.join(root,'state.tmp'),path.join(root,'state.json'))
 console.log(lines.join('\n'))
}
module.exports={select,signal}
if(require.main===module)run()

'use strict'
const {label}=require('../direction.cjs')
const {categories,categoryLabel}=require('../categories.cjs')
const fs=require('node:fs'),path=require('node:path'),z=require('node:zlib'),crypto=require('node:crypto')
const {researchInputs,settlementRows}=require('../lab/inputs.cjs'),{latest}=require('../calendar.cjs')
const {canIssue}=require('../candles/run.cjs')
const {measures,status,key}=require('./consensus.cjs')
const {empty,mature,issue,regime}=require('./ledger.cjs')
const {replay}=require('./replay.cjs')
const out=path.join(__dirname,process.argv.includes('--check')?'validation.tmp':'output')
const file=n=>path.join(out,n)
const read=p=>JSON.parse(fs.readFileSync(p,'utf8').replace(/^\uFEFF/,''))
const save=(name,x)=>{
 const dest=file(name)
 fs.writeFileSync(dest+'.tmp',typeof x==='string'||Buffer.isBuffer(x)?x:JSON.stringify(x))
 fs.renameSync(dest+'.tmp',dest)
}
const fmt=(w,n)=>n?w+'/'+n+' ('+(100*w/n).toFixed(1)+'%)':'—'
function ready(states,day){
 return ['A','B','C','D'].every(id=>{
  const s=states[id]
  return s?.day===day&&s.ledger?.day===day&&s.ledger.cIssued===true
 })
}
function inputs(day,append=false){
 const states={},identities={}
 for(const [id,dir] of Object.entries({A:'lab',B:'ai-research',C:'candles',D:'discovery'})){
  const p=process.env.GITHUB_ACTIONS?path.join(__dirname,'inputs',id+'.json'):path.resolve(dir,'output/state.json')
  if(append&&!fs.existsSync(p))return null
  const s=read(p)
  if(append&&(s?.day!==day||s.ledger?.day!==day||s.ledger.cIssued!==true))return null
  if(s.day!==day||s.ledger.day!==day)throw Error('Waiting for '+id+' on '+day+' (found '+s.day+')')
  states[id]=s;identities[id]=crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')
 }
 const {data,excluded,requested}=researchInputs(day,121)
 if(!data.has('SPY'))throw Error('Missing SPY regime reference')
 return {states,identities,data,excluded,requested}
}
function matrix(signals,data,active=categories){
 const regimeName=regime(data),rows=[],details={},counts={agreement:0,conflict:0,missing:0,solo:0,abstain:0}
 for(const [symbol,r] of data){
  const s=signals.get(symbol)
  details[symbol]=s.details
  for(const category of active){
   const raw=[...s[category].at(-1)]
   if(raw.length!==4||!raw.every(x=>[null,1,-1,2,0].includes(x)))throw Error('Invalid ballot')
   const dependent=!!s.dependent[category]
   const votes=raw.slice()
   if(dependent&&Math.abs(votes[2])===1)votes[2]=0
   const bull=votes.filter(x=>x===1).length,bear=votes.filter(x=>x===-1).length
   const label=votes.includes(null)?'missing':votes.includes(2)||bull*bear?'conflict':bull+bear>=2?'agreement':bull+bear===1?'solo':'abstain'
   counts[label]++
   rows.push({symbol,category,close:r.at(-1).close,volume:r.at(-1).volume,regime:regimeName,raw,votes,dependent,label})
  }
 }
 return {rows,details,counts}
}
async function run(){
 fs.mkdirSync(out,{recursive:true})
 const {train}=require('./learn.cjs'),{build}=require('./signals.cjs')
 const day=latest()
 const state=fs.existsSync(file('ledger.json.gz'))?JSON.parse(z.gunzipSync(fs.readFileSync(file('ledger.json.gz')))):empty()
 if(state.version!==1||state.day>day)throw Error('Invalid previous ledger')
 const append=state.day===day
 if(append&&(state.cIssued||!canIssue(day))){console.log('Already issued for '+day);return}
 if(!canIssue(day))throw Error('Next session already open. No backdating.')
 const input=inputs(day,append)
 if(!input)return console.log('Waiting for C sources')
 const {states,identities,data,excluded,requested}=input
 const cReady=ready(states,day)
 const active=append?['C']:cReady?categories:['A','B']
 const signals=await build(states,data,active)
 const historical=replay(data,signals,active)
 const {rows,details,counts}=matrix(signals,data,active)
 if(!append)mature(state,day,settlementRows(state.open,day,data))
 const model=train(state.training.filter(r=>data.has(r.symbol)),day)
 if(latest()!==day||!canIssue(day))throw Error('Close changed during run')
 const {alerts,issued}=issue(state,day,rows,model,cReady)
 for(const a of alerts){
  a.method='V1-E '+a.group+', '+a.level
 }
 const summary={day,source:'ensemble',scanned:data.size,requested,excluded,identities,counts,regime:regime(data),alerts,cIssued:cReady}
 const prior=name=>append?fs.readFileSync(file(name),'utf8').trimEnd().split(/\r?\n/).slice(1):[]
 const previousMatrix=[]
 // A same-close migration extends the original ballots without reconstructing A/B.
 if(append){
  const old=read(file('summary.json'))
  if(old.day!==day||old.cIssued)throw Error('Inconsistent frozen snapshot')
  const current=r=>data.get(r.symbol)?.at(-1).close===r.close
  alerts.unshift(...old.alerts.filter(current))
  issued.unshift(...read(file('issued.json')))
  for(const line of prior('matrix.csv')){
   const fields=line.split(',')
   if(!current({symbol:fields[0],close:+fields[2]}))continue
   previousMatrix.push(line)
   counts[fields[9]]++
  }
  const previous=JSON.parse(z.gunzipSync(fs.readFileSync(file('signals.json.gz'))))
  for(const [symbol,d] of Object.entries(previous))if(data.has(symbol))details[symbol]={...d,...details[symbol]}
  Object.assign(summary,{identities:old.identities,cIdentities:identities})
 }
 const forecast=issued.filter(r=>r.decisions.adaptive&&data.has(r.symbol))
 const board=measures.flatMap(m=>categories.flatMap(c=>[1,-1].map(d=>{
  const s=state.stats[key(m,c,d)]
  return [m,c,d>0?'bull':'bear',s?.wins||0,s?.n||0,s?.dates||0,s?.missing||0,s?.rising.n||0,s?.falling.n||0,s?status(s):'research'].join(',')
 })))
 const lookup=new Map(issued.map(r=>[r.symbol+'/'+r.category,r]))
 const header='symbol,category,close,regime,A,B,C,D,dependentC,classification,weighted,stack,adaptive,qualified'
 const csv=rows.map(r=>{
  const f=lookup.get(r.symbol+'/'+r.category)
  return [r.symbol,r.category,r.close,r.regime,...r.raw.map(v=>v??'NA'),r.dependent,r.label,...['weighted','stack','adaptive'].map(m=>f?.decisions[m]||0),!!f?.qualified].join(',')
 })
 const lines=['# V1-E ensemble · '+day,'',
  data.size+' of '+requested+' symbols screened. '+new Set(alerts.map(a=>a.symbol)).size+' tickers with '+alerts.length+' qualifying method signals. '+forecast.length+' adaptive paper predictions.',
  '', 'Category X scores either move beyond 15% in five sessions. Direction shares use completed forecasts for the triggering method, ticker and hint. Both means both boundaries first crossed on the same day.', '', '## Qualified signals','',
  ...(!alerts.length?['No current signal passed its own forward checks.']:alerts.map(a=>'- '+a.symbol+' '+categoryLabel(a.category)+' '+(a.category==='C'?label(a):a.direction)+' by '+a.through+' · '+(a.category==='C'?'above '+a.bullAbove+' or below '+a.bearBelow:a.threshold)+' · '+a.group+' '+fmt(a.wins,a.n))),
  '','## Ballots by ticker and horizon','',
  Object.entries(counts).map(([k,v])=>k+' '+v).join(' · '),
  '','## Market-wide results for research','',
  'One method with a qualifying record for this ticker, category and direction is sufficient. The pooled scores below have no role in approval.','',
  '| Method | Category | Side | Hits / completed | Origin dates | Overdue | Status |','|---|---|---|---|---|---|---|',
  ...Object.values(state.stats).filter(s=>['weighted','stack','adaptive'].includes(s.method)||status(s)!=='research').map(s=>'| '+[s.method,categoryLabel(s.category),s.direction===1?'bull':'bear',fmt(s.wins,s.n),s.dates,s.missing,status(s)].join(' | ')+' |'),
  '','## Paper forecasts','',
  '| Symbol | Horizon | Direction | Through | Votes A/B/C/D |','|---|---|---|---|---|',
  ...forecast.map(r=>'| '+[r.symbol,categoryLabel(r.category),r.category==='C'?label(r):r.decisions.adaptive===1?'bull':'bear',r.due,r.votes.map(x=>x??'NA').join('/')].join(' | ')+' |'),
  '','[Full matrix](matrix.csv) · [Forward scores](forward.csv) · [Historical replay](replay.csv) · [Failure details](failures.json)',
  '','Replay uses current cohorts on historical data. It is selection-biased and never used for qualification. A stock price threshold does not establish an option return.']
 save('summary.json',summary);save('matrix.csv',[header,...previousMatrix,...csv].join('\n')+'\n')
 save('forward.csv',['method,category,side,wins,completed,originDates,missing,risingN,fallingN,status',...board].join('\n')+'\n')
 save('replay.csv',['group,category,direction,developmentWins,developmentN,validationWins,validationN,replayWins,replayN',...prior('replay.csv'),...historical.map(r=>[r.group,r.category,r.direction,...r.dev,...r.validation,...r.replay].join(','))].join('\n')+'\n')
 save('failures.json',{counts:state.misses,recent:state.recentMisses})
 save('learning.json',model.summary);save('issued.json',issued)
 save('signals.json.gz',z.gzipSync(JSON.stringify(details)))
 save('report.md',lines.join('\n')+'\n');save('ledger.json.gz',z.gzipSync(JSON.stringify(state)))
 console.log(lines[2],counts)
}
module.exports={matrix,inputs,ready}
if(require.main===module)run().catch(e=>{console.error(e);process.exitCode=1})

'use strict'
const {load,confirm}=require('./inputs.cjs')
const {settlementRows}=require('../lab/inputs.cjs')
const {next}=require('../calendar.cjs')
const {categories,categoryLabel}=require('../categories.cjs')
const {advance,canIssue,needsC}=require('../lab/forward.cjs')
const {contexts,references}=require('./context.cjs')
const {rank,scoreSymbol}=require('./score.cjs')
const {generate,scan}=require('./miner.cjs')
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const out=path.join(__dirname,'output')
const save=(name,value)=>{
 const p=path.join(out,name)
 fs.writeFileSync(p+'.tmp',typeof value==='string'?value:JSON.stringify(value))
 fs.renameSync(p+'.tmp',p)
}
const fmt=r=>r.n?r.wins+'/'+r.n+' ('+(100*r.wins/r.n).toFixed(1)+'%)':'—'
const key=r=>r.category+'/'+r.id
const tie=(day,s)=>crypto.createHash('sha256').update(day+s).digest('hex')
function shortlist(tests,previous,day){
 const same=previous?.day===day
 const cohort=new Map()
 const stats=new Map((previous?.ledger.stats||[]).map(s=>[key(s),s]))
 for(const item of previous?.cohort||[]){
  const status=stats.get(item.key)?.status
  if(same||status==='qualified'||(status!=='retired'&&day<next(item.since,40)))cohort.set(item.key,item)
 }
 for(const kind of ['daily','weekly','motif'])for(const category of categories){
  if(same&&category!=='C')continue
  let added=0
  for(const r of tests){
   if(!r.rank||r.kind!==kind||r.category!==category||stats.has(r.key)||cohort.has(r.key))continue
   if([...cohort.values()].some(x=>x.category===category&&x.kind===kind&&x.name===r.name))continue
   const {id,key,name}=r
   cohort.set(key,{id,key,category,kind,name,since:day})
   if(++added>=(previous?1:3))break
  }
 }
 return [...cohort.values()]
}
async function run(){
 const {detect,names}=require('./patterns.cjs')
 fs.mkdirSync(out,{recursive:true})
 const p=path.join(out,'state.json')
 const prev=fs.existsSync(p)?JSON.parse(fs.readFileSync(p)):null
 const data=load(),{day,rows,excluded}=data,round=Math.floor(Date.now()/14400000)
 if(prev&&(prev.version!==1||prev.day>day))throw Error('Unexpected previous state')
 const migrate=needsC(prev?.ledger,day)
 if(!migrate&&prev?.day===day&&prev.round===round)return console.log('Round already processed')
 const same=prev?.day===day
 const parents=prev?.parents||[],seed='V1-C/'+day+'/'+round
 const motifs=[...new Map([...parents,...(prev?.held||[]),...generate(seed,parents,require('../supervisor/budget.cjs')('C',day))].map(x=>[x.name,x])).values()]
 const ref=await confirm(data),scores=new Map(),active=new Map(),tickers=[]
 for(const [symbol,r] of rows){
  tickers.push(...scoreSymbol(symbol,r,contexts(r,detect),detect(r),scan(r,motifs),ref.get(symbol),scores,active))
 }
 const tests=[...scores.values()]
 for(const r of tests)r.rank=rank(r,100,50)
 tests.sort((a,b)=>b.rank-a.rank||a.key.localeCompare(b.key))
 const cohort=same&&!migrate?prev.cohort:shortlist(tests,prev,day)
 const picks=[]
 if((!same||migrate)&&canIssue(day))for(const r of cohort){
  if(same&&r.category!=='C')continue
  const list=[...(active.get(r.key)?.values()||[])]
  list.sort((a,b)=>b.prior-a.prior||tie(day,a.symbol).localeCompare(tie(day,b.symbol)))
  picks.push(...list.slice(0,3))
 }
 if(picks.length&&!canIssue(day))throw Error("Next session already open")
 const ledger=same&&!migrate?prev.ledger:advance(prev?.ledger||null,day,settlementRows(prev?.ledger.entries,day,rows),picks)
 const winners=[...new Set(tests.filter(x=>x.kind==='motif'&&x.rank>0).map(x=>x.name))].slice(0,6)
 const state={version:1,day,round,generatedAt:new Date().toISOString(),source:process.env.GITHUB_SHA||'local',
  generation:(prev?.generation||0)+1,dataHash:data.hash,excluded,ledger,cohort,
  parents:motifs.filter(x=>winners.includes(x.name)),held:motifs.filter(x=>cohort.some(y=>x.name===y.name))}
 const today=ledger.entries.filter(e=>e.origin===day&&rows.has(e.symbol))
 const qualified=ledger.stats.filter(x=>x.status==='qualified')
 const report=['# V1-C candle research · '+day,'',
  'Round '+state.generation+' covered '+rows.size+' of '+(rows.size+excluded.length)+' symbols. '+names.length+' named patterns and '+motifs.length+' generated sequences were tested.','',
  '## Forward testing','','Category X counts moves strictly beyond 15% from the close in either direction within five sessions. Its direction is a hint.','',
  today.length+' paper predictions for this close. '+ledger.stats.reduce((n,s)=>n+s.n,0)+' completed across all dates. '+qualified.length+' qualified strategies. No live notifications.','',
  '| Ticker | Category | Direction | Close | Through | Rule |','|---|---|---|---|---|---|',
  ...today.map(e=>'| '+[e.symbol,categoryLabel(e.category),e.direction>0?'bullish':'bearish',e.base,e.due,e.id].join(' | ')+' |'),
  '','## Historical leaders','',
  'Ranked using the earlier windows only. These exploratory hit rates are subject to selection bias. They do not measure option returns.','',
  '| Category | Pattern and filter | 2015–21 | 2022–25 | 2026 through Dec 16 |','|---|---|---|---|---|',
  ...categories.flatMap(c=>['daily','weekly','motif'].flatMap(k=>tests.filter(t=>t.category===c&&t.kind===k&&t.rank>0).slice(0,2).map(t=>'| '+[categoryLabel(c),t.id,fmt(t.dev),fmt(t.val),fmt(t.replay)].join(' | ')+' |'))),
  '','## Forward qualifications','',...qualified.map(s=>'- '+categoryLabel(s.category)+'/'+s.id+' · '+fmt(s)),
  '','## Recent failures','',...ledger.failures.slice(-10).map(e=>'- '+e.symbol+' '+e.origin+' '+e.id+' · '+e.reason),
  '','[Ticker results](tickers.csv) · [Full scores](scores.json) · [Paper ledger](state.json)','']
 save('scores.json',{day,seed,names,motifs,references,tests})
 save('tickers.csv',['symbol,category,rule,developmentHits,developmentN,validationHits,validationN,replayHits,replayN,patternPresent',...tickers.map(t=>[t.symbol,t.category,JSON.stringify(t.id),t.dev.wins,t.dev.n,t.val.wins,t.val.n,t.replay.wins,t.replay.n,t.active].join(','))].join('\n')+'\n')
 save('report.md',report.join('\n'));save('state.json',state)
 console.log(report.slice(0,7).join('\n'))
}
module.exports={shortlist,canIssue}
if(require.main===module)run().catch(e=>{console.error(e);process.exitCode=1})

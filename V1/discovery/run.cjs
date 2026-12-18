'use strict'
const fs=require('node:fs'),path=require('node:path')
const {bars}=require('../scan.cjs'),{latest,next}=require('../calendar.cjs')
const {categories}=require('../categories.cjs')
const {canIssue,advance,needsC}=require('../lab/forward.cjs')
const {features}=require('./features.cjs'),{analyze}=require('./gaps.cjs')
const {proposal,discover,evaluate,digest}=require('./experiments.cjs')
const {controls}=require('./controls.cjs')
const dir=path.join(__dirname,'output')
const read=p=>JSON.parse(fs.readFileSync(p,'utf8').replace(/^\uFEFF/,''))
const write=(p,x)=>{
 const dest=path.join(dir,p)
 fs.writeFileSync(dest+'.tmp',typeof x==='string'?x:JSON.stringify(x))
 fs.renameSync(dest+'.tmp',dest)
}
const fmt=s=>s.n?s.wins+'/'+s.n+' ('+(100*s.wins/s.n).toFixed(1)+'%)':'pending'
const key=t=>t.id+'/'+t.category
const text=r=>[r.direction>0?'bull':'bear',...r.conditions.map(c=>c.field+c.op+c.value)].join(' ')
function select(prev,tests,day,addC=false){
 const same=prev?.day===day
 if(same&&!addC)return prev.cohort
 const stats=new Map((prev?.ledger?.stats||[]).map(s=>[key(s),s]))
 const cohort=same?[...prev.cohort]:(prev?.cohort||[]).filter(r=>{
  const status=stats.get(key(r))?.status
  return status==='qualified'||(status!=='retired'&&next(r.since,40)>day)
 })
 for(const category of same?['C']:categories){
  const existing=new Set(cohort.filter(r=>r.category===category).map(r=>r.id))
  const eligible=tests.filter(t=>t.category===category&&t.rank>0&&!existing.has(t.rule.id)&&!stats.has(t.rule.id+'/'+category))
  for(const t of eligible.slice(0,prev?1:3))cohort.push({id:t.rule.id,rule:t.rule,category,since:day})
 }
 return cohort
}
function run(){
 fs.mkdirSync(dir,{recursive:true})
 const day=latest(),round=Math.floor(Date.now()/14400000)
 const prev=fs.existsSync(path.join(dir,'state.json'))?read(path.join(dir,'state.json')):null
 if(prev&&(prev.version!==1||prev.day>day))throw Error('Invalid state date or version')
 const incoming=process.env.PROPOSAL?proposal(JSON.parse(process.env.PROPOSAL)):null
 const same=prev?.day===day
 const addC=same&&needsC(prev.ledger,day)
 if(same&&!addC&&prev.ledger.cIssued&&prev.round===round&&!incoming&&!process.env.GITHUB_ACTIONS){console.log('Already processed');return}
 const states={}
 for(const [id,folder] of Object.entries({A:'lab',B:'ai-research',C:'candles'})){
  const source=process.env.GITHUB_ACTIONS?path.join(__dirname,'inputs',id+'.json'):path.resolve(folder,'output/state.json')
  if(fs.existsSync(source))states[id]=read(source)
 }
 if(!Object.keys(states).length)throw Error('No prior research available')
 const review=analyze(states,day)
 const data=new Map(),excluded=[]
 const symbols=[...new Set(fs.readFileSync('../StockTicker.txt','utf8').trim().split(/\s+/))]
 for(const s of symbols){
  try{const rows=bars(s,day);if(rows.length<121)throw Error();data.set(s,rows)}
  catch{excluded.push(s)}
 }
 if(data.size<symbols.length*.9)throw Error('Insufficient fresh coverage')
 const factors=features(data)
 const ideas=prev?.ideas||[]
 for(const idea of [proposal(require('./seed.json')),incoming]){
  if(!idea||ideas.some(x=>x.id===idea.id||x.topic.toLowerCase()===idea.topic.toLowerCase()))continue
  ideas.push({...idea,firstSeen:day,status:'dataset review required',comparison:controls(data,factors,idea)})
 }
 for(const idea of ideas)if(!idea.comparison.some(x=>x.category==='C'))
  idea.comparison.push(...controls(data,factors,idea,['C']))
 const seed='V1-D/'+day+'/'+round
 const parents=prev?.parents||[]
 const generated=same&&prev.round===round?prev.generated:discover(seed,parents,review)
 const pool=[...parents,...generated,...ideas.slice(-12),...(prev?.cohort||[]).map(x=>x.rule)]
 const rules=[...new Map(pool.map(r=>[r.id,{id:r.id,conditions:r.conditions,direction:r.direction}])).values()]
 const tests=evaluate(data,factors,rules)
 const cohort=select(prev,tests,day,addC)
 const picks=[]
 if((!same||addC)&&canIssue(day))for(const c of cohort){
  if(same&&c.category!=='C')continue
  const t=tests.find(t=>t.rule.id===c.id&&t.category===c.category)
  const slate=t.active.slice().sort((a,b)=>digest(day+a).localeCompare(digest(day+b)))
  for(const symbol of slate.slice(0,3))picks.push({symbol,id:c.id,category:c.category,direction:t.rule.direction})
 }
 const ledger=same&&!addC?prev.ledger:advance(prev?.ledger||null,day,data,picks)
 const leaders=[...new Map(categories.flatMap(category=>tests.filter(t=>t.category===category&&t.rank>0).slice(0,4).map(t=>[t.rule.id,t.rule]))).values()]
 const state={day,version:1,round,seed,generation:(prev?.generation||0)+(same&&prev.round===round?0:1),source:process.env.GITHUB_SHA||'local',parents:leaders,generated,cohort,ledger,excluded,ideas}
 const context={topics:ideas.slice(-40).map(x=>x.topic),gaps:review.gaps.slice(0,12).map(g=>g.topic),engines:review.engines.map(({engine,pending,n,wins,opposite,shortfall})=>({engine,pending,n,wins,opposite,shortfall}))}
 const lines=['# V1-D research discovery · '+day,'',
  'Round '+state.generation+' evaluated '+rules.length+' distinct rules across '+data.size+' of '+symbols.length+' symbols. '+ledger.entries.filter(e=>e.origin===day).length+' paper forecasts for this close. '+ledger.stats.filter(s=>s.status==='qualified').length+' forward qualifications.','',
  '## Existing engines','',
  '| Engine | As of | Pending | Completed hits | Opposite moves | Below target | Missing |','|---|---|---|---|---|---|---|',
  ...review.engines.map(s=>'| '+[s.engine,s.day||'unavailable',s.pending,fmt(s),s.opposite,s.shortfall,s.missing].join(' | ')+' |'),
  '',...review.gaps.map(g=>'- '+g.engine+' · '+g.topic+' — '+g.reason),'',
  'Seven-day review. '+review.weekly.summary,'','Thirty-day review. '+review.monthly.summary,'',
  '## Proposed domains','',
  'Sources are research leads. External datasets are not ingested. Proxy results use only existing market prices and volumes. The 2022–25 comparison matches non-signalling peers by date and volatility bin with at least five peers. It cannot establish causality.','',
  ...ideas.slice(-6).reverse().flatMap(i=>['### '+i.topic,'',i.question,'','[Paper]('+i.paperUrl+') · [Dataset]('+i.datasetUrl+') · Pending data review','',
   'Proxy tested · '+text(i),'',...i.comparison.map(x=>'- '+x.category+' · '+fmt(x)+' · '+(x.n?x.liftPP.toFixed(2)+' percentage points versus peers':'insufficient matches')),'']),
  '## Exploratory rankings','','Category C scores a move strictly above 15% in either direction from the signal close within the next five trading sessions. Direction is a hint only.','',
  '| Category | Rule | Development | Validation | 2026 to Dec 16 |','|---|---|---|---|---|',
  ...categories.flatMap(c=>tests.filter(t=>t.category===c&&t.rank>0).slice(0,3).map(t=>'| '+[c,text(t.rule),fmt(t.dev),fmt(t.validation),fmt(t.replay)].join(' | ')+' |')),
  '','Historical screens are selection-biased. Only prospective observations count toward qualification. Paper research only.',
  '','[Study plans](ideas.json) · [Review](review.json) · [Tests](tests.json) · [Forward ledger](state.json)','']
 write('ideas.json',JSON.stringify(ideas,null,2));write('review.json',JSON.stringify(review,null,2))
 write('tests.json',tests);write('context.json',context);write('report.md',lines.join('\n'));write('state.json',state)
 console.log(lines.slice(0,10).join('\n'))
}
module.exports={select}
if(require.main===module)run()

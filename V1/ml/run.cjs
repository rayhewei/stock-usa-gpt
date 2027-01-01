'use strict'
const fs=require('node:fs'),path=require('node:path'),z=require('node:zlib'),assert=require('node:assert/strict')
const {validateInput}=require('../pretrain/inputs.cjs')
const {latest}=require('../calendar.cjs')
const {categoryLabel}=require('../categories.cjs')
const {prices}=require('../learning/scanner.cjs')
const {digest,clock}=require('../organization/validation.cjs')
const {Board}=require('../board/store.cjs')
const {compare}=require('./compare.cjs')
const L=require('./ledger.cjs')
const work=path.join(__dirname,'work')
const file=f=>path.join(work,f)
const policy=digest(['dataset.py','train.py','score.py','local_models.py','trees.py','temporal.py','ledger.cjs','compare.cjs','requirements.txt']
 .map(f=>fs.readFileSync(path.join(__dirname,f),'utf8').replaceAll('\r','')))
function read(f){
 const b=fs.readFileSync(file(f))
 return JSON.parse(f.endsWith('.gz')?z.gunzipSync(b):b)
}
function save(f,x){
 const temp=file(f+'.'+process.pid+'.tmp')
 const data=typeof x==='string'?x:JSON.stringify(x)
 fs.writeFileSync(temp,f.endsWith('.gz')?z.gzipSync(data):data)
 fs.renameSync(temp,file(f))
}
function load(){
 const events=fs.existsSync(file('ledger.json.gz'))?read('ledger.json.gz'):[]
 if(fs.existsSync(file('report.json'))){
  const old=read('report.json')
  assert(old.chain==='root'||events.some(e=>e.hash===old.chain),'Missing or rolled back V1-S ledger')
 }
 L.index(events)
 return events
}
function controls(day){
 const f=path.join(__dirname,'../learning/work/ledger.json.gz')
 if(!fs.existsSync(f))return []
 const ledger=JSON.parse(z.gunzipSync(fs.readFileSync(f)))
 return [...require('../learning/contest.cjs').index(ledger).rows.values()].filter(r=>r.origin===day&&r.source==='scanner')
}
function issue(events,state,day,now=()=>new Date()){
 if(state.issues.has(day))return
 const info=read('input.json'),scores=read('scores.json'),feedback=read('feedback.json')
 validateInput(info)
 assert(day===info.day&&scores.day===day&&day===feedback.day&&feedback.hash===scores.feedback)
 assert.deepEqual(scores.heads,L.heads)
 assert(scores.threshold===.4&&digest([day,state.head,feedback.symbols])===scores.feedback,'Inconsistent feedback')
 assert(info.included.length===Object.keys(scores.scores).length)
 for(const [s] of info.included){
  assert(Object.hasOwn(scores.scores,s),'Missing scores for '+s)
 }
 const baseline=controls(day)
 const proposals=L.propose(state,day,scores.scores,baseline,info.closes)
 assert(day===latest()&&proposals.length,'Close changed or no valid calls')
 const meta={policy,feedback:scores.feedback,input:digest([info,scores.scores]),baseline:digest(baseline),
  coverage:[info.included.length,info.requested],training:[read('trees.json'),read('temporal.json')]}
 L.freeze(events,day,proposals,meta,now())
}
function historical(){
 const records=fs.readFileSync(file('history.csv'),'utf8').trim().split(/\r?\n/)
 assert.equal(records.shift(),'symbol,category,direction,method,hits,completed,precision,above90')
 const grouped={A:new Set(),B:new Set(),C:new Set()},five={A:new Set(),B:new Set(),C:new Set()}
 const selected=['symbol,category,direction,method,hits,completed,precision,above90']
 const detailed=[selected[0]]
 for(const line of records){
  const [s,c,,method,w,n,,above]=line.split(',')
  assert(L.names.includes(method)&&n>0&&+w<=+n)
  assert.equal(require('../qualification.cjs').above90(+w,+n),above==='1')
  if(above==='1'){
   grouped[c].add(s)
   if(+n>=5){five[c].add(s);detailed.push(line)}
   selected.push(line)
  }
 }
 save('historical-methods.csv',selected.join('\n')+'\n')
 save('historical-five.csv',detailed.join('\n')+'\n')
 return Object.fromEntries(Object.keys(grouped).map(c=>[c,{tickers:grouped[c].size,five:five[c].size}]))
}
function publish(day,state,events){
 const rows=[...state.rows.values()]
 const agents=rows.filter(r=>r.kind==='agent')
 const matched=compare(rows.filter(r=>r.kind==='control'),L.names)
 const stats=L.stats(agents),current=agents.filter(r=>r.origin===day)
 const completed=agents.filter(r=>r.outcome),losses=completed.filter(r=>!r.outcome.hit)
 const byModel=L.names.map(method=>{
  const now=current.filter(r=>r.method===method)
  const done=completed.filter(r=>r.method===method)
  return {method,counts:['A','B','C'].map(c=>now.filter(r=>r.category===c).length),
   wins:done.filter(r=>r.outcome.hit).length,n:done.length}
 })
 const issue=events.find(e=>e.day===day&&e.kind==='issue')
 const fresh=fs.existsSync(file('scores.json'))&&read('scores.json').day===day
 const history=fresh?historical():null
 const report={day,chain:state.head,policy:issue?.policy||policy,stage:issue?'frozen':'settlement only',
  issued:issue?.recorded||null,coverage:issue?.coverage,device:issue?.training[1].device,
  liveEnabled:false,history,byModel,tickers:new Set(current.map(r=>r.symbol)).size,
  predictions:current.length,controls:rows.filter(r=>r.kind==='control'&&r.origin===day).length,
  completed:completed.length,missing:state.missing.length,losses:losses.length,eligible:matched.filter(m=>m.eligible).length}
 save('comparisons.json.gz',matched)
 save('stats.json.gz',stats)
 save('missing.json',state.missing)
 save('failures.json.gz',losses)
 save('issued.json',{day,liveEnabled:false,picks:current})
 const text=['# V1-S machine learning · '+day,'',report.stage+' · paper research only · no Slack or orders','',
  report.predictions+' model decisions across '+report.tickers+' tickers. '+report.controls+' scanner controls. A ticker may appear under several methods.','',
  '| Agent and method | New A | New B | New X | Forward hits | Completed |','|---|---:|---:|---:|---:|---:|',
  ...byModel.map(r=>'| '+[r.method,...r.counts,r.wins,r.n].join(' | ')+' |'),'',
  report.eligible+' comparisons meet the research review criteria. '+report.missing+' missing outcomes.','']
 if(history){
  text.push('## Historical replay since 2026','',
   'Each category counts each ticker once. Samples are selected on historical data and can be small. Category X scores either direction.','',
   '| Category | Above 90% | Above 90% with at least five completed predictions |','|---|---:|---:|',
   ...Object.entries(history).map(([c,r])=>'| '+[categoryLabel(c),r.tickers,r.five].join(' | ')+' |'),'',
   '[At least five completed predictions](historical-five.csv) · [All qualifying records](historical-methods.csv) · [Full historical records](history.csv)')
 }
 save('report.md',text.join('\n')+'\n')
 save('report.json',report)
 return report
}
function communicate(report,state){
 const dir=path.join(__dirname,'../board/work')
 fs.mkdirSync(dir,{recursive:true})
 const b=new Board(path.join(dir,'board.sqlite'),'local',report.day)
 try{
  b.transaction(()=>{
   for(const a of report.byModel)b.send('ml/'+report.day,'competition',a.method.split('-')[0],'K','measurement',
    'Paper forecasts and settled hits for '+a.method,a,'',report.chain)
   b.send('ml/'+report.day,'supervision','K','H','measurement','V1-S independent comparison',
    {pending:report.predictions,completed:report.completed,missing:report.missing,eligible:report.eligible,liveEnabled:false},'',report.chain)
   for(const r of state.rows.values()){
    if(r.kind!=='agent'||r.status!=='loss'||r.settled!==report.day)continue
    const agent=r.method.split('-')[0],thread='ml-miss/'+digest(L.identity(r))
    const id=b.send(thread,'failures','L',agent,'finding','Investigate '+r.symbol+' '+r.method,
      {origin:r.origin,category:r.category,direction:r.direction,...r.diagnosis},'',digest(L.identity(r)))
    b.send(thread,'memory',agent,'S8','finding','Settled forecast error for corrective research',
     {head:r.head,error:-r.prob,method:r.method,symbol:r.symbol},id)
   }
  })
 }finally{b.close()}
}
function run(mode){
 assert(['feedback','publish','status','audit'].includes(mode))
 fs.mkdirSync(work,{recursive:true})
 const day=latest(),events=load(),prior=L.index(events)
 if(mode==='status'){
  console.log(prior.issues.has(day)?'frozen':clock(day,new Date())?'open':'closed')
  return
 }
 if(mode==='audit'){
  const report=read('report.json')
  assert.equal(prior.head,report.chain)
  assert.equal(report.liveEnabled,false)
  const issue=events.find(e=>e.kind==='issue'&&e.day===report.day)
  if(issue&&issue.policy===policy){
   const info=read('input.json'),scores=read('scores.json')
   assert.equal(digest([info,scores.scores]),issue.input)
   const earlier=L.index(events.slice(0,events.indexOf(issue)))
   const baseline=controls(report.day)
   assert.equal(digest(baseline),issue.baseline)
   assert.equal(digest(L.propose(earlier,report.day,scores.scores,baseline,info.closes)),digest(issue.rows))
  }
  for(const m of read('missing.json'))prior.rows.get(m.id).status='missing'
  assert.deepEqual(L.stats([...prior.rows.values()]),read('stats.json.gz'))
  assert.deepEqual(compare([...prior.rows.values()].filter(r=>r.kind==='control'),L.names),read('comparisons.json.gz'))
  console.log('V1-K verified',report.day,report.predictions,'paper calls and',report.controls,'controls')
  return
 }
 const cache=new Map(),data=s=>{
  if(!cache.has(s)){
   try{cache.set(s,prices(s,day))}catch{cache.set(s,null)}
  }
  return cache.get(s)
 }
 const before=events.length
 let state=L.settle(events,day,data)
 if(events.length>before)save('ledger.json.gz',events)
 if(mode==='feedback'){
  save('feedback.json',L.feedback(state,day))
  console.log('V1-S matured outcomes',state.rows.size,'rows in ledger')
  return
 }
 if(!state.issues.has(day)&&clock(day,new Date())){
  issue(events,state,day)
  save('ledger.json.gz',events)
  state=L.settle(events,day,data)
 }
 const report=publish(day,state,events)
 communicate(report,state)
 console.log(JSON.stringify(report))
}
if(require.main===module)run(process.argv[2])
module.exports={policy,run,issue,historical}

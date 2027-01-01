'use strict'
const fs=require('node:fs'),path=require('node:path'),z=require('node:zlib'),assert=require('node:assert/strict')
const {latest,next}=require('../calendar.cjs')
const {universe}=require('../universe.cjs')
const {digest}=require('../organization/validation.cjs')
const {memory,measure}=require('./cases.cjs')
const {prices,root,scan}=require('./scanner.cjs')
const {calls}=require('./sources.cjs')
const {advance,identity,policy}=require('./contest.cjs')
const {compare}=require('./compare.cjs')
const {work,assign,open,packet,answer,learning,send}=require('./assign.cjs')
const {Board}=require('../board/store.cjs')
const {investigate,findings}=require('./investigate.cjs')
const file=f=>path.join(work,f)
function protect(mem,events){
 const head=mem.get('paper-head')
 if(head)assert(events.some(e=>e.hash===head),'Frozen paper history missing or rolled back')
 if(events.length)mem.set('paper-head',events.at(-1).hash)
}
function read(f,empty){
 if(!fs.existsSync(file(f)))return empty
 const b=fs.readFileSync(file(f))
 return JSON.parse(f.endsWith('.gz')?z.gunzipSync(b):b)
}
function save(f,x){
 const data=typeof x==='string'?x:JSON.stringify(x)
 const tmp=file(f+'.'+process.pid+'.tmp')
 fs.writeFileSync(tmp,f.endsWith('.gz')?z.gzipSync(data):data)
 fs.renameSync(tmp,file(f))
}
function originalReview(mem,day,records,data){
 const missing=[],current=[]
 let n=0,hits=0
 for(const r of records){
  assert(r.origin<=day,'Future research input')
  if(r.origin===day)current.push(r)
  if(r.due>day)continue
  const key='original/'+identity(r),saved=mem.get(key)
  if(saved){n++;hits+=Number(saved);continue}
  const rows=data(r.symbol),o=measure(r,rows)
  if(o.missing){missing.push({...r,reason:o.missing});continue}
  n++;hits+=Number(o.hit)
  if(!o.hit){
   const i=rows.findIndex(b=>b.date===r.origin)
   mem.record(r,o,rows.slice(Math.max(0,i-20),i+1),day)
  }
  mem.set(key,String(Number(o.hit)))
 }
 return {n,hits,misses:n-hits,missing,current}
}
function reviewPaper(mem,day,rows,data){
 const owners={magnitude:['F','G'],exhaustion:['A','C','I'],levels:['C','I'],combined:['N'],guided:['N']}
 for(const r of rows){
  if(r.status!=='loss')continue
  const key='paper/'+identity(r)
  if(mem.get(key))continue
  const bars=data(r.symbol),i=bars?.findIndex(b=>b.date===r.origin)
  assert(i>=0,'Cannot review a missing settlement')
  const history=bars.slice(Math.max(0,i-20),i+1)
  // Imported controls already have their own individual investigation.
  if(r.source==='scanner')mem.record(r,r.outcome,history,day)
  for(const [method,accepted] of Object.entries(r.flags))if(accepted){
   for(const owner of owners[method]){
    mem.record({...r,owner,source:'challenger/'+method+'/'+owner,
     method:JSON.stringify([r.source,r.owner,r.method,r.policy])},r.outcome,history,day)
   }
  }
  mem.set(key,'done')
 }
}
function reviewAnswers(db){
 const research=require('../brains/research.cjs')
 for(const r of research.records()){
  if(!r.proposal.failureTask)continue
  const input=research.read(path.join(research.work,'rounds',r.day,r.id,'input.json'))
  answer(db,r,input)
 }
}
function saveBoard(db,day){
 const dir=path.join(root,'board/work')
 fs.mkdirSync(dir,{recursive:true})
 const board=new Board(path.join(dir,'board.sqlite'),'local',day)
 try{board.transaction(()=>send(db,board,day))}finally{board.close()}
 const tasks=fs.existsSync(path.join(root,'director/feedback.cjs'))?
  require('../director/feedback.cjs').triage(open(db)):open(db)
 const inbox={},diagnostics={}
 for(const b of tasks){
  inbox[b.owner]??=packet(b)
  if(!['B','D'].includes(b.owner))diagnostics[b.task]=findings(db,b)
 }
 save('findings.json',diagnostics)
 save('inbox.json',inbox)
 return tasks.map(b=>({owner:b.owner,task:b.task,issued:b.issued,count:JSON.parse(b.data).count,overdue:day>next(b.issued)}))
}
function reportText(r){
 const a=r.history,b=r.originals,c=r.paper
 const lines=['# V1 failure review and paper competition · '+r.day,'',
  'Live changes are disabled. Counts below refer to method decisions. A ticker can have several decisions.','',
  '| Evidence | Completed | Hits | Misses | Missing |','|---|---:|---:|---:|---:|',
  '| Scanner replay | '+[a.total,a.hits,a.misses,0].join(' | ')+' |',
  '| Imported research records | '+[b.n,b.hits,b.misses,b.missing].join(' | ')+' |',
  '| Frozen paper controls | '+[c.n,c.wins,c.n-c.wins,c.missing].join(' | ')+' |','',
  'These sources can overlap. Only the frozen paper controls count toward the new comparison.','',
  '## V1-K comparison','',c.pending+' pending controls. '+c.eligible+' challenger records meet the review criterion.','',
  '| Challenger | Accepted today | Completed | Hits | Winners skipped | Misses skipped |',
  '|---|---:|---:|---:|---:|---:|']
 for(const row of c.methods)lines.push('| '+[row.name,row.today,row.n,row.wins,row.missedWinners,row.avoidedLosses].join(' | ')+' |')
 lines.push('','[Independent results per ticker and method](comparisons.json.gz) · [Missing evidence](missing.json)','',
  '## Required investigations','',r.cases+' individual failure assignments recorded. '+r.answered+' batches answered.','',
  'The following diagnostic counts cover misses only. They cannot estimate accuracy or lift.','',
  ...r.investigations.map(x=>'- '+x.n+' '+x.state),'',
  '| Owner | Assigned close | Cases | Status |','|---|---|---:|---|')
 for(const x of r.tasks)lines.push('| '+['V1-'+x.owner,x.issued,x.count,x.overdue?'Escalated':'Open'].join(' | ')+' |')
 return lines.join('\n')+'\n'
}
function score(rows,day){
 const groups=compare(rows),all=groups.flatMap(g=>g.challengers)
 const sum=k=>groups.reduce((n,g)=>n+g[k],0)
 const methods=['magnitude','exhaustion','levels','combined','guided'].map(name=>{
  const tests=all.filter(x=>x.name===name)
  const total=k=>tests.reduce((n,t)=>n+t[k],0)
  return {name,today:rows.filter(r=>r.origin===day&&r.flags[name]).length,n:total('n'),wins:total('wins'),
   missedWinners:total('missedWinners'),avoidedLosses:total('avoidedLosses')}
 })
 save('comparisons.json.gz',groups)
 return {today:rows.filter(r=>r.origin===day).length,n:sum('n'),wins:sum('wins'),missing:sum('missing'),
  pending:sum('pending'),eligible:all.filter(x=>x.eligible).length,methods}
}
function run(){
 if(['PAUSE','../board/PAUSE'].some(f=>fs.existsSync(path.join(__dirname,f))))return
 fs.mkdirSync(work,{recursive:true})
 const day=latest(),scope=universe(day),roster=new Set(scope.symbols)
 const mem=memory(file('memory.sqlite')),db=mem.db
 try{
  // Serialize desktop scans and supervisor retries, even across processes.
  const output=mem.transaction(()=>{
   const stamp=()=>['events.csv','scores.csv','universe.csv','summary.json'].map(f=>fs.statSync(path.join(root,f)).mtimeMs)
   const snapshot=digest([day,stamp()])
   const prior=read('scan.json',{})
   const cached=prior.snapshot===snapshot&&mem.get('scan')===snapshot
   const screen=cached?prior.screen:scan(mem,day)
   assert.equal(snapshot,digest([day,stamp()]),'Scan replaced during review')
   if(!cached){save('scan.json',{snapshot,screen});mem.set('scan',snapshot)}
   const {active,...history}=screen
   // Give new historical replays their own assignment. A large replay must
   // never consume a delivered alert's mandatory review packet.
   if(!cached&&screen.added)assign(db,day)
   const imported=new Map(read('originals.json.gz',[]).map(r=>[identity(r),r]))
   const incoming=calls(root)
   let directorError=null
   if(fs.existsSync(path.join(root,'director/feedback.cjs'))&&!fs.existsSync(path.join(root,'director/PAUSE'))){
    try{incoming.push(...require('../director/feedback.cjs').calls(day))}
    catch(e){directorError=e.message.slice(0,180)}
   }
   for(const r of incoming){
    const id=identity(r)
    if(!imported.has(id))imported.set(id,r)
    else assert.equal(imported.get(id).base,r.base,'Revised original issue')
   }
   const archive=[...imported.values()]
   const cache=new Map(),data=s=>{
    if(!cache.has(s)){
     let rows
     try{rows=prices(s,day)}catch{rows=null}
     cache.set(s,rows)
    }
    return cache.get(s)
   }
   const current=[],missing=[],originals={n:0,hits:0,misses:0}
   const batches=new Map()
   for(const r of archive){
    const bucket=r.source.startsWith('delivered/')?'delivered':
     ['monitor','github-monitor'].includes(r.source)?'monitor':
     r.source.startsWith('ml/')||r.source.startsWith('director/')?r.source:'research'
    if(!batches.has(bucket))batches.set(bucket,[])
    batches.get(bucket).push(r)
   }
   for(const batch of batches.values()){
    const before=db.prepare('SELECT max(id) id FROM misses').get().id
    const reviewed=originalReview(mem,day,batch,data)
    current.push(...reviewed.current);missing.push(...reviewed.missing)
    for(const k of Object.keys(originals))originals[k]+=reviewed[k]
    if(db.prepare('SELECT max(id) id FROM misses').get().id!==before)assign(db,day)
   }
   const events=read('ledger.json.gz',[])
   protect(mem,events)
   const candidates=[...active,...current].filter(r=>roster.has(r.symbol)&&scope.closes.get(r.symbol)===r.base)
   const before=events.length
   const result=advance(events,day,candidates,data,learning(db))
   protect(mem,events)
   assert(day===latest(),'Close changed during review')
   reviewPaper(mem,day,result.rows,data)
   assign(db,day)
   reviewAnswers(db)
   const paper=score(result.rows,day)
   const cases=db.prepare('SELECT count(*) n FROM misses').get().n
   const answered=db.prepare('SELECT count(*) n FROM answers').get().n
   if(events.length!==before)save('ledger.json.gz',events)
   save('originals.json.gz',archive)
   save('missing.json',{originals:missing,contest:result.missing})
   return {day,policy,chain:result.chain,history,originals:{...originals,missing:missing.length},paper,cases,answered,directorError,liveEnabled:false}
  })
  output.investigations=investigate(mem,day,prices,roster)
  output.tasks=saveBoard(db,day)
  save('report.md',reportText(output))
  save('report.json',output)
  console.log(JSON.stringify({day,cases:output.cases,tasks:output.tasks.length,missing:output.originals.missing,paper:output.paper}))
 }finally{db.close()}
}
module.exports={run,reviewPaper,originalReview,score,reportText,protect}
if(require.main===module)run()

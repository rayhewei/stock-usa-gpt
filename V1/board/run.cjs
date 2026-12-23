'use strict'
const fs=require('node:fs'),path=require('node:path'),z=require('node:zlib'),assert=require('node:assert/strict')
const {Board}=require('./store.cjs'),{discuss,supervise}=require('./collaborate.cjs')
const K=require('../organization/validation.cjs'),measure=require('./measure.cjs')
const architecture=require('../supervisor/architecture.cjs')
const {replay}=require('../organization/replay.cjs')
const {latest}=require('../calendar.cjs'),{html,markdown}=require('./render.cjs')
const work=path.join(__dirname,'work')
const scope=process.env.GITHUB_ACTIONS==='true'?'cloud':'local'
const org=path.join(__dirname,'../organization/work')
// The policy fingerprint describes the uncached reference implementation.
// K independently replays that path and rejects any change to reviews or decisions.
const policy=K.digest(['collaborate','measure'].map(n=>fs.readFileSync(path.join(__dirname,n+'.cjs'),'utf8').replaceAll('\r','')
 .replace('board.route?board.route(thread,to,handler):handler()','handler()')))
const read=p=>JSON.parse(fs.readFileSync(p))
const decode=b=>JSON.parse(z.gunzipSync(b,{maxOutputLength:96*1024*1024}))
const file=name=>path.join(work,name)
function save(name,body){
 const p=file(name),tmp=p+'.'+process.pid+'.tmp'
 fs.mkdirSync(path.dirname(p),{recursive:true})
 fs.writeFileSync(tmp,body);fs.renameSync(tmp,p)
}
function records(board){
 return board.db.prepare("SELECT data FROM posts WHERE scope=? AND kind='seal' ORDER BY day").all(board.scope).map(x=>JSON.parse(x.data))
}
function loadDay(board,day,body,hash){
 assert.equal(K.digest(body.toString('base64')),hash)
 const posts=decode(body)
 for(const p of posts){
  assert.equal(p.day,day);assert.equal(p.scope,'cloud');assert(p.id)
  JSON.parse(p.data)
  board.put(p)
 }
 return posts.length
}
async function sync(board,cloud){
 const url='https://raw.githubusercontent.com/rayhewei/stock-usa-gpt/refs/heads/codex/v1-o-state/'
 async function get(name,version=Math.floor(Date.now()/900000)){
  if(cloud)return fs.readFileSync(file(name))
  const alternate='https://api.github.com/repos/rayhewei/stock-usa-gpt/contents/'+name+'?ref=codex/v1-o-state'
  const errors=[]
  for(const endpoint of [url+name+'?v='+version,alternate]){
   try{
    const response=await fetch(endpoint,{headers:{Accept:'application/vnd.github.raw+json'},signal:AbortSignal.timeout(12000)})
    if(!response.ok)throw Error('HTTP '+response.status)
    const bytes=Buffer.from(await response.arrayBuffer())
    if(name==='index.json')JSON.parse(bytes)
    else assert.equal(K.digest(bytes.toString('base64')),version)
    return bytes
   }catch(e){errors.push(e.message.slice(0,90))}
  }
  throw Error('Board download unavailable '+errors.join(' / '))
 }
 const idx=cloud&&!fs.existsSync(file('index.json'))?{}:JSON.parse(await get('index.json'))
 const prior=cloud?{}:fs.existsSync(file('import.json'))?read(file('import.json')):{}
 for(const [day,hash] of Object.entries(idx)){
  assert(/^20\d\d-\d\d-\d\d$/.test(day)&&/^[0-9a-f]{64}$/.test(hash))
  if(!cloud&&prior[day]===hash&&board.db.prepare("SELECT 1 FROM posts WHERE scope='cloud' AND day=?").get(day))continue
  const bytes=await get('days/'+day+'.json.gz',hash)
  board.transaction(()=>loadDay(board,day,bytes,hash))
 }
 if(!cloud)save('import.json',JSON.stringify(idx))
 return idx
}
function cycle(board,events,report,health,now,finish=()=>new Date()){
 const {day,scope}=board
 const issue=events.find(e=>e.kind==='issue'&&e.day===day)
 const prior=records(board)
 let all=measure.align(events,prior,scope)
 const version=issue?.slate.policy||report.policy
 const last=prior.at(-1)
 const issues=(health.issues||[]).filter(x=>typeof x==='string').map(x=>x.slice(0,240))
 let stage='waiting for independent forecasts'
 if(issue&&report.day===day&&report.stage==='frozen'){
  if(last?.day===day)stage='frozen'
  else if(!K.clock(day,now))stage='window closed'
  else{
   const past=all.filter(x=>x.r.origin<day&&x.source===version&&x.version===policy&&x.o&&x.r.due<=day)
   const route=architecture.router(issue,board.disableReuse?{}:architecture.priorPlan(board))
   board.route=route.handle
   let actions
   try{actions=discuss(board,issue,past)}finally{delete board.route}
   board.send('architecture/'+day,'resources','H','K','routing-use','Review computations shared in this close',route.stats)
   const closeTime=finish()
   assert(closeTime>=now,'Clock moved backwards')
   const sealed=measure.seal(issue,scope,closeTime,actions,last?.hash||'root',policy)
   board.send('daily','supervision','K','H','seal','Frozen collaborative decisions',sealed,'',issue.hash)
   prior.push(sealed);stage='frozen'
   all=measure.align(events,prior,scope)
  }
 }
 board.evidence=issue?.hash||''
 if(stage==='window closed')issues.push('No V1-O predictions issued before the deadline')
 supervise(board,issues,now.getTime())
 const stats=measure.evaluate(all,day,policy,version)
 const counts={}
 for(const s of stats){
  const sample=all.filter(x=>x.r.origin===day&&x.r.category===s.category)
  counts[s.category]={original:sample.filter(x=>x.r.calls.J).length,kept:sample.filter(x=>x.d).length}
  board.send('score/'+s.category,'competition','K','H','measurement','Forward scorecard for '+s.category,s)
 }
 const posts=board.today(),requests=posts.filter(p=>p.kind==='request')
 const completed=posts.filter(p=>p.kind==='complete'),times=[]
 const channels={}
 for(const p of posts)channels[p.channel]=(channels[p.channel]||0)+1
 for(const p of completed){
  const a=board.read(p.parent)
  if(a?.kind==='request')times.push(Date.parse(p.created)-Date.parse(a.created))
 }
 const open=board.unanswered()
 const operations={messages:posts.length,requests:requests.length,completed:times.length,open:open.length,
  escalated:posts.filter(p=>p.kind==='escalated').length,channels,
  duplicateVotesCollapsed:Object.values(issue?.slate.sources||{}).reduce((s,x)=>s+(x.collapsed||0),0),
  meanResponseMs:times.length?times.reduce((a,b)=>a+b,0)/times.length:null}
 return {day,scope,stage,policy,source:version,counts,operations,stats,liveEnabled:false,
  chain:prior.at(-1)?.hash||'root',recorded:prior.at(-1)?.day===day?prior.at(-1).at:null}
}
async function main(){
 const day=latest(),cloud=scope==='cloud',now=new Date()
 fs.mkdirSync(work,{recursive:true})
 const b=new Board(file('board.sqlite'),scope,day,now)
 try{
  if(process.argv[2]==='search'){
   for(const m of b.search(process.argv.slice(3).join(' '),30))console.log(m.day,m.scope,m.thread,m.author,'->',m.recipient,m.body,m.data.slice(0,160))
   return
  }
  let idx={},syncError=''
  try{idx=await sync(b,cloud)}catch(e){if(cloud)throw e;syncError=e.message;console.warn('Cloud sync deferred',syncError)}
  const report=read(path.join(org,'report.json')),events=decode(fs.readFileSync(path.join(org,'ledger.json.gz')))
  replay(events,report)
  const health=read(path.join(__dirname,'../supervisor/private',cloud?'state.json':'local.json'))
  if(health.day!==day)throw Error('Supervisor snapshot is stale')
  const execute=rollback=>b.transaction(()=>{
   const result=cycle(b,events,report,health,now)
   require('./audit.cjs').audit(b,events,result,true)
   result.architecture=architecture.review(b,events,result,rollback)
   return result
  })
  let result
  try{result=execute(null)}catch(e){
   if(!Object.keys(architecture.priorPlan(b)).length||records(b).at(-1)?.day===day)throw e
   b.disableReuse=true
   result=execute('Shared review failed validation')
  }
  if(syncError)result.syncError=syncError
  const rows=b.today()
  if(cloud){
   const archive=z.gzipSync(JSON.stringify(rows))
   idx[day]=K.digest(archive.toString('base64'))
   save('days/'+day+'.json.gz',archive)
   save('index.json',JSON.stringify(idx))
  }
  const visible=cloud?rows:[...rows,...b.today('cloud')]
  save('board.html',html(result,visible.filter(p=>p.kind!=='seal').reverse()))
  save('report.md',markdown(result));save('report.json',JSON.stringify(result,null,2))
  console.log(scope,day,result.stage,result.operations.messages,'posts',result.counts,'open',result.operations.open)
 }finally{b.close()}
}
module.exports={cycle,records,loadDay,policy}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1})

'use strict'
const fs=require('node:fs'),path=require('node:path')
const {latest,next}=require('../calendar.cjs')
const {canIssue}=require('../lab/forward.cjs')
const dir=path.join(__dirname,'private')
const jobs={A:'research',B:'b',C:'candles',D:'discovery',E:'ensemble',F:'f',monitor:'monitor',I:'vision',J:'organization'}
const cats=['A','B','C']
const read=(name,def=null)=>fs.existsSync(path.join(dir,name))?JSON.parse(fs.readFileSync(path.join(dir,name))):def
const write=(name,value)=>fs.writeFileSync(path.join(dir,name),typeof value==='string'?value:JSON.stringify(value,null,2))
function summary(ledger){
 return Object.fromEntries(cats.map(c=>{
  const rows=(ledger?.stats||[]).filter(s=>s.category===c)
  const total=k=>rows.reduce((n,r)=>n+(Number(r[k])||0),0)
  return [c,{wins:total('wins'),n:total('n'),missing:total('missing'),qualified:rows.filter(r=>r.status==='qualified').length}]
 }))
}
function boardStatus(report){
 if(!report||report.scope!=='cloud'||report.liveEnabled!==false)return null
 const priorities={}
 for(const row of report.stats||[]){
  const o=row.comparison?.find(s=>s.model==='O')
  if(!cats.includes(row.category)||!o||!Number.isInteger(o.n)||o.n<20||!Number.isInteger(o.hits)||o.hits<0||o.hits>o.n)continue
  priorities[row.category]=(o.n-o.hits)/o.n
 }
 return {day:report.day,stage:report.stage,open:report.operations?.open,escalated:report.operations?.escalated,priorities}
}
function plan(agents,round,board=null){
 const rank=cats.map((category,i)=>{
  const data=Object.values(agents).map(a=>a.scores?.[category]).filter(Boolean)
  const priority=agents.J?.research?.assignments?.find(r=>r.category===category)?.priority||0
  const loss=data.reduce((s,r)=>s+(r.n?(r.n-r.wins)/r.n:0)+Number(r.missing>0),priority+(board?.priorities[category]||0))
  return {category,loss,order:(i+round)%3}
 }).sort((a,b)=>b.loss-a.loss||a.order-b.order)
 return {B:rank[0].category,D:rank[1].category,rank}
}
function budgets(agents){
 const result={A:96,C:48}
 for(const id of ['A','C']){
  const rows=Object.values(agents[id]?.scores||{})
  const n=rows.reduce((a,r)=>a+r.n,0),wins=rows.reduce((a,r)=>a+r.wins,0)
  if(rows.some(r=>r.missing)||agents[id]?.health==='stalled')result[id]*=.75
  else if(n>=20&&wins*10<=9*n)result[id]*=1.25
 }
 return result
}
function decide(id,run,source,day,now,attempts){
 const age=now-Date.parse(run.created_at),busy=run.status!=='completed'
 const current=source?.day===day
 const frequent=['A','C','D'].includes(id)
 const due=Date.parse(day+'T22:30:00Z')+({monitor:1,A:2,B:2,C:2,D:4,E:4,F:5,I:2,J:8}[id])*3600000
 if(busy)return age>(id==='monitor'?300:60)*60000?'stalled':'running'
 if(run.conclusion!=='success'&&id==='monitor')return 'delivery review'
 if(now<due&&!current)return 'waiting'
 const stale=!current||frequent&&age>6*3600000
 if(!stale&&run.conclusion==='success')return 'healthy'
 if(!canIssue(day,new Date(now))&&(!frequent||!current))return 'window closed'
 if(attempts>=2||age<1800000)return 'review'
 return 'retry'
}
async function api(route,body){
 const res=await fetch('https://api.github.com/repos/'+process.env.GITHUB_REPOSITORY+'/actions/'+route,{
  method:body?'POST':'GET',headers:{Authorization:'Bearer '+process.env.GH_TOKEN,'Content-Type':'application/json'},
  body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(20000)})
 if(!res.ok)throw Error('GitHub API '+res.status)
 return res.status===204?null:res.json()
}
async function run(){
 const now=Date.now(),day=latest(),round=Math.floor(now/14400000)
 const prior=read('state.json',{}),same=prior.day===day
 const state={day,checked:new Date(now).toISOString(),attempts:same?prior.attempts:{},agents:{},history:prior.history||[]}
 const issues=[]
 for(const [id,job] of Object.entries(jobs)){
  try{
   const source=read(id+'.json')
   let ledger=source?.ledger
   if(id==='E'&&fs.existsSync(path.join(dir,'forward.csv'))){
    const rows=fs.readFileSync(path.join(dir,'forward.csv'),'utf8').trim().split(/\r?\n/).slice(1).map(l=>l.split(','))
    ledger={stats:rows.filter(r=>r[0]==='adaptive').map(r=>({category:r[1],wins:+r[3],n:+r[4],missing:+r[6],status:r[9]}))}
   }
   const endpoint='workflows/v1-'+job+'.yml/'
   const last=(await api(endpoint+'runs?branch=main&per_page=1')).workflow_runs[0]
   if(!last){state.agents[id]={health:'waiting'};continue}
   const count=state.attempts[id]||0
   let health=decide(id,last,id==='J'&&source?.stage==='waiting'?null:source,day,now,count)
   const agent=state.agents[id]={day:source?.day||null,run:last.id,conclusion:last.conclusion,health,scores:summary(ledger)}
   if(id==='I'||id==='J'){
    agent.scores=summary({stats:(source?.stats||[]).filter(s=>id==='I'||s.model==='J').map(s=>({
     ...s,...(s.fusion||{}),missing:s.unresolved||s.missing||0,status:s.eligible||s.pass?'qualified':'collecting'
    }))})
   }
   if(id==='J'){
    agent.stage=source?.stage
    agent.departments=source?.departments
    agent.research=source?.opportunities
    if(source?.missing)issues.push('K unresolved outcomes '+source.missing)
    if(source?.stage==='preview'&&source.day===day&&now>=Date.parse(next(day)+'T11:30:00Z')&&canIssue(day,new Date(now))&&last.status==='completed')health=agent.health=count<2&&now-Date.parse(last.created_at)>=1800000?'retry':'review'
   }
   if(id==='monitor'){
    if(last.conclusion==='failure'){
     const steps=(await api('runs/'+last.id+'/jobs')).jobs.flatMap(j=>j.steps||[])
     const notify=steps.find(s=>s.name==='Notify Slack')
     if(notify?.conclusion==='skipped'&&count<2&&canIssue(day,new Date(now))&&now-Date.parse(last.created_at)>1800000)health='retry'
     agent.delivery=notify?.conclusion||'unknown'
    }
    agent.priceIssues=source?.priceIssues||[]
    agent.approved=source?.approved?.length||0
    agent.coverage=source?.coverage
    if(agent.priceIssues.length)issues.push('Price review '+agent.priceIssues.join(' '))
   }
   if(health==='retry'){
    if(upstream(id).some(k=>state.agents[k]?.day!==day))agent.health='waiting upstream'
    else if(id==='I'&&state.agents.monitor.conclusion!=='success')agent.health='waiting upstream'
    else if(id==='monitor'&&source?.day===day)agent.health='delivery review'
    else {
     state.attempts[id]=count+1
     const request={ref:'main'}
     if(id==='I')request.inputs={monitor_run:String(state.agents.monitor.run)}
     await api(endpoint+'dispatches',request)
     agent.health='retry requested'
     state.history.push({time:state.checked,id,action:'retry',run:last.id})
    }
   }
   if(!['healthy','waiting','running'].includes(agent.health))issues.push(id+' '+agent.health)
  }catch(e){issues.push(id+' '+e.message);state.agents[id]={health:'unavailable'}}
 }
 state.board=boardStatus(read('O.json'))
 state.assignments=prior.round===round&&same?prior.assignments:plan(state.agents,round,state.board)
 state.budgets=budgets(state.agents)
 state.round=round
 if(prior.round!==round)state.history.push({time:state.checked,action:'assign',B:state.assignments.B,D:state.assignments.D})
 state.history=state.history.filter(r=>Date.parse(r.time)>now-31*86400000)
 const daily=prior.daily||{}
 daily[day]=Object.fromEntries(Object.entries(state.agents).map(([id,a])=>[id,{health:a.health,scores:a.scores}]))
 state.daily=Object.fromEntries(Object.entries(daily).slice(-31))
 const lines=['# V1-H supervision',state.checked+' · US close '+day,'',
  '| Agent | Last snapshot | Health | Completed trials A / B / C |','|---|---|---|---|',
  ...Object.entries(state.agents).map(([id,a])=>'| '+[id,a.day||'—',a.health,cats.map(c=>a.scores?.[c]?.n||0).join(' / ')].join(' | ')+' |'),
  '','Counts include correlated paper strategies. V1-E counts adaptive decisions. The close monitor uses a separate per-ticker ledger.',
  '', '## Research assignments','V1-B prioritizes category '+state.assignments.B+'. V1-D investigates category '+state.assignments.D+'.',
  'Next search budget for V1-A is '+state.budgets.A+' rules and V1-C is '+state.budgets.C+' sequences.', '', '## Operations',...(issues.length?issues.map(i=>'- '+i):['No exceptions detected.'])]
 if(state.board){
  lines.push('','## V1-O board','[Most recent board checkpoint](https://github.com/rayhewei/stock-usa-gpt/blob/codex/v1-o-state/report.md) · '+state.board.day+' · '+state.board.stage+' · open requests '+state.board.open+' · escalations '+state.board.escalated)
 }
 if(state.agents.J?.departments){
  lines.push('','## Independent research',state.agents.J.stage+' · '+Object.entries(state.agents.J.departments).map(([id,role])=>id+' '+role).join(' · '),
   'Suggested research focus · '+state.agents.J.research.specialist)
 }
 for(const horizon of [7,30]){
  const days=Object.entries(state.daily).filter(([d])=>Date.parse(day)-Date.parse(d)<horizon*86400000)
  lines.push('','## '+horizon+' calendar days',days.length+' closing snapshots.')
  for(const id of Object.keys(jobs)){
   const count=days.filter(([,a])=>!['healthy','waiting','running'].includes(a[id]?.health)).length
   if(count)lines.push('- '+id+' had '+count+' unresolved snapshots. '+(count>=3?'Review scheduling and dependencies.':'Check the most recent run.'))
  }
 }
 state.issues=issues
 write('state.json',state);write('report.md',lines.join('\n')+'\n')
 console.log(lines.join('\n'))
 for(const i of issues)console.log('::warning::'+i)
}
function upstream(id){
 return ({E:['A','B','C','D'],F:['E'],I:['monitor'],J:['monitor']})[id]||[]
}
module.exports={budgets,plan,decide,summary,upstream,boardStatus}
if(require.main===module)run().catch(e=>{console.error(e.message);process.exitCode=1})

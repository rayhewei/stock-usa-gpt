'use strict'
// H tests organization changes on actual reviews. Never execute proposal text.
const fs=require('node:fs'),path=require('node:path')
const {digest}=require('../organization/validation.cjs')
const {reconcile,faultTest}=require('./reconcile.cjs')
const reviewers=['M','L','N']
const fields=['category','market','volatility','risk','stress','direction','counterTrend','votes','agentSet','agreement']
function project(r,keys){
 const values={...r,direction:r.calls.J?.d||0,counterTrend:Boolean(r.calls.J&&r.category!=='C'&&r.trend*r.calls.J.d<0),agentSet:Object.keys(r.votes)}
 return JSON.stringify(keys.map(k=>values[k]))
}
function valid(keys){return Array.isArray(keys)&&keys.length>0&&keys.length<=fields.length&&new Set(keys).size===keys.length&&keys.every(k=>fields.includes(k))}
function experiment(rows,keys){
 if(!valid(keys))throw Error('Unknown routing dimension')
 const shared=new Map()
 let mismatches=0
 for(const {r,reply} of rows){
  const k=project(r,keys)
  if(!shared.has(k))shared.set(k,reply)
  if(shared.get(k)!==reply)mismatches++
 }
 const n=rows.length,unique=shared.size
 return {keys,n,unique,mismatches,saved:n-unique,pass:n>=20&&!mismatches&&unique<=.8*n}
}
function blueprint(issue,posts,idea){
 const rows=new Map(issue.slate.rows.map(r=>[r.symbol+'/'+r.category,r]))
 const trials=[],selected={}
 for(const id of reviewers){
  const samples=posts.filter(p=>p.evidence===issue.hash&&p.author===id&&p.kind==='complete'&&p.recipient==='J')
   .map(p=>({r:rows.get(p.thread),reply:JSON.stringify([p.channel,p.body,p.data])}))
  const required={M:['stress','volatility','counterTrend'],L:['category','market','volatility','risk','stress'],N:['category','direction','votes']}[id]
  const choices=[required,...required.map(k=>required.filter(x=>x!==k))]
  if(idea?.reviewer===id&&valid(idea.partition))choices.push(idea.partition)
  const tests=choices.map(keys=>({id,...experiment(samples,keys)}))
  trials.push(...tests)
  // Favor the complete dependency set whenever it already saves substantial work.
  const best=tests.find(t=>t.pass)
  if(best)selected[id]=best.keys
 }
 return {selected,trials}
}
function router(issue,selected){
 const rows=new Map(issue.slate.rows.map(r=>[r.symbol+'/'+r.category,r]))
 const cache=new Map(),stats={requests:0,reused:0}
 function handle(thread,id,handler){
  stats.requests++
  if(!reviewers.includes(id)||!valid(selected[id]))return handler()
  const k=id+project(rows.get(thread),selected[id])
  if(!cache.has(k))cache.set(k,handler())
  else stats.reused++
  return cache.get(k)
 }
 return {handle,stats}
}
function proposal(board){
 if(board.scope!=='local')return
 const p=path.join(__dirname,'private','architecture',board.day+'.json')
 if(!fs.existsSync(p))return
 const idea=JSON.parse(fs.readFileSync(p,'utf8').replace(/^\uFEFF/,''))
 if(!reviewers.includes(idea.reviewer)||!valid(idea.partition))return
 const safe={reviewer:idea.reviewer,partition:idea.partition}
 for(const k of ['title','problem','newCapability','handoff','experiment','successMetric','rollback']){
  if(typeof idea[k]!=='string'||!idea[k].trim())return
  safe[k]=idea[k].slice(0,3000)
 }
 return safe
}
function priorPlan(board){
 const p=board.db.prepare("SELECT data FROM posts WHERE scope=? AND day<? AND kind='routing-plan' AND author='H' ORDER BY day DESC,rowid DESC LIMIT 1").get(board.scope,board.day)
 return p?JSON.parse(p.data).selected:{}
}
function review(board,events,report,rollback){
 if(report.stage!=='frozen')return
 const issue=events.find(e=>e.kind==='issue'&&e.day===board.day)
 const idea=proposal(board)
 const thread='architecture/'+board.day
 const send=(kind,body,data,to='N')=>board.send(thread,'supervision','H',to,kind,body,data,'',issue.hash)
 const posts=board.today()
 const plan=blueprint(issue,posts,idea)
 const decisions=plan.trials.filter(t=>t.pass&&plan.selected[t.id]===t.keys)
 const requests=plan.trials.filter(t=>plan.selected[t.id]===t.keys).reduce((v,t)=>v+t.n,0)
 const repeated=decisions.reduce((v,t)=>v+t.saved,0)
 const blocked=Object.entries(issue.slate.sources).filter(([,v])=>v.stale||v.error||(v.rejected||0)>Math.max(5,(v.accepted||0)*.2)).map(([k])=>k)
 const recommendations=[]
 if(blocked.length)recommendations.push({owner:'K',change:'Reconcile origin prices before research handoff',sources:blocked,metric:'Rejected rows at identical closes'})
 if(report.operations.escalated)recommendations.push({owner:'H',change:'Review ownership and fallback for escalated incidents',metric:'Open minutes and recurrence'})
 if(report.operations.channels.disagreements)recommendations.push({owner:'N',change:'Compare correlated votes and independent support in contested cases',metric:'Paired settled precision and missed moves'})
 for(const r of recommendations)send('improvement',r.change,r,r.owner)
 const integrity=reconcile(posts)
 const trial=faultTest(posts)
 const result={...plan,requests,repeated,recommendations,integrity,trial}
 if(integrity.exceptions.length||trial.status==='failed'){
  send('exception','Review handoff exception detected',integrity,'K')
  result.selected={}
 }
 send('experiment','Review handoff reconciliation and fault injection',{expected:integrity.expected,exceptions:integrity.exceptions.length,trial},'K')
 if(idea){
  result.proposal=idea
  result.pilot=plan.trials.filter(t=>t.id===idea.reviewer).at(-1)
  send('proposal',idea.title,{idea,pilot:result.pilot,status:'design review only'},'K')
 }
 if(rollback){
  send('rollback','Independent replay rejected shared reviews. Restore individual reviews.',{reason:rollback},'K')
  result.selected={}
 }
 const previous=posts.findLast(p=>p.kind==='routing-plan')
 if(previous&&JSON.parse(previous.data).rollback)result.selected={}
 const record={selected:result.selected,repeated,requests,rollback:rollback||previous&&JSON.parse(previous.data).rollback||null}
 send('routing-plan','Schedule validated shared reviews for the next close with independent replay.',record,'K')
 result.plan=digest(record)
 return result
}
module.exports={experiment,blueprint,router,priorPlan,review,valid}

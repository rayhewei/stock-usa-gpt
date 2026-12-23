'use strict'
const {won,digest}=require('../organization/validation.cjs')
const {agents}=require('./measure.cjs')
const key=r=>r.symbol+'/'+r.category
const bucket=r=>[r.category,r.market,r.volatility,r.risk,r.stress?'stress':'normal'].join('/')
const family=id=>({E:'ensemble',F:'ensemble',G:'ensemble',C:'charts',I:'charts'})[id]||id
function learn(past){
 const memory=new Map()
 for(const {r,o} of past){
  if(!o)continue
  const votes={...r.votes}
  if(r.calls.J)votes.J=r.calls.J.d
  for(const [id,d] of Object.entries(votes)){
   const k=id+'/'+bucket(r)
   const a=memory.get(k)||{n:0,wins:0,origins:new Set()}
   a.n++;a.wins+=Number(won(r,o,d));a.origins.add(r.origin);memory.set(k,a)
  }
 }
 return new Map([...memory].map(([k,v])=>[k,{n:v.n,wins:v.wins,dates:v.origins.size}]))
}
function request(board,thread,author,to,subject,context,parent,handler){
 const id=board.send(thread,'requests',author,to,'request',subject,context,parent)
 board.send(thread,'requests',to,author,'ack','Review accepted',{},id)
 const reply=board.route?board.route(thread,to,handler):handler()
 const ref=board.send(thread,reply.channel,to,author,'complete',reply.body,reply.data,id)
 return {ref,...JSON.parse(board.read(ref).data)}
}
function incident(board,thread,body,recipient,cycle){
 const id=board.send(thread,'incidents','H',recipient,'request',body,{deadlineMinutes:30,cycle})
 board.send(thread,'supervision',recipient,'H','ack','Queued for the next health check',{},id)
}
function supervise(board,issues,now){
 const live=new Set(issues)
 for(const row of board.unanswered()){
  if(row.channel!=='incidents')continue
  if(!live.has(row.body)){
   board.send(row.thread,'supervision','H',row.recipient,'complete','Cleared by a subsequent health check',{},row.id)
  }else if(now-Date.parse(row.created)>=1800000){
   board.send(row.thread,'incidents','H','H','escalated','Persistent incident requires review',{issue:row.body},row.id)
  }
 }
 for(const message of live){
  const thread='health/'+digest(message).slice(0,16)
  const count=board.db.prepare("SELECT COUNT(*) AS n FROM posts WHERE scope=? AND thread=? AND kind='request'").get(board.scope,thread).n
  if(!board.unanswered().some(p=>p.thread===thread))incident(board,thread,message,/price|coverage|quote/i.test(message)?'K':'H',count+1)
 }
}
function discuss(board,issue,past){
 const slate=issue.slate,prior=learn(past),actions=[]
 board.evidence=issue.hash
 const send=(...args)=>board.send(...args)
 send('daily','supervision','H','all','brief','Independent inputs locked. Begin post-forecast reviews.',{origin:issue.hash,sourceTime:slate.recorded})
 send('market','regime','M','all','context','Frozen market observations',slate.market)
 send('budget','resources','N','H','plan','Constrained challenger portfolio',{focus:slate.evolution.focus,variants:slate.evolution.population.length})
 for(const [id,s] of Object.entries(slate.sources)){
  if(s.rejected||s.collapsed||s.stale||s.error)send('quality/'+id,'data','K',id,'finding','Input alignment review',
   {rejected:s.rejected||0,duplicates:s.collapsed||0,day:s.day||null})
 }
 for(const [k,v] of prior)send(k,'memory','K','all','observation','Settled hit counts by market context',v)
 // Publish existing votes only after K has verified the entire first-stage slate.
 for(const r of slate.rows){
  const thread=key(r)
  for(const [id,d] of Object.entries(r.votes)){
   if(!agents.includes(id))throw Error('Unknown vote source')
   send(thread,'findings',id,'J','vote','Frozen paper vote',{d,base:r.base,due:r.due,sourceHash:slate.sources[id].hash})
  }
  const j=r.calls.J
  if(j)send(thread,'opportunities','J','H','baseline','Original J paper decision',j)
 }
 const messages=board.today().filter(x=>x.evidence===issue.hash&&x.kind==='vote')
 const inbox=new Map()
 for(const p of messages){
  const list=inbox.get(p.thread)||[]
  list.push({agent:p.author,d:JSON.parse(p.data).d});inbox.set(p.thread,list)
 }
 for(const r of slate.rows){
  const thread=key(r),votes=inbox.get(thread),j=r.calls.J
  const split=votes.some(x=>x.d===1)&&votes.some(x=>x.d===-1)
  if(!j&&!split){actions.push(0);continue}
  const topic=send(thread,split?'disagreements':'requests','H','J','assignment',
   split?'Investigate opposing hints':'Check shared evidence before confirming',{members:votes.map(x=>x.agent)})
  const review=request(board,thread,'J','M','Assess regime and directional conflict',{bucket:bucket(r)},topic,()=>{
   const counterTrend=Boolean(j&&r.category!=='C'&&r.trend*j.d<0)
   return {channel:'regime',body:'Market context assessment',data:{stress:r.stress,counterTrend,highVol:r.volatility==='high'}}
  })
  const history=request(board,thread,'J','L','Check settled results for comparable cases',{bucket:bucket(r)},topic,()=>{
   const h=prior.get('J/'+bucket(r))||{n:0,wins:0,dates:0}
   return {channel:'failures',body:'Matched prior outcomes',data:{...h,weak:h.dates>=10&&h.n>=20&&h.wins/h.n<.5}}
  })
  const support=request(board,thread,'J','N','Detect shared model families and conflicting evidence',{},topic,()=>{
   const favorable=votes.filter(x=>r.category==='C'||x.d===j?.d)
   const groups=[...new Set(favorable.map(x=>family(x.agent)))]
   return {channel:'findings',body:'Distinct supporting research families',data:{groups,split}}
  })
  const veto=[]
  if(!j)veto.push('J abstained')
  if(history.weak)veto.push('weak settled history')
  const challenged=review.stress||review.highVol&&review.counterTrend||r.category!=='C'&&support.split
  if(support.groups.length<(challenged?3:2))veto.push('insufficient independent support')
  const action=veto.length?0:j.d
  send(thread,'competition','J','K','complete',action?'Retain for O paper comparison':'Abstain in O paper comparison',
   {action,veto,replies:[review.ref,history.ref,support.ref]},topic)
  actions.push(action)
 }
 return actions
}
module.exports={discuss,supervise,learn,bucket,family}

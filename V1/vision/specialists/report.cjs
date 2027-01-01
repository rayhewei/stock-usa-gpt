'use strict'
const fs=require('node:fs'),path=require('node:path')
const {ids,roles}=require('./roles.cjs')
const {audit,forward}=require('./ledger.cjs')
const {snapshot,root,optional,write,hardStop,heads,paused}=require('./manager.cjs')
const {clock}=require('../../organization/validation.cjs')
const {Board}=require('../../board/store.cjs')
function publishBoard(day,records,filename){
 const current=records.filter(r=>r.day===day)
 if(!current.length||paused())return
 const b=new Board(filename,'local',day)
 try{
  b.db.exec('PRAGMA busy_timeout=60000')
  const exists=b.db.prepare("SELECT 1 FROM posts WHERE scope='local' AND day=? AND kind='vision-specialist' AND evidence=?")
  if(current.every(r=>exists.get(day,r.hash)))return
  b.transaction(()=>{
   for(const r of current){
    const thread='vision/'+day+'/'+r.id
    const author='I-'+r.id.slice(1)
    const key=b.send(thread,'competition',author,'I','vision-specialist',r.proposal.hypothesis,
     {configuration:r.proposal.choice,falsifier:r.proposal.falsifier,focus:r.proposal.focus,recorded:r.recorded,
      validation:r.validation,selected:r.picks.length,liveEnabled:false},'',r.hash)
    b.send(thread,'memory',author,'I-'+r.recipient.slice(1),'vision-peer-question',r.proposal.question,
     {available:'next round'},key,r.hash)
   }
  })
 }finally{b.close()}
}
function summarize(s,records,stats,base=root){
 const {day,source,count,recorded,parent}=s
 const baseline=parent.winners.map((i,j)=>parent.recipes[i].validation[j])
 const agents=ids.map(id=>{
  const folder=path.join(base,'rounds',day,id)
  const status=optional(path.join(folder,'status.json')),training=optional(path.join(folder,'training.json'))
  const history=records.filter(r=>r.id===id)
  const current=history.find(r=>r.day===day)
  const metric=stats.filter(r=>r.id===id)
  const unavailable=hardStop.includes(status?.error)||status?.state==='failed'&&status.attempts>=2||training?.state==='failed'&&training.attempts>=2
  return {id,name:roles[id].name,state:current?'issued':training?.state||status?.state||'waiting',unavailable:!!unavailable,
   error:status?.error||null,attempts:status?.attempts||0,trainingAttempts:training?.attempts||0,rounds:history.length,
   current:current?{choice:current.proposal.choice,focus:current.proposal.focus,proposal:current.proposal,
    recipient:current.recipient,validation:current.validation,replay:current.replay,
    validationDelta:current.validation.map((x,j)=>x-baseline[j]),recorded:current.recorded,hash:current.hash,
    selected:current.picks.length}:null,stats:metric}
 })
 const issued=agents.filter(a=>a.current).length,complete=issued===ids.length
 const remaining=agents.filter(a=>!a.current)
 const blocked=!complete&&(!clock(day,new Date())||remaining.every(a=>a.unavailable)||remaining.some(a=>hardStop.includes(a.error)))
 return {day,source,recorded,universe:count,round:s.round,updated:new Date().toISOString(),issued,total:ids.length,complete,
  blocked,manager:'V1-I',supervisor:'V1-H',validator:'V1-K',liveEnabled:false,heads,baseline,agents}
}
function publish(s,records,stats,base=root,board=true){
 const report=summarize(s,records,stats,base)
 for(const a of report.agents){
  const own=records.filter(r=>r.id===a.id)
  const history=own.map(({day,model,proposal,hash,recipient,validation,replay})=>({day,model,proposal,hash,recipient,validation,replay}))
  const incoming=records.filter(r=>r.recipient===a.id).map(r=>({day:r.day,from:r.id,question:r.proposal.question}))
  write(path.join(base,'memory',a.id+'.json'),{id:a.id,manager:'I',history,incoming,scorecard:a.stats,liveEnabled:false})
 }
 if(board)publishBoard(s.day,records,path.join(__dirname,'../../board/work/board.sqlite'))
 const file=path.join(base,'report.html'),temp=file+'.'+process.pid+'.tmp'
 fs.writeFileSync(temp,require('./render.cjs').render(report))
 fs.renameSync(temp,file)
 write(path.join(base,'report.json'),report)
 return report
}
// The parent sees prior specialist results only. Today's children must not
// influence today's independent role or any live prediction.
function feedback(day,base=root){
 const folder=path.join(base,'rounds')
 if(!fs.existsSync(folder))return null
 const earlier=fs.readdirSync(folder).filter(x=>/^20\d\d-\d\d-\d\d$/.test(x)&&x<day).sort()
 if(!earlier.length)return null
 const result=[]
 for(const id of ids){
  const recent=earlier.slice(-6).reverse().map(d=>optional(path.join(folder,d,id,'record.json'))).find(Boolean)
  if(!recent)continue
  const {hash,...body}=recent
  if(recent.id!==id||recent.day>=day||recent.liveEnabled!==false||require('../../organization/validation.cjs').digest(body)!==hash)throw Error('Changed specialist handoff')
  result.push({id,day:recent.day,choice:recent.proposal.choice,validation:recent.validation,lesson:recent.proposal.lesson,nextIdea:recent.proposal.nextIdea})
 }
 return result.length?result:null
}
module.exports={summarize,publish,publishBoard,feedback}
if(require.main===module){
 const s=snapshot(),records=audit(root,s.day)
 const r=publish(s,records,forward(records,s.day))
 console.log(s.day,r.issued,'of',r.total)
}

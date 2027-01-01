'use strict'
// O keeps a compact task per owner and review batch. Every failure remains
// individually addressable, including the ones outside the example sample.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {digest}=require('../organization/validation.cjs')
const {next}=require('../calendar.cjs')
const work=path.join(__dirname,'work')
function open(db){
 return db.prepare('SELECT b.* FROM batches b LEFT JOIN answers a ON a.task=b.task WHERE a.task IS NULL ORDER BY b.lastId').all()
}
function assign(db,day){
 const groups=db.prepare(`SELECT owner,min(id) firstId,max(id) lastId,count(*) count FROM misses m
 WHERE id>coalesce((SELECT max(lastId) FROM batches b WHERE b.owner=m.owner),0) GROUP BY owner`).all()
 for(const {owner,firstId,lastId,count} of groups){
  const where=' FROM misses WHERE owner=? AND id BETWEEN ? AND ?'
  const args=[owner,firstId,lastId]
  const reasons=db.prepare('SELECT source,reason,experiment,count(*) n'+where+' GROUP BY source,reason,experiment ORDER BY n DESC').all(...args)
  const examples=db.prepare('SELECT source,symbol,category,method,direction,origin,due,best,shortfall,level,reason'+where+
    " ORDER BY (source='monitor') DESC,due DESC,(reason='obstacle') DESC,id LIMIT 5").all(...args)
  const report={owner,firstId,lastId,count,issued:day,reasons,examples}
  db.prepare('INSERT INTO batches VALUES(?,?,?,?,?,?)').run(owner,firstId,lastId,day,digest(report),JSON.stringify(report))
 }
}
function packet(task){
 const r=JSON.parse(task.data)
 assert(digest(r)===task.task&&r.owner===task.owner)
 // Preserve B and D's blind design brief. They receive research topics only.
 const detail=['B','D'].includes(task.owner)?{topics:[...new Set(r.reasons.map(x=>x.experiment))]}:
  {count:r.count,reasons:r.reasons.slice(0,10),examples:r.examples}
 return {task:task.task,owner:task.owner,issued:task.issued,...detail}
}
function answer(db,record,input){
 const p=record.proposal
 if(!p.failureTask)return
 const task=db.prepare('SELECT * FROM batches WHERE task=?').get(p.failureTask)
 assert(task&&task.owner===record.id&&task.issued<=record.day,'Wrong investigation owner or date')
 assert.deepEqual(input.failureReview,packet(task),'Mismatched failure review')
 assert.equal(record.inputHash,digest(input))
 const {hash,...body}=record
 assert.equal(hash,digest(body))
 require('../brains/llm.cjs').validate(record.id,input.role,p,input)
 const response={day:record.day,analysis:p.failureAnalysis,experiment:p.failureExperiment,test:p.failureTest,lesson:p.lesson}
 db.prepare('INSERT OR IGNORE INTO answers VALUES(?,?,?)').run(task.task,hash,JSON.stringify(response))
}
function send(db,board,day){
 const requests=db.prepare('SELECT b.*,a.response,a.record FROM batches b LEFT JOIN answers a ON a.task=b.task').all()
 for(const b of requests){
  const thread='investigate/'+b.task
  const id=board.db.prepare("SELECT id FROM posts WHERE scope=? AND thread=? AND kind='request'").get(board.scope,thread)?.id||
   board.send(thread,'failures','L',b.owner,'request','Investigate assigned misses and specify a falsifiable experiment',packet(b),'',b.task)
  const kind=b.response?'complete':day>next(b.issued)?'escalated':null
  if(!kind||board.db.prepare('SELECT 1 FROM posts WHERE parent=? AND kind=?').get(id,kind))continue
  if(b.response)board.send(thread,'memory',b.owner,'L',kind,'Owner investigation and test recorded',JSON.parse(b.response),id,b.record)
  else board.send(thread,'supervision','O',b.owner==='H'?'O':'H',kind,'Outstanding failure investigation',{owner:b.owner,task:b.task},id,b.task)
 }
}
function inbox(owner,day,dir=work){
 const file=path.join(dir,'inbox.json')
 if(!fs.existsSync(file))return null
 const task=JSON.parse(fs.readFileSync(file))[owner]
 if(!task||task.issued>day)return null
 assert(task.owner===owner&&/^[a-f0-9]{64}$/.test(task.task))
 return task
}
function learning(db){
 const last=db.prepare(`SELECT m.id,m.origin,m.due,m.experiment,a.response,a.record
 FROM misses m LEFT JOIN batches b ON b.owner=m.owner AND m.id BETWEEN b.firstId AND b.lastId
 LEFT JOIN answers a ON a.task=b.task
 WHERE symbol=? AND category=? AND method=? AND direction=? AND m.owner=?
 AND (source=? OR (source='replay' AND ? IN ('scanner','monitor'))) AND due<=?
 ORDER BY due DESC,m.id DESC LIMIT 1`)
 return r=>{
  const lesson=last.get(r.symbol,r.category,r.method,r.direction,r.owner,r.source,r.source,r.origin)
  if(!lesson)return null
  const {id,origin,due,experiment,record,response}=lesson
  const proposal=response&&JSON.parse(response)
  // An owner's proposed experiment can only affect later paper decisions.
  if(proposal&&proposal.day<r.origin)return {id,origin,due,experiment:proposal.experiment,record}
  return {id,origin,due,experiment}
 }
}
module.exports={work,assign,packet,answer,open,send,inbox,learning}

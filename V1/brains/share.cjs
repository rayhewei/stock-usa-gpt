'use strict'
const assert=require('node:assert/strict')
const path=require('node:path')
const {Board}=require('../board/store.cjs')
const {inboxLimit}=require('./research.cjs')
const {replyKey}=require('./knowledge.cjs')

// Only audited, same-close paper records enter the local discussion. The
// proposal hash is the stable evidence reference, independent of future scores.
function share(s,reviewed,filename=path.join(__dirname,'../board/work/board.sqlite')){
 const {day,board,issue}=s
 assert(board.scope==='local'&&board.stage==='frozen'&&board.day===day,'Unfrozen or nonlocal board')
 const records=reviewed.map(x=>x.record)
 const current=records.filter(r=>r.day===day)
 if(!current.length)return 0
 const b=new Board(filename,'local',day)
 try{
  // H also updates this database on a timer. Re-rendering an already
  // published round should not contend with H for a write transaction.
  b.db.exec('PRAGMA busy_timeout=60000')
  const posted=b.db.prepare("SELECT author,kind,evidence FROM posts WHERE scope='local' AND day=? AND kind LIKE 'brain-%'").all(day)
  const complete=current.every(r=>{
   const p=r.proposal
   assert(r.liveEnabled===false&&r.source===issue.hash&&r.hash&&p.agent===r.id,'Unverified brain source')
   const entries=posted.filter(post=>post.evidence===r.hash&&post.author===r.id)
   return entries.some(x=>x.kind==='brain-hypothesis')&&entries.some(x=>x.kind==='brain-question')&&
    entries.filter(x=>['brain-answer','brain-deferred'].includes(x.kind)).length===Object.keys(p).filter(k=>k.startsWith('reply_')).length
  })
  if(complete)return 0
  return b.transaction(()=>{
   const before=b.db.prepare('SELECT count(*) AS n FROM posts WHERE scope=? AND day=?')
   const count=()=>before.get('local',day).n
   const initial=count()
   const find=b.db.prepare("SELECT id,thread FROM posts WHERE scope='local' AND kind='brain-question' AND day=? AND author=? AND recipient=? AND evidence=?")
   for(const r of current){
    const p=r.proposal
    assert(r.liveEnabled===false&&r.source===issue.hash&&r.hash&&p.agent===r.id,'Unverified brain source')
    const thread='brains/'+day+'/'+r.id+'/'+p.category
    const id=b.send(thread,'findings',r.id,'all','brain-hypothesis',p.hypothesis,
     {model:r.model,source:r.source,recorded:r.recorded,observation:p.observation,
      experiment:p.experiment,category:p.category,relation:p.relation,threshold:p.threshold,
      falsifier:p.falsifier,trial:r.trial.summary,liveEnabled:false},'',r.hash)
    b.send(thread,'requests',r.id,p.recipient,'brain-question',p.question,{fromProposal:id},id,r.hash)
    const responses=Object.keys(p).filter(k=>k.startsWith('reply_'))
    if(responses.length){
     for(const key of responses){
      const request=records.find(x=>x.day<day&&x.proposal.recipient===r.id&&replyKey(x.hash)===key)
      assert(request,'No matching research question')
      const q=find.get(request.day,request.id,r.id,request.hash)
      assert(q,'Missing board question')
      b.send(q.thread,'memory',r.id,request.id,p[key].startsWith('ANSWER ')?'brain-answer':'brain-deferred',
       p[key],{relatedProposal:id,questionDay:request.day},q.id,r.hash)
     }
     continue
    }
    // The input can include a question from every peer. Link only new ones
    // and never claim a lesson resolves a task or endorses a forecast.
    const incoming=records.filter(x=>x.day<day&&x.proposal.recipient===r.id).slice(-inboxLimit)
    const last=records.findLast(x=>x.id===r.id&&x.day<day)
    for(const x of incoming){
     if(last&&x.day<last.day)continue
     const q=find.get(x.day,x.id,r.id,x.hash)
     if(q)b.send(q.thread,'memory',r.id,x.id,'brain-lesson',p.lesson,
      {relatedProposal:id,questionDay:x.day},q.id,r.hash)
    }
   }
   return count()-initial
  })
 }finally{b.close()}
}
module.exports={share}

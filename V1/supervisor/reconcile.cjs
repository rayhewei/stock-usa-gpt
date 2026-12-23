'use strict'
const reviewers=['M','L','N']
function reconcile(posts){
 const assigned=posts.filter(p=>p.kind==='assignment'&&p.author==='H'&&p.recipient==='J')
 const replies=new Map()
 for(const p of posts){
  if(!p.parent)continue
  if(!replies.has(p.parent))replies.set(p.parent,[])
  replies.get(p.parent).push(p)
 }
 const exceptions=[]
 for(const a of assigned)for(const id of reviewers){
  const requests=(replies.get(a.id)||[]).filter(p=>p.kind==='request'&&p.recipient===id)
  let reason=''
  const valid=(p,from,to)=>p.thread===a.thread&&p.author===from&&p.recipient===to&&p.evidence===a.evidence
  if(requests.length!==1)reason=requests.length?'duplicate request':'missing request'
  else{
   const q=requests[0],children=replies.get(q.id)||[]
   const ack=children.filter(p=>p.kind==='ack'),done=children.filter(p=>p.kind==='complete')
   if(!valid(q,'J',id))reason='misrouted request'
   else if(ack.length!==1||!valid(ack[0],id,'J'))reason='invalid acknowledgement'
   else if(done.length!==1)reason=done.length?'duplicate reply':'missing reply'
   else if(!valid(done[0],id,'J'))reason='misrouted reply'
  }
  if(reason)exceptions.push({owner:id,thread:a.thread,reason,assignment:a.id})
 }
 return {assignments:assigned.length,expected:assigned.length*3,exceptions}
}
function faultTest(posts){
 const baseline=reconcile(posts)
 if(baseline.exceptions.length||baseline.expected<30)return {status:'insufficient clean reviews'}
 const trial=posts.map(p=>({...p}))
 const expected=[]
 for(const p of trial){
  if(p.kind!=='complete'||!reviewers.includes(p.author)||p.recipient!=='J')continue
  const i=expected.length
  expected.push([p.thread,p.author,i<10?'missing reply':i<20?'duplicate reply':'misrouted reply'].join('/'))
  if(i<10)p.kind='dropped'
  else if(i<20)trial.push({...p,id:'test-'+i})
  else p.thread='wrong/'+i
  if(expected.length===30)break
 }
 const found=reconcile(trial).exceptions.map(p=>[p.thread,p.owner,p.reason].join('/'))
 const matched=expected.filter(x=>found.includes(x)).length
 return {status:matched===30&&found.length===30?'passed':'failed',injected:expected.length,matched,falsePositives:found.length-matched}
}
module.exports={reconcile,faultTest}

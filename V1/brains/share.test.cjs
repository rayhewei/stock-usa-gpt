'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {Board}=require('../board/store.cjs')
const {share}=require('./share.cjs')
const first='2026-12-21',next='2026-12-22'
const snapshot=day=>({day,board:{scope:'local',stage:'frozen',day},issue:{hash:'issue-'+day}})
function result(day,id,recipient){
 return {record:{day,id,source:'issue-'+day,model:'mock',hash:day+id,liveEnabled:false,
  proposal:{agent:id,recipient,hypothesis:'Test trend',question:'What evidence?',lesson:'Await more data',
   experiment:'trend',category:'B',threshold:.3,relation:'above',falsifier:'No lift',observation:'Few signals'},
  trial:{summary:{selected:4},picks:[{symbol:'PRIVATE'}]}},score:{n:0,pending:4}}
}
function temp(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'v1-brains-share-'))
 const filename=path.join(dir,'board.sqlite')
 const board=new Board(filename,'local',first)
 t.after(()=>{board.close();fs.rmSync(dir,{recursive:true,force:true})})
 return {filename,board}
}
test('brain posts are local, stable across score updates, and isolated from live decisions',t=>{
 const {filename,board}=temp(t)
 const a=result(first,'A','B'),b=result(first,'B','A')
 assert.equal(share(snapshot(first),[a,b],filename),4)
 a.score={n:4,hits:2,pending:0}
 assert.equal(share(snapshot(first),[a,b],filename),0)
 const posts=board.today()
 assert.equal(posts.length,4)
 assert.equal(board.today('cloud').length,0)
 assert.deepEqual(board.unanswered(),[])
 assert(!JSON.stringify(posts).includes('PRIVATE'))
 assert(posts.every(p=>['brain-hypothesis','brain-question'].includes(p.kind)))
 for(const p of posts.filter(p=>p.kind==='brain-question')){
  const parent=board.read(p.parent)
  assert.equal(parent.author,p.author)
  assert.equal(parent.thread,p.thread)
  assert.equal(parent.evidence,p.evidence)
 }
})
test('a later lesson references the prior local question once and leaves its original text intact',t=>{
 const {filename,board}=temp(t)
 const a=result(first,'A','B'),b=result(next,'B','C')
 assert.equal(share(snapshot(first),[a,b],filename),2)
 const q=board.today().find(p=>p.kind==='brain-question')
 assert.equal(share(snapshot(next),[a,b],filename),3)
 assert.equal(share(snapshot(next),[a,b],filename),0)
 board.day=next
 const lesson=board.today().find(p=>p.kind==='brain-lesson')
 assert.equal(lesson.parent,q.id)
 assert.equal(lesson.thread,q.thread)
 assert.equal(lesson.recipient,'A')
 assert.equal(lesson.body,b.record.proposal.lesson)
 assert.equal(board.read(q.id).body,a.record.proposal.question)
})
test('reject unfrozen, cloud, mismatched or live records atomically',t=>{
 const {filename,board}=temp(t)
 const s=snapshot(first),a=result(first,'A','B')
 for(const bad of [{scope:'cloud'},{stage:'preview'},{day:next}]){
  assert.throws(()=>share({...s,board:{...s.board,...bad}},[a],filename))
 }
 for(const invalid of [{source:'different'},{liveEnabled:true}]){
  const b=result(first,'B','C')
  Object.assign(b.record,invalid)
  assert.throws(()=>share(s,[a,b],filename))
  assert.equal(board.today().length,0)
 }
})
test('O threads the actual owner response to the original question and distinguishes a deferral',t=>{
 const {filename,board}=temp(t)
 const a=result(first,'A','J'),b=result(first,'B','J'),j=result(next,'J','Q')
 const {replyKey}=require('./knowledge.cjs')
 j.record.proposal[replyKey(a.record.hash)]='ANSWER Use an aligned direction.'
 j.record.proposal[replyKey(b.record.hash)]='DEFER Need mature results.'
 const rows=[a,b,j]
 share(snapshot(first),rows,filename)
 assert.equal(share(snapshot(next),rows,filename),4)
 assert.equal(share(snapshot(next),rows,filename),0)
 board.day=next
 const messages=board.today()
 for(const [recipient,kind] of [['A','brain-answer'],['B','brain-deferred']]){
  const m=messages.find(q=>q.kind===kind)
  assert.equal(m.recipient,recipient)
  assert.equal(board.read(m.parent).author,recipient)
  assert.equal(board.read(m.parent).kind,'brain-question')
 }
})
test('published research can be rechecked while the supervisor holds the write lock',t=>{
 const {filename,board}=temp(t)
 const rows=[result(first,'A','J')]
 assert.equal(share(snapshot(first),rows,filename),2)
 board.transaction(()=>assert.equal(share(snapshot(first),rows,filename),0))
})

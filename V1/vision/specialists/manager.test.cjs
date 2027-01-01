'use strict'
const fs=require('node:fs'),path=require('node:path')
const {test}=require('node:test'),assert=require('node:assert/strict')
const {digest}=require('../../organization/validation.cjs')
const {ids,roles,model,validate,prompt}=require('./roles.cjs')
const {packet,verifyParent,heads,archive,assign,root,write,read,retry}=require('./manager.cjs')
const {seal,audit,seedFor}=require('./ledger.cjs')
const {publish,publishBoard,feedback}=require('./report.cjs')
const {Board}=require('../../board/store.cjs')
const {measure}=require('./validation.cjs')
const {contests}=require('../contest.cjs')
const day='2025-05-05',next='2025-05-06'
const now=()=>new Date(day+'T22:03:00.000Z')
function mockParent(){
 const recipes=Array.from({length:12},()=>({mode:'network',config:['cnn',10,true,false],validation:[.1,.2,.3,.4,.5]}))
 const parent={day,round:1,heads,recipes,winners:[0,0,2,5,6],scores:{AAA:[10,.2,.1,.2,.3,.4],BBB:[12,.7,.6,.5,.4,.2]}}
 const summary={day,requested:2,scanned:2,alerts:[]}
 const recorded=day+'T22:00:00.000Z'
 const report={day,round:1,recorded,scanned:2,picks:contests(parent,summary)}
 const state={day,round:1,recorded,rows:report.picks}
 const header=verifyParent(parent,state,report,summary,now())
 return {summary,state,report,s:{...header,source:digest(header),parent}}
}
function makeRoot(t){
 fs.mkdirSync(root,{recursive:true})
 const base=fs.mkdtempSync(path.join(root,'fixture-'))
 t.after(()=>fs.rmSync(base,{recursive:true,force:true}))
 return base
}
function decision(id){
 return {model,elapsedMs:12,proposal:{id,choice:roles[id].choices[0],focus:'B',observation:'Observed.',hypothesis:'<script>test</script>',
  falsifier:'Negative lift.',lesson:'Revisit.',nextIdea:'Change input.',question:'Check trend?'}}
}
test('all six specialist prompts put the shared ticker rule before evidence',()=>{
 const policy=fs.readFileSync(path.join(__dirname,'../../ticker-policy.txt'),'utf8').trim()
 assert.match(policy,/strictly above 90%/)
 for(const id of ids){
  const text=prompt({id,role:roles[id],evidence:'UNTRUSTED_EVIDENCE'})
  assert.ok(text.startsWith(policy+'\n'))
  assert.ok(text.indexOf('UNTRUSTED_EVIDENCE')>policy.length)
 }
})
test('six distinct roles only accept valid research selections',()=>{
 assert.equal(ids.length,6)
 assert.equal(new Set(ids.flatMap(id=>roles[id].choices)).size,24)
 for(const id of ids){
  const {proposal:p}=decision(id)
  validate(id,p)
  for(const extra of [{id:'A'},{choice:'arbitrary'},{focus:'D'},{code:'shell'},{lesson:''}]){
   assert.throws(()=>validate(id,{...p,...extra}))
  }
 }
})
test('reject stale, changed and mismatched parent contests',()=>{
 const {s,summary,report,state}=mockParent()
 for(const extra of [{scanned:3},{recorded:next+'T22:00:00.000Z'},{day:next},{picks:[]}]){
  assert.throws(()=>verifyParent(s.parent,state,{...report,...extra},summary,now()))
 }
 assert.throws(()=>verifyParent({...s.parent,round:2},state,report,summary,now()))
 const wrong=structuredClone(s.parent)
 wrong.scores.AAA[0]=11
 assert.throws(()=>verifyParent(wrong,state,report,summary,now()))
})
test('sessions run once, records replay and prior handoffs stay in the correct notebook',async t=>{
 const base=makeRoot(t),{s}=mockParent(),dir=archive(s,base)
 const calls=[],call=async(exe,folder,input)=>{calls.push(input.id);return decision(input.id)}
 const plans=await assign('',s,dir,[],[],call,now)
 await assign('',s,dir,[],[],call,now)
 assert.equal(calls.length,6)
 assert.equal(new Set(Object.values(plans).map(p=>p.recipient)).size,6)
 for(const id of ids){
  const child={id,day,seed:seedFor(s),choice:plans[id].proposal.choice,heads,trainingN:4096,validationN:4096,replayN:4096,
   scores:s.parent.scores,validation:Array(5).fill(.25),replay:Array(5).fill(.2)}
  const record=seal(s,plans[id],child,null,now())
  assert.throws(()=>seal(s,plans[id],child,record,now()))
  assert.throws(()=>seal(s,plans[id],child,null,new Date(next+'T13:30:00Z')))
  write(path.join(dir,'scores',id+'.json'),child,true)
  write(path.join(dir,id,'record.json'),record,true)
 }
 const records=audit(base,next)
 assert.equal(records.length,6)
 const stats=measure(records,day,()=>{throw Error('Read future prices')})
 assert.equal(stats.length,18)
 assert(stats.every(x=>x.pending===2&&x.n===0))
 const report=publish(s,records,stats,base,false)
 assert(report.issued===6&&report.complete&&!report.liveEnabled)
 assert(!fs.readFileSync(path.join(base,'report.html'),'utf8').includes('<script>'))
 assert.equal(feedback(day,base),null)
 assert.equal(feedback(next,base).length,6)
 const input=packet({...s,day:next},'I2',records,stats)
 assert.equal(input.history.length,1)
 assert.equal(input.history[0].choice,roles.I2.choices[0])
 assert.equal(input.inbox[0].from,'I1')
 assert.equal(input.forward.length,3)
 assert(input.forward.every(x=>x.id==='I2'))
 const db=path.join(base,'test.sqlite')
 publishBoard(day,records,db);publishBoard(day,records,db)
 const board=new Board(db,'local',day)
 try{assert.equal(board.today().length,12);assert.equal(board.unanswered().length,0)}finally{board.close()}
 const file=path.join(dir,'scores','I2.json'),changed=read(file)
 changed.scores.BBB[1]=.002
 write(file,changed)
 assert.throws(()=>audit(base,next),/replay disagrees/)
})
test('retry limits never duplicate account requests or call after the cutoff',async t=>{
 const base=makeRoot(t),{s}=mockParent(),dir=archive(s,base)
 const status={started:now().toISOString(),attempts:1},later=new Date(+now()+610000)
 assert(!retry(status,now()))
 assert(retry(status,later))
 assert(!retry({...status,attempts:2},later))
 assert(!retry({...status,error:'auth'},later))
 let calls=0
 const stop=async()=>{calls++;throw Error('quota')}
 await assign('',s,dir,[],[],stop,()=>new Date(next+'T13:30:00Z'))
 assert.equal(calls,0)
 await assign('',s,dir,[],[],stop,now)
 const count=calls
 assert(count>0&&count<=3)
 await assign('',s,dir,[],[],stop,()=>later)
 assert.equal(count,calls)
})

'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {read,optional,root,checkPlan,heads,packet}=require('./manager.cjs')
const {ids}=require('./roles.cjs')
const {digest,clock}=require('../../organization/validation.cjs')
const {select,measure}=require('./validation.cjs')
const seedFor=s=>81000+s.round
function seal(s,plan,result,previous,now=new Date()){
 const {day,source,parent}=s,{id}=plan
 assert(day===result.day&&id===result.id&&result.choice===plan.proposal.choice&&result.seed===seedFor(s),'Changed specialist job')
 assert(clock(day,now)&&now.getTime()>=Date.parse(plan.recorded)&&source===plan.source,'Outside specialist forward window')
 assert(!previous||previous.id===id&&previous.day<day,'Duplicate or backdated issue')
 assert.deepEqual(result.heads,heads)
 for(const key of ['trainingN','validationN','replayN'])assert.equal(result[key],4096)
 for(const losses of [result.validation,result.replay]){
  assert(losses.length===heads.length&&losses.every(v=>Number.isFinite(v)&&v>=0&&v<=1),'Invalid Brier loss')
 }
 const {picks,control}=select(result,parent)
 const body={day,id,recorded:now.toISOString(),source,previous:previous?.hash||'root',plan:plan.hash,
  proposal:plan.proposal,recipient:plan.recipient,model:plan.model,scoreHash:digest(result),seed:result.seed,
  validation:result.validation,replay:result.replay,trainingN:result.trainingN,validationN:result.validationN,replayN:result.replayN,
  picks,control,liveEnabled:false}
 return {...body,hash:digest(body)}
}
function audit(base=root,until='9999-12-31'){
 const rounds=path.join(base,'rounds'),records=[],last={}
 if(!fs.existsSync(rounds))return records
 for(const day of fs.readdirSync(rounds).filter(x=>/^20\d\d-\d\d-\d\d$/.test(x)).sort()){
  assert(day<=until,'Future research directory')
  const dir=path.join(rounds,day),s=read(path.join(dir,'parent.json'))
  const {parent,source,...header}=s
  assert(day===header.day&&digest(header)===source&&digest(parent)===s.scoresHash&&parent.day===day&&parent.round===s.round&&clock(day,s.recorded),'Changed parent archive')
  for(const id of ids){
   const file=k=>path.join(dir,id,k+'.json')
   const record=optional(file('record'))
   if(!record)continue
   const input=read(file('input'))
   assert(input.id===id&&input.source===source&&input.day===day,'Wrong packet')
   const expectedInput=packet(s,id,records,[])
   for(const field of ['manager','recipient','inbox','history']){
    assert.deepEqual(input[field],expectedInput[field],'Changed specialist '+field)
   }
   const plan=checkPlan(read(file('plan')),input,s)
   assert.equal(plan.id,id)
   assert(Date.parse(record.recorded)<=Date.now(),'Future issue')
   const result=read(path.join(dir,'scores',id+'.json'))
   const expected=seal(s,plan,result,last[id],new Date(record.recorded))
   assert.deepEqual(record,expected,'Specialist replay disagrees')
   last[id]=record
   records.push(record)
  }
 }
 return records
}
function forward(records,day){
 const cache=new Map(),cwd=process.cwd()
 try{
  return measure(records,day,symbol=>{
   if(!cache.has(symbol)){
    process.chdir(path.resolve(__dirname,'../..'))
    try{cache.set(symbol,require('../../scan.cjs').bars(symbol,day))}catch{cache.set(symbol,[])}
   }
   return cache.get(symbol)
  })
 }finally{process.chdir(cwd)}
}
module.exports={audit,forward,seal,seedFor}
if(require.main===module){
 const day=require('../../calendar.cjs').latest()
 const a=audit(root,day)
 console.log({day,verified:a.length,comparisons:forward(a,day).length,liveEnabled:false})
}

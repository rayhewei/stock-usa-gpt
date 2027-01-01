'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {read,write,optional}=require('../../brains/research.cjs')
const {latest}=require('../../calendar.cjs')
const {clock,digest}=require('../../organization/validation.cjs')
const vision=require('../contest.cjs')
const {ids,roles,decide,validate,model}=require('./roles.cjs')
const root=path.join(__dirname,'work')
const paused=()=>['PAUSE','../PAUSE','../../brains/PAUSE','../../board/PAUSE'].some(f=>fs.existsSync(path.join(__dirname,f)))
const heads=['A+','A-','B+','B-','C']
const hardStop=['auth','quota','model error']
function verifyParent(scores,state,report,summary,now=new Date()){
 const {day,round,recorded}=report
 assert(state&&clock(day,recorded)&&Date.parse(recorded)<=+now&&state.recorded===recorded,'Invalid parent issue time')
 assert(state.day===day&&summary.day===day&&scores.day===day&&scores.round===round&&state.round===round,'Parent date or round mismatch')
 assert(Array.isArray(scores.recipes)&&scores.recipes.length===12&&scores.winners.length===5&&scores.winners.every(i=>Number.isInteger(i)&&scores.recipes[i]),'Incomplete parent contest')
 assert.deepEqual(scores.heads,heads)
 assert.equal(Object.keys(scores.scores).length,report.scanned)
 assert.deepEqual(state.rows.filter(x=>x.origin===day),report.picks)
 assert.deepEqual(vision.contests(scores,summary),report.picks,'Parent decisions changed')
 return {day,round,recorded,count:report.scanned,scoresHash:digest(scores),picksHash:digest(report.picks)}
}
function snapshot(){
 const parent=read(path.join(__dirname,'../work/scores.json'))
 const header=verifyParent(parent,vision.load(),read(path.join(__dirname,'../work/report.json')),read(path.join(__dirname,'../../summary.json')))
 assert(header.day===latest(),'Waiting for latest frozen vision contest')
 return {...header,parent,source:digest(header)}
}
function archive(s,base=root){
 const dir=path.join(base,'rounds',s.day),file=path.join(dir,'parent.json')
 if(!fs.existsSync(file))write(file,s,true)
 const saved=read(file)
 assert.equal(digest(saved),digest(s),'Frozen parent changed')
 return dir
}
function parentBrief(day,folder=path.join(__dirname,'../../brains/work/rounds')){
 if(!fs.existsSync(folder))return null
 const dates=fs.readdirSync(folder).filter(d=>/^20\d\d-\d\d-\d\d$/.test(d)&&d<day).sort().reverse()
 for(const d of dates){
  const record=optional(path.join(folder,d,'I','record.json'))
  if(!record)continue
  const {hash,...body}=record
  assert(body.id==='I'&&d===body.day&&body.liveEnabled===false&&digest(body)===hash&&clock(d,body.recorded),'Invalid V1-I instructions')
  const {category,hypothesis,falsifier,lesson}=body.proposal
  return {day:d,hash,category,hypothesis,falsifier,lesson}
 }
 return null
}
function packet(s,id,all,stats){
 const {parent,day,source}=s
 const previous=all.filter(r=>r.day<day)
 const history=previous.filter(r=>r.id===id).slice(-6).map(r=>({
  day:r.day,choice:r.proposal.choice,focus:r.proposal.focus,lesson:r.proposal.lesson,idea:r.proposal.nextIdea,validation:r.validation}))
 const inbox=previous.filter(r=>r.recipient===id).slice(-3).map(r=>({day:r.day,from:r.id,question:r.proposal.question}))
 const selected=parent.winners.map(i=>parent.recipes[i])
 const leaderboard=selected.map((r,i)=>({head:heads[i],config:r.config,mode:r.mode,loss:r.validation[i]}))
 const recipient=ids[(ids.indexOf(id)+1+(s.round-1)%(ids.length-1))%ids.length]
 const focus=['A','B','C'][(ids.indexOf(id)+s.round-1)%3]
 return {id,day,source,role:roles[id],recipient,manager:{id:'V1-I',round:s.round,universe:s.count,leaderboard,
  suggestedFocus:focus,policy:'Study your family independently. Prefer your suggested focus unless prior evidence warrants changing it.'},
  history,inbox,forward:stats.filter(g=>g.id===id)}
}
function checkPlan(item,input,s){
 const {hash,...body}=item
 assert(hash===digest(body)&&body.day===s.day&&body.id===input.id&&body.source===s.source&&body.inputHash===digest(input),'Changed proposal or evidence')
 assert(body.model===model&&Number.isSafeInteger(body.elapsedMs)&&body.elapsedMs>=0,'Wrong model')
 assert(clock(s.day,body.recorded)&&Date.parse(body.recorded)>=Date.parse(s.recorded)&&Date.parse(body.recorded)<=Date.now(),'Invalid proposal time')
 assert(input.recipient===body.recipient&&body.recipient!==body.id&&ids.includes(body.recipient))
 validate(item.id,item.proposal)
 return item
}
function retry(st,now){
 return !st||(!hardStop.includes(st.error)&&st.attempts<2&&+now-Date.parse(st.started)>=600000)
}
async function assign(exe,s,dir,all,stats,call=decide,now=()=>new Date()){
 const queue=[...ids],plans={}
 const brief=call===decide?parentBrief(s.day):null
 let stopped=ids.some(id=>hardStop.includes(optional(path.join(dir,id,'status.json'))?.error))
 async function worker(){
  while(queue.length){
   const id=queue.shift(),folder=path.join(dir,id)
   const file=name=>path.join(folder,name+'.json')
   const saved=optional(file('plan')),past=optional(file('status')),original=optional(file('input'))
   const expected=packet(s,id,all,stats)
   if(brief)expected.parentBrief=brief
   if(saved){
    assert(original&&original.id===id&&original.day===s.day&&original.source===s.source)
    plans[id]=checkPlan(saved,original,s);continue
   }
   if(stopped||!retry(past,now())||paused()||!clock(s.day,now()))continue
   if(past?.state==='planned')throw Error('Missing saved plan '+id)
   const input=original||expected
   if(!original)write(file('input'),input,true)
   assert.equal(digest(input),past?.inputHash||digest(expected),'Changed specialist input')
   const state={day:s.day,id,started:now().toISOString(),inputHash:digest(input),attempts:1+(past?.attempts||0)}
   write(file('status'),{...state,state:'working'})
   console.log(state.started,id,'specialist session',state.attempts)
   let answer
   try{
    answer=await call(exe,folder,input)
    validate(id,answer.proposal)
   }catch(e){
    const error=[...hardStop,'network','timeout'].includes(e.message)?e.message:'invalid response'
    write(file('status'),{...state,state:'failed',error})
    if(hardStop.includes(error))stopped=true
    console.log(id,error);continue
   }
   if(!clock(s.day,now())||paused())return
   const body={id,day:s.day,recorded:now().toISOString(),source:s.source,inputHash:state.inputHash,recipient:input.recipient,...answer}
   const item=checkPlan({...body,hash:digest(body)},input,s)
   write(file('plan'),item,true)
   write(file('status'),{...state,state:'planned'})
   plans[id]=item
   console.log(id,'selected',item.proposal.choice)
  }
 }
 const results=await Promise.allSettled(Array.from({length:3},worker))
 const err=results.find(x=>x.status==='rejected')
 if(err)throw err.reason
 return plans
}
module.exports={root,read,write,optional,paused,hardStop,verifyParent,snapshot,archive,packet,checkPlan,retry,assign,heads,parentBrief}

'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const {spawnSync}=require('node:child_process')
const {clock,digest}=require('../../organization/validation.cjs')
const {snapshot,read,write,optional,paused}=require('./manager.cjs')
const {ids}=require('./roles.cjs')
const {seedFor,seal}=require('./ledger.cjs')
function fingerprint(filename){
 const h=createHash('sha256'),buf=Buffer.alloc(1024*1024),fd=fs.openSync(filename,'r')
 try{
  let bytes
  while((bytes=fs.readSync(fd,buf,0,buf.length,null)))h.update(buf.subarray(0,bytes))
  return h.digest('hex')
 }finally{fs.closeSync(fd)}
}
function dataRevision(){
 return ['../work/input.json','../work/bars.bin','../model.py','engine.py'].map(file=>fingerprint(path.join(__dirname,file)))
}
function train(s,dir,plans,all,python){
 const current=all.filter(r=>r.day===s.day)
 const unfinished=ids.filter(id=>plans[id]&&!current.some(r=>r.id===id))
 if(!unfinished.length||paused())return
 const seed=seedFor(s),output=path.join(dir,'scores')
 const revision=path.join(dir,'training.json')
 const binding={day:s.day,source:s.source,seed,fingerprints:dataRevision()}
 if(!fs.existsSync(revision))write(revision,binding,true)
 assert.deepEqual(read(revision),binding,'Vision input or engine changed during round')
 const jobs=[]
 for(const id of unfinished){
  const tracker=path.join(dir,id,'training.json')
  const old=optional(tracker)
  if(old)assert.equal(old.plan,plans[id].hash,'Changed plan at training')
  if(fs.existsSync(path.join(output,id+'.json'))){
   assert(old,'Untracked score file')
   continue
  }
  if(old?.state==='issued')throw Error('Issued record missing for '+id)
  if(old?.attempts>=2)continue
  jobs.push({id,choice:plans[id].proposal.choice})
 }
 let error
 if(jobs.length&&!paused()&&clock(s.day,new Date())){
  const request={day:s.day,seed,jobs}
  const filename=path.join(dir,'jobs-'+digest(request).slice(0,16)+'.json')
  if(!fs.existsSync(filename))write(filename,request,true)
  assert.deepEqual(read(filename),request,'Changed job manifest')
  for(const {id} of jobs){
   const tracker=path.join(dir,id,'training.json')
   write(tracker,{state:'training',attempts:1+(optional(tracker)?.attempts||0),plan:plans[id].hash,started:new Date().toISOString()})
  }
  const out=spawnSync(python,['-B','-u',path.join(__dirname,'engine.py'),filename,output],
   {cwd:__dirname,windowsHide:true,encoding:'utf8',timeout:15*60000,maxBuffer:1<<20})
  fs.appendFileSync(path.join(dir,'training.log'),new Date().toISOString()+'\n'+(out.stdout||'')+(out.stderr||''))
  console.log(out.stdout?.trim()||'No completed experiment in this training process')
  if(out.error||out.status!==0)error=Error('Training interrupted. See local training.log')
 }
 if(paused()||!clock(s.day,new Date()))return
 assert.deepEqual(dataRevision(),binding.fingerprints,'Vision data changed during training')
 assert.equal(snapshot().source,s.source,'Vision contest changed during training')
 const failures=[]
 for(const id of unfinished){
  const tracker=path.join(dir,id,'training.json')
  const state=read(tracker),file=path.join(output,id+'.json')
  if(!fs.existsSync(file)){write(tracker,{...state,state:'failed'});continue}
  if(paused()||!clock(s.day,new Date()))break
  try{
   const record=seal(s,plans[id],read(file),all.filter(r=>r.id===id).at(-1))
   write(path.join(dir,id,'record.json'),record,true)
   write(tracker,{...state,state:'issued',hash:record.hash})
   console.log(id,record.picks.length,'frozen paper selections')
  }catch(e){failures.push(id);console.error(id,e.message.slice(0,180))}
 }
 if(failures.length)throw Error('Specialist verification failed for '+failures.join(', '))
 if(error)throw error
}
module.exports={train,fingerprint,dataRevision}

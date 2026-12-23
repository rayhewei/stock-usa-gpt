'use strict'
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {researchInputs}=require('../lab/inputs.cjs')
const {latest}=require('../calendar.cjs')
const {simulate,idOf}=require('../ai-research/sandbox.cjs')
const {encode}=require('../ai-research/evaluate.cjs')
const model=require('../ai-research/seed.json')
function load(){
 const day=latest()
 const {data:rows,excluded}=researchInputs(day,64)
 const digest=crypto.createHash('sha256').update(idOf(model))
 for(const [s,r] of rows)digest.update(s).update(JSON.stringify(r))
 return {day,rows,excluded,hash:digest.digest('hex')}
}
async function confirm(data){
 const cache=path.join(__dirname,'cache')
 fs.mkdirSync(cache,{recursive:true})
 const p=path.join(cache,'signals.bin')
 const size=[...data.rows.values()].reduce((a,r)=>a+2*r.length,0)
 let buffer
 if(fs.existsSync(p)){
  const raw=fs.readFileSync(p)
  if(raw.length===size+64&&raw.toString('ascii',0,64)===data.hash)buffer=raw.subarray(64)
 }
 if(!buffer){
  const result=await simulate(model,[...data.rows.values()].map(encode),180000)
  buffer=Buffer.concat(result.map(a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength)))
  fs.writeFileSync(p+'.tmp',Buffer.concat([Buffer.from(data.hash),buffer]))
  fs.renameSync(p+'.tmp',p)
 }
 const map=new Map()
 let offset=0
 for(const [s,rows] of data.rows){
  map.set(s,new Int8Array(buffer.buffer,buffer.byteOffset+offset,2*rows.length))
  offset+=2*rows.length
 }
 return map
}
module.exports={load,confirm}
if(require.main===module)confirm(load()).then(r=>console.log('V1-B reference coverage',r.size))

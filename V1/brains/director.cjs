'use strict'
// A round can use one immutable allocation. Never change an input already
// shown to a role, including after resumption from a failed session.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {digest}=require('../organization/validation.cjs')
const {optional,write,work}=require('./research.cjs')
function load(round,day){
 const v=optional(path.join(round,'director.json'))
 if(!v)return null
 const {hash,...body}=v
 assert(v.day===day&&v.liveEnabled===false&&digest(body)===hash,'Changed director allocation')
 return v
}
function prepare(round,day,root=work){
 const prior=load(round,day)
 if(prior)return prior
 if(root!==work||fs.existsSync(path.join(__dirname,'../director/PAUSE')))return null
 if(fs.existsSync(round)&&fs.readdirSync(round).some(k=>fs.existsSync(path.join(round,k,'input.json'))))return null
 try{
  const report=optional(path.join(__dirname,'../director/work/report.json'))
  if(report?.day!==day||report.liveEnabled!==false||!report.discovered||!report.plan)return null
  const body={day,roles:report.plan.roles,generatedAt:report.generatedAt,liveEnabled:false}
  write(path.join(round,'director.json'),{...body,hash:digest(body)},true)
 }catch{console.warn('V1-T plan unavailable. Retaining independent V1-Q assignments.')}
 return load(round,day)
}
module.exports={load,prepare}

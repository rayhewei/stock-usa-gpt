'use strict'
const {snapshot,archive,root,paused,assign}=require('./manager.cjs')
const {clock}=require('../../organization/validation.cjs')
const {audit,forward}=require('./ledger.cjs')
async function main(exe,python,mode){
 if(paused())return
 // Never retrain or reissue a frozen parent from the previous universe.
 const {minimum,minimumVolume}=require('../../universe.cjs')
 const input=require('../work/input.json')
 if(input.minimumClose!==minimum||input.minimumVolume!==minimumVolume){
  console.log('Waiting for a vision round screened by price and volume')
  return
 }
 require('../../pretrain/inputs.cjs').validateInput(input)
 const s=snapshot(),dir=archive(s)
 const all=audit(root,s.day),prior=all.filter(r=>r.day<s.day)
 const plans=clock(s.day,new Date())?await assign(exe,s,dir,prior,forward(prior,s.day)):{}
 if(mode==='plan'){console.log('Plans saved',Object.keys(plans).length);return}
 if(paused())return
 try{
  if(clock(s.day,new Date()))require('./train.cjs').train(s,dir,plans,all,python)
 }finally{
  const issued=audit(root,s.day)
  const report=require('./report.cjs').publish(s,issued,forward(issued,s.day))
  console.log(report.day,report.issued,'of six verified')
 }
}
module.exports={main}
if(require.main===module)main(...process.argv.slice(2)).catch(e=>{console.error(String(e.message).slice(0,240));process.exitCode=1})

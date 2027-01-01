'use strict'
// Read the existing GitHub monitor without giving the paper process any
// credentials, branch write access, alert receipts or notification authority.
const fs=require('node:fs'),path=require('node:path'),z=require('node:zlib'),assert=require('node:assert/strict')
const {latest}=require('../calendar.cjs')
const {validCall}=require('./cases.cjs')
const {work}=require('./assign.cjs')
const file=path.join(work,'cloud-monitor.json.gz')
function validate(bytes,day){
 const ledger=JSON.parse(z.gunzipSync(bytes,{maxOutputLength:64*1024*1024}))
 assert(ledger.day===day&&Array.isArray(ledger.entries),'Waiting for matching GitHub close')
 for(const e of ledger.entries){
  const [symbol,method,side]=e.id.split('/')
  assert(symbol===e.symbol&&/^[A-Z]+(?:[.-][A-Z]+)*$/.test(symbol)&&/^[A-Za-z0-9_-]+$/.test(method))
  assert(e.origin<=day&&side===(e.direction===1?'bull':'bear')&&validCall({...e,owner:'A',method}))
 }
 return ledger
}
function store(bytes,day){
 const ledger=validate(bytes,day)
 fs.mkdirSync(work,{recursive:true})
 const temp=file+'.'+process.pid+'.tmp'
 fs.writeFileSync(temp,bytes);fs.renameSync(temp,file)
 return ledger.entries.length
}
async function sync(){
 const day=latest()
 if(fs.existsSync(file)){
  try{validate(fs.readFileSync(file),day);return}catch{}
 }
 const url='https://raw.githubusercontent.com/rayhewei/stock-usa-gpt/refs/heads/codex/v1-h-monitor/monitor.json.gz'
 const response=await fetch(url,{signal:AbortSignal.timeout(12000)})
 if(!response.ok)throw Error('GitHub monitor HTTP '+response.status)
 console.log(day,store(Buffer.from(await response.arrayBuffer()),day),'GitHub monitor decisions')
}
if(require.main===module)sync().catch(e=>{console.error(e.message);process.exitCode=1})
module.exports={validate,store}

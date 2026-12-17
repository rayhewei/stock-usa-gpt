'use strict'
const {createHash}=require('node:crypto')
const {Worker,isMainThread,workerData,parentPort}=require('node:worker_threads')
const idOf=p=>createHash('sha256').update(p.body.trim()).digest('hex').slice(0,24)
function validate(p){
 if(!p||Object.keys(p).sort().join(',')!=='body,family,hypothesis,risk'||Object.values(p).some(x=>typeof x!=='string'||!x.trim()))throw Error('Invalid proposal schema')
 if(!/^[a-zA-Z0-9 -]{1,90}$/.test(p.family)||p.hypothesis.length>600||p.risk.length>600||p.body.length>10000||/https?:|xox[bap]-|sk-[a-zA-Z0-9]{12}/i.test(JSON.stringify(p)))throw Error('Proposal text rejected')
 const s=p.body
 if(!/^[\s()a-zA-Z0-9_.$+\-]+$/.test(s)||/\b(memory|table|global|import|export|module|func|data|elem|start|tag|type|ref|call_indirect)\b|\.(load|store|atomic)|\bcall\s+(?!\$bar\b)/.test(s))throw Error('Unsupported WebAssembly instructions')
 let depth=0
 for(const c of s){if(c==='(')depth++;if(c===')')depth--;if(depth<0||depth>100)throw Error('Invalid nesting')}
 if(depth)throw Error('Unbalanced expression')
}
async function compile(p){
 validate(p)
 const wabt=await require('./vendor/package/index.js')()
 const wat='(module (import "env" "memory" (memory 1 1)) (func $bar (param $lag i32) (param $field i32) (result f64) (if (i32.or (i32.gt_u (local.get $lag) (i32.const 63)) (i32.gt_u (local.get $field) (i32.const 4))) (then unreachable)) (f64.load (i32.mul (i32.const 8) (i32.add (i32.mul (local.get $lag) (i32.const 5)) (local.get $field))))) (func (export "signal") (param $h i32) (result i32) '+p.body+'))'
 const w=wabt.parseWat('strategy.wat',wat)
 try{w.resolveNames();w.validate();return new WebAssembly.Module(w.toBinary({}).buffer)}finally{w.destroy()}
}
async function execute(p,sets){
 const mod=await compile(p)
 const memory=new WebAssembly.Memory({initial:1,maximum:1})
 const {signal}=new WebAssembly.Instance(mod,{env:{memory}}).exports
 const buf=new Float64Array(memory.buffer,0,320)
 return sets.map(rows=>{
  const result=new Int8Array(rows.length/5*2)
  buf.fill(0)
  for(let i=0;i<rows.length;i+=5){
   buf.copyWithin(5,0,315)
   buf.set(rows.subarray(i,i+5))
   if(i<315)continue
   for(let j=0;j<2;j++){
    const d=signal(j?10:5)
    if(![-1,0,1].includes(d))throw Error('Invalid direction')
    result[2*i/5+j]=d
   }
  }
  return result
 })
}
function simulate(p,sets,ms=60000){
 validate(p)
 return new Promise((resolve,reject)=>{
  const w=new Worker(__filename,{workerData:{p,sets},env:{},resourceLimits:{maxOldGenerationSizeMb:192,stackSizeMb:4}})
  const timer=setTimeout(()=>{reject(Error('Execution timeout'));w.terminate()},ms)
  w.once('message',resolve);w.once('error',reject)
  w.once('exit',()=>{clearTimeout(timer);reject(Error('Worker exited'))})
 })
}
if(!isMainThread)execute(workerData.p,workerData.sets).then(x=>parentPort.postMessage(x))
module.exports={validate,simulate,idOf}

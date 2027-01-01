'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const {prepare,validateInput}=require('./inputs.cjs')
const {latest}=require('../calendar.cjs')

test('model inputs screen symbols at the latest close and retain full histories',t=>{
 const root=fs.mkdtempSync(path.join(__dirname,'v1-model-input-'))
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 const day=latest(),symbols=Array.from({length:9},(_,i)=>'T'+i)
 const scope={symbols:[...symbols,'CHANGED'],requested:10,missing:[]}
 const bar=(date,close)=>({date,open:close,high:close,low:close,close,volume:5})
 const bars=s=>[bar('2015-01-02',1),{...bar(day,s==='CHANGED'?3:3.001),volume:100001}]
 const input=prepare(root,2,['T0'],{scope,bars})
 assert.deepEqual(input.included.map(([s])=>s),symbols)
 assert.equal(input.closes.T0,3.001)
 assert.equal(input.minimumClose,3)
 assert.equal(input.minimumVolume,100000)
 assert.equal(input.volumes.T0,100001)
 const binary=path.join(root,'work','bars.bin')
 const raw=fs.readFileSync(binary)
 assert.equal(raw.length,9*2*48)
 assert.equal(raw.readDoubleLE(32),1)
 assert.equal(raw.readDoubleLE(80),3.001)
 assert.equal(raw.readDoubleLE(40),5)
 assert.equal(raw.readDoubleLE(88),100001)
 const fresh={...scope,day,closes:new Map(Object.entries(input.closes)),volumes:new Map(Object.entries(input.volumes))}
 validateInput(input,fresh)
 assert.throws(()=>validateInput(input,{...fresh,symbols:symbols.slice(1)}),/Ineligible/)
 assert.throws(()=>validateInput({...input,minimumVolume:undefined},fresh),/Stale/)
 for(const volume of [100000,100002,undefined]){
  const volumes=new Map(fresh.volumes).set('T0',volume)
  assert.throws(()=>validateInput(input,{...fresh,volumes}),/Ineligible/)
 }
 assert.throws(()=>prepare(root,2,[],{scope,bars:s=>bars(s).map(b=>({...b,volume:100000}))}),/coverage/)
 assert.throws(()=>prepare(root,2,['CHANGED'],{scope,bars}),/benchmark/)
 assert.throws(()=>prepare(root,2,[],{scope:{...scope,missing:['MISSING'],requested:11},bars}),/coverage/)
 assert.deepEqual(fs.readFileSync(binary),raw)
})

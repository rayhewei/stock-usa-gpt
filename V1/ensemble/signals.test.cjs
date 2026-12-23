'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {build}=require('./signals.cjs')
const {next}=require('../calendar.cjs')
let date='2023-01-03'
const rows=Array.from({length:125},(_,i)=>({
 date:date=next(date),open:100+i,close:101+i,high:101+i,low:100+i,volume:100
}))
Object.assign(rows[120],{close:223,high:223,volume:10000})
const data=n=>new Map(['ONE','TWO','THREE','FOUR'].map(s=>[s,rows.slice(0,n)]))
const trend=side=>({category:'A',id:'trend'+side,rule:{a:0,min:1,b:1,confirm:1,align:1,g:11,above:1,cut:1,side}})
const motif={name:'example',direction:1,sequence:['body>=50%','higher high'],misses:0}
const ref={category:'A',id:'motif/example/bull/A'}
const plain={category:'A',id:'daily/Bullish Marubozu/bull/plain'}
const model={id:'wasm',p:{family:'test',risk:'test',hypothesis:'test',body:'(if (result i32) (i32.eq (local.get $h) (i32.const 5)) (then (i32.const 1)) (else (i32.const -1)))'},
 history:['A','B','C'].map(category=>({category,admitted:true}))}
const states={
 A:{cohort:[trend(1),trend(-1)]},
 B:{candidates:[model,{...model,id:'old',archived:true},{...model,id:'error',error:'invalid'},{...model,id:'unadmitted',history:[]}],
 ledger:{stats:[{category:'B',id:model.id,status:'retired'}]}},
 C:{cohort:[ref],held:[motif]},
 D:{cohort:[{category:'B',id:'rise',rule:{direction:-1,conditions:[{field:'ret120',op:'>=',value:100}]}}]}
}

test('admitted B votes survive pooled retirement while failed and archived models stay excluded',async()=>{
 const output=await build(states,data(121))
 assert.equal(output.size,4)
 for(const row of output.values()){
  assert.deepEqual(row.A[119],[null,null,null,null])
  assert.deepEqual(row.A[120],[2,1,1,0])
  assert.deepEqual(row.C[120],[0,1,0,0])
  assert.deepEqual(row.B[120],[0,-1,0,-1])
  assert.deepEqual(row.dependent,{A:true,B:false,C:false})
  assert.deepEqual(row.details.A.map(r=>r.direction),[1,-1,1,1])
  assert.deepEqual(row.details.B.map(r=>r.id),['wasm','rise'])
 }
 const future=await build(states,data(125))
 for(const [s,row] of output)for(const c of ['A','B','C'])assert.deepEqual(future.get(s)[c].slice(0,121),row[c])
})

test('independent confirmation, absent engines, explicit abstention and short inputs',async()=>{
 const partial={A:{cohort:[{...trend(1),rule:{...trend(1).rule,min:90}}]},C:{...states.C,cohort:[ref,plain]}}
 const row=(await build(partial,data(121))).get('ONE')
 assert.deepEqual(row.A.at(-1),[0,null,1,null])
 assert.equal(row.details.A[0].direction,0)
 assert.equal(row.dependent.A,false)
 assert.equal(row.details.A.at(-1).direction,1)
 const short=(await build(partial,data(120))).get('ONE')
 assert.deepEqual(short.A.at(-1),[null,null,null,null])
 assert.ok(short.details.A.every(r=>r.direction===null))
})
test('current exclusions are per engine and absent benchmark values stay unavailable',async()=>{
 const D={excluded:['FOUR','QQQ'],cohort:[{category:'A',id:'market',rule:{direction:1,conditions:[{field:'qqq20',op:'>=',value:-100}]}}]}
 const inputs=data(122)
 inputs.set('QQQ',rows.slice(0,122))
 const out=await build({A:{...states.A,excluded:{ONE:'missing'}},B:{...states.B,excluded:['TWO']},C:{...states.C,excluded:['THREE']},D},inputs)
 for(const [i,s] of [...data(122).keys()].entries()){
  const row=out.get(s)
  assert.equal(row.A.at(-1)[i],null)
  assert.deepEqual(row.A.at(-2),[2,1,1,1])
  assert.equal(row.A.at(-1)[3],null)
  assert.equal(row.details.A.at(-1).direction,null)
 }
})

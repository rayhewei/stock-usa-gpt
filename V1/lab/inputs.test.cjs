'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {researchInputs,settlementRows}=require('./inputs.cjs')
const {advance}=require('./forward.cjs')
const {issue,empty}=require('../ensemble/ledger.cjs')
const {next}=require('../calendar.cjs')
const day='2026-03-02'

test('research loads only current members, preserves older cheap bars, and charges missing data to coverage',()=>{
 const symbols=[...'ABCDEFGHI']
 const screen={symbols,below:['LOW'],missing:['NA'],requested:10}
 const calls=[]
 const rows=[{date:'2026-02-27',close:1,volume:5},{date:day,close:3.01,volume:100001}]
 const {data,excluded,requested}=researchInputs(day,2,screen,s=>{calls.push(s);return rows})
 assert.deepEqual(calls,symbols)
 assert.equal(data.size,9)
 assert.equal(requested,10)
 assert.deepEqual(excluded,['NA'])
 assert.equal(data.get('A')[0].close,1)
 for(const change of [{close:3},{close:2.99},{close:NaN},{volume:100000},{volume:99999},{volume:undefined}]){
  assert.throws(()=>researchInputs(day,1,screen,s=>s==='B'?[{...rows[1],...change}]:rows),/8\/10/)
 }
 assert.throws(()=>researchInputs(day,1,screen,s=>s==='B'?rows.slice(0,1):rows),/8\/10/)
})

test('legacy forecasts settle after crossing below the cutoff without reissuing them',()=>{
 const rows=Array.from({length:6},(_,i)=>({date:next(day,i),close:i===5?2:10,high:10,low:i===5?2:10,volume:i===5?100:100001}))
 const pick={id:'test',category:'A',symbol:'X',direction:-1}
 const initial=advance(null,day,new Map([['X',rows.slice(0,1)]]),[pick])
 const data=new Map(),due=next(day,5)
 const settlement=settlementRows(initial.entries,due,data,()=>rows)
 assert.equal(data.size,0)
 const result=advance(initial,due,settlement,[pick])
 assert.equal(result.entries.length,1)
 assert.equal(result.entries[0].status,'win')
})

test('exactly $3 cannot originate either an agent or ensemble forecast',()=>{
 const rows=[3,3.01].map((close,i)=>({symbol:['LOW','HIGH'][i],category:'A',close,volume:100001,
  id:'test',direction:1,regime:'rising',votes:[1,1,0,0]}))
 const data=new Map(rows.map(r=>[r.symbol,[{date:day,close:r.close,volume:r.volume}]]))
 assert.deepEqual(advance(null,day,data,rows).entries.map(r=>r.symbol),['HIGH'])
 const model={predict:()=>({adaptive:1,weighted:1,stack:0})}
 assert.deepEqual(issue(empty(),day,rows,model).issued.map(r=>r.symbol),['HIGH'])
})

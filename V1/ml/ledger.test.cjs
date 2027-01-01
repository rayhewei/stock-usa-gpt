'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const L=require('./ledger.cjs'),{next}=require('../calendar.cjs')
const day='2026-12-17',at=new Date(day+'T22:00Z'),due=next(day,5)
const meta={input:'test',policy:'v1'}
const all={XYZ:Object.fromEntries(L.names.map(k=>[k,[.6,.5,.2,.1,.4]]))}
const control={symbol:'XYZ',category:'A',direction:1,source:'scanner',method:'test',base:100,origin:day,due}
const propose=(e=[])=>L.propose(L.index(e),day,all,[control],{XYZ:100})
function data(){
 const rows=[]
 for(let date=day;date<=due;date=next(date))rows.push({date,open:100,high:105,low:95,close:100,volume:1})
 return rows
}
test('S emits all methods independently and compares only matching controls',()=>{
 const r=propose()
 assert.equal(r.length,25)
 assert.deepEqual(r.at(-1).accept,L.names)
 assert(r.filter(x=>x.category==='C').every(x=>x.direction===0))
 assert.throws(()=>L.propose(L.index([]),day,all,[],{XYZ:3}))
 assert.equal(L.propose(L.index([]),day,all,[],{XYZ:3.01}).length,24)
 assert.equal(L.propose(L.index([]),day,all,[{...control,base:101}],{XYZ:100}).length,24)
 assert.equal(L.propose(L.index([]),day,all,[{...control,direction:-1}],{XYZ:100}).at(-1).accept.length,0)
})
test('late, duplicate, overlapping and modified issues cannot earn credit',()=>{
 const e=[],r=propose()
 assert.throws(()=>L.freeze(e,day,r,meta,new Date('2026-12-18T14:30Z')))
 assert.throws(()=>L.freeze(e,day,[...r,r[0]],meta,at))
 assert(L.freeze(e,day,r,meta,at))
 assert.equal(L.freeze(e,day,r,meta,at),false)
 assert.equal(propose(e).length,0)
 const another=next(day)
 assert.equal(L.propose(L.index(e),another,all,[],{XYZ:100}).length,0)
 e[0].rows[0].base=9
 assert.throws(()=>L.index(e))
})
test('V1-S8 learns only from its own settled ticker and target. C can hit either side',()=>{
 const e=[],r=propose(),bars=data()
 L.freeze(e,day,r,meta,at)
 assert.deepEqual(L.feedback(L.index(e),day).symbols,{})
 const when=new Date(due+'T22:00Z')
 let state=L.settle(e,due,()=>null,when)
 assert.equal(state.missing.length,25)
 assert.deepEqual(L.feedback(state,due).symbols,{})
 bars.at(-1).low=84
 state=L.settle(e,due,()=>bars,when)
 assert.equal(e.length,2)
 assert.equal(L.stats([...state.rows.values()]).filter(s=>s.wins===1).length,12)
 assert.deepEqual(L.feedback(state,due).symbols.XYZ,[{head:0,prob:.6,hit:false},{head:4,prob:.4,hit:true}])
 assert([...state.rows.values()].filter(r=>r.status==='loss').every(r=>r.diagnosis.reason==='opposite'))
 assert.equal(L.settle(e,due,()=>null,when).missing.length,0)
 assert.equal(e.length,2)
})
test('only same-ticker method and direction count, exactly 90% fails',()=>{
 const base=propose()[0]
 const calls=(r,n,w)=>Array.from({length:n},(_,i)=>({...r,status:i<w?'win':'loss'}))
 const totals=L.stats([...calls(base,11,10),...calls({...base,method:'other'},10,9),
   ...calls({...base,symbol:'ABC'},20,0),...calls({...base,direction:-1},10,0)])
 assert.deepEqual(totals.map(r=>r.above90),[true,false,false,false])
})

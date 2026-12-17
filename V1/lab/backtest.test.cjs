const test=require('node:test'),assert=require('node:assert/strict')
const {evaluate}=require('./backtest.cjs')
test('replay cannot change development rank, strict crossing and purge',()=>{
 const rule={id:'always',a:0,min:0,b:0,confirm:0,align:1,side:-1,g:11,above:1,cut:0}
 const rows=Array.from({length:300},(_,i)=>({date:i<200?'2020':i<250?'2024':'2026-01',open:100,close:100,high:111,low:89,volume:100}))
 const run=()=>evaluate(new Map([['X',rows]]),[rule]).tests.find(t=>t.category==='A')
 const a=run()
 assert.equal(a.validation.n,9)
 assert.equal(a.validation.wins,0)
 rows[250].high=150; rows[251].high=150
 const b=run()
 assert.deepEqual(b.validation,a.validation);assert.equal(a.rank,b.rank);assert.equal(b.replay.wins,1)
})

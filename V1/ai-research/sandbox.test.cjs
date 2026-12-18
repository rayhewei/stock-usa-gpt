const test=require('node:test'),assert=require('node:assert/strict')
const {simulate,validate}=require('./sandbox.cjs')
const {score,empty}=require('./evaluate.cjs')
const p=body=>({body,family:'Example',risk:'Test only',hypothesis:'Test only'})
test('no new imports, memory writes, extra exports, or cross-boundary reads',async()=>{
 for(const s of ['(import foo)','(memory.grow (i32.const 1))','(i32.store (i32.const 0) (i32.const 0))','(global.get 0)','(i32.const 0)) (func (export x)'])assert.throws(()=>validate(p(s)))
 await assert.rejects(simulate(p('(drop (call $bar (i32.const 64) (i32.const 0))) (i32.const 1)'),[new Float64Array(320)]))
})
test('timeout stops infinite proposals',async()=>{
 await assert.rejects(simulate(p('(loop $l (br $l)) (i32.const 1)'),[new Float64Array(320)],500),/timeout/)
})
test('cannot claim a score or emit invalid side',async()=>{
 await assert.rejects(simulate(p('(i32.const 20)'),[new Float64Array(320)]),/Invalid direction/)
 assert.throws(()=>validate({...p('(i32.const 1)'),wins:100}))
})
test('future rows cannot change the past',async()=>{
 const r=new Float64Array(500).fill(1),x=r.slice()
 x.fill(-5,425)
 const [a,b]=await simulate(p('(f64.gt (call $bar (i32.const 0) (i32.const 3)) (f64.const 0))'),[r,x])
 assert.deepEqual(a.slice(0,170),b.slice(0,170))
 assert.notEqual(a.at(-1),b.at(-1))
})
test('purged periods, strict crossings, no overlapping windows',()=>{
 const rows=Array.from({length:81},(_,i)=>({date:i<79?'2021':'2022',high:111,low:89,close:100}))
 const s=empty()
 rows[69].high=112; rows[79].high=180
 score(rows,new Int8Array(162).fill(1),0,'2015','2022',s)
 assert.equal(s.n,3);assert.equal(s.wins,1)
})
test('C reuses five-session signals and accepts either side only through day five',()=>{
 const rows=Array.from({length:70},()=>({date:'2021',high:115,low:85,close:100}))
 const signals=new Int8Array(140)
 signals[126]=1
 const tally=()=>{const s=empty();score(rows,signals,2,'2015','2022',s);return s}
 rows[69].high=120
 assert.equal(tally().wins,0)
 rows[68].low=84
 assert.deepEqual(tally(),{n:1,wins:1,opposite:0,bull:1,bullWins:1})
})

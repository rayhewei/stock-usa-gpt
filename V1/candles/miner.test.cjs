'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {generate,scan}=require('./miner.cjs')

test('seeded search is reproducible, serializable and spans lengths 1 to 20',()=>{
 const rules=generate('start',[],48)
 assert.deepEqual(JSON.parse(JSON.stringify(rules)),generate('start',[],48))
 assert.equal(new Set(rules.map(r=>r.length)).size,20)
 const before=JSON.stringify(rules)
 const children=generate('evolve',rules,100)
 assert.equal(JSON.stringify(rules),before)
 assert.deepEqual(children,generate('evolve',rules,100))
 assert.ok(children.some(c=>rules.some(p=>p.direction===-c.direction&&
  JSON.stringify(c.sequence)===JSON.stringify(p.sequence))))
 const all=rules.concat(children)
 assert.equal(new Set(all.map(r=>r.name)).size,148)
 for(const r of all){
  assert.match(r.name,/^Motif-[0-9a-f]{16}$/)
  assert.equal(r.length,r.sequence.length)
  assert.ok(r.length>=1&&r.length<=20)
  assert.ok([1,-1].includes(r.direction))
 }
})

const up={open:100,high:110,low:100,close:109,volume:100}
const down={open:107,high:110,low:100,close:101,volume:200}
const hammer={open:108,high:110,low:100,close:109,volume:150}
const wick={open:101,high:110,low:100,close:102,volume:100}
const rule=(name,sequence,misses=0,direction=1)=>({name,sequence,misses,direction})

test('ordered shapes and relative features trigger on the closing row',()=>{
 const rules=[
  rule('a',['bull body>=25%','volume>prev volume','lower>=35%']),
  rule('b',['body>=50%','open<prev close'],0,-1),
  rule('c',['upper>=35%']),
  rule('d',['range/open>=3%','range>prev range'])
 ]
 assert.deepEqual(scan([up,down,hammer,wick,{...up,high:111}],rules),[
  [],[{name:'b',direction:-1}],[{name:'a',direction:1}],
  [{name:'c',direction:1}],[{name:'d',direction:1}]
 ])
})

test('twenty-bar windows require both ends and cap interior misses',()=>{
 const rules=[rule('x',Array(20).fill('bull body>=25%'),1)]
 const rows=Array(20).fill(up)
 rows[1]=down
 assert.deepEqual(scan(rows,rules).map(a=>a.length),[...Array(19).fill(0),1])
 for(const index of [0,2,19]){
  const copy=rows.slice()
  copy[index]=down
  assert.deepEqual(scan(copy,rules).flat(),[])
 }
})

test('appending future candles cannot affect existing matches',()=>{
 const rules=generate('prefix',[],48)
 const rows=Array.from({length:80},(_,i)=>[hammer,wick,up,down][i%4])
 const result=scan(rows,rules)
 assert.ok(result.flat().length>0)
 for(const n of [0,1,10,19,20,40,79])
  assert.deepEqual(scan(rows.slice(0,n),rules),result.slice(0,n))
})

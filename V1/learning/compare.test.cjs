'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {next}=require('../calendar.cjs')
const {compare}=require('./compare.cjs')

function sample(n=40,keep=20,hits=keep,droppedWins=2){
 let day='2022-01-03'
 return Array.from({length:n},(_,i)=>{
  const origin=day,due=next(day,5)
  day=due
  const win=i<keep?i<hits:i-keep<droppedWins
  return {symbol:'AAA',category:'A',direction:-1,owner:'A',source:'scanner',method:'primary',
   policy:'v1',origin,due,status:win?'win':'loss',
   flags:{magnitude:i<keep,exhaustion:true,levels:false,combined:false,guided:i<keep}}
 })
}
const score=(rows,name='magnitude')=>compare(rows)[0].challengers.find(c=>c.name===name)

test('scores the identical opportunity set and reports missed winners as well as avoided losses',()=>{
 const rows=sample(),before=JSON.stringify(rows)
 const [b]=compare(rows)
 assert.deepEqual([b.n,b.wins,b.precision],[40,22,.55])
 assert.equal(b.challengers.length,5)
 const m=score(rows)
 assert.deepEqual([m.n,m.wins,m.coverage,m.precision,m.missedWinners,m.avoidedLosses],[20,20,.5,1,2,18])
 assert.ok(Math.abs(m.lift-.45)<1e-12)
 assert.equal(m.pValue,231/137846528820) // C(22,20) / C(40,20)
 assert.equal(m.alpha,.005)
 assert.equal(m.eligible,true)
 assert.deepEqual(m.veto,[])
 assert.equal(score(rows,'exhaustion').lift,0)
 assert.equal(score(rows,'exhaustion').eligible,false)
 assert.equal(score(rows,'levels').precision,null)
 assert.equal(score(rows,'levels').eligible,false)
 assert.equal(JSON.stringify(rows),before)
})
test('keeps evidence independent across methods, tickers, owners, directions, categories, sources and policies',()=>{
 const pre=sample()
 const variants=[{method:'weaker'},{symbol:'BBB'},{owner:'B'},{direction:1},
  {category:'C',direction:0},{category:'C'},{source:'monitor'}]
 const losers=variants.flatMap(key=>pre.map(r=>({...r,...key,status:'loss'})))
 const post=sample(80).slice(40).map(r=>({...r,policy:'v2'}))
 const groups=compare([...pre,...losers,...post])
 assert.equal(groups.length,variants.length+2)
 assert.equal(groups[0].challengers[0].eligible,true)
 assert.ok(groups.slice(1).every(g=>g.n===40&&g.wins===0&&!g.challengers.some(c=>c.eligible)))
 assert.equal(groups.at(-1).policy,'v2')
})
test('strictly greater than 90%, at least 20 retained and at least half coverage',()=>{
 const exact=score(sample(40,20,18,0))
 assert.ok(exact.pValue<exact.alpha)
 assert.equal(exact.eligible,false)
 assert.deepEqual(exact.veto,['precision'])
 assert.equal(score(sample(40,20,19,0)).eligible,true)
 assert.ok(score(sample(40,19)).veto.includes('sample'))
 assert.ok(score(sample(80,39)).veto.includes('coverage'))
})
test('a nominal lift with a weak exact test is insufficient, including a two-term tail',()=>{
 const m=score(sample(40,20,19,14))
 assert.ok(m.lift>0&&m.precision>.90)
 // P(X>=19) when choosing 20 of 40 with 33 wins.
 assert.equal(m.pValue,(818809200*7+573166440)/137846528820)
 assert.ok(m.pValue>m.alpha)
 assert.deepEqual(m.veto,['insufficient evidence'])
})
test('uses the current fixed checkpoint only and spends decreasing alpha across looks',()=>{
 const history=sample(80,20,20,2)
 for(const r of history.slice(40))r.flags.magnitude=true
 assert.equal(score(history.slice(0,39)).pValue,null)
 assert.equal(score(history.slice(0,40)).eligible,true)
 const nextLook=score(history.slice(0,41))
 assert.equal(nextLook.eligible,false)
 assert.equal(nextLook.pValue,null)
 assert.ok(nextLook.veto.includes('checkpoint'))
 const final=score(history)
 assert.equal(final.alpha,1/600)
 assert.equal(final.eligible,false)
 assert.ok(final.veto.includes('precision'))
 assert.equal(score(sample(80,40)).eligible,true)
})
test('counts pending and missing separately and missing outcomes veto both accepted and declined calls',()=>{
 const rows=sample(41)
 rows[40].status='pending'
 const [pending]=compare(rows)
 assert.deepEqual([pending.n,pending.pending,pending.missing],[40,1,0])
 assert.equal(pending.challengers[0].eligible,true)
 rows[40].status='missing'
 for(const keep of [false,true]){
  rows[40].flags.magnitude=keep
  const [missing]=compare(rows)
  assert.deepEqual([missing.n,missing.pending,missing.missing],[40,0,1])
  assert.ok(missing.challengers.every(c=>!c.eligible&&c.veto.includes('missing outcomes')))
 }
 const only=score(rows.slice(40))
 assert.deepEqual([only.coverage,only.precision,only.lift,only.pValue],[null,null,null,null])
})
test('checks window chronology and prevents re-entry under a different policy',()=>{
 const [a,b]=sample(2)
 const origin=next(a.origin)
 for(const rows of [[a,a],[b,a],[a,{...a,policy:'v2'}],[a,{...b,origin,due:next(origin,5)}]]){
  assert.throws(()=>compare(rows),/Duplicate, backdated or overlapping/)
 }
 assert.doesNotThrow(()=>compare([a,b])) // due close can originate the next forecast
 assert.doesNotThrow(()=>compare([{...a,category:'B',due:next(a.origin,10)}]))
 for(const change of [{origin:'2022-01-01'},{due:a.origin},{category:'B'},{status:'unknown'},
   {direction:0},{flags:{}},{policy:''},{source:'replay'}]){
  assert.throws(()=>compare([{...a,...change}]))
 }
})

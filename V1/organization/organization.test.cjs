'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const K=require('./validation.cjs'),AI=require('./intelligence.cjs'),{plan,pricePanel}=require('./run.cjs')
const {next}=require('../calendar.cjs')
const day='2026-12-22',recorded='2026-12-23T04:00:00Z',due=next(day,5)
const sources=Object.fromEntries(AI.peers.map(id=>[id,{day,hash:'hash',picks:[]}]))
const r={origin:day,due,symbol:'AXTI',base:100,market:'rising',category:'A',votes:{A:1,B:1},calls:{J:{p:.5,d:1},equal:{p:.5,d:1}}}
const slate={day,recorded,sources,trainedThrough:'',dataHash:'data',policy:'test',requested:100,scanned:99,rows:[r]}
test('K distinguishes the 15-session directional and either-side outcomes from legacy X',()=>{
 const c={...r,category:'C15',due:next(day,15)}
 const d={...c,category:'D',votes:{A:2},calls:{equal:{p:.5,d:2}}}
 K.validate({...slate,rows:[c,d]})
 assert.throws(()=>K.validate({...slate,rows:[{...c,due}]}))
 assert.throws(()=>K.validate({...slate,rows:[{...d,category:'C15'}]}))
 for(const sign of [1,-1]){
  const o=sign===1?{up:.5,down:.49}:{up:.49,down:.5}
  assert.equal(K.won(c,o,sign),true)
  assert.equal(K.won(c,o,-sign),false)
  assert.equal(K.won(d,o,2),true)
  assert.equal(K.won(d,o,-sign),true)
  assert.equal(K.won(d,{up:.499999,down:.499999},2),false)
 }
 assert.equal(K.won({...r,category:'C'},{up:.15,down:.15},2),false)
})
test('new panels enforce both current thresholds and count unknown bars against coverage',()=>{
 const screen={day,symbols:['UP'],below:['DOWN'],missing:[],requested:1,closes:new Map([['UP',3.01],['DOWN',3]]),
  volumes:new Map([['UP',100001],['DOWN',100001]])}
 const read=(symbol,date)=>{
  assert.equal(symbol,'UP')
  return Array.from({length:61},(_,i)=>({date,open:2,close:i===60?3.01:2,volume:i===60?100001:10}))
 }
 const panel=pricePanel(screen,read)
 assert.equal(panel.get('UP').base,3.01)
 assert.equal(panel.size,1)
 assert.throws(()=>pricePanel({...screen,missing:['UNKNOWN'],requested:2},read),/coverage/)
 assert.throws(()=>pricePanel(screen,()=>read('UP','2026-12-21')),/coverage/)
 for(const [close,volume] of [[3,100001],[3.01,100000],[3.01,100002],[3.01,undefined]]){
  assert.throws(()=>pricePanel(screen,()=>[...read('UP',day),{date:day,close,volume}]),/coverage/)
 }
})
test('K enforces the price screen for new votes and can replay older issued votes',()=>{
 for(const base of [8.99,9,9.01]){
  const legacy={...slate,rows:[{...r,base}]}
  K.validate(legacy)
  const screened={...legacy,minCloseExclusive:9}
  if(base>9)K.validate(screened)
  else assert.throws(()=>K.validate(screened))
 }
})
test('K enforces the issue-time volume cutoff while keeping pre-screen slates valid',()=>{
 const screened={...slate,minCloseExclusive:3,minVolumeExclusive:100000}
 for(const [base,volume] of [[3,100001],[3.01,100000],[3.01,undefined]]){
  assert.throws(()=>K.validate({...screened,rows:[{...r,base,volume}]}))
 }
 K.validate({...screened,rows:[{...r,base:3.01,volume:100001}]})
 K.validate(slate)
})
test('K checks market boundaries, future training dates and incomplete coverage',()=>{
 K.validate(slate)
 for(const bad of [{recorded:'2026-12-22T20:59:00Z'},{recorded:'2026-12-23T14:30:00Z'},{scanned:89},{trainedThrough:due},{rows:[r,r]},{rows:[{...r,hit:true}]},{rows:[{...r,due:day}]}])
  assert.throws(()=>K.validate({...slate,...bad}))
})
test('K rejects mutations, duplicate forecasts and premature outcomes',()=>{
 const wrap=(event,prev='root')=>{const body={prev,...event};return {...body,hash:K.digest(body)}}
 const e=wrap({day,kind:'issue',slate})
 assert.equal(K.check([e]).size,1)
 assert.throws(()=>K.check([{...e,day:due}]))
 assert.throws(()=>K.check([e,wrap({day,kind:'issue',slate},e.hash)]))
 const o={origin:day,index:0,up:.12,down:.03,last:.01}
 const settle=d=>wrap({day:d,kind:'settle',outcomes:[o]},e.hash)
 assert.throws(()=>K.check([e,settle(day)]))
 assert.equal(K.history([e,settle(due)],'test').length,1)
 assert.equal(K.history([e,settle(due)],'new').length,0)
})
test('K strictly exceeds barriers and scores direction only for A and B',()=>{
 const o={up:.11,down:.16}
 assert(!K.won(r,o,1));assert(K.won(r,o,-1));assert(K.won({...r,category:'C'},o,1))
 assert(!K.won({...r,category:'C'},{up:.15,down:.15},2))
})
test('J rejects stale prices, stale agents and opposing votes by one agent',()=>{
 const s=structuredClone(sources)
 for(const k of AI.peers)s[k].picks=[{...r,direction:1}]
 s.A.picks.push({...r,direction:-1})
 s.C.day='2026-12-21';s.D.picks[0].base=99
 const rows=AI.panel(day,new Map([['AXTI',{base:100}]]),s,{market:'rising'})
 assert.deepEqual(Object.keys(rows[0].votes),['B','E','F','G','I'])
 assert(AI.combine(rows,AI.knowledge([]),[])[0].calls.J)
})
test('J abstains on opposing votes and adapts to matured misses',()=>{
 const q={...r,votes:{A:1,B:-1}}
 assert(!AI.combine([{...q}],AI.knowledge([]),[])[0].calls.J)
 const done=Array.from({length:40},()=>({r:q,o:{up:0,down:.17,last:-.1}}))
 assert.equal(AI.combine([{...q}],AI.knowledge(done),[])[0].calls.J.d,-1)
 const d=AI.diagnose(done,[])
 assert.equal(d.counts['opposite barrier'],40)
 const n=AI.evolve(day,null,done,d)
 assert.equal(new Set(n.population.map(p=>p.id)).size,4)
 assert.equal(n.focus,'opposite barrier')
})
test('M distinguishes market stress using information available at origin',()=>{
 const rows=Array.from({length:61},(_,i)=>({close:i===60?80:100,open:100,volume:10}))
 const m=AI.regime(new Map([['SPY',AI.features(rows)]]))
 assert(m.stress);assert.equal(m.market,'falling')
})
test('K needs independent horizons, gains, both regimes, no missing and multiplicity control',()=>{
 const done=[]
 let origin='2024-01-02'
 for(let i=0;i<42;i++){
  for(let j=0;j<4;j++)done.push({r:{...r,origin,due:next(origin,5),market:i%2?'rising':'falling',calls:j<2?r.calls:{equal:r.calls.equal}},o:{up:j<2?.13:.03,down:.02}})
  origin=next(origin,5)
 }
 const audit=(rows,m=[])=>K.audit(rows,m,'A','J')
 assert(audit(done).eligible)
 assert(!audit(done,[{category:'A'}]).eligible)
 assert(!audit(done.slice(0,20)).eligible)
 assert(!audit(done.map(x=>({...x,o:{up:.13,down:0}}))).eligible)
 assert(!audit(done.map(x=>({...x,r:{...x.r,origin:day}}))).eligible)
})
test('H waits for late peers then allows a documented partial paper comparison',()=>{
 const s=structuredClone(sources)
 assert.equal(plan(day,s,Date.parse(recorded)),'frozen')
 delete s.G.day
 assert.equal(plan(day,s,Date.parse(recorded)),'preview')
 assert.equal(plan(day,s,Date.parse('2026-12-23T11:15Z')),'frozen')
 assert.equal(plan(day,s,Date.parse('2026-12-23T15:15Z')),'closed')
})

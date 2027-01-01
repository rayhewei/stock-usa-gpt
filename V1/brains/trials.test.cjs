'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {runTrial,describeExperiments}=require('./trials.cjs')
const {next}=require('../calendar.cjs')
const origin='2026-12-22'
const row={symbol:'TEST',category:'A',origin,due:next(origin,5),base:100,trend:.1,
 relativeVolume:1,risk:'normal',stress:false,votes:{A:1,B:1,C:-1},
 calls:{J:{d:1,p:.75},equal:{d:-1,p:.5}}}
const experiment=(name,threshold=.5,relation='above',category='A')=>({experiment:name,category,threshold,relation})

test('bounded proposal vocabulary and strict threshold comparisons',()=>{
 const p=experiment('consensus'),names=describeExperiments()
 assert.equal(Object.keys(names).length,12)
 assert.deepEqual(JSON.parse(JSON.stringify(names)),names)
 names.injected='x'
 for(const bad of [{category:'ALL'},{experiment:'injected'},{experiment:'__proto__'},{relation:'>='},
  ...[Infinity,NaN,null,-1,.5+'',1.1].map(threshold=>({threshold}))]){
  assert.throws(()=>runTrial({...p,...bad},[row]),/Invalid paper/)
 }
 for(const relation of ['above','below']){
  assert.equal(runTrial({...p,relation},[row]).picks.length,0)
  assert.equal(runTrial(experiment('liquidity',.5,relation),[row]).picks.length,0)
 }
 assert.deepEqual(runTrial(p,[]).picks,[])
})
test('one slate only, valid horizon, no leakage or duplicate weighting',()=>{
 const p=experiment('trend')
 assert.throws(()=>runTrial(p,[row,row]),/Duplicate/)
 assert.throws(()=>runTrial(p,[row,{...row,origin:next(origin)}]),/Mixed/)
 for(const bad of [{base:-1},{due:next(origin,6)},{symbol:'../TEST'},{origin:'2026-02-31'},
  {origin:'2026-12-25'},{outcome:{}},{win:true},{settled:origin},{firstUp:origin}]){
  assert.throws(()=>runTrial(p,[{...row,...bad}]))
 }
})
test('preserves J direction, equal fallback and sorted unique results without input mutation',()=>{
 const rows=[row,{...row,symbol:'ABC',calls:{equal:row.calls.equal},trend:-.1},
  {...row,category:'B',due:next(origin,10)}]
 const before=structuredClone(rows)
 const {summary,picks}=runTrial(experiment('trend'),rows)
 assert.equal(summary.selected,2);assert.equal(summary.eligible,2)
 assert.deepEqual(picks.map(r=>[r.symbol,r.direction]),[['ABC',-1],['TEST',1]])
 assert.deepEqual(picks[0],{symbol:'ABC',category:'A',direction:-1,origin,due:row.due,base:100})
 assert.deepEqual(rows,before)
 assert.equal(runTrial(experiment('trend',.5,'above','B'),rows).picks[0].due,next(origin,10))
})
test('C ignores directional hints when selecting a move, including split hints',()=>{
 const a={...row,category:'C',trend:-.2,votes:{F:1,G:-1,I:2}}
 for(const name of ['trend','consensus','disagreement']){
  const r=runTrial(experiment(name,.6,'above','C'),[a])
  assert.equal(r.picks[0].direction,2)
 }
 const abstain=runTrial(experiment('disagreement',.5,'below','C'),[{...a,votes:{I:2}}])
 assert.equal(abstain.summary.missing,1)
})
test('related research sources count once, and missing values cannot trigger a below filter',()=>{
 const a={...row,votes:{E:1,F:1,G:1,C:1,I:1}}
 assert.equal(runTrial(experiment('diversity',.4),[a]).picks.length,0)
 assert.equal(runTrial(experiment('diversity',.4),[{...a,votes:{...a.votes,A:1}}]).picks.length,1)
 for(const key of ['volatility','stress'])assert.equal(runTrial(experiment(key,.5,'below'),[row]).picks.length,1)
 for(const key of ['liquidity','stress','trend','volatility']){
  const missing={...row,relativeVolume:null,stress:undefined,trend:NaN,risk:'unknown'}
  const r=runTrial(experiment(key,.5,'below'),[missing])
  assert.equal(r.summary.missing,1);assert.equal(r.picks.length,0)
 }
})
test('calibration requires twenty earlier settled, unique forecasts from five dates in the same stratum',()=>{
 const history=Array.from({length:20},(_,i)=>{
  const origin=next('2026-10-01',Math.floor(i/4))
  return {r:{...row,symbol:'TEST'+String.fromCharCode(65+i%4),origin,due:next(origin,5)},
   o:{origin,up:i<15?.12:.11,down:.4}}
 })
 const p=experiment('calibration',.95)
 assert.equal(runTrial(p,[row],history).picks.length,1)
 const partial=history.slice(0,19),last=history[19]
 for(const extra of [history[0],{r:row,o:last.o},{r:last.r,o:null},{r:last.r,o:{...last.o,settled:next(origin)}},
  {r:{...last.r,calls:{equal:{d:1,p:.75}}},o:last.o},{r:{...last.r,calls:{J:{d:1,p:.1}}},o:last.o},
  {r:{...row,origin:'2026-12-21',due:next('2026-12-21',5)},o:{up:.9,down:.01}}]){
  assert.equal(runTrial(p,[row],partial.concat(extra)).summary.missing,1)
 }
})
test('operational diagnostics do not emit ticker picks',()=>{
 const rows=[row,{...row,symbol:'ABC',calls:{equal:row.calls.equal}}]
 const coverage=runTrial(experiment('coverage',.4),rows)
 assert.equal(coverage.summary.measurement,.5)
 assert.equal(coverage.summary.matches,true)
 const latency=runTrial(experiment('latency'),rows)
 assert.equal(latency.summary.measurement,null)
 assert.equal(latency.summary.matches,null)
 for(const result of [coverage,latency]){
  assert.equal(result.summary.diagnosticOnly,true)
  assert.equal(result.summary.selected,0)
  assert.deepEqual(result.picks,[])
 }
})

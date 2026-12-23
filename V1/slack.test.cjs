'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm')
const fs=require('node:fs')
const source=fs.readFileSync(require.resolve('./slack.cjs'),'utf8')
const day='2026-12-22'
const base={day,symbol:'TEST',category:'A',direction:'bull',through:'2026-12-30',close:100,threshold:111,
 method:'TrendPullback',wins:5,n:5,valN:48,valWins:11}
const either={...base,category:'C',threshold:115,bullAbove:115,bearBelow:85,wins:10,n:11,
 directionN:11,bullFirstPct:54.5,bearFirstPct:36.4,neitherPct:9.1}
async function deliver(alerts,{approved=alerts,matched=true,ensemble=false}={}){
 // Run the actual CLI in isolation. Both Slack and the receipt file are in memory.
 const sent=[],receipts=[],errors=[]
 const process={env:{SLACK_BOT_TOKEN:'stub',V1_SOURCE:ensemble?'ensemble':'monitor'},argv:[]}
 const modules={
  './calendar.cjs':{latest:()=>day,next:require('./calendar.cjs').next},
  './categories.cjs':require('./categories.cjs'),'./direction.cjs':require('./direction.cjs'),
  './universe.cjs':require('./universe.cjs'),
  './summary.json':{day,alerts,scanned:1,requested:1},
  './quote-check.json':{day,checks:matched?[{symbol:'TEST',status:'matched',close:alerts[0].close}]:[]},
  './supervisor/private/audit.json':{day,approved},'./lab/forward.cjs':{canIssue:()=>true},
  './supervisor/gate.cjs':{ensemblePass:a=>approved.includes(a)},
  'node:zlib':{gunzipSync:()=>JSON.stringify({day})},
  'node:fs':{writeFileSync:(file,value)=>receipts.push([file,value]),readFileSync:()=>''}
 }
 await vm.runInNewContext(source,{
  process,AbortSignal,console:{log(){},error:e=>errors.push(e)},
  require:id=>{assert.ok(Object.hasOwn(modules,id),id);return modules[id]},
  fetch:async(url,options)=>{
   assert.equal(url,'https://slack.com/api/chat.postMessage')
   sent.push(JSON.parse(options.body).text)
   return {ok:true,json:async()=>({ok:true,channel:'DTEST'})}
  }
 })
 return {sent,receipts,errors,exitCode:process.exitCode}
}
test('Slack shows per-method completed history without duplicate alerts or pooling',async()=>{
 const other={...base,method:'VolumeBreakout',wins:20,n:21}
 const b={...base,category:'B',direction:'bear',threshold:85,through:'2027-01-07',wins:8,n:8}
 const result=await deliver([base,base,other,b])
 assert.deepEqual(result.errors,[])
 assert.deepEqual(result.sent,[
  'Category A, TEST, Bullish, 5 trading days through 2026-12-30, above $111, TrendPullback — 5 completed predictions, 5 hits, 100.00% historical accuracy | VolumeBreakout — 21 completed predictions, 20 hits, 95.24% historical accuracy\n'+
  'Category B, TEST, Bearish, 10 trading days through 2027-01-07, below $85, TrendPullback — 8 completed predictions, 8 hits, 100.00% historical accuracy'
 ])
 assert.deepEqual(result.receipts,[['slack-delivered.txt',day]])
})
test('C reports either-side hit rate separately from first-direction frequencies',async()=>{
 const {sent}=await deliver([either])
 assert.match(sent[0],/Bullish first 54\.5% \/ Bearish first 36\.4%/)
 assert.match(sent[0],/above \$115 or below \$85, TrendPullback — 11 completed predictions, 10 hits, 90\.91% historical accuracy \(either direction\)/)
})
test('ensemble uses the ticker agreement record, independent of direction and adaptive counts',async()=>{
 const {sent}=await deliver([{...either,group:'ABD',method:'V1-E adaptive 25/25',wins:19,n:20}],{ensemble:true})
 assert.match(sent[0],/historical n=11/)
 assert.match(sent[0],/V1-E ABD — 20 completed predictions, 19 hits, 95\.00% forward accuracy \(either direction\)/)
})
test('no sends or receipts without approval, price match and a valid record above 90%',async()=>{
 for(const ensemble of [false,true])for(const close of [8.99,9,undefined,NaN]){
  const r=await deliver([{...base,close}],{ensemble})
  assert.deepEqual(r.errors,[])
  assert.deepEqual(r.sent,[])
  assert.deepEqual(r.receipts,[])
 }
 for(const opts of [{approved:[]},{ensemble:true,approved:[]},{matched:false}]){
  const result=await deliver([base],opts)
  assert.deepEqual(result.sent,[])
  assert.deepEqual(result.receipts,[])
 }
 for(const [wins,n] of [[9,10],[0,0],[6,5],[4.9,5],[5,'5']]){
  const result=await deliver([{...base,wins,n}])
  assert.deepEqual(result.errors,['Invalid prediction record'])
  assert.deepEqual(result.sent,[])
  assert.deepEqual(result.receipts,[])
 }
})

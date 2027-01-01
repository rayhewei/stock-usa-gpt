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
async function deliver(alerts,{approved=alerts,matched=true,ensemble=false,ledger,audit,record=false,accepted=true,volume=100001,listed=true}={}){
 // Run the actual CLI in isolation. Both Slack and the receipt file are in memory.
 const sent=[],receipts=[],errors=[]
 const process={env:{SLACK_BOT_TOKEN:'stub',V1_SOURCE:ensemble?'ensemble':'monitor'},argv:[]}
 if(record)process.env.V1_DELIVERY_AUDIT='1'
 const modules={
  './director/deliveries.cjs':require('./director/deliveries.cjs'),
  './calendar.cjs':{latest:()=>day,next:require('./calendar.cjs').next},
  './categories.cjs':require('./categories.cjs'),'./direction.cjs':require('./direction.cjs'),
  './verify.cjs':{deliveryScreen:(date,mode)=>{
   assert.equal(mode,ensemble)
   assert.equal(date,day)
   return a=>listed&&require('./universe.cjs').passesScreen(a.close,volume)
  }},
  './summary.json':{day,alerts,scanned:1,requested:1},
  './quote-check.json':{day,checks:matched?[{symbol:'TEST',status:'matched',close:alerts[0].close}]:[]},
  './supervisor/private/audit.json':audit||{day,approved:[],notifications:approved.map(alert=>({alert,level:1}))},'./lab/forward.cjs':{canIssue:()=>true},
  './supervisor/gate.cjs':ledger?require('./supervisor/gate.cjs'):{ensemblePass:a=>approved.includes(a)},
  'node:zlib':{gunzipSync:()=>JSON.stringify(ledger||{day})},
  'node:fs':{writeFileSync:(file,value)=>receipts.push([file,value]),readFileSync:file=>{
    assert.equal(file,'results/ledger.json.gz')
    return ''
  }}
 }
 await vm.runInNewContext(source,{
  process,AbortSignal,console:{log(){},error:e=>errors.push(e)},
  require:id=>{assert.ok(Object.hasOwn(modules,id),id);return modules[id]},
  fetch:async(url,options)=>{
   assert.equal(url,'https://slack.com/api/chat.postMessage')
   assert.equal(options.headers.Authorization,'Bearer stub')
   sent.push(JSON.parse(options.body).text)
   return {ok:true,json:async()=>({ok:accepted,channel:'DTEST',ts:Date.parse(day+'T23:00Z')/1000+'.000001'})}
  }
 })
 return {sent,receipts,errors,exitCode:process.exitCode}
}
test('opt-in receipts follow acceptance, retain the duplicate marker and omit the DM address',async()=>{
 const other={...base,method:'VolumeBreakout'}
 const result=await deliver([base,base,other],{record:true})
 assert.deepEqual(result.errors,[])
 assert.equal(result.sent.length,1)
 assert.deepEqual(result.receipts[0],['slack-delivered.txt',day])
 const [file,text]=result.receipts[1]
 assert.equal(file,'delivery-receipt.json')
 assert.doesNotMatch(text,/DTEST|stub|channel|recipient/)
 assert.deepEqual(JSON.parse(text).items.map(i=>[i.method,i.level,i.line]),[[base.method,1,0],[other.method,1,0]])
 const failed=await deliver([base],{record:true,accepted:false})
 assert.equal(failed.exitCode,1)
 assert.deepEqual(failed.receipts,[])
 const ensemble=await deliver([{...base,group:'AD'}],{record:true,ensemble:true})
 assert.equal(JSON.parse(ensemble.receipts[1][1]).items[0].method,'E/AD')
})
test('Slack shows per-method completed history without duplicate alerts or pooling',async()=>{
 const other={...base,method:'VolumeBreakout',wins:20,n:21}
 const b={...base,category:'B',direction:'bear',threshold:85,through:'2027-01-07',wins:8,n:8}
 const result=await deliver([base,base,other,b])
 assert.deepEqual(result.errors,[])
 assert.deepEqual(result.sent,[
  'Level 1 — Historical opportunity | Category A, TEST, Bullish, 5 trading days through 2026-12-30, above $111, TrendPullback — 5 completed predictions, 5 hits, 100.00% historical accuracy | VolumeBreakout — 21 completed predictions, 20 hits, 95.24% historical accuracy\n'+
  'Level 1 — Historical opportunity | Category B, TEST, Bearish, 10 trading days through 2027-01-07, below $85, TrendPullback — 8 completed predictions, 8 hits, 100.00% historical accuracy'
 ])
 assert.deepEqual(result.receipts,[['slack-delivered.txt',day]])
})
test('one digest labels each method at its highest approved level and shows forward results',async()=>{
 const audit={day,approved:[base],notifications:[
  {alert:base,level:2,forward:{wins:29,n:30,dates:30}},
  {alert:either,level:1,forward:{wins:3,n:4,dates:4}}]}
 const {sent,errors}=await deliver([base,base,either],{audit})
 assert.deepEqual(errors,[])
 assert.equal(sent.length,1)
 const lines=sent[0].split('\n')
 assert.equal(lines.length,2)
 assert.match(lines[0],/^Level 2 — Forward validated .*Category A.*Forward 29\/30 \(96\.67%\)/)
 assert.match(lines[1],/^Level 1 — Historical opportunity .*Category X.*Forward 3\/4 \(75\.00%\)/)
 assert.deepEqual((await deliver([base],{audit:{...audit,approved:[]}})).sent,[])
 assert.deepEqual((await deliver([{...base,n:4,wins:4}])).sent,[])
})
test('Category X reports either-side hits and first-direction frequencies while preserving receipt identity',async()=>{
 const {sent,receipts}=await deliver([either,either],{record:true})
 assert.equal(sent[0].split('\n').length,1)
 assert.match(sent[0],/^Level 1 — Historical opportunity \| Category X, TEST,/)
 assert.deepEqual(receipts[0],['slack-delivered.txt',day])
 assert.deepEqual(JSON.parse(receipts[1][1]).items.map(r=>[r.category,r.line]),[['C',0]])
 assert.match(sent[0],/Bullish first 54\.5% \/ Bearish first 36\.4%/)
 assert.match(sent[0],/above \$115 or below \$85, TrendPullback — 11 completed predictions, 10 hits, 90\.91% historical accuracy \(either direction\)/)
})
test('15-session bullish C and two-sided D keep inclusive targets and distinct accepted receipts',async()=>{
 const through='2027-01-14'
 const c={...base,category:'C15',through,threshold:150,bullAbove:150,bearBelow:50}
 // Six bullish first, four bearish first, one same-day tie and one miss.
 const d={...c,category:'D',n:12,wins:11,directionN:12,bullFirstPct:50,bearFirstPct:33.3,bothSameDayPct:8.3,neitherPct:8.3}
 const {sent,receipts,errors}=await deliver([c,d,d],{record:true})
 assert.deepEqual(errors,[])
 assert.deepEqual(sent,[
  'Level 1 — Historical opportunity | Category C, TEST, Bullish, 15 trading days through 2027-01-14, at or above $150, TrendPullback — 5 completed predictions, 5 hits, 100.00% historical accuracy\n'+
  'Level 1 — Historical opportunity | Category D, TEST, Bullish first 50% / Bearish first 33.3% / Both same day 8.3% / Neither 8.3% (historical n=12), 15 trading days through 2027-01-14, at or above $150 or at or below $50, TrendPullback — 12 completed predictions, 11 hits, 91.67% historical accuracy (either direction)'
 ])
 assert.deepEqual(receipts[0],['slack-delivered.txt',day])
 assert.equal(receipts[1][0],'delivery-receipt.json')
 assert.doesNotMatch(receipts[1][1],/stub|recipient|channel|DTEST/)
 const event=JSON.parse(receipts[1][1])
 assert.equal(event.kind,'accepted')
 assert.equal(event.recorded,day+'T23:00:00.000Z')
 const fields={ticker:'TEST',method:'TrendPullback',hint:'bull',level:1,base:100,due:through}
 assert.deepEqual(event.items,[
  {...fields,category:'C15',line:0,wins:5,n:5},
  {...fields,category:'D',line:1,wins:11,n:12,first:{bullPct:50,bearPct:33.3,bothPct:8.3,neitherPct:8.3}}
 ])
 const {check}=require('./director/deliveries.cjs')
 check([event],'monitor')
 event.items[1].first.bullPct=55
 assert.throws(()=>check([event],'monitor'))
 const rejected=await deliver([c,d],{record:true,accepted:false})
 assert.equal(rejected.exitCode,1)
 assert.deepEqual(rejected.receipts,[])
})
test('invalid C and D windows, targets or historical first-touch evidence cannot be sent',async()=>{
 const c={...base,category:'C15',through:'2027-01-14',threshold:150,bullAbove:150,bearBelow:50}
 const d={...c,category:'D',directionN:5,bullFirstPct:60,bearFirstPct:40,bothSameDayPct:0,neitherPct:0}
 for(const invalid of [{...c,threshold:115},{...c,through:either.through},{...d,bearBelow:85},
  {...d,through:either.through},{...d,directionN:4},{...d,bullFirstPct:undefined},
  {...d,bullFirstPct:40,neitherPct:20}]){
  const result=await deliver([invalid],{record:true})
  assert.equal(result.exitCode,1)
  assert.deepEqual(result.sent,[])
  assert.deepEqual(result.receipts,[])
 }
})
test('ensemble uses the ticker agreement record, independent of direction and adaptive counts',async()=>{
 const {sent}=await deliver([{...either,group:'ABD',method:'V1-E adaptive 25/25',wins:19,n:20}],{ensemble:true})
 assert.match(sent[0],/^Level 2 — Forward validated \| Category X, TEST,/)
 assert.match(sent[0],/historical n=11/)
 assert.match(sent[0],/V1-E ABD — 20 completed predictions, 19 hits, 95\.00% forward accuracy \(either direction\)/)
})
test('an eligible ticker reaches Slack despite losing peers and no market replay file',async()=>{
 const {empty,issue}=require('./ensemble/ledger.cjs')
 const {train}=require('./ensemble/learn.cjs')
 const {next}=require('./calendar.cjs')
 const ledger=empty()
 const pick={symbol:'TEST',category:'A',close:100,volume:100001,regime:'rising',votes:[1,1,0,0]}
 const own=Array.from({length:20},(_,i)=>{
  const origin=next('2026-01-02',6*i)
  return {...pick,origin,due:next(origin,5),regime:i%2?'rising':'falling',up:true,down:false}
 })
 const history=[...own,...Array.from({length:5},(_,i)=>own.map(r=>({...r,symbol:'OTHER'+i,up:false}))).flat()]
 const s={n:20,wins:20,dates:20,missing:0,origins:Object.fromEntries(own.map(r=>[r.origin,true])),
  rising:{n:10,wins:10},falling:{n:10,wins:10},unknown:{n:0,wins:0}}
 for(const m of ['AB','adaptive']){
  ledger.byTicker['TEST/'+m+'/A/1']=structuredClone(s)
  ledger.stats[m+'/A/1']={...s,n:120,wins:20,retired:true}
 }
 const {alerts}=issue(ledger,day,[pick],train(history,day))
 assert.equal(alerts.length,2)
 const result=await deliver(alerts,{ensemble:true,ledger})
 assert.deepEqual(result.errors,[])
 assert.equal(result.sent.length,1)
 assert.match(result.sent[0],/V1-E adaptive/)
 assert.match(result.sent[0],/TEST, Bullish.*V1-E AB — 20 completed predictions, 20 hits, 100\.00% forward accuracy/)
 assert.deepEqual(result.receipts,[['slack-delivered.txt',day]])
 ledger.byTicker['TEST/AB/A/1'].missing=1
 const remaining=await deliver(alerts,{ensemble:true,ledger})
 assert.match(remaining.sent[0],/V1-E adaptive/)
 assert.doesNotMatch(remaining.sent[0],/V1-E AB/)
 ledger.byTicker['TEST/adaptive/A/1'].retired=true
 assert.deepEqual((await deliver(alerts,{ensemble:true,ledger})).sent,[])
})
test('one bearish method can reach Slack alone even if other engines abstain or disagree',async()=>{
 const {empty,issue}=require('./ensemble/ledger.cjs')
 const ledger=empty()
 const s={n:20,dates:20,wins:20,missing:0,origins:Object.fromEntries(Array.from({length:20},(_,i)=>[i,true])),
  rising:{n:10,wins:10},falling:{n:10,wins:10},unknown:{n:0,wins:0},sides:{up:3,down:17,both:0,neither:0}}
 for(const c of ['A','B','C'])ledger.byTicker['TEST/D/'+c+'/-1']=s
 const picks=['A','B','C'].map(category=>({symbol:'TEST',category,regime:'falling',close:100,volume:100001,votes:[null,0,1,-1]}))
 const {alerts}=issue(ledger,day,picks,require('./ensemble/learn.cjs').train([],day))
 assert.deepEqual(alerts.map(a=>a.group),['D','D','D'])
 const {sent,errors}=await deliver(alerts,{ensemble:true,ledger})
 assert.deepEqual(errors,[])
 assert.match(sent[0],/Category A, TEST, Bearish, 5 trading days through 2026-12-30, below \$89, V1-E D/)
 assert.match(sent[0],/Category B, TEST, Bearish, 10 trading days through 2027-01-07, below \$85, V1-E D/)
 assert.match(sent[0],/Category X, TEST, Bullish first 15% \/ Bearish first 85%.*V1-E D/)
 assert.deepEqual((await deliver(alerts,{ensemble:true,ledger,matched:false})).sent,[])
})
test('both Slack paths recheck the live screen, even with approval and price verification',async()=>{
 const pick={...base,close:4,threshold:4.44}
 for(const ensemble of [false,true]){
  for(const change of [{volume:100000},{volume:0},{listed:false}]){
   const r=await deliver([pick],{ensemble,...change})
   assert.deepEqual(r.errors,[])
   assert.deepEqual(r.sent,[])
  }
  assert.equal((await deliver([pick],{ensemble})).sent.length,1)
 }
})
test('no sends or receipts without approval, price match and a valid record above 90%',async()=>{
 for(const ensemble of [false,true])for(const close of [2.99,3,undefined,NaN]){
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

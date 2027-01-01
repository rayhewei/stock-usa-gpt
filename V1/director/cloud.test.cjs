'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const z=require('node:zlib')
const {sync,verify,files}=require('./cloud.cjs')
const {forward}=require('./forward.cjs')
const {summarize}=require('../lab/forward.cjs')
const {next}=require('../calendar.cjs')
const start='2026-01-05',day=next(start,100),eligible=new Set(['ONE'])
function fixture(){
 const entries=Array.from({length:21},(_,i)=>{
  const origin=next(start,i*5),due=next(origin,5)
  return {id:'ONE/Strong/bull',category:'A',direction:1,symbol:'ONE',origin,due,
   base:100,regime:i<10?'rising':'falling',...(i===20?{status:'pending'}:{status:'win',settled:due})}
 })
 const alert={day,symbol:'ONE',category:'A',direction:'bull',method:'Strong',close:100,
  through:next(day,5),wins:5,n:5,valN:10,valWins:1}
 const body={
  'monitor.json.gz':{day,entries,stats:summarize(entries,[])},
  'audit.json':{day,approved:[alert],notifications:[{alert,level:2,forward:{wins:20,n:20,dates:20}}]},
  'ledger.json.gz':{day,version:1,byTicker:{},open:[]}
 }
 const data={},load=file=>data[file]||null,urls=[]
 async function get(url,{signal,redirect}){
  urls.push(url)
  assert(signal instanceof AbortSignal&&redirect==='error')
  const name=url.split('/').at(-1),item=body[name]
  if(!item)throw Error('offline')
  const bytes=JSON.stringify(item)
  return new Response(name.endsWith('.gz')?z.gzipSync(bytes):bytes)
 }
 const run=()=>sync({get,day,load,store:(file,r)=>{data[file]=r}})
 return {run,data,load,urls,body,audit:body['audit.json'],alert,ledger:body['monitor.json.gz']}
}
test('verified GitHub Level 2 requires its own audit, exact current forecast and passing method',async()=>{
 const x=fixture()
 assert((await x.run()).every(r=>r.ok))
 assert.equal(x.urls.length,3)
 assert(x.urls.every(url=>url.startsWith('https://raw.githubusercontent.com/rayhewei/stock-usa-gpt/refs/heads/codex/')))
 const result=forward({day,eligible},x.load)
 assert.equal(result.coverage['github-ensemble'].status,'current')
 assert.equal(result.methods.length,1)
 const [g]=result.methods
 assert(g.source==='github-monitor'&&g.approved&&g.validated&&g.historicalGate&&g.validationGate&&g.forwardGate)
 assert.equal(g.completed,20)
 assert.equal(g.pending,1)
})
test('historical notifications never imply Level 2, even for a passing paper history',async()=>{
 const x=fixture()
 x.audit.approved=[]
 x.audit.notifications[0].level=1
 await x.run()
 const [g]=forward({day,eligible},x.load).methods
 assert(g.forwardGate&&g.historicalGate&&g.validationGate&&!g.validated&&!g.approved)
})
test('network failure, mismatched approvals, dates, evidence, validation and price retain last verified mirror',async()=>{
 for(const change of [x=>{delete x.body['monitor.json.gz']},x=>{x.audit.approved=[]},
  x=>{x.audit.day=start},x=>{x.audit.notifications[0].forward.dates=19},
  x=>{x.alert.valN=9},x=>{x.alert.n=10;x.alert.wins=9},x=>{x.alert.close=101},
  x=>{x.ledger.entries[0].status='loss'}]){
  const x=fixture()
  await x.run()
  const old=x.data[files.monitor]
  change(x)
  const [m,e]=await x.run()
  assert(!m.ok&&e.ok)
  assert.equal(x.data[files.monitor],old)
 }
})
test('stale E, changed snapshots and source mismatches never grant new credit',async()=>{
 const x=fixture()
 x.body['ledger.json.gz'].day=start
 const [m,e]=await x.run()
 assert(m.ok&&!e.ok)
 assert.equal(x.data[files.ensemble],undefined)
 assert.equal(x.urls.length,4)
 const existing=x.data[files.monitor]
 assert.throws(()=>verify(existing,'ensemble',day))
 existing.audit.approved=[]
 assert.throws(()=>verify(existing,'monitor',day))
 assert.equal(forward({day,eligible},x.load).methods.length,0)
})

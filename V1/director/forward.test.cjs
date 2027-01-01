'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {forward}=require('./forward.cjs')
const {summarize}=require('../lab/forward.cjs')
const {next}=require('../calendar.cjs')
const local='supervisor/private/monitor.json.gz',cloud='learning/work/cloud-monitor.json.gz'
const audit='supervisor/private/audit.json',ensemble='supervisor/private/ensemble-check.json.gz'
const start='2026-01-05',day=next(start,100),eligible=new Set(['ONE','OTHER'])
const run=files=>forward({day,eligible},file=>files[file]||null)
function predictions(method='Strong',symbol='ONE',hits=20){
 return Array.from({length:20},(_,i)=>{
  const origin=next(start,i*5),due=next(origin,5)
  return {id:[symbol,method,'bull'].join('/'),category:'A',direction:1,symbol,origin,due,
   base:100,status:i<hits?'win':'loss',settled:due,regime:i<10?'rising':'falling'}
 })
}
const monitor=entries=>({day,entries,stats:summarize(entries,[])})
const record={day,symbol:'ONE',category:'A',direction:'bull',method:'Strong',close:100,
 through:next(day,5),wins:5,n:5,valN:10,valWins:1}
const latest=(changes={})=>({day,watch:[{...record,...changes}]})
test('a single method validates independently of weaker methods, other tickers and actual approval',()=>{
 const entries=[...predictions(),...predictions('Weak','ONE',18),...predictions('Strong','OTHER',0)]
 const files={[local]:monitor(entries),'latest.json':latest(),[audit]:{day,approved:[]}}
 const r=run(files)
 assert.deepEqual(r.methods.map(g=>g.validated),[true,false,false])
 assert.deepEqual(r.methods.map(g=>g.above90),[true,false,false])
 assert.equal(r.methods[0].approved,false)
 assert.equal(r.coverage.monitor.validated,1)
 files[audit].approved=[record]
 assert.equal(run(files).methods[0].approved,null) // no same-day forecast
 entries.push({...entries[0],origin:day,due:next(day,5),status:'pending'})
 files[local]=monitor(entries)
 assert.equal(run(files).methods[0].approved,true)
 files[audit].day=start
 assert.equal(run(files).methods[0].approved,null)
})
test('cloud and desktop records never share historical evidence or approvals',()=>{
 const files={[local]:monitor(predictions()),[cloud]:monitor(predictions()),'latest.json':latest()}
 const r=run(files)
 assert.equal(r.methods.length,2)
 assert.deepEqual(r.methods.map(g=>g.completed),[20,20])
 assert.deepEqual(r.methods.map(g=>g.forwardGate),[true,true])
 assert.deepEqual(r.methods.map(g=>g.validated),[true,false])
 assert.equal(r.methods[1].historicalGate,null)
 assert.equal(r.methods[1].approved,null)
 files[local].day=start
 assert.deepEqual(run(files).methods.map(g=>g.source),['github-monitor'])
})
test('monitor history, sample, validation, regimes, unresolved and stale evidence retain their gates',()=>{
 const files={[local]:monitor(predictions())}
 for(const changes of [{n:10,wins:9},{n:4,wins:4},{valWins:0},{valN:9},{direction:'bear'},{day:start},{close:9}]){
  files['latest.json']=latest(changes)
  assert.equal(run(files).methods[0].validated,false)
 }
 files['latest.json']=latest()
 for(const rows of [predictions().slice(1),predictions().map(r=>({...r,regime:'rising'})),predictions('Strong','ONE',19)]){
  files[local]=monitor(rows)
  assert.equal(run(files).methods[0].forwardGate,false)
 }
 const rows=predictions()
 rows[0].status='missing'
 files[local]=monitor(rows)
 assert.equal(run(files).methods[0].missing,1)
 assert(!run(files).methods[0].validated)
})
test('overlapping or inconsistent records and off-screen symbols cannot create credit or veto a good ticker',()=>{
 const dup=predictions('Duplicate'),bad=predictions('Bad'),off=predictions('Strong','OFF')
 const files={[local]:monitor([...dup,dup[0],...bad,...off,...predictions()]),'latest.json':latest()}
 files[local].stats[1].wins=11
 const r=run(files)
 assert.equal(r.coverage.monitor.skipped,2)
 assert.equal(r.methods.length,1)
 assert(r.methods[0].validated)
})
test('V1-E uses only its own current per-ticker gate with origin-level and regime evidence',()=>{
 const rows=predictions()
 const good={origins:Object.fromEntries(rows.map(r=>[r.origin,true])),dates:20,n:20,wins:20,missing:0,
  rising:{n:10,wins:10},falling:{n:10,wins:10},unknown:{n:0,wins:0}}
 const state={version:1,day,open:[],stats:{'A/A/1':{n:100,wins:0}},byTicker:{
  'ONE/A/A/1':good,'ONE/B/A/1':{...good,wins:18,rising:{n:10,wins:8}},'ONE/C/A/1':{wins:25,n:25}}}
 const files={[ensemble]:state}
 let r=run(files)
 assert.deepEqual(r.methods.map(g=>g.validated),[true,false])
 assert.equal(r.methods[0].method,'E/A')
 assert.equal(r.methods[0].approved,null)
 state.open.push({symbol:'ONE',category:'A',origin:day,due:next(day,5),close:102,decisions:{A:1}})
 assert.equal(run(files).methods[0].pending,1)
 state.day=start
 r=run(files)
 assert.equal(r.methods.length,0)
 assert.equal(r.issues.filter(s=>s.includes('V1-E')).length,1)
})

'use strict'
const test=require('node:test'),assert=require('node:assert/strict'),z=require('node:zlib')
const {Board}=require('./store.cjs'),{cycle,records,loadDay}=require('./run.cjs')
const K=require('../organization/validation.cjs'),{next}=require('../calendar.cjs')
const {evaluate,align}=require('./measure.cjs'),{supervise}=require('./collaborate.cjs')
const day='2026-12-22',due=next(day,5),now=new Date('2026-12-23T08:00:00Z')
const sources=Object.fromEntries(['A','C','F','G'].map(k=>[k,{day,hash:k}]))
const row={origin:day,due,category:'A',market:'rising',risk:'normal',volatility:'normal',trend:.1,
 symbol:'TEST',base:100,votes:{A:1,F:1},calls:{equal:{d:1,p:.5},J:{d:1,p:.5}}}
const slate={day,recorded:'2026-12-23T06:00:00Z',policy:'original',dataHash:'prices',scanned:100,requested:101,
 trainedThrough:'',sources,market:{},evolution:{population:[]},rows:[row,{...row,symbol:'XYZ',votes:{F:1,G:1}},
 {...row,symbol:'MIX',votes:{A:1,C:-1},calls:{equal:{d:1,p:.5}}}]}
const body={prev:'root',kind:'issue',day,slate},issue={...body,hash:K.digest(body)}
const report={day,stage:'frozen',policy:'original'}
function run(b,at=now,stage='frozen',end=at){
 return b.transaction(()=>cycle(b,[issue],{...report,stage},{issues:[]},at,()=>end))
}
test('V1-O freezes once, deduplicates, preserves independent votes and filters correlated support',()=>{
 const b=new Board(':memory:','local',day),before=K.digest(issue)
 const a=run(b),n=b.today().length
 assert.deepEqual(records(b)[0].actions,[1,0,0])
 assert.equal(a.operations.open,0)
 assert.equal(a.operations.completed,9)
 assert.equal(a.stats[0].pending,1)
 assert.equal(run(b).chain,a.chain);assert.equal(b.today().length,n)
 assert.equal(K.digest(issue),before)
 assert(b.search('MIX').some(p=>p.channel==='disagreements'))
 assert.throws(()=>b.db.exec('DELETE FROM posts'))
 assert.throws(()=>align([issue],[{...records(b)[0],actions:[1,1,1]}],'local'))
 b.close()
})
test('preview, late issue and interrupted writes cannot create credit',()=>{
 const b=new Board(':memory:','local',day)
 run(b,now,'preview')
 assert.equal(b.today().filter(p=>p.kind==='vote').length,0)
 const late=new Date('2026-12-23T14:30:00Z')
 assert.throws(()=>run(b,now,'frozen',late))
 assert.equal(b.today().filter(p=>p.kind==='vote').length,0)
 assert.equal(run(b,late).stage,'window closed');assert.equal(records(b).length,0)
 b.close()
})
test('sync is idempotent, verifies archives and keeps scores separate',()=>{
 const b=new Board(':memory:','local',day),c=new Board(':memory:','cloud',day)
 run(c)
 const bytes=z.gzipSync(JSON.stringify(c.today())),hash=K.digest(bytes.toString('base64'))
 assert.throws(()=>loadDay(b,day,bytes,'bad'))
 for(let i=0;i<2;i++)b.transaction(()=>loadDay(b,day,bytes,hash))
 assert.equal(b.today('cloud').length,c.today().length)
 assert.equal(records(b).length,0);b.close();c.close()
})
test('H escalates unresolved incidents once and records recovery',()=>{
 const b=new Board(':memory:','local',day),t=Date.now()
 for(const ms of [0,2000000,3000000])supervise(b,['Quote discrepancy'],t+ms)
 assert.equal(b.today().filter(m=>m.kind==='escalated').length,1)
 supervise(b,[],t+4000000);assert.equal(b.unanswered().length,0)
 b.close()
})
test('K reports tradeoffs, no credit for pending, missing or full abstention',()=>{
 const all=[{r:row,o:{up:.14,down:.02},d:1},{r:slate.rows[1],o:{up:.02,down:.15},d:0}]
 const score=a=>evaluate(a,due,undefined,undefined)[0]
 const s=score(all)
 assert.equal(s.comparison.at(-1).precision,1)
 assert.equal(s.comparison.at(-2).precision,.5)
 assert.equal(s.lift,.5);assert(!s.eligible)
 assert.equal(score(all.map(e=>({...e,d:0}))).lift,-.5)
 assert.equal(score([{r:row,d:1}]).missing,1)
 assert.equal(evaluate([{r:row,d:1}],day,undefined,undefined)[0].pending,1)
})
test('H only receives aggregate priorities with at least twenty settled O calls',()=>{
 const {boardStatus,plan}=require('../supervisor/cloud.cjs')
 const report={scope:'cloud',liveEnabled:false,stats:[{category:'C',comparison:[{model:'O',hits:4,n:20}]}]}
 const status=boardStatus(report)
 assert.equal(plan({},0,status).B,'C')
 assert.deepEqual(status.priorities,{C:.8})
 report.stats[0].comparison[0].n=19
 assert.deepEqual(boardStatus(report).priorities,{})
 assert.equal(boardStatus({...report,scope:'local'}),null)
})
test('independent replay rejects altered scorecards and mismatched call totals',()=>{
 const {audit}=require('./audit.cjs')
 const b=new Board(':memory:','local',day)
 const a=run(b)
 assert.equal(audit(b,[issue],a).retained,1)
 const forged=structuredClone(a)
 forged.stats[0].comparison.at(-1).n=999
 assert.throws(()=>audit(b,[issue],forged))
 a.counts.A.kept=99
 assert.throws(()=>audit(b,[issue],a))
 b.close()
})
test('K blocks shared responses when context changes, rollback preserves the original policy',()=>{
 const {audit}=require('./audit.cjs')
 const b=new Board(':memory:','local','2026-12-21')
 b.send('architecture','supervision','H','K','routing-plan','test',{selected:{M:['category']}})
 b.day=day
 const s=structuredClone(slate)
 s.rows[1].stress=true
 const e={...body,slate:s}
 const events=[{...e,hash:K.digest(e)}]
 const attempt=()=>b.transaction(()=>{
  const result=cycle(b,events,report,{issues:[]},now,()=>now)
  audit(b,events,result)
  return result
 })
 assert.throws(attempt)
 assert.equal(records(b).length,0)
 b.disableReuse=true
 assert.equal(attempt().counts.A.original,2)
 assert.equal(records(b).length,1)
 b.close()
})

'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {next}=require('../calendar.cjs')
const {digest}=require('../organization/validation.cjs')
const {sets,count,qualify,plan}=require('./objectives.cjs')
const {delta}=require('./report.cjs')
const {choose,replay,features}=require('./discover.cjs')
const {corrected,freeze,unpack,score}=require('./trials.cjs')
const {follow}=require('./ownership.cjs')
const {triage}=require('./feedback.cjs')
const {readiness}=require('./run.cjs')
const origin='2026-12-24',due=next(origin,5),eligible=new Set(['ABC','XYZ','AAA'])
const base={symbol:'ABC',category:'A',method:'rule',direction:1,base:10,origin,due,accept:['volume']}
const now=new Date('2026-12-24T21:30:00Z')
test('a lost ledger cannot be silently recreated and later issues can extend the previous chain',()=>{
 const {protect}=require('./run.cjs')
 assert.throws(()=>protect({agreements:'seen'},()=>[]),/rolled back/)
 assert.throws(()=>protect({trials:'seen'},()=>[{hash:'old'}]),/rolled back/)
 protect({trials:'seen'},()=>[{hash:'seen'},{hash:'later'}])
})
const row={ticker:'ABC',category:'A',direction:1,source:'A',method:'strong',hits:5,completed:5}
function tape(){
 const bars=[]
 for(let j=0;j<=5;j++)bars.push({date:next(origin,j),open:10,close:10,high:j?11.1:15,low:9.8,volume:1})
 return bars
}
test('T enforces strict single-method qualification, no pooled evidence and the current universe',()=>{
 const historical=[row,{...row,method:'weak',hits:1},{...row,ticker:'XYZ',hits:9,completed:10},
  {...row,ticker:'AAA',hits:0},{...row,ticker:'EXIT'},{...row,method:'new',source:'T'},
  {...row,ticker:'XYZ',direction:-1,source:'T',hits:1,completed:1}]
 const g=sets(historical,[{...row,validated:false}],eligible)
 assert.deepEqual(g.A.historical,['ABC','XYZ'])
 assert.deepEqual(g.A.five,['ABC'])
 assert.deepEqual(g.A.additional,[])
 assert.deepEqual(g.A.prospective,['ABC'])
 assert.deepEqual(g.A.validated,[])
 assert.equal(qualify([historical[2]],eligible).length,0)
 assert.deepEqual(sets([],[],eligible).C.five,[])
 assert.deepEqual(sets([row,{...row,ticker:'XYZ',source:'T'}],[],eligible).A.additional,['XYZ'])
})
test('resources favor uncovered categories without exposing ticker results to blind designers',()=>{
 const counts=count(sets([row,{...row,category:'C'}],[],eligible))
 const p=plan(origin,counts,[],{focus:{B:[{ticker:'ABC'}]}})
 assert.equal(p.priority,'B')
 assert.equal(p.roles.B.focus,undefined)
 const q=require('../brains/strategy.cjs').plan(origin,[],p)
 assert.equal(new Set(Object.values(q.assignments).map(r=>r.experiment+'/'+r.category)).size,18)
 assert.equal(readiness(origin,{stage:'preview',sources:{A:{day:origin,hash:'yes'},B:{day:'2026-12-22'}}}).aligned,1)
})
test('discovery uses no post-origin features or future selection labels',()=>{
 const rows=Array.from({length:28},(_,i)=>({date:next('2026-01-02',i),open:10,high:10.5,low:9.8,close:10,volume:i===20?2:1}))
 const original=features(rows,20,1)
 rows[21].high=12
 assert.deepEqual(features(rows,20,1),original)
 const e=['ABC','A','rule','bull',rows[20].date,10,rows[25].date,rows[21].date]
 const out=replay('ABC',rows,[e],[],rows.at(-1).date)
 assert.equal(out.records.find(r=>r.method.endsWith('volume')).hits,1)
 assert.throws(()=>replay('ABC',rows,[e,e],[],rows.at(-1).date))
 assert.equal(choose({a:{hits:4,completed:4}}),null)
 assert.equal(choose({a:{hits:5,completed:5},b:{hits:0,completed:6}}),'a')
})
test('frozen experiment cannot be replaced, backdated, tampered with or issued below the floor',()=>{
 const events=[]
 freeze(events,origin,'discovery',[base],now)
 freeze(events,origin,'discovery',[],now)
 assert.equal(events.length,1)
 const late=[]
 freeze(late,origin,'discovery',[base],new Date('2026-12-28T14:30:00Z'))
 assert.equal(late.length,0)
 assert.throws(()=>freeze([],origin,'discovery',[{...base,base:9}],now))
 assert.equal(unpack(events,origin).rows.length,1)
 events[0].controls[0]={...base,direction:-1}
 assert.throws(()=>unpack(events,origin))
})
test('independent T settlement keeps missed winners, exact target boundary and missing windows',()=>{
 const r={...base,policy:'p',lane:'discovery'}
 const bars=tape()
 const fixed=()=>score([{...r}],due,()=>bars)
 assert.equal(fixed().find(x=>x.challenger==='volume').wins,0)
 bars[1].high=11.11
 assert.equal(fixed().find(x=>x.challenger==='volume').wins,1)
 assert.equal(fixed().find(x=>x.challenger==='range').missedWinners,1)
 bars.pop()
 assert.equal(fixed()[0].missing,1)
})
test('S8 corrections use both outcomes and only this ticker, head, method, prior policy and known outcomes',()=>{
 const last={...base,kind:'agent',method:'S1-xgb',policy:'x',prob:.41}
 const old={...last,origin:'2026-12-17',settled:origin,due:origin,outcome:{hit:false}}
 const rows=[old,{...old,method:'S2-cat'},{...old,direction:-1},{...old,policy:'b'},
  {...old,symbol:'XYZ'},{...old,settled:due},last]
 const [candidate]=corrected(rows,origin,eligible,new Map([['ABC',10]]))
 assert.equal(candidate.prior.n,1)
 assert.deepEqual(candidate.accept,[])
 assert.equal(last.prob,.41)
})
test('delivery cases outrank replay and a response alone earns no measured credit',()=>{
 const task=(source,lastId)=>{
  const value={reasons:[{source}]}
  return {data:JSON.stringify(value),task:digest(value),lastId}
 }
 assert.equal(triage([task('replay',1),task('ml/S1',2),task('delivered/1',3)])[0].lastId,3)
 const miss={...base,id:12,source:'ml/S1',owner:'B',experiment:'levels',logged:due}
 const answer={record:'hash',response:JSON.stringify({experiment:'levels',test:'Compare retained wins',day:due})}
 const study={...miss,origin:next(due),due:next(due,6),policy:'frozen',status:'win',
  flags:{magnitude:false,exhaustion:false,levels:true,combined:false,guided:true}}
 const a=follow(miss,answer,[{...study,symbol:'XYZ'},study],due)
 assert.equal(a.ownerStatus,'answered')
 assert.equal(a.studies.length,0)
 const b=follow(miss,answer,[study],study.due)
 assert.equal(b.studies[0].n,1)
 assert.equal(b.studies[0].status,'collecting')
 assert.equal(b.specialist,'S1')
})
test('comparable progress excludes price reentries and missing sources',()=>{
 const ready={five:true,validated:false}
 const previous={day:origin,ready,roster:['ABC','XYZ'],groups:sets([row],[],eligible)}
 const current={day:next(origin),ready,roster:['ABC','AAA','XYZ'],
  groups:sets([{...row,ticker:'AAA'},{...row,ticker:'XYZ'}],[],eligible)}
 assert.deepEqual(delta(current,previous).change.A,{five:{added:['XYZ'],lost:['ABC']}})
 assert.equal(delta({...current,day:due},previous),null)
})

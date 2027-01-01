'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {next}=require('../calendar.cjs')
const {spec}=require('../categories.cjs')
const {gzipSync}=require('node:zlib')
const {digest}=require('../organization/validation.cjs')
const {summarize}=require('../lab/forward.cjs')
const {forwardBook}=require('./forward-hits.cjs')
const start='2026-01-05'
function fixture(t,kind,category='A',count=3){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'v1-forward-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const {h,either}=spec(category),date=i=>next(start,h*i)
 const r={ticker:'ABC',origin:date(count),close:100,due:date(count+1),category,direction:either?'either':'bear',level:1}
 const m={method:'Foo',delivered:true,hint:'bear',hits:7,completed:7,forwardHits:count-1,forwardCompleted:count,
  basis:'historical',evidence:['Monitor receipt']}
 const snapshot=(ledger,audit,edit)=>{
  const body={day:ledger.day,kind,ledger,...(audit?{audit}:{})}
  const snapshot={...body,hash:digest(body)}
  edit?.(snapshot)
  fs.writeFileSync(path.join(dir,'cloud-'+kind+'.json.gz'),gzipSync(JSON.stringify(snapshot)))
 }
 const entry=i=>({id:'ABC/Foo/bear',category,direction:-1,symbol:'ABC',origin:date(i),due:date(i+1),
  base:100,regime:i%2?'rising':'falling',status:i===1?'loss':'win',settled:date(i+1)})
 function monitor(change=()=>{},edit){
  const day=date(count+1),entries=Array.from({length:count+1},(_,i)=>entry(i))
  change(entries)
  snapshot({day,entries,stats:summarize(entries,[])},{day,approved:[],notifications:[]},edit)
  return forwardBook({dir})
 }
 const w=i=>({origin:date(i),due:date(i+1),base:100})
 return {r,m,dir,entry,monitor,snapshot,date,w}
}
test('as-of monitor wins match only this ticker, category, method and hint across a later mirror',t=>{
 for(const c of ['A','B','C','C15','D']){
  const {r,m,entry,monitor,w}=fixture(t,'monitor',c)
  const f=monitor(entries=>entries.push(
   {...entry(0),id:'ABC/Foo/bull',direction:1},
   {...entry(0),id:'XYZ/Foo/bear',symbol:'XYZ'},
   {...entry(0),id:'ABC/Other/bear'},
   {...entry(0),category:c==='C15'?'C':'C15'}))
  const expected={hits:2,completed:3,windows:[w(0),w(2)]}
  assert.deepEqual(f(r,m),expected)
  assert.deepEqual(f(r,{...m,forwardHits:null,forwardCompleted:null}),expected)
  assert.equal(f(r,{...m,forwardHits:3}),null)
  assert.equal(f(r,{...m,forwardCompleted:4}),null)
  assert.equal(f(r,{...m,hint:'bull'}),null)
  if(r.direction==='either')assert.equal(f(r,{...m,hint:null}),null)
  assert.equal(f(r,{...m,forwardHits:null,forwardCompleted:null,evidence:[]}),null)
  assert.equal(f({...r,close:99},m),null)
  assert.equal(f({...r,level:0},m),null)
  assert.equal(f(r,{...m,delivered:false}),null)
 }
})
test('late repair and the current signal win are not added to the issue history',t=>{
 const {r,m,monitor,w,date}=fixture(t,'monitor')
 const f=monitor(a=>a[0].settled=date(4))
 assert.equal(f(r,m),null)
 assert.deepEqual(f(r,{...m,forwardHits:1,forwardCompleted:2}),{hits:1,completed:2,windows:[w(2)]})
})
test('same-day verified monitor audit can supply the exact Level 2 forward history',t=>{
 const {r,m,dir,snapshot,entry,w}=fixture(t,'monitor','A',20)
 const day=r.origin,entries=Array.from({length:21},(_,i)=>entry(i))
 for(const e of entries)e.status='win'
 entries[20].status='pending'
 delete entries[20].settled
 const alert={day,symbol:r.ticker,close:r.close,through:r.due,category:'A',method:m.method,direction:'bear',
  wins:m.hits,n:m.completed,valN:10,valWins:1}
 snapshot({day,entries,stats:summarize(entries,[])},{day,approved:[alert],notifications:[
  {level:2,alert,forward:{wins:20,n:20,dates:20}}]})
 const f=forwardBook({dir})
 const method={...m,forwardHits:null,forwardCompleted:null}
 assert.deepEqual(f({...r,level:2},method),{hits:20,completed:20,windows:Array.from({length:20},(_,i)=>w(i))})
 assert.equal(f(r,method),null)
})
test('unavailable, corrupt, wrong-window and overlapping records fail closed',t=>{
 const {r,m,dir,monitor}=fixture(t,'monitor')
 assert.equal(forwardBook({dir})(r,m),null)
 assert.equal(monitor(undefined,s=>s.ledger.entries[0].base=42)(r,m),null)
 for(const change of [
  a=>a[0].due=next(a[0].due),
  a=>a[1].origin=a[0].origin,
  a=>a[0].direction=1,
  a=>a.pop(),
  a=>a[0].settled=a[0].origin
 ])assert.equal(monitor(change)(r,m),null)
})
test('ensemble credits the specific group and direction and verifies retained outcomes against prices',t=>{
 const {r,m,dir,date,snapshot,w}=fixture(t,'ensemble','C')
 r.level=2
 Object.assign(m,{method:'E/AB',basis:'forward',hits:2,completed:3,evidence:['Ensemble receipt'],
  forwardHits:null,forwardCompleted:null})
 const origins=Object.fromEntries([0,1,2].map(i=>[date(i),true]))
 const training=[0,1,2].map(i=>({symbol:'ABC',category:'C',origin:date(i),due:date(i+1),
  settled:date(i+1),up:i===0,down:i===2}))
 const ledger={day:r.origin,version:1,byTicker:{'ABC/AB/C/-1':{origins,n:3,dates:3,wins:2}},
  open:[{symbol:'ABC',origin:r.origin,due:r.due,category:'C',close:100,decisions:{AB:-1}}],training}
 snapshot(ledger)
 const rows=Array.from({length:16},(_,i)=>({date:next(start,i),close:100,high:i===1?119:105,low:i===11?83:93}))
 const load=(s,day)=>{assert.equal(s,r.ticker);assert.equal(day,r.origin);return rows}
 const f=forwardBook({dir,load})
 assert.deepEqual(f(r,m),{hits:2,completed:3,windows:[w(0),w(2)]})
 assert.equal(f(r,{...m,method:'E/AC'}),null)
 assert.equal(f(r,{...m,hint:'bull'}),null)
 assert.equal(f(r,{...m,hits:3}),null)
 rows[1].high=115
 assert.equal(f(r,m),null)
 rows[1].high=119
 training.shift()
 snapshot(ledger)
 assert.equal(forwardBook({dir,load})(r,m),null)
})

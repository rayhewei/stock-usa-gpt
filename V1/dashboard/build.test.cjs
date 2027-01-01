'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const path=require('node:path'),fs=require('node:fs'),z=require('node:zlib')
const {build,loadIndex,panel,markChanges}=require('./build.cjs')
const a='2026-12-23',b='2026-12-24'
const method=(hits,completed)=>({source:'A',method:'rule',direction:'bull',hits,completed})
const row=(ticker,category,methods=[method(5,5)])=>({ticker,category,close:20,methods,forward:[]})
test('unique categories and separate methods respect exact 90%, small samples, unrelated losses and forward validation',()=>{
 const x=panel([row('AAA','A',[method(5,5),method(1,9)]),row('BBB','A',[method(1,5)]),
  row('AAA','B'),row('CCC','A',[method(9,10)]),row('DDD','C',[method(1,1)]),
  {...row('EEE','C',[]),forward:[method(2,2)]}])
 assert.deepEqual(x.five,{total:1,A:1,B:1,C:0})
 assert.equal(x.all.total,2)
 assert.equal(x.forward.C,1)
 assert.equal(x.validated.total,0)
})
test('X, directional C and either-side D count independently, with missing studies distinct from zero matches',()=>{
 const x=panel([row('AAA','C'),row('AAA','C15',[method(5,5),{...method(4,5),method:'weaker'}]),
  row('AAA','D',[{...method(11,12),direction:'either',hint:'bear'},{...method(5,5),method:'second',direction:'either',hint:'bull'}]),
  row('BBB','C15',[method(9,10)]),row('CCC','D',[method(0,5)]),row('DDD','D',[method(1,1)])])
 assert.deepEqual(x.five,{total:1,A:0,B:0,C:1,C15:1,D:1})
 assert.deepEqual(x.members,['AAA'])
 assert.deepEqual(x.all,{total:2,A:0,B:0,C:1,C15:1,D:2})
 const old=panel([],['A','B','C']),fresh=panel([],['A','B','C','C15','D'])
 for(const key of ['all','five','forward','validated']){
  assert.deepEqual(old[key],{total:0,A:0,B:0,C:0})
  assert.deepEqual(fresh[key],{total:0,A:0,B:0,C:0,C15:0,D:0})
 }
})
test('only compare consecutive closes with the same source scope, category set and roster size',()=>{
 const prev={day:a,members:['AAA'],scope:'V1-A only',coverageId:'10/ABC'}
 const cur={...prev,day:b,members:['BBB']}
 markChanges([prev,cur])
 assert.deepEqual(cur.changes,{day:a,added:['BBB'],removed:['AAA']})
 for(const edit of [{scope:'V1-A, S & T'},{coverageId:'20/ABC'},{coverageId:'10/AC'},{coverageId:'10/ABCC15D'},{day:'2026-12-28'}]){
  const changed={...cur,...edit}
  markChanges([prev,changed])
  assert.equal(changed.changes,null)
 }
})
test('archive survives daily rollover, delayed receipts, unavailable feeds and duplicate rebuilds',t=>{
 const dir=fs.mkdtempSync(path.join(__dirname,'.build-test-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const file=path.join(dir,'manifest.js')
 let today=a,complete=true,confirmed=null
 const refresh=()=>build({dir,asOf:today,report:{day:today,generatedAt:today+'T22:00:00Z',roster:{},organization:{},liveEnabled:false},
  adapter:{days:()=>[today],qualifications:()=>({complete,coverageId:'10/ABC',scope:complete?'V1-A, S & T':'V1-A only',
   rows:[row(complete?today===a?'AAA':'BBB':'CCC','A')]})},
  book:{days:[a],get:(day,old)=>({day,coverage:'partial',notes:[],rows:day===a?[{ticker:'AAA',approved:true,level:1,delivered:confirmed??old?.rows[0]?.delivered??null}]:[]})},
  legacy:day=>day===a?[{ticker:'XYZ',level:0,category:'A',direction:'bear',delivered:true}]:[]})
 refresh()
 const snapshot=path.join(dir,'sessions',a+'.js'),initial=fs.readFileSync(snapshot,'utf8')
 const payload=JSON.parse(initial.slice(initial.indexOf('=')+1,-2))
 assert.equal(JSON.parse(z.gunzipSync(Buffer.from(payload.data,'base64')))[0].ticker,'AAA')
 confirmed=true;today=b
 refresh();refresh()
 const days=loadIndex(file)
 assert.equal(days.length,2)
 assert.equal(days[0].signals.rows.length,2)
 assert.equal(days[0].signals.rows[0].delivered,true)
 assert.deepEqual(days[1].changes.added,['BBB'])
 assert.equal(fs.readFileSync(snapshot,'utf8'),initial)
 complete=false
 assert.equal(refresh().warnings.length,1)
 assert.deepEqual(loadIndex(file)[1].members,['BBB'])
})

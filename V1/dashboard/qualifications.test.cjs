'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {qualifications,days}=require('./qualifications.cjs')
const {sets,count,csv}=require('../director/objectives.cjs')
const {next}=require('../calendar.cjs')
const {spec}=require('../categories.cjs')
function save(file,data){
 fs.mkdirSync(path.dirname(file),{recursive:true})
 const body=typeof data==='string'?data:JSON.stringify(data)
 fs.writeFileSync(file,file.endsWith('.gz')?require('node:zlib').gzipSync(body):body)
}
const asOf='2026-12-24',prior='2026-12-23'
function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ticker-dashboard-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const root=path.join(dir,'V1'),work=path.join(root,'director/work')
 const options={root,asOf}
 const symbols=['AAA','BBB','CCC','PRICE']
 const price=s=>s==='PRICE'?9:21
 fs.writeFileSync(path.join(dir,'StockTicker.txt'),symbols.join('\n'))
 function panel(day,records){
  const snapshot=symbols.map(symbol=>({symbol,day,category:'A',close:price(symbol)}))
  const watch=records.map(r=>({symbol:'AAA',day,category:'A',direction:'bull',method:'one',close:21,wins:5,n:5,...r}))
  return {day,snapshot,watch}
 }
 const screen=panel(asOf,[{},{method:'weaker',wins:4},{symbol:'BBB',wins:9,n:10},{symbol:'CCC',wins:0},
  {symbol:'PRICE',close:9},{symbol:'GONE'},{symbol:'BBB',day:prior},{symbol:'CCC',close:22}])
 save(path.join(root,'latest.json'),screen)
 save(path.join(root,'history',prior+'-aaa000000000.json'),panel(prior,[{symbol:'CCC'}]))
 function publish(history,forward=[],legacy=false){
  const roster=['AAA','BBB','CCC']
  const groups=sets(history,forward,new Set(roster))
  if(legacy){delete groups.C15;delete groups.D}
  const counts=count(groups)
  save(path.join(work,'historical.csv'),csv(history))
  save(path.join(work,'prospective.csv'),csv(forward))
  save(path.join(work,'sessions',asOf+'.json.gz'),{day:asOf,liveEnabled:false,roster,groups,counts})
  save(path.join(work,'report.json'),{day:asOf,liveEnabled:false,counts,completeHistory:true,completeForward:true})
 }
 return {root,options,work,publish}
}
const one={ticker:'AAA',category:'A',source:'A',method:'scanner',direction:1,hits:5,completed:5}
test('a stale same-day director report cannot override the scanner price and volume screen',t=>{
 const {root,options,publish}=fixture(t)
 const pathName=path.join(root,'latest.json')
 const priceScreen={total:4,minimum:3,minimumVolume:100000,above:3,missing:0,optionable:4,lowVolume:1,atOrBelow:0,unlisted:0}
 save(pathName,{...JSON.parse(fs.readFileSync(pathName)),priceScreen})
 publish([one])
 const result=qualifications(asOf,options)
 assert.equal(result.scope,'V1-A only')
 assert.deepEqual(result.screen,priceScreen)
 assert.match(result.coverageId,/P3V100000$/)
})
test('scanner archive keeps one qualifying method independent of weaker records, unrelated tickers, exact 90%, stale closes and $9',t=>{
 const {options}=fixture(t)
 assert.deepEqual(days(options),[prior,asOf])
 const result=qualifications(asOf,options)
 assert.equal(result.complete,false)
 assert.equal(result.rows.length,1)
 assert.deepEqual(result.rows[0],{ticker:'AAA',category:'A',close:21,methods:[
  {method:'one',source:'A',direction:'bull',hits:5,completed:5}
 ],forward:[],additional:false})
 assert.throws(()=>qualifications('2026-12-28',options))
 assert.throws(()=>qualifications('2026-12-20',options))
 assert.equal(qualifications('2026-12-22',options).scope,'Unavailable')
})
test('scanner and director keep X, directional C and D distinct and attach D rates only to matching histories',t=>{
 const {root,work,options,publish}=fixture(t)
 const categories=['A','B','C','C15','D']
 assert.deepEqual(qualifications(prior,options).studied,['A'])
 const snapshot=['AAA','BBB','CCC'].flatMap(symbol=>categories.map(category=>({symbol,category,day:asOf,close:21})))
 const d={symbol:'AAA',category:'D',method:'scanner',direction:'bear',day:asOf,close:21,wins:5,n:5,
  directionN:5,bullFirstPct:60,bearFirstPct:20,bothSameDayPct:20,neitherPct:0}
 const watch=[{...d,category:'C'},{...d,category:'C15',direction:'bull'},d,
  {...d,method:'weak',wins:4},{...d,symbol:'BBB',wins:9,n:10},{...d,symbol:'CCC',wins:0}]
 save(path.join(root,'latest.json'),{day:asOf,snapshot,watch})
 function check(result){
  assert.deepEqual(result.studied,categories)
  assert.deepEqual(result.rows.map(r=>r.ticker+'/'+r.category).sort(),['AAA/C','AAA/C15','AAA/D'])
  assert.equal(result.rows.find(r=>r.category==='C15').methods[0].direction,'bull')
  const methods=result.rows.find(r=>r.category==='D').methods
  assert.deepEqual(methods.filter(m=>m.source==='A'),[{source:'A',method:'scanner',direction:'either',hint:'bear',
   hits:5,completed:5,bullPct:60,bearPct:20,bothPct:20,neitherPct:0}])
  return methods.find(m=>m.source==='T')
 }
 assert.equal(check(qualifications(asOf,options)),undefined)
 publish([{...one,category:'C',direction:-1},{...one,category:'C15'},{...one,category:'D',direction:-1},
  {...one,category:'D',source:'T',method:'new'}])
 const report=path.join(work,'report.json'),generatedAt=asOf+'T22:00:00Z'
 save(report,{...JSON.parse(fs.readFileSync(report,'utf8')),generatedAt})
 const first={ticker:'AAA',method:'new',direction:1,hits:5,completed:5,bullPct:40,bearPct:60,bothPct:0,neitherPct:0}
 const file=path.join(work,'first-moves.json.gz')
 save(file,{day:asOf,generatedAt,rows:[first,{...first,direction:-1,bullPct:100,bearPct:0}]})
 const result=qualifications(asOf,options)
 assert.equal(result.complete,true)
 const m=check(result)
 assert.deepEqual([m.hint,m.bullPct,m.bearPct,m.bothPct,m.neitherPct],['bull',40,60,0,0])
 save(file,{day:asOf,generatedAt:asOf+'T21:00:00Z',rows:[first]})
 assert.equal(check(qualifications(asOf,options)).bullPct,undefined)
})
test('a same-close research study supplements a legacy director session without creating forward evidence',t=>{
 const {root,options,publish}=fixture(t)
 const symbols=['AAA','BBB','CCC'],snapshot=categories=>symbols.flatMap(symbol=>categories.map(category=>({
  symbol,category,day:asOf,close:21,through:next(asOf,spec(category).h)})))
 save(path.join(root,'latest.json'),{day:asOf,snapshot:snapshot(['A','B','C']),watch:[]})
 publish([{...one,category:'C'}],[],true)
 const file=path.join(root,'supervisor/private/fifteen/latest.json'),summary=[{category:'C15'},{category:'D'}]
 const study={day:asOf,researchOnly:true,scanned:symbols.length,summary,snapshot:snapshot(['C15','D']),
  watch:snapshot(['C15','D']).filter(r=>r.symbol==='AAA').map(r=>({...r,method:'scanner',direction:'bull',
   n:5,wins:5,directionN:5,bullFirstPct:60,bearFirstPct:40,bothSameDayPct:0,neitherPct:0}))}
 save(file,{...study,day:prior})
 const old=qualifications(asOf,options)
 assert.equal(old.complete,true)
 assert.deepEqual(old.studied,['A','B','C'])
 assert.deepEqual(old.rows.map(r=>r.category),['C'])
 save(file,study)
 const result=qualifications(asOf,options)
 assert.equal(result.complete,true)
 assert.notEqual(result.coverageId,old.coverageId)
 assert.deepEqual(result.rows.map(r=>r.category).sort(),['C','C15','D'])
 assert.ok(result.rows.every(r=>r.forward.length===0))
 assert.match(result.notes.join(' '),/historical research only/i)
})
test('director deduplicates tickers, never pools side samples, separates historical, forward-only and validated evidence',t=>{
 const {options,publish}=fixture(t)
 const c={...one,category:'C',ticker:'BBB',policy:'fixed',source:'T',method:'filter, "alpha"'}
 publish([one,{...one,method:'weak',hits:2},{...one,method:'second',source:'S'},
  {...one,hits:9,completed:10,ticker:'CCC'},c,{...c,direction:-1,hits:1,completed:1},
  {...c,ticker:'PRICE'},{...c,ticker:'GONE'}],
  [{...one,source:'monitor',validated:false,hits:1,completed:1},
   {...one,source:'ensemble',ticker:'CCC',category:'B',direction:-1,hits:20,completed:20,validated:true}])
 const result=qualifications(asOf,options)
 assert.equal(result.complete,true)
 assert.equal(result.forwardComplete,true)
 assert.equal(result.rows.length,3)
 const [a,b,f]=result.rows
 assert.equal(a.methods.length,2)
 assert.equal(a.forward[0].validated,false)
 assert.equal(a.forward[0].completed,1)
 assert.equal(b.additional,true)
 assert.deepEqual(b.methods.map(r=>[r.direction,r.hint,r.completed]),[['either','bull',5],['either','bear',1]])
 assert.equal(b.methods[0].method,c.method)
 assert.equal(b.methods[0].policy,c.policy)
 assert.deepEqual(f.methods,[])
 assert.equal(f.forward[0].validated,true)
 assert.equal(f.forward[0].direction,'bear')
 const old=qualifications(prior,options)
 assert.equal(old.scope,'V1-A only')
 assert.equal(old.rows.length,1)
 assert.equal(old.rows[0].ticker,'CCC')
 assert.deepEqual(old.rows[0].forward,[])
})
test('current director prices and session group memberships cannot conflict with the matching scanner day',t=>{
 const {root,options,work,publish}=fixture(t)
 publish([one,{...one,ticker:'BBB',source:'S'}])
 save(path.join(root,'ml/work/input.json'),{day:asOf,closes:{AAA:21,BBB:9}})
 const mismatched=qualifications(asOf,options)
 assert.equal(mismatched.complete,false)
 assert.deepEqual(mismatched.rows.map(r=>r.ticker),['AAA'])
 save(path.join(root,'ml/work/input.json'),{day:prior,closes:{AAA:1,BBB:1}})
 assert.equal(qualifications(asOf,options).complete,true)
 save(path.join(work,'historical.csv'),csv([one]))
 assert.equal(qualifications(asOf,options).scope,'V1-A only')
})

'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm')
const {spec,categoryLabel,targets}=require('../categories.cjs')
const {next}=require('../calendar.cjs')

// Run the actual viewer and capture browser downloads without network or DOM dependencies.
function viewer(input){
 const nodes={},get=id=>nodes[id]??={classList:{},showModal(){},parentElement:{},querySelector:()=>({})}
 let blob
 const document={getElementById:get,createElement:()=>({click(){}})}
 const URL={createObjectURL(file){blob=file;return 'blob:test'}}
 const js=fs.readFileSync(path.join(__dirname,'app.js'),'utf8')
 const api=vm.runInNewContext(js.slice(0,js.indexOf("document.addEventListener('click'"))+`
  return {go,showSignal(r){
   manifest=viewIndex({days:[{day:r.origin,signals:{rows:[r],coverage:'observed'}}]})
   current=manifest.days[0]
   controls();list();openRow(result[0])
  }}
 })()`,{document,URL,Blob,setTimeout(){},clearTimeout(){}})
 api.showSignal(input)
 return {table:nodes.list.innerHTML,detail:nodes.content.innerHTML,
  async export(hits=false){api.go(hits?'export-hits':'export');return blob.text()}}
}
const origin='2026-12-30'
function move(category,start,side='bull'){
 const d={base:100,origin:start,due:next(start,spec(category).h),first:next(start)}
 if(side!=='bear')Object.assign(d,{highPct:50.12,highDate:next(start,2)})
 if(side!=='bull')Object.assign(d,{lowPct:-50.24,lowDate:side==='both'?next(start,3):next(start)})
 return d
}
function signal(category,side){
 const direction=spec(category).either?'either':side
 const {bullAbove,bearBelow}=targets(100,category)
 return {category,direction,ticker:'TEST',level:1,origin,close:100,due:next(origin,spec(category).h),
  upper:direction==='bear'?null:bullAbove,lower:direction==='bull'?null:bearBelow,
  status:'win',delivered:true,approved:true,source:'Monitor receipt',outcomeMove:move(category,origin,side),
  methods:[{method:'VolatileMomentum',direction,hits:2,completed:2,delivered:true,
   historyMoves:[move(category,'2026-04-01',side),move(category,'2026-08-03',side)],
   forwardHits:1,forwardCompleted:2,forwardMoves:[move(category,'2026-11-02',side)]}]}
}
for(const [category,side] of [['A','bull'],['B','bear'],['C15','bear'],['D','both'],['C','both']]){
 test('hit dates, signed moves and separate evidence for Category '+categoryLabel(category),async()=>{
  const v=viewer(signal(category,side))
  assert.match(v.table,/View hit moves/)
  assert.equal((v.detail.match(/class="hit-row"/g)||[]).length,4)
  assert.match(v.detail,/Historical hits · 2 of 2 predictions/)
  assert.match(v.detail,/Forward hits · 1 of 2 predictions/)
  assert.match(v.detail,/data-phase="outcome"/)
  assert.match(v.detail,/datetime="2026-04-01"/)
  assert.equal((v.detail.match(/\+50\.12%/g)||[]).length,side==='bear'?0:4)
  assert.equal((v.detail.match(/-50\.24%/g)||[]).length,side==='bull'?0:4)
  const csv=await v.export()
  assert.match(csv,/"Historical hit moves","Forward hit moves","Signal outcome move"/)
  assert.ok(csv.includes('"TEST","'+categoryLabel(category)+'"'))
  assert.equal(csv.split('\r\n').length,2)
  const lines=(await v.export(true)).split('\r\n')
  assert.equal(lines.length,5)
  assert.equal(lines.filter(l=>l.includes('"historical"')).length,2)
  assert.equal(lines.filter(l=>l.includes('"forward"')).length,1)
  assert.equal(lines.filter(l=>l.includes('"This signal"')).length,1)
  if(side!=='bull')assert.match(lines.at(-1),/"-50\.24","2026-08-/)
  if(side!=='bear')assert.match(lines.at(-1),/"50\.12","2026-08-/)
 })
}
test('mixed delivery keeps the current outcome and every method separate',async()=>{
 const r=signal('D','both')
 const [first]=r.methods
 const second={...first,method:'Second',historyMoves:[move('D','2026-02-02')],forwardCompleted:0,forwardHits:0,forwardMoves:[]}
 const withheld={...first,method:'Other',hits:9,completed:9,delivered:false,historyMoves:[move('D','2026-01-05')]}
 r.methods.push(second,withheld)
 const v=viewer(r)
 assert.doesNotMatch(v.detail,/2026-01-05/)
 assert.match(v.detail,/Verified prices for 1 of 2 hits/)
 assert.match(v.detail,/No completed predictions at issue/)
 assert.match(v.table,/2\/2/)
 const csv=await v.export(true)
 assert.equal(csv.split('\r\n').length,6)
 assert.doesNotMatch(csv,/Other/)
 assert.equal((csv.match(/"Second"/g)||[]).length,1)
 assert.equal((csv.match(/"This signal"/g)||[]).length,1)
})
test('forward-only evidence never appears as historical or as an unsettled win',async()=>{
 const r=signal('B','bull')
 r.status='pending'
 r.methods=[{method:'E/consensus',basis:'forward',hits:2,completed:2,direction:r.direction,
  delivered:true,forwardMoves:r.methods[0].historyMoves}]
 const v=viewer(r)
 assert.match(v.detail,/Forward hits · 2 of 2 predictions/)
 assert.doesNotMatch(v.detail,/Historical hits|data-phase="outcome"/)
 const csv=await v.export(true)
 assert.equal(csv.split('\r\n').length,3)
 assert.doesNotMatch(csv,/historical|This signal/)
})
test('legacy and missing evidence show unavailable, zero and unconfirmed distinctly',()=>{
 const r=signal('A','bull')
 r.status='loss'
 r.methods=[{method:'Legacy',direction:'bull',hits:5,completed:5,forwardHits:0,forwardCompleted:3,forwardMoves:[]}]
 const v=viewer(r)
 assert.match(v.detail,/Historical hits · 5 of 5 predictions.*Individual price moves unavailable/)
 assert.match(v.detail,/Forward hits · 0 of 3 predictions.*No hits/)
 assert.doesNotMatch(v.detail,/export-hits|NaN|undefined/)
 r.delivered=null
 const hidden=viewer(r)
 assert.doesNotMatch(hidden.table,/View hit moves/)
 assert.doesNotMatch(hidden.detail,/Stock price moves/)
})

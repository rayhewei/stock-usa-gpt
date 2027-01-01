'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {categories,monitorCategories,spec,targets,categoryLabel}=require('../categories.cjs')
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm')
test('X keeps the two-sided five-session targets and a single evidence key',()=>{
 assert.deepEqual(categories.map(categoryLabel),['A','B','X'])
 assert.equal(spec('X'),spec('C'))
 assert.deepEqual(spec('X'),{h:5,t:.15,either:true})
 assert.deepEqual(targets(100,'X'),{bullAbove:115,bearBelow:85})
 assert.deepEqual(monitorCategories.map(categoryLabel),['A','B','X','C','D'])
 for(const category of ['C15','D']){
  assert.deepEqual(targets(100,category),{bullAbove:150,bearBelow:50})
  assert.equal(spec(category).inclusive,true)
  assert.equal(spec(category).h,15)
  assert.equal(spec(category).either,category==='D')
 }
})
// Exercise the viewer's actual renderers and CSV builder offline. Replace the
// browser event loop and downloads, leaving both saved and hosted data alone.
function viewer(js){
 const nodes={},get=id=>nodes[id]??={classList:{},showModal(){},parentElement:{},querySelector:()=>({})}
 let exported=null
 const document={getElementById:get,createElement:()=>({click(){}})}
 const URL={createObjectURL(blob){exported=blob;return 'blob:mock'}}
 const app=js.slice(0,js.indexOf("document.addEventListener('click'"))
 const api=vm.runInNewContext(app+`
 return {viewIndex,viewRow,direction,methodLine,targets,openRow,metrics,controls,list,lacksCoverage,
  select(d,which,category,input){
   manifest={days:[d]}; current=d; panelDay=d.day;rows=input.map(viewRow)
   view=which==='history'?'history':'daily';tab=which;filters.category=category
   controls();list();return result
  },
  download}
 })()`,{document,URL,Blob,setTimeout(){},clearTimeout(){}})
 return {...api,nodes,async csv(){api.download();return (await exported.text()).replace(/^\uFEFF/,'')}}
}
for(const file of ['app.js','online/ui/app.js']){
 // The hosted viewer has its own Git checkout. If present, require its UI files.
 const options=file.startsWith('online/')&&!fs.existsSync(path.join(__dirname,'online'))
  ?{skip:'Separate dashboard site checkout is absent'}:{}
 test(file+' shows both first-target rates for each delivered X and D method without pooling',options,async()=>{
  const v=viewer(fs.readFileSync(path.join(__dirname,file),'utf8'))
  const text=el=>el.innerHTML.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ')
  const m={direction:'either',hint:'bull',method:'Test',basis:'historical',delivered:true,hits:11,completed:12,
   bullPct:50,bearPct:41.7,bothPct:0,neitherPct:8.3}
  for(const key of ['C','D']){
   const category=key==='C'?'X':'D'
   const raw={ticker:'TEST',origin:'2026-12-29',due:key==='D'?'2027-01-21':'2027-01-06',direction:'either',
    category:key,close:100,level:1,approved:true,delivered:true,methods:[
     {...m,method:'Withheld',delivered:false,bullPct:91.7,bearPct:0},
     {...m,method:'Other',hint:'bear',basis:'forward',completed:5,hits:5,bullPct:0,bearPct:80,bothPct:20,neitherPct:0},m]}
   const d=v.viewIndex({days:[{day:raw.origin,signals:{rows:[raw],coverage:'observed'}}]}).days[0]
   const [r]=v.select(d,'signals',category,[raw])
   assert.match(text(v.nodes.list),/Test Bullish 50% Bearish 41.7% Other Bullish 0% Bearish 80%/)
   assert.doesNotMatch(text(v.nodes.list),/Withheld|91.7%/)
   v.openRow(r)
   const detail=text(v.nodes.content)
   assert.match(detail,/12 completed historical predictions/)
   assert.match(detail,/5 completed forward predictions/)
   assert.match(detail,/Both same day 20% Neither 0%/)
   assert.match(detail,/Both same day 0% Neither 8.3%/)
   assert.match(await v.csv(),/"50","41.7","0","8.3"/)
   assert.match(v.direction({...m,bearPct:null},category),/unavailable/)
  }
 })
 test(file+' maps saved category records once and preserves method owners',options,()=>{
  const js=fs.readFileSync(path.join(__dirname,file),'utf8')
  const helpers=js.slice(js.indexOf('const viewRow='),js.indexOf('const cats='))
  const {viewIndex,viewRow}=vm.runInNewContext(helpers+'\n;({viewIndex,viewRow})')
  const methods=[{source:'C',hits:5,completed:5}]
  const rows=['A','B','C'].map(category=>({category,methods}))
  const saved={days:[{five:{total:2,A:1,B:1,C:2},signals:{rows}}]}
  const day=viewIndex(saved).days[0]
  assert.equal(day.five.X,2)
  assert.equal(day.five.C,undefined)
  assert.equal(day.five.D,undefined)
  assert.equal(day.five.total,2)
  assert.deepEqual(day.signals.rows.map(r=>r.category),['A','B','X'])
  assert.equal(rows[2].category,'C')
  assert.equal(viewRow(rows[2]).methods,methods)
  assert.equal(viewRow(viewRow(rows[2])).category,'X')
  assert.equal(methods[0].source,'C')
 })
 test(file+' keeps legacy X, inclusive C and two-sided D separate in filters, details and exports',options,async()=>{
  const v=viewer(fs.readFileSync(path.join(__dirname,file),'utf8'))
  const common={method:'Test',completed:10,hits:10,source:'C'}
  const split={...common,direction:'either',bullPct:60,bearPct:30,bothPct:10,neitherPct:0}
  const base={ticker:'TEST',origin:'2026-12-29',due:'2027-01-21',close:100,level:1,approved:true,delivered:true,forward:[]}
  const input=[
   {...base,category:'C',upper:115,lower:85,methods:[{...common,direction:'either'}]},
   {...base,category:'C15',upper:150,methods:[{...common,direction:'bull'}]},
   {...base,category:'D',upper:150,lower:50,methods:[split]}
  ]
  const raw={day:base.origin,five:{total:1,A:0,B:0,C:1,C15:1,D:1},revision:'x',signals:{rows:input,coverage:'observed'}}
  const d=v.viewIndex({days:[raw]}).days[0]
  assert.equal(d.five.C,1)
  assert.equal(d.five.D,1)
  assert.equal(d.five.X,1)
  assert.equal(v.viewRow(v.viewRow(input[1])).category,'C')
  v.metrics(d)
  assert.doesNotMatch(v.nodes.metrics.innerHTML,/NaN/)
  for(const [c,key] of [['C','C15'],['X','C'],['D','D']]){
   const selected=v.select(d,'signals',c,input)
   assert.equal(selected.length,1)
   assert.equal(selected[0].category,c)
   assert.equal(selected[0].methods,input.find(r=>r.category===key).methods)
  }
  assert.match(v.nodes.list.innerHTML,/≥ \$150\.00/)
  assert.match(v.nodes.list.innerHTML,/≤ \$50\.00/)
  assert.match(v.nodes.list.innerHTML,/Bullish first 60% · Bearish first 30% · Both same day 10% · Neither 0%/)
  assert.match(v.direction({direction:'either',completed:5},'D'),/unavailable/)
  assert.match(v.methodLine({...common,category:'D'}),/unavailable/)
  const [row]=v.select(d,'qualified','D',input)
  v.openRow(row)
  assert.match(v.nodes.content.innerHTML,/V1-C · Category D/)
  assert.match(v.nodes.content.innerHTML,/Bullish first 60% · Bearish first 30% · Both same day 10% · Neither 0%/)
  assert.match(await v.csv(),/"TEST","D".*"60","30","10","0"/)
  const old=v.viewIndex({days:[{...raw,five:{total:1,A:0,B:0,C:1},signals:{rows:input.slice(0,1)}}]}).days[0]
  v.metrics(old)
  assert.doesNotMatch(v.nodes.metrics.innerHTML,/NaN/)
  assert.match(v.nodes.metrics.innerHTML,/C<i>.*<b>—<\/b>/)
  v.select(old,'signals','C',input.slice(0,1))
  assert.match(v.nodes.list.innerHTML,/Category C unavailable/)
  v.select(old,'history','all',[])
  assert.match(await v.csv(),/"A","B","C","D","X".*[\r\n]+.*"0","0","","","1"/)
 })
}

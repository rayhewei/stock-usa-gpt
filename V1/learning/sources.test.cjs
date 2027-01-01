'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),z=require('node:zlib')
const {calls}=require('./sources.cjs')
const {validCall}=require('./cases.cjs')
const {digest}=require('../organization/validation.cjs')
const origin='2026-12-17',recorded='2026-12-17T22:10:00.000Z'
const row={symbol:'TWLO',category:'A',direction:-1,base:177.18,origin,due:'2026-12-24'}
function fixture(t){
 const tmp=path.resolve(os.tmpdir()),dir=fs.mkdtempSync(path.join(tmp,'v1-calls-')),root=path.join(dir,'V1')
 t.after(()=>{
  assert(path.dirname(dir)===tmp&&path.basename(dir).startsWith('v1-calls-'))
  fs.rmSync(dir,{recursive:true,force:true})
 })
 function put(name,obj){
  const file=path.join(root,name)
  fs.mkdirSync(path.dirname(file),{recursive:true})
  const content=typeof obj==='string'?obj:JSON.stringify(obj)
  fs.writeFileSync(file,name.endsWith('.gz')?z.gzipSync(content):content)
 }
 return {root,put}
}
test('only original ledger decisions enter review, with the correct owner, side and expiry',t=>{
 const {root,put}=fixture(t)
 assert.deepEqual(calls(root),[])
 put('supervisor/private/monitor.json.gz',{entries:[{...row,id:'TWLO/TrendPullback/bear',status:'loss'}]})
 for(const name of ['ai-research/output','lab/output','candles/output','discovery/output','pretrain/work','gpu-research/work']){
  put(name+'/state.json',{ledger:{entries:[{...row,id:'original'}],stats:[row]},candidates:[row]})
 }
 put('vision/work/ledger.json.gz',{rows:[{...row,monitor:true},{...row,category:'C',direction:'either',vision:true,fusion:true}]})
 const a=calls(root)
 assert.equal(a.length,9)
 assert(a.every(validCall))
 assert.deepEqual(a[0],{source:'monitor',owner:'A',method:'TrendPullback',...row})
 assert.deepEqual(a.filter(x=>x.source==='research').map(x=>x.owner),[...'ABCDFG'])
 assert(a.filter(x=>x.owner==='I').every(x=>x.direction===0))
 put('lab/output/state.json',{ledger:{entries:[{...row,id:'bad',due:origin}]}})
 assert.throws(()=>calls(root),/Invalid research forecast/)
})
test('cloud-only monitor evidence is preserved and shared forecasts are imported once',t=>{
 const {root,put}=fixture(t)
 const e={...row,id:'TWLO/TrendPullback/bear'}
 put('supervisor/private/monitor.json.gz',{entries:[e]})
 const ledger={day:row.due,entries:[e,{...e,symbol:'XYZ',id:'XYZ/TrendPullback/bear'}]}
 put('learning/work/cloud-monitor.json.gz',ledger)
 const bytes=z.gzipSync(JSON.stringify(ledger))
 const {validate}=require('./cloud.cjs')
 assert.equal(validate(bytes,row.due).entries.length,2)
 assert.throws(()=>validate(bytes,origin))
 assert.deepEqual(calls(root).map(x=>x.source),['monitor','github-monitor'])
})
test('ensemble deduplicates mirrors and recovers settled methods only from dated evidence',t=>{
 const {root,put}=fixture(t)
 const ballot={...row,base:undefined,close:row.base,decisions:{BCD:-1}}
 put('ensemble/output/ledger.json.gz',{open:[ballot],training:[row],
  byTicker:{'TWLO/weighted/A/-1':{origins:{[origin]:true}},'TWLO/A/A/1':{wins:1,n:1},'NOPE/B/A/-1':{origins:{[origin]:true}}},
  recentMisses:[row]})
 put('supervisor/private/ensemble-check.json.gz',{open:[{...ballot,close:177.2}]})
 assert.deepEqual(calls(root).map(x=>x.base),[row.base])
 put('../StockData/TWLO.csv','date,open,high,low,close,volume\n2026-12-17,180,184,176,177.18,50000\n')
 const a=calls(root)
 assert.deepEqual(a.map(x=>x.method),['E/BCD','E/weighted','E/adaptive'])
 assert(a.every(x=>x.base===row.base&&x.owner==='E'&&validCall(x)))
})
test('K checks frozen votes and predictions, sealed trials and specialist records',t=>{
 const {root,put}=fixture(t)
 const seal=body=>({...body,hash:digest(body)})
 const pick={...row,category:'C',direction:2}
 const slate={day:origin,recorded,scanned:1,requested:1,trainedThrough:'',policy:'p',dataHash:'h',
  sources:{A:{day:origin,hash:'a'},C:{day:origin,hash:'c'}},
  rows:[{...pick,votes:{A:1,C:2},calls:{equal:{d:2,p:.5},J:{d:2,p:.6},N1:{id:'cfg',d:2,p:.6}}}]}
 const issue=seal({kind:'issue',day:origin,slate,prev:'root'})
 put('organization/work/ledger.json.gz',[issue])
 const header={day:origin,recorded,previous:'root',liveEnabled:false,source:issue.hash}
 const file='vision/specialists/work/rounds/'+origin+'/I1/record.json'
 const record=seal({...header,id:'I1',picks:[{...pick,direction:'either'}],proposal:{choice:'geom10'},control:[row]})
 put(file,record)
 const proposal={category:'C',experiment:'trend',relation:'above',threshold:.5}
 put('brains/work/rounds/'+origin+'/B/record.json',seal({...header,id:'B',proposal,trial:{summary:{diagnosticOnly:false},picks:[pick]}}))
 const a=calls(root)
 assert.deepEqual(a.map(x=>x.owner),[...'ACJJNIB'])
 assert.equal(a.filter(x=>x.direction===0).length,6)
 assert(a.every(validCall))
 put(file,{...record,picks:[]})
 assert.throws(()=>calls(root),/Changed I1/)
 put('organization/work/ledger.json.gz',[{...issue,day:'2026-12-16'}])
 assert.throws(()=>calls(root),/Changed ledger/)
})

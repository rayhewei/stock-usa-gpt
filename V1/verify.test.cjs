const {test}=require('node:test'),assert=require('node:assert/strict')
const {parse,assess,deliveryScreen}=require('./verify.cjs')
const day='2026-12-16',q={open:100,high:105,low:95,close:100,volume:100}
test('price confirmation cannot round across the strict $3 boundary',()=>{
 const feeds={nasdaq:{...q,close:3},stockAnalysis:{...q,close:3.001}}
 assert.equal(assess(3.001,feeds,null,[]),'review')
 assert.equal(assess(3,feeds,null,[]),'review')
 feeds.nasdaq.close=3.001
 assert.equal(assess(3.001,feeds,null,[]),'matched')
})
test('both verification paths require a listed ticker, fresh close and qualifying share volume',t=>{
 const fs=require('node:fs'),path=require('node:path')
 const root=fs.mkdtempSync(path.join(__dirname,'.verify-'))
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 fs.mkdirSync(path.join(root,'V1'))
 fs.writeFileSync(path.join(root,'StockTicker.txt'),'TEST\nRETIRED\n')
 const a={day,symbol:'TEST',close:3.001,volume:100001}
 for(const mode of [true,false])assert.equal(deliveryScreen(day,mode,root)(a),false)
 fs.writeFileSync(path.join(root,'V1/optionable.csv'),
  'symbol,exchange,ETF,matchingOCCRoot,OCC,Cboe,Nasdaq\nTEST,Q,N,Y,Y,Y,Y\nOTHER,Q,N,Y,Y,Y,Y\n')
 // The separate ensemble publisher has a frozen alert and no price cache.
 const publish=deliveryScreen(day,true,root)
 assert.equal(publish(a),true)
 for(const changes of [{symbol:'RETIRED'},{symbol:'OTHER'},{day:'2026-12-15'},{close:3},
   {volume:100000},{volume:undefined},{volume:100001.2}])assert.equal(publish({...a,...changes}),false)
 const monitor=deliveryScreen(day,false,root)
 assert.equal(monitor(a),false)
 fs.mkdirSync(path.join(root,'StockData'))
 const write=(volume,date=day)=>fs.writeFileSync(path.join(root,'StockData/TEST.csv'),
  'date,open,high,low,close,volume\n'+date+',3,4,2,3.001,'+volume+'\n')
 write(100001)
 assert.equal(monitor(a),true)
 assert.equal(monitor({...a,close:3.002}),false)
 write(100000)
 assert.equal(monitor(a),false)
 write(100001,'2026-12-15')
 assert.equal(monitor(a),false)
})
test('a missing primary needs two distinct feeds, disagreement never passes',()=>{
 assert.equal(assess(100,{nasdaq:null,stockAnalysis:q},null,[]),'unavailable')
 assert.equal(assess(100,{nasdaq:null,stockAnalysis:q,sina:q},null,[]),'matched')
 assert.equal(assess(100,{nasdaq:{...q,close:101},stockAnalysis:q,sina:q},null,[]),'review')
})
test('only valid prices from the exact session and symbol',()=>{
 const json={data:{symbol:'WDC',tradesTable:{rows:[{date:'12/16/2026',open:'$331.87',high:'$348.88',low:'$329.72',close:'$347.80',volume:'7,998,136'}]}}}
 assert.equal(parse('nasdaq',json,'WDC',day).close,347.8)
 assert.throws(()=>parse('nasdaq',json,'AG',day))
 assert.throws(()=>parse('nasdaq',json,'WDC','2026-12-15'))
 assert.throws(()=>parse('sina',[{d:day,c:100}],'AG',day))
})
test('gap rule must also fire on verified bars, even with matching closes',()=>{
 const r=Array.from({length:80},()=>({...q,date:day}))
 const alerts=[{day,category:'A',direction:'bull',method:'GapFollowThrough'}]
 const g={...q,open:115,high:120,low:114,close:119,volume:500}
 r.push({...g,date:day})
 assert.equal(assess(119,{nasdaq:g,stockAnalysis:g},r,alerts),'matched')
 assert.equal(assess(119,{nasdaq:g,stockAnalysis:{...g,open:116}},r,alerts),'review')
 assert.equal(assess(119,{nasdaq:g,stockAnalysis:{...g,volume:15}},r,alerts),'review')
})

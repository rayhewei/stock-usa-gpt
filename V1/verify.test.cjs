const {test}=require('node:test'),assert=require('node:assert/strict')
const {parse,assess}=require('./verify.cjs')
const day='2026-12-16',q={open:100,high:105,low:95,close:100,volume:100}
test('price confirmation cannot round across the strict $9 boundary',()=>{
 const feeds={nasdaq:{...q,close:9},stockAnalysis:{...q,close:9.001}}
 assert.equal(assess(9.001,feeds,null,[]),'review')
 assert.equal(assess(9,feeds,null,[]),'review')
 feeds.nasdaq.close=9.001
 assert.equal(assess(9.001,feeds,null,[]),'matched')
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

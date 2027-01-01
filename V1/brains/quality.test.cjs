'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const {prepare,cacheFile}=require('./prepare.cjs'),{quality}=require('./quality.cjs')
const {digest}=require('../organization/validation.cjs'),{panel}=require('../organization/intelligence.cjs')
const {next}=require('../calendar.cjs')
function fixture(t){
 // Windows sandbox TEMP can exceed MAX_PATH with a full SHA-256 filename.
 const root=fs.mkdtempSync(path.join(__dirname,'quality-test-'))
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 const dir=path.join(root,'cache'),day='2026-12-22'
 const prices=[['TESTCO',{base:.26}],['SAMPLE',{base:5}]]
 const missing=[{symbol:'SHORT',reason:'short-history',rows:9}]
 const row={symbol:'TESTCO',origin:day,due:next(day,5),direction:1,base:.26,category:'A'}
 const a=[row,row,{...row,category:'C'},{...row,category:'C',direction:-1},
  {...row,symbol:'SAMPLE',base:5},{...row,symbol:'SAMPLE',base:5,direction:-1},
  {...row,base:.2646},{...row,symbol:'SHORT'},{...row,due:day},{...row,direction:2}]
 const b=[row]
 const source=picks=>({day,picks,hash:digest(picks)})
 const inputs={A:source(a),B:source(b)}
 const rows=panel(day,new Map(prices),inputs,{})
 const sources=Object.fromEntries(Object.entries(inputs).map(([id,{picks,...v}])=>[id,v]))
 const slate={day,rows,sources,scanned:2,requested:3,dataHash:digest(prices)}
 const body={day,kind:'issue',slate,prev:'root'}
 const s={day,issue:{...body,hash:digest(body)},report:{day,stage:'frozen'}}
 const save=(file,x)=>fs.writeFileSync(path.join(root,file+'.json'),JSON.stringify(x))
 save('latest',{day,requested:3,scanned:2,excluded:[{symbol:'SHORT',reason:'Insufficient history'}]})
 save('quote-check',{day,checks:[{day,symbol:'TESTCO',close:.26,status:'review',
  sources:{nasdaq:{close:.2646},stockAnalysis:{close:.2646}}}]})
 const opts={dir,root,prices:()=>({prices,missing}),fetchSources:async()=>inputs}
 return {s,opts,inputs,save}
}
test('P rejects an unscreened cached panel for a price-screened forecast',async t=>{
 const {s,opts}=fixture(t)
 const {hash,...body}=s.issue
 body.slate.minCloseExclusive=9
 s.issue={...body,hash:digest(body)}
 assert.equal((await prepare(s,opts)).panel,null)
})
test('P exactly reproduces J exclusions, merges and conflicting directions without changing inputs',async t=>{
 const {s,opts}=fixture(t)
 const original=JSON.stringify(s)
 assert.equal((await prepare(s,opts)).state,'complete')
 const q=quality(s,opts),m=q.summary
 assert.equal(JSON.stringify(s),original)
 assert.equal(q.liveEnabled,false)
 assert.equal(m.inputs,11)
 assert.equal(m.accepted,3)
 assert.equal(m.rejected,5)
 assert.equal(m.explainedRejected,5)
 assert.equal(m.collapsed,3)
 assert.equal(m.rejectedFraction,5/11)
 assert.equal(m.opposingGroups,2)
 assert.equal(q.duplicates.find(x=>x.category==='C').retainedDirection,2)
 assert.equal(m.shortHistory,1)
 assert.equal(m.rejectionReasons['missing-price'],1)
 assert.equal(m.missingPriceCauses['short-history'],1)
 assert.equal(q.rejected.find(x=>x.symbol==='SHORT').additionalBarsNeeded,52)
 assert.equal(m.rejectionReasons['opposing-directions'],1)
 assert.equal(m.centRoundingConsistent,1)
 assert.equal(m.quoteReviews,1)
 assert.equal(m.quotesAgreeWithHigherPrecision,1)
 assert.equal(q.monitor.issues[0].status,'review')
 assert.doesNotMatch(JSON.stringify(m),/TESTCO|SAMPLE|SHORT/)
 let called=false
 const unexpected=()=>{called=true;throw Error('Unexpected access')}
 await prepare(s,{...opts,prices:unexpected,fetchSources:unexpected})
 assert.equal(called,false)
 assert.deepEqual(quality(s,opts),q)
})
test('P keeps verified sources during offline recovery and ignores stale and revised inputs',async t=>{
 const {s,opts,inputs,save}=fixture(t)
 const stale={...inputs.A,day:'2026-12-21'}
 await prepare(s,{...opts,fetchSources:async()=>({...inputs,A:stale})})
 assert.equal(quality(s,opts).sources.A.status,'stale')
 const bad={...inputs.A,picks:[]}
 await prepare(s,{...opts,fetchSources:async()=>({A:bad})})
 assert.equal(quality(s,opts).sources.A.status,'hash-mismatch')
 await prepare(s,{...opts,fetchSources:async()=>{throw Error('offline')}})
 save('quote-check',{day:'2026-12-21',checks:[]})
 save('latest',{day:'2026-12-21',excluded:[]})
 const q=quality(s,opts)
 assert.equal(q.sources.B.status,'matched')
 assert.equal(q.summary.verifiedSources,1)
 assert.equal(q.summary.unexplainedRejected,5)
 assert.equal(q.summary.quoteReviews,null)
 assert.equal(q.monitor.scanAligned,false)
 assert.equal((await prepare(s,opts)).state,'complete')
})
test('P refuses to attribute rows to a revised price panel or a tampered cache or issue',async t=>{
 const {s,opts}=fixture(t)
 const changed=opts.prices()
 const revised=structuredClone(changed)
 revised.prices[0][1].base=77
 await prepare(s,{...opts,prices:()=>revised})
 assert.equal(quality(s,opts).summary.pricePanelVerified,false)
 assert.equal(quality(s,opts).summary.explainedRejected,0)
 await prepare(s,opts)
 const file=cacheFile(s,opts.dir)
 const {hash,...c}=JSON.parse(fs.readFileSync(file))
 c.sources.A.picks[0].base=999
 fs.writeFileSync(file,JSON.stringify({...c,hash:digest(c)}))
 assert.equal(quality(s,opts).cache,'invalid')
 assert.equal(quality(s,opts).summary.verifiedSources,0)
 s.issue.slate.rows[0].base=81
 assert.throws(()=>quality(s,opts),/Invalid or stale/)
})
test('P suppresses attributions when source votes disagree with the slate',async t=>{
 const {s,opts}=fixture(t)
 const {hash,...body}=s.issue
 body.slate.rows.find(x=>x.category==='A').votes.A=-1
 s.issue={...body,hash:digest(body)}
 await prepare(s,opts)
 const q=quality(s,opts)
 assert.equal(q.sources.A.status,'replay-mismatch')
 assert.equal(q.summary.reconciledSources,1)
 assert.equal(q.rejected.length,0)
 assert.equal(q.summary.unexplainedRejected,5)
})

'use strict'
// Independently replay forecasts in issuance order. No current price files are read here.
const fs=require('node:fs'),z=require('node:zlib'),path=require('node:path'),assert=require('node:assert/strict')
const K=require('./validation.cjs'),AI=require('./intelligence.cjs')
const policy=K.digest(['validation','intelligence','sources','run','../universe'].map(n=>fs.readFileSync(path.join(__dirname,n+'.cjs'),'utf8').replaceAll('\r','')))
function replay(events,report){
 K.check(events)
 const done=[],origins=new Map()
 let verified=0
 for(const e of events){
  if(e.kind==='issue'){
   const s=e.slate
   origins.set(s.day,s)
   if(s.policy!==policy)continue
   assert.equal(s.trainedThrough,done.map(x=>x.r.due).sort().at(-1)||'')
   const rows=s.rows.map(r=>{const {weights,calls,agreement,reliability,...v}=r;return v})
   const fresh=AI.combine(rows,AI.knowledge(done),s.evolution.population)
   assert.equal(K.digest(fresh),K.digest(s.rows),'Prequential replay disagrees with frozen decisions')
   verified+=rows.length
  }else{
   for(const o of e.outcomes){
    const s=origins.get(o.origin)
    if(s.policy===policy)done.push({r:s.rows[o.index],o})
   }
  }
 }
 assert.equal(report.chain,events.at(-1)?.hash||'root')
 if(report.stage==='frozen'){
  const s=origins.get(report.day)
  assert(s&&report.recorded===s.recorded)
  for(const c of K.categories)assert.equal(report.counts[c],s.rows.filter(r=>r.category===c&&r.calls.J).length)
 }
 assert.equal(report.liveEnabled,false)
 assert(report.stats.every(s=>!s.eligible||s.model==='J'&&!s.veto.length))
 return {verified,settled:done.length}
}
if(require.main===module){
 const dir=path.resolve(process.argv[2]||path.join(__dirname,'work'))
 const events=JSON.parse(z.gunzipSync(fs.readFileSync(path.join(dir,'ledger.json.gz'))))
 const report=JSON.parse(fs.readFileSync(path.join(dir,'report.json')))
 console.log(replay(events,report))
}
module.exports={replay,policy}

'use strict'
// A second, read-only reconstruction for K. Rebuild each discussion using only the
// source ledger prefix available at issuance, without accessing today's prices.
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),z=require('node:zlib')
const {Board}=require('./store.cjs')
const {discuss}=require('./collaborate.cjs')
const {records,policy}=require('./run.cjs')
const {align,evaluate}=require('./measure.cjs')
const K=require('../organization/validation.cjs')
function audit(board,events,report,latestOnly=false){
 const seals=records(board),all=align(events,seals,board.scope)
 assert.equal(report.scope,board.scope)
 assert.equal(report.liveEnabled,false)
 assert.equal(report.chain,seals.at(-1)?.hash||'root')
 if(report.stage==='frozen')assert.equal(report.day,seals.at(-1)?.day)
 const sources=new Map(events.map((e,i)=>[e.hash,i]))
 let reviewed=0,decisions=0
 for(const [i,s] of seals.entries()){
  if(s.policy!==policy||latestOnly&&i!==seals.length-1)continue
  const index=sources.get(s.origin),issue=events[index]
  const prior=align(events.slice(0,index),seals.slice(0,i),board.scope)
   .filter(x=>x.r.origin<s.day&&x.source===issue.slate.policy&&x.version===s.policy&&x.o&&x.r.due<=s.day)
  const rebuilt=new Board(':memory:',s.scope,s.day)
  try{
   const actions=rebuilt.transaction(()=>discuss(rebuilt,issue,prior))
   assert.deepEqual(actions,s.actions,'Collaborative actions disagree with evidence')
   const ids=new Set(board.db.prepare('SELECT id FROM posts WHERE scope=? AND day=? AND evidence=?').all(s.scope,s.day,s.origin).map(x=>x.id))
   for(const row of rebuilt.today())assert(ids.has(row.id),'Missing review evidence '+row.id)
   decisions+=actions.filter(Boolean).length
   reviewed++
  }finally{rebuilt.close()}
 }
 const stats=evaluate(all,report.day,report.policy,report.source)
 assert.deepEqual(stats,report.stats,'Independent scorecard disagrees')
 for(const c of K.categories){
  const rows=all.filter(x=>x.r.origin===report.day&&x.r.category===c)
  assert.deepEqual(report.counts[c],{original:rows.filter(x=>x.r.calls.J).length,kept:rows.filter(x=>x.d).length})
 }
 return {scope:report.scope,verifiedSessions:reviewed,retained:decisions,settled:all.filter(x=>x.d&&x.o).length}
}
if(require.main===module){
 const scope=process.argv[2]||(process.env.GITHUB_ACTIONS==='true'?'cloud':'local')
 assert(['local','cloud'].includes(scope))
 const work=path.join(__dirname,'work')
 const org=path.join(__dirname,'../organization/work')
 const imported=scope==='cloud'&&process.env.GITHUB_ACTIONS!=='true'
 const report=JSON.parse(fs.readFileSync(path.join(work,imported?'cloud-report.json':'report.json')))
 const events=JSON.parse(z.gunzipSync(fs.readFileSync(path.join(org,imported?'cloud':'','ledger.json.gz'))))
 const b=new Board(path.join(work,'board.sqlite'),scope,report.day)
 try{console.log(audit(b,events,report))}finally{b.close()}
}
module.exports={audit}

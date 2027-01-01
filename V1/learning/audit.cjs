'use strict'
// Independent point-in-time reconstruction. Never re-fit or replace an issue.
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),z=require('node:zlib')
const {work}=require('./assign.cjs')
const {policy,index,experiment}=require('./contest.cjs')
const {prices}=require('./scanner.cjs')
const {measure}=require('./cases.cjs')
const {compare}=require('./compare.cjs')
function replay(events,report,groups,load=prices){
 const {rows}=index(events)
 assert.equal(report.liveEnabled,false)
 assert.equal(report.chain,events.at(-1)?.hash||'root')
 const data=new Map(),byDay={},missing=[],changes=[]
 let verified=0,earlierPolicies=0
 for(const [id,r] of rows){
  if(!data.has(r.symbol)){
   try{data.set(r.symbol,load(r.symbol,report.day))}catch{data.set(r.symbol,null)}
  }
  const series=data.get(r.symbol)
  if(r.due<=report.day){
   const o=measure(r,series)
   if(!r.outcome){
    r.status='missing'
    missing.push({id,reason:o.missing||'unsettled'})
   }else if(JSON.stringify(o)!==JSON.stringify(r.outcome)){
    changes.push({id,reason:'revised outcome'})
   }
  }
  if(r.policy!==policy){earlierPolicies++;continue}
  if(!series||series.find(b=>b.date===r.origin)?.close!==r.base){
   changes.push({id,reason:'missing history or revised base'});continue
  }
  const rebuilt=experiment(r,series,r.lesson)
  if(rebuilt.inputHash!==r.inputHash){changes.push({id,reason:'revised input history'});continue}
  assert.deepEqual(rebuilt.evidence,r.evidence,'Challenger evidence mismatch')
  assert.deepEqual(rebuilt.flags,r.flags,'Challenger decision mismatch')
  verified++
  byDay[r.origin]=(byDay[r.origin]||0)+1
 }
 assert.deepEqual(compare([...rows.values()]),groups,'Comparison score mismatch')
 return {day:report.day,verified,byDay,tickers:data.size,earlierPolicies,missing,changes,liveEnabled:false}
}
if(require.main===module){
 const read=name=>JSON.parse(z.gunzipSync(fs.readFileSync(path.join(work,name+'.json.gz'))))
 const audit=replay(read('ledger'),JSON.parse(fs.readFileSync(path.join(work,'report.json'))),read('comparisons'))
 console.log(JSON.stringify(audit))
 if(audit.missing.length||audit.changes.length)process.exitCode=1
}
module.exports={replay}

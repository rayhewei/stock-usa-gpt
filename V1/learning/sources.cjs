'use strict'
// These are original decisions for attribution. Imported results and aggregate
// scores never enter the independent competition as new predictions.
const fs=require('node:fs'),path=require('node:path'),z=require('node:zlib')
const assert=require('node:assert/strict')
const K=require('../organization/validation.cjs')
const {next,session}=require('../calendar.cjs')
const {spec}=require('../categories.cjs')
const {priceFile}=require('../price-file.cjs')
const {validCall}=require('./cases.cjs')
const states={A:'ai-research/output',B:'lab/output',C:'candles/output',
 D:'discovery/output',F:'pretrain/work',G:'gpu-research/work'}
function direction(d){
 if(d==='bull')return 1
 if(d==='bear')return -1
 if(d==='either'||d===2)return 0
 return d
}
function calls(root){
 const rows=new Map()
 function read(name){
  const file=path.join(root,name)
  if(!fs.existsSync(file))return null
  const b=fs.readFileSync(file)
  return JSON.parse(name.endsWith('.gz')?z.gunzipSync(b):b)
 }
 function add(source,owner,method,r,side=r.direction){
  const {symbol,category,origin,due}=r,base=r.base??r.close
  const item={source,owner,symbol,category,method,direction:direction(side),origin,due,base}
  assert(/^[A-Z]+(?:[.-][A-Z]+)*$/.test(symbol)&&typeof method==='string'&&
   /^20\d\d-\d\d-\d\d$/.test(origin)&&session(origin)&&validCall(item),'Invalid '+source+' forecast')
  const key=JSON.stringify([source,owner,symbol,category,method,item.direction,origin])
  const old=rows.get(key)
  // The E supervisor mirror may carry different quote precision. Keep the
  // original ledger's frozen close. Settlement checks that close against bars.
  if(old&&source==='ensemble')return
  if(old)assert.equal(base,old.base,'Conflicting archived closes for '+key)
  else rows.set(key,item)
 }
 const monitor=read('supervisor/private/monitor.json.gz')
 // Every V1-S method retains its own ID. Route accountability to the existing
 // research lead for that specialty, without granting a new trading vote.
 const ml=read('ml/work/ledger.json.gz')
 if(ml){
  const sponsors={S1:'B',S2:'D',S3:'A',S4:'G',S5:'M',S6:'N',S7:'E',S8:'L'}
  for(const r of require('../ml/ledger.cjs').index(ml).rows.values()){
   if(r.kind!=='agent')continue
   const agent=r.method.split('-')[0]
   add('ml/'+agent,sponsors[agent],r.method+'/'+r.policy,r)
  }
 }
 if(monitor)for(const r of monitor.entries){
  const [symbol,method,side]=r.id.split('/')
  assert(symbol===r.symbol&&direction(side)===r.direction,'Inconsistent monitor identifier')
  add('monitor','A',method,r)
 }
 // The live and desktop monitors have independent histories. Import each
 // identical issued forecast only once, retaining any distinct cloud price.
 const cloud=read('learning/work/cloud-monitor.json.gz')
 if(cloud)for(const r of cloud.entries){
  const [symbol,method,side]=r.id.split('/')
  assert(symbol===r.symbol&&direction(side)===r.direction)
  const existing=rows.get(JSON.stringify(['monitor','A',symbol,r.category,method,r.direction,r.origin]))
  if(!existing||existing.base!==r.base)add('github-monitor','A',method,r)
 }
 for(const [owner,dir] of Object.entries(states)){
  const state=read(dir+'/state.json')
  if(state)for(const r of state.ledger.entries)add('research',owner,owner+'/'+r.id,r)
 }
 // E retains each issued method and side in byTicker after settlement but
 // older versions discard the close. Recover only the price of that origin.
 // Never infer a decision from a training row, an aggregate or a newer model.
 const prices=new Map()
 function close(symbol,origin){
  if(!prices.has(symbol)){
   const file=path.join(root,'../StockData',priceFile(symbol)),dates=new Map()
   if(fs.existsSync(file)){
    const [header,...lines]=fs.readFileSync(file,'utf8').trimEnd().split(/\r?\n/)
    assert.equal(header.toLowerCase(),'date,open,high,low,close,volume')
    for(const line of lines){
     const [day,,,,value]=line.split(',')
     if(day>='2026-01-01')dates.set(day,dates.has(day)?NaN:Number(value))
    }
   }
   prices.set(symbol,dates)
  }
  return prices.get(symbol).get(origin)
 }
 const ledgers=['ensemble/output/ledger.json.gz','supervisor/private/ensemble-check.json.gz'].map(read).filter(Boolean)
 for(const ledger of ledgers)for(const r of ledger.open){
  for(const [name,d] of Object.entries(r.decisions))add('ensemble','E','E/'+name,r,d)
 }
 for(const ledger of ledgers){
  function settled(symbol,category,method,origin,d){
   const base=close(symbol,origin)
   if(base>0)add('ensemble','E','E/'+method,{symbol,category,origin,base,due:next(origin,spec(category).h)},d)
  }
  for(const [id,stat] of Object.entries(ledger.byTicker||{})){
   const [symbol,method,category,side]=id.split('/')
   for(const origin of Object.keys(stat.origins||{}))settled(symbol,category,method,origin,Number(side))
  }
  for(const r of ledger.recentMisses||[])settled(r.symbol,r.category,'adaptive',r.origin,r.direction)
 }
 const vision=read('vision/work/ledger.json.gz')
 if(vision)for(const r of vision.rows){
  // Monitor-only rows are controls, not original I calls.
  if(r.vision)add('vision','I','I/standalone',r)
  if(r.fusion)add('vision','I','I/fusion',r)
 }
 const ledger=read('organization/work/ledger.json.gz')||[]
 const frozen=K.check(ledger)
 const issues=new Map(ledger.filter(e=>e.kind==='issue').map(e=>[e.day,e]))
 for(const [day,items] of frozen){
  const policy=issues.get(day).slate.policy
  for(const {r} of items){
   for(const [owner,d] of Object.entries(r.votes))add('organization',owner,owner+'/vote',r,d)
   for(const [name,v] of Object.entries(r.calls)){
    const owner=name.startsWith('N')?'N':'J'
    add('organization',owner,owner+'/'+(v.id||name)+'/'+policy,r,v.d)
   }
  }
 }
 function rounds(base,pattern,visit){
  if(!fs.existsSync(path.join(root,base)))return
  const heads=new Map()
  for(const date of fs.readdirSync(path.join(root,base)).sort()){
   if(!/^20\d\d-\d\d-\d\d$/.test(date))continue
   for(const id of fs.readdirSync(path.join(root,base,date)).sort()){
    if(!pattern.test(id))continue
    const record=read([base,date,id,'record.json'].join('/'))
    if(!record)continue
    const {hash,...body}=record
    assert.equal(K.digest(body),hash,'Changed '+id+' research record')
    assert(record.id===id&&record.day===date&&record.liveEnabled===false&&K.clock(date,record.recorded),
     'Invalid '+id+' research issue')
    assert.equal(record.previous,heads.get(id)||'root','Broken '+id+' issue chain')
    heads.set(id,hash)
    visit(record)
   }
  }
 }
 rounds('vision/specialists/work/rounds',/^I[1-6]$/,record=>{
  for(const r of record.picks){
   assert.equal(r.origin,record.day)
   // Each specialist can publish on its own schedule during the same close.
   add('specialist/'+record.id,'I',record.id+'/'+record.proposal.choice,r)
  }
 })
 rounds('brains/work/rounds',/^[A-R]$/,record=>{
  assert.equal(record.source,issues.get(record.day)?.hash,'Unmatched trial issue')
  if(record.trial.summary.diagnosticOnly)return
  const method=record.id+'/trial/'+require('../brains/feedback.cjs').rule(record.proposal)
  for(const r of record.trial.picks){
   assert.equal(r.origin,record.day)
   add('trial',record.id,method,r)
  }
 })
 return [...rows.values()]
}
module.exports={calls}

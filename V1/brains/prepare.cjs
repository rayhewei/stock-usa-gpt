'use strict'
// V1-P reconstructs the inputs that J omitted from the frozen slate. The
// ledger's original hashes, not the latest remote branches, are authoritative.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {digest}=require('../organization/validation.cjs')
const {features,peers}=require('../organization/intelligence.cjs')
const {tickers,universe}=require('../universe.cjs')
const root=path.resolve(__dirname,'..'),work=path.join(__dirname,'work','quality')
function cacheFile(s,dir=work){
 assert(/^[a-f0-9]{64}$/.test(s.issue.hash))
 return path.join(dir,s.issue.hash+'.json')
}
function expected(s){
 return peers.filter(id=>s.issue.slate.sources[id]?.day===s.day&&s.issue.slate.sources[id].hash)
}
function aligned(s,id,v){
 return v?.day===s.day&&Array.isArray(v.picks)&&v.hash===s.issue.slate.sources[id].hash&&digest(v.picks)===v.hash
}
function validPrices(s,p){
 const slate=s.issue.slate
 if(!p||!Array.isArray(p.prices)||!Array.isArray(p.missing)||p.prices.length!==slate.scanned||
    p.prices.length+p.missing.length!==slate.requested||digest(p.prices)!==slate.dataHash)return false
 if(slate.minCloseExclusive!==undefined&&p.prices.some(([,f])=>!(f.base>slate.minCloseExclusive)))return false
 return new Set([...p.prices.map(([symbol])=>symbol),...p.missing.map(m=>m.symbol)]).size===slate.requested
}
function load(s,dir=work){
 const empty={day:s.day,issue:s.issue.hash,sources:{},status:{},panel:null}
 try{
  const {hash,...body}=JSON.parse(fs.readFileSync(cacheFile(s,dir)))
  if(hash!==digest(body)||body.day!==s.day||body.issue!==s.issue.hash)return {...empty,state:'invalid'}
  if(body.panel&&!validPrices(s,body.panel))return {...empty,state:'invalid'}
  for(const id of Object.keys(body.sources))if(!expected(s).includes(id)||!aligned(s,id,body.sources[id]))return {...empty,state:'invalid'}
  return body
 }catch(e){return {...empty,state:e.code==='ENOENT'?'absent':'invalid'}}
}
function rebuild(s){
 // scan.bars reads paths relative to V1. Restore cwd before any async work.
 const original=process.cwd()
 try{
  process.chdir(root)
  const {bars}=require('../scan.cjs')
  // Older issues hash the entire roster. Reconstruct those strictly for audit.
  const floor=s.issue.slate.minCloseExclusive
  const screen=floor===undefined?null:universe(s.day)
  // Rebuild old price-only slates against their frozen price cutoff. A
  // new membership rule must not rewrite a previously issued slate.
  const volumeFloor=s.issue.slate.minVolumeExclusive
  const names=!screen?tickers():volumeFloor===undefined?
   screen.all.filter(symbol=>screen.closes.get(symbol)>floor):screen.symbols
  const prices=[],missing=(screen?.missing||[]).map(symbol=>({symbol,reason:'missing-close'}))
  for(const symbol of names){
   try{
    const rows=bars(symbol,s.day)
    if(screen&&(rows.at(-1)?.close!==screen.closes.get(symbol)||!(rows.at(-1).close>floor)||
       volumeFloor!==undefined&&(!(rows.at(-1).volume>volumeFloor)||rows.at(-1).volume!==screen.volumes.get(symbol)))){
     missing.push({symbol,reason:'changed-close'});continue
    }
    const f=features(rows)
    if(f)prices.push([symbol,f])
    else missing.push({symbol,reason:'short-history',rows:rows.length})
   }catch(e){
    const stale=/ stale (\d{4}-\d\d-\d\d|null) expected /.exec(e.message)
    const gap=/ expected (\d{4}-\d\d-\d\d) got (\d{4}-\d\d-\d\d)/.exec(e.message)
    missing.push({symbol,...(stale?{reason:'stale',through:stale[1]}:
     gap?{reason:gap[1]===gap[2]?'invalid-bar':'session-gap',expected:gap[1],received:gap[2]}:
     {reason:e.code==='ENOENT'?'missing-file':'invalid-history'})})
   }
  }
  return {prices,missing}
 }finally{process.chdir(original)}
}
async function prepare(s,{dir=work,prices=rebuild,fetchSources=require('../organization/sources.cjs').collect}={}){
 assert(s.issue.day===s.day&&s.issue.slate.day===s.day&&s.report.stage==='frozen','Expected frozen session')
 const c=load(s,dir),ids=expected(s)
 if(c.panel&&ids.every(id=>c.sources[id]))return c
 if(!c.panel){
  const p=prices(s)
  if(validPrices(s,p))c.panel=p
 }
 if(ids.some(id=>!c.sources[id])){
  let received
  try{received=await fetchSources(s.day,false)}catch{received={}}
  for(const id of ids){
   if(c.sources[id])continue
   const src=received[id]
   if(aligned(s,id,src)){c.sources[id]=src;c.status[id]='matched'}
   else c.status[id]=src?.day&&src.day!==s.day?'stale':src?.picks?'hash-mismatch':'unavailable'
  }
 }
 c.state=c.panel&&ids.every(id=>c.sources[id])?'complete':'partial'
 const f=cacheFile(s,dir)
 fs.mkdirSync(dir,{recursive:true})
 const tmp=f+'.'+process.pid+'.tmp'
 fs.writeFileSync(tmp,JSON.stringify({...c,hash:digest(c)}))
 fs.renameSync(tmp,f)
 return c
}
module.exports={load,prepare,expected,cacheFile}
if(require.main===module){
 const s=require('./research.cjs').snapshot()
 prepare(s).then(c=>console.log(s.day,c.state,'verified price panel',!!c.panel,'sources',c.status))
 .catch(e=>{console.error(e.message);process.exitCode=1})
}

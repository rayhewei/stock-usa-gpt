'use strict'
const fs=require('node:fs'),path=require('node:path'),z=require('node:zlib')
const {pass}=require('./gate.cjs')
const {categoryLabel,monitorCategories}=require('../categories.cjs')
function totals(entries){
 const done=entries.filter(e=>['win','loss'].includes(e.status))
 const wins=done.filter(e=>e.status==='win').length,n=done.length
 return {wins,n,rate:n?wins/n:null,dates:new Set(done.map(e=>e.origin)).size,
  pending:entries.filter(e=>e.status==='pending').length,missing:entries.filter(e=>e.status==='missing').length}
}
function progress(ledger,audit){
 if(ledger.day!==audit.day)throw Error('Mismatched local audit')
 return monitorCategories.map(category=>{
  const entries=ledger.entries.filter(e=>e.category===category)
  const methods=ledger.stats.filter(s=>s.category===category).map(s=>{
   const rows=entries.filter(e=>e.id===s.id),all=totals(rows)
   if(all.n!==s.n||all.wins!==s.wins||all.dates!==s.origins||all.missing!==s.missing||all.pending!==s.pending)throw Error('Ledger mismatch '+s.id)
   const byRegime=Object.fromEntries(['rising','falling'].map(k=>[k,totals(rows.filter(e=>e.regime===k))]))
   return {id:s.id,...all,byRegime,status:s.status,forwardGate:pass(s,rows)}
  })
  const due=entries.filter(e=>e.status==='pending').map(e=>e.due).sort()
  return {category,...totals(entries),nextDue:due[0]||null,methods,approved:audit.approved.filter(a=>a.category===category).length}
 })
}
function render(ledger,audit){
 const groups=progress(ledger,audit)
 const score=r=>r.n?r.wins+'/'+r.n+' ('+(100*r.rate).toFixed(2)+'%)':'—'
 const lines=['# Local prospective evidence for '+ledger.day,'',
 'Only forecasts frozen by the local monitor are counted. A dash means no settled outcomes. C requires at least 50% in the predicted direction over 15 sessions. D accepts either side at that threshold. X keeps its strict 15% rule over five sessions. Each category combines multiple methods for reporting only.','',
 '| Category | Hits | Origin dates settled | Pending | Missing | Next due | Approved today |','|---|---|---|---|---|---|---|']
 for(const g of groups)lines.push('| '+[categoryLabel(g.category),score(g),g.dates,g.pending,g.missing,g.nextDue||'—',g.approved].join(' | ')+' |')
 lines.push('','## Evidence by ticker, method and direction','','The forward gate requires over 90% overall on at least 20 distinct dates and over 90% on at least five dates in each regime. Missing outcomes prevent qualification. Validation, coverage, timing and price checks still apply.','',
 '| Category | Ticker / method / direction | Hits | Dates | Rising | Falling | Pending | Missing | Forward gate |','|---|---|---|---|---|---|---|---|---|')
 for(const g of groups)for(const m of g.methods)lines.push('| '+[categoryLabel(g.category),m.id,score(m),m.dates,score(m.byRegime.rising),score(m.byRegime.falling),m.pending,m.missing,m.forwardGate?'passed':m.status==='retired'?'retired':'not passed'].join(' | ')+' |')
 lines.push('','## Current local screen','','| Category | Symbol | Method | Decision |','|---|---|---|---|')
 for(const r of audit.reasons)lines.push('| '+[categoryLabel(r.category),r.symbol,r.method,r.reason].join(' | ')+' |')
 return lines.join('\n')+'\n'
}
if(require.main===module){
 const root=path.join(__dirname,'private')
 const ledger=JSON.parse(z.gunzipSync(fs.readFileSync(path.join(root,'monitor.json.gz'))))
 const output=render(ledger,JSON.parse(fs.readFileSync(path.join(root,'audit.json'))))
 const file=path.join(root,'evidence.md')
 if(!fs.existsSync(file)||fs.readFileSync(file,'utf8')!==output){
  fs.writeFileSync(file+'.tmp',output)
  fs.renameSync(file+'.tmp',file)
 }
}
module.exports={progress,render}

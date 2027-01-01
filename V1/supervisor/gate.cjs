'use strict'
const fs=require('node:fs'),path=require('node:path'),z=require('node:zlib')
const {advance,canIssue}=require('../lab/forward.cjs')
const {latest,next}=require('../calendar.cjs')
const {monitorCategories,spec}=require('../categories.cjs')
const {passesScreen,screened}=require('../universe.cjs')
const {qualifyingMethods}=require('../ensemble/consensus.cjs')
const {above90}=require('../qualification.cjs')
const id=a=>[a.symbol,a.method,a.direction].join('/')
const rate=s=>s&&above90(s.wins,s.n)
function pass(s,entries){
 if(!s||s.status!=='qualified'||!rate(s)||s.origins<20||s.missing)return false
 return ['rising','falling'].every(regime=>{
  const a=entries.filter(e=>e.id===s.id&&e.category===s.category&&e.regime===regime&&['win','loss'].includes(e.status))
  return new Set(a.map(e=>e.origin)).size>=5&&rate({n:a.length,wins:a.filter(e=>e.status==='win').length})
 })
}
function screen(summary,prior,data,checks,now=new Date(),checkScreen=screened){
 const {day,alerts}=summary
 const market=data.get('SPY')||data.get('QQQ')
 const regime=!market||market.length<21?'unknown':market.at(-1).close>=market.at(-21).close?'rising':'falling'
 const timely=canIssue(day,now)
 const allowed=new Set(alerts.filter(a=>{
  const bar=data.get(a.symbol)?.at(-1)
  if(bar?.date!==day||bar.close!==a.close||!passesScreen(bar.close,bar.volume))return false
  try{return checkScreen(a.symbol,day,a.close)}
  catch{return false}
 }))
 const inScope=a=>allowed.has(a)
 // Keep legacy X records (stored C) separate from the 15-session C15 and D
 // forecasts, even when all three use the same ticker, method and side.
 const validWindow=a=>monitorCategories.includes(a.category)&&['bull','bear'].includes(a.direction)&&
  (a.day===undefined||a.day===day)&&(a.through===undefined||a.through===next(day,spec(a.category).h))
 const picks=timely?alerts.filter(a=>inScope(a)&&validWindow(a)).map(a=>({...a,id:id(a),direction:a.direction==='bull'?1:-1})):[]
 const ledger=advance(prior,day,data,picks,now)
 for(const e of ledger.entries)if(!e.regime&&e.origin===day)e.regime=regime
 // Keep approved exclusively for forward validation and desktop consumers.
 const reasons=[],notifications=[]
 const approved=alerts.filter(a=>{
  const s=ledger.stats.find(s=>s.id===id(a)&&s.category===a.category)
  const fresh=validWindow(a)&&ledger.entries.some(e=>e.id===id(a)&&e.category===a.category&&e.origin===day&&e.base===a.close&&
   e.direction===(a.direction==='bull'?1:-1)&&e.due===next(day,spec(a.category).h)&&e.status==='pending')
  const blocked=!inScope(a)?'price screen':!timely?'expired':!validWindow(a)?'invalid forecast window':
    summary.scanned<.9*summary.requested?'coverage':!fresh?'overlap or changed price':
    !rate(a)||a.n<5?'historical evidence':
    !checks.some(c=>c.symbol===a.symbol&&c.close===a.close&&c.status==='matched')?'price verification':null
  const reason=blocked||(regime==='unknown'?'unknown regime':!Number.isInteger(a.valN)||a.valN<10||!(a.valWins>0)?'validation':
    !pass(s,ledger.entries)?'forward evidence':'approved')
  const level=blocked?0:reason==='approved'?2:1
  const evidence={wins:s?.wins||0,n:s?.n||0,dates:s?.origins||0}
  reasons.push({symbol:a.symbol,category:a.category,method:a.method,direction:a.direction,reason,level,...evidence})
  if(level)notifications.push({alert:a,level,forward:evidence})
  return level===2
 })
 return {day,ledger,reasons,approved,notifications}
}
function ensemblePass(a,state){
 if(!passesScreen(a.close,a.volume)||!['bull','bear'].includes(a.direction))return false
 const d=a.direction==='bull'?1:-1
 const ballot=state.open?.find(e=>e.symbol===a.symbol&&e.origin===a.day&&e.category===a.category&&
  e.close===a.close&&e.volume===a.volume&&e.due===a.through&&e.decisions?.[a.group]===d)
 if(!ballot)return false
 return qualifyingMethods(ballot,state.byTicker).some(m=>a.group===m.group&&a.wins===m.wins&&a.n===m.n)
}
function main(){
 const root=path.resolve(__dirname,'..'),dir=path.join(__dirname,'private')
 fs.mkdirSync(dir,{recursive:true})
 const read=f=>JSON.parse(fs.readFileSync(path.join(root,f),'utf8'))
 const summary=read('summary.json'),quotes=read('quote-check.json')
 if(summary.day!==latest()||quotes.day!==summary.day)throw Error('Stale inputs')
 const file=path.join(dir,'monitor.json.gz')
 const prior=fs.existsSync(file)?JSON.parse(z.gunzipSync(fs.readFileSync(file))):null
 const {bars}=require('../scan.cjs'),data=new Map()
 for(const sym of new Set(['SPY','QQQ',...summary.alerts.map(a=>a.symbol),...(prior?.entries||[]).filter(e=>['pending','missing'].includes(e.status)).map(e=>e.symbol)])){
  try{data.set(sym,bars(sym))}catch{}
 }
 const {ledger,...audit}=screen(summary,prior,data,quotes.checks)
 fs.writeFileSync(file+'.tmp',z.gzipSync(JSON.stringify(ledger)))
 fs.renameSync(file+'.tmp',file)
 audit.coverage=[summary.scanned,summary.requested]
 audit.priceIssues=quotes.checks.filter(c=>c.status!=='matched').map(c=>c.symbol)
 fs.writeFileSync(path.join(dir,'audit.json'),JSON.stringify(audit,null,2))
 console.log('V1-H',audit.day,'Level 1',audit.notifications.length-audit.approved.length,'Level 2',audit.approved.length,'of',summary.alerts.length)
}
module.exports={screen,pass,ensemblePass}
if(require.main===module)main()

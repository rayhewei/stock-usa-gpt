'use strict'
const fs=require('node:fs'),path=require('node:path'),z=require('node:zlib')
const {advance,canIssue}=require('../lab/forward.cjs')
const {latest}=require('../calendar.cjs')
const {eligible}=require('../universe.cjs')
const {status,key}=require('../ensemble/consensus.cjs')
const id=a=>[a.symbol,a.method,a.direction].join('/')
const rate=s=>s&&Number.isInteger(s.wins)&&s.wins<=s.n&&10*s.wins>9*s.n
function pass(s,entries){
 if(!s||s.status!=='qualified'||!rate(s)||s.origins<20||s.missing)return false
 return ['rising','falling'].every(regime=>{
  const a=entries.filter(e=>e.id===s.id&&e.category===s.category&&e.regime===regime&&['win','loss'].includes(e.status))
  return new Set(a.map(e=>e.origin)).size>=5&&rate({n:a.length,wins:a.filter(e=>e.status==='win').length})
 })
}
function screen(summary,prior,data,checks,now=new Date()){
 const {day,alerts}=summary
 const market=data.get('SPY')||data.get('QQQ')
 const regime=!market||market.length<21?'unknown':market.at(-1).close>=market.at(-21).close?'rising':'falling'
 const timely=canIssue(day,now)
 const inScope=a=>eligible(a.close)&&data.get(a.symbol)?.at(-1)?.close===a.close
 const picks=timely?alerts.filter(inScope).map(a=>({...a,id:id(a),direction:a.direction==='bull'?1:-1})):[]
 const ledger=advance(prior,day,data,picks,now)
 for(const e of ledger.entries)if(!e.regime&&e.origin===day)e.regime=regime
 const reasons=[]
 const approved=alerts.filter(a=>{
  const s=ledger.stats.find(s=>s.id===id(a)&&s.category===a.category)
  const fresh=ledger.entries.some(e=>e.id===id(a)&&e.category===a.category&&e.origin===day&&e.base===a.close)
  const reason=!inScope(a)?'price screen':!timely?'expired':summary.scanned<.9*summary.requested?'coverage':!fresh?'overlap or changed price':
    regime==='unknown'?'unknown regime':!Number.isInteger(a.valN)||a.valN<10||!(a.valWins>0)?'validation':
    !pass(s,ledger.entries)?'forward evidence':!checks.some(c=>c.symbol===a.symbol&&c.close===a.close&&c.status==='matched')?'price verification':'approved'
  reasons.push({symbol:a.symbol,category:a.category,method:a.method,reason,wins:s?.wins||0,n:s?.n||0,dates:s?.origins||0})
  return reason==='approved'
 })
 return {day,ledger,reasons,approved}
}
function ensemblePass(a,state,replay){
 if(!eligible(a.close))return false
 const d=a.direction==='bull'?1:-1
 const {tickerPass}=require('../ensemble/ledger.cjs')
 if(!tickerPass(state,a.symbol,a.category,d,a.group))return false
 const exact=state.byTicker[[a.symbol,a.group,a.category,d].join('/')]
 if(a.wins!==exact.wins||a.n!==exact.n||!state.open?.some(e=>e.symbol===a.symbol&&e.origin===a.day&&
    e.category===a.category&&e.close===a.close&&e.due===a.through&&e.decisions.adaptive===d&&e.decisions[a.group]===d))return false
 const row=replay.find(r=>r[0]===a.group&&r[1]===a.category&&+r[2]===d)
 return !!row&&+row[6]>=10&&+row[5]>0&&['adaptive',a.group].every(m=>{
  const s=state.stats[key(m,a.category,d)]
  return s&&status(s)!=='research'&&s.dates>=20&&rate(s)
 })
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
 console.log('V1-H',audit.day,'approved',audit.approved.length,'of',summary.alerts.length)
}
module.exports={screen,pass,ensemblePass}
if(require.main===module)main()

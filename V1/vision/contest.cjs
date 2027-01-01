'use strict'
const fs=require('node:fs'), path=require('node:path'), z=require('node:zlib')
const {latest,next}=require('../calendar.cjs')
const {spec}=require('../categories.cjs')
const {canIssue}=require('../lab/forward.cjs')
const {windowFor}=require('../settlement.cjs')
const {eligible}=require('../universe.cjs')
const work=path.join(__dirname,'work')
const groups=['A','B','C']
const key=a=>[a.category,a.symbol,a.category==='C'?'either':a.direction].join('/')
const read=f=>JSON.parse(fs.readFileSync(path.join(work,f)))
function contests(scores,summary){
 const {day,requested,scanned,alerts}=summary
 const symbols=Object.keys(scores.scores)
 if(day!==scores.day||!(requested>0&&scanned>=.9*requested&&symbols.length>=.9*requested))throw Error('Close or coverage mismatch')
 const rows=[]
 for(const c of groups){
  const base=new Map(), pool=[]
  const col={A:1,B:3,C:5}[c]
  const make=(symbol,direction)=>{
   const p=scores.scores[symbol], i=col+Number(c!=='C'&&direction==='bear')
   if(!p||!(p[0]>0)||!Number.isFinite(p[i])||p[i]<0||p[i]>1)throw Error('Invalid forecast')
   return {category:c,symbol,direction:c==='C'?'either':direction,base:p[0],score:p[i]}
  }
  for(const a of alerts){
   if(a.category!==c||a.day!==day||scores.scores[a.symbol]?.[0]!==a.close)continue
   base.set(key(a),make(a.symbol,a.direction))
  }
  for(const s of symbols){
   const p=scores.scores[s]
   pool.push(make(s,c==='C'||p[col]>=p[col+1]?'bull':'bear'))
  }
  const rank=(a,b)=>b.score-a.score||key(a).localeCompare(key(b))
  const ranked=[...base.values()].sort(rank)
  const keep=Math.floor(ranked.length/2)
  for(const [i,a] of ranked.entries()){
   a.monitor=true
   // Exclude ties at the cutoff instead of letting ticker order count as skill.
   a.fusion=i<keep&&a.score>ranked[keep].score
  }
  for(const a of pool.sort(rank).slice(0,ranked.length||5)){
   if(!base.has(key(a)))base.set(key(a),a)
   base.get(key(a)).vision=true
  }
  for(const a of base.values())rows.push({...a,origin:day,due:next(day,spec(c).h),status:'pending'})
 }
 return rows
}
function settle(a,day,data){
 if(a.due>day||['win','loss'].includes(a.status))return a
 const {bars}=windowFor(data(a.symbol),a.origin,a.base,a.category,a.due)
 if(!bars)return {...a,status:'missing'}
 const {t,either}=spec(a.category)
 const hit=bars.some(r=>((either||a.direction==='bull')&&r.high/a.base-1>t+1e-10)||
   ((either||a.direction==='bear')&&1-r.low/a.base>t+1e-10))
 return {...a,status:hit?'win':'loss',settled:day}
}
function metrics(rows){
 const closed=rows.filter(a=>['win','loss'].includes(a.status))
 const wins=closed.filter(a=>a.status==='win').length
 return {wins,n:closed.length,precision:closed.length?wins/closed.length:null}
}
function evidence(rows,c){
 const mature=rows.filter(a=>a.category===c&&a.status!=='pending')
 const missing=mature.filter(a=>a.status==='missing').length
 const dates=[...new Set(mature.map(a=>a.origin))].sort()
 const paired=[]
 let after=''
 for(const origin of dates){
  if(origin<after)continue
  const all=mature.filter(a=>a.origin===origin&&a.monitor)
  const f=all.filter(a=>a.fusion)
  if(!f.length||all.some(a=>a.status==='missing'))continue
  paired.push({delta:metrics(f).precision-metrics(all).precision,all,f})
  after=all[0].due
 }
 const n=paired.length
 const baseline=metrics(paired.flatMap(p=>p.all)),fusion=metrics(paired.flatMap(p=>p.f))
 const lift=n?paired.reduce((v,p)=>v+p.delta,0)/n:null
 // Sequential e-value for bounded per-block lift under conditional mean <= 0.
 // Fixed bets, across three categories, with a 5% family budget.
 const e=[.25,.5,.75,1].reduce((v,b)=>v+paired.reduce((w,p)=>w*(1+b*p.delta),1),0)/4
 const pass=!missing&&n>=20&&fusion.n>=50&&fusion.precision>.90&&
   fusion.precision>baseline.precision&&lift>=.02&&e>=60
 return {category:c,blocks:n,missing,baseline,fusion,lift,e,pass,
   allMonitor:metrics(mature.filter(a=>a.monitor)),standalone:metrics(mature.filter(a=>a.vision))}
}
function advance(prior,scores,summary,data,now=new Date()){
 const day=summary.day
 if(prior?.day>day)throw Error('Cannot backdate')
 if(prior?.day===day)return prior
 if(!canIssue(day,now))throw Error('Forecast deadline passed')
 if(Object.values(scores.scores).some(p=>!eligible(p[0])))throw Error('Ineligible chart close')
 const previous=(prior?.rows||[]).map(a=>settle(a,day,data))
 const stats=groups.map(c=>evidence(previous,c))
 const picks=contests(scores,summary)
 return {day,recorded:now.toISOString(),round:scores.round,requested:summary.requested,
    scanned:Object.keys(scores.scores).length,stats,rows:previous.concat(picks)}
}
function confirmed(state,a){
 if(!eligible(a.close))return false
 if(!state||a.day!==state.day||!canIssue(state.day,new Date(state.recorded))||!state.stats.some(s=>s.category===a.category&&s.pass))return false
 if(!evidence(state.rows.filter(r=>r.origin<a.day),a.category).pass)return false
 return state.rows.some(r=>r.origin===a.day&&r.fusion&&r.monitor&&key(r)===key(a)&&r.base===a.close)
}
function load(){
 const f=path.join(work,'ledger.json.gz')
 if(fs.existsSync(f))return JSON.parse(z.gunzipSync(fs.readFileSync(f)))
}
function save(name,body){
 const f=path.join(work,name)
 fs.writeFileSync(f+'.tmp',body)
 fs.renameSync(f+'.tmp',f)
}
function main(){
 const summary=require('../summary.json')
 const scores=read('scores.json'),prior=load()
 if(summary.day!==latest()||scores.day!==summary.day)throw Error('Stale inputs')
 const input=read('input.json')
 require('../pretrain/inputs.cjs').validateInput(input)
 const allowed=new Set(input.included.map(([s])=>s))
 if(input.day!==summary.day||Object.keys(scores.scores).length!==allowed.size||
    Object.entries(scores.scores).some(([s,p])=>!allowed.has(s)||input.closes[s]!==p[0]))throw Error('Revised chart screen')
 const {bars}=require('../scan.cjs'),cache=new Map()
 const state=advance(prior,scores,summary,s=>{
  if(!cache.has(s)){try{cache.set(s,bars(s))}catch{cache.set(s,[])}}
  return cache.get(s)
 })
 if(!prior||prior.day!==state.day){
  if(!canIssue(state.day)||latest()!==state.day)throw Error('Missed deadline')
  save('ledger.json.gz',z.gzipSync(JSON.stringify(state)))
 }
 const {rows,...report}=state
 report.picks=rows.filter(r=>r.origin===state.day)
 report.pending=rows.filter(r=>r.status==='pending').length
 save('report.json',JSON.stringify(report,null,2))
 console.log(state.day,report.scanned,'charts',report.pending,'pending',state.stats.filter(r=>r.pass).length,'promoted')
}
module.exports={advance,evidence,confirmed,load,settle,contests}
if(require.main===module)main()

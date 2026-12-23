'use strict'
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto')
const {bars}=require('../scan.cjs'),{latest}=require('../calendar.cjs')
const {generate,signal}=require('./discover.cjs'),{evaluate}=require('./backtest.cjs')
const {categories}=require('../categories.cjs')
const {advance,needsC,canIssue}=require('./forward.cjs')
const dir=path.join(__dirname,'output')
const file=name=>path.join(dir,name)
const hash=x=>createHash('sha256').update(x).digest('hex')
const key=x=>x.id+'/'+x.category
const metric=s=>s.n?s.wins+'/'+s.n+' ('+(100*s.wins/s.n).toFixed(1)+'%)':'—'
function plan(tests,prev,day,migrate=false){
 const week=d=>Math.floor((Date.parse(d)/86400000+3)/7)
 const rotate=prev?.day!==day
 const pool=new Map((prev?.cohort||[]).map(r=>[key(r),r]))
 const stats=new Map((prev?.ledger.stats||[]).map(r=>[key(r),r]))
 if(rotate){
  for(const [k,r] of pool){
   const s=stats.get(k)
   if(s?.status==='retired'||(week(day)-week(r.since)>=8&&s?.status!=='qualified'))pool.delete(k)
  }
 }
 if(rotate||migrate){
  for(const category of migrate?['C']:categories){
   const selected=tests.filter(t=>t.category===category&&t.rank>0)
   let slots=prev?1:3
   for(const t of selected){
    const r={id:t.rule.id,category,rule:t.rule,since:day}
    if(pool.has(key(r))||stats.has(key(r)))continue
    pool.set(key(r),r)
    if(!--slots)break
   }
  }
 }
 return [...pool.values()]
}
function run(){
 fs.mkdirSync(dir,{recursive:true})
 const day=latest()
 const prev=fs.existsSync(file('state.json'))?JSON.parse(fs.readFileSync(file('state.json'))):null
 if(prev&&prev.version!==1)throw Error('Unsupported research state')
 const round=Math.floor(Date.now()/14400000)
 const migrate=needsC(prev?.ledger,day)
 if(!migrate&&prev?.day===day&&prev.round===round){console.log('Already tested this round');return}
 const sameClose=prev?.day===day
 if(prev?.day>day)throw Error('Refusing to rewind')
 const symbols=[...new Set(fs.readFileSync('../StockTicker.txt','utf8').trim().split(/\s+/))]
 const data=new Map(),excluded={}
 const digest=createHash('sha256')
 for(const s of symbols){
  try{
   const rows=bars(s,day)
   if(rows.length<61)throw Error('Insufficient history')
   data.set(s,rows)
   digest.update(s).update(fs.readFileSync('../StockData/'+require('../price-file.cjs').priceFile(s)))
  }catch(e){excluded[s]=e.message}
 }
 if(data.size<symbols.length*.9)throw Error('Insufficient current coverage '+data.size+'/'+symbols.length)
 const seed='v1/'+day+'/'+round
 const retired=new Set((prev?.ledger.stats||[]).filter(s=>s.status==='retired').map(s=>s.id))
 const parents=(prev?.parents||[]).filter(p=>!retired.has(p.id))
 const budget=require('../supervisor/budget.cjs')('A',day)
 const rules=[...parents,...generate(seed,parents,budget)]
 const {tests,current}=evaluate(data,rules)
 const cohort=plan(tests,prev,day,migrate)
 const picks=[]
 for(const r of cohort){
  if(sameClose&&r.category!=='C')continue
  const list=[]
  for(const [symbol,f] of current){
   const direction=signal(r.rule,f)
   if(direction)list.push({id:r.id,category:r.category,symbol,direction})
  }
  // Cap exposure to correlated signals without looking at subsequent returns.
  list.sort((a,b)=>hash(day+a.symbol).localeCompare(hash(day+b.symbol)))
  picks.push(...list.slice(0,3))
 }
 if((!sameClose||migrate)&&!canIssue(day))throw Error('Next session already open. Refusing to backdate paper picks.')
 const ledger=sameClose&&!migrate?prev.ledger:advance(prev?.ledger||null,day,data,picks)
 const nextParents=new Map()
 for(const c of categories){
  for(const t of tests.filter(t=>t.category===c&&t.rank>0).slice(0,4))nextParents.set(t.rule.id,t.rule)
 }
 // Include the strongest prospective performer on each category in the breeding pool.
 for(const c of categories){
  const best=ledger.stats.filter(s=>s.category===c&&s.origins>=10&&!s.missing&&s.status!=='retired'&&cohort.some(r=>key(r)===key(s))).sort((a,b)=>b.rate-a.rate)[0]
  if(best)nextParents.set(best.id,cohort.find(r=>key(r)===key(best)).rule)
 }
 const currentStats=ledger.stats.filter(s=>cohort.some(r=>key(r)===key(s)))
 const promoted=currentStats.filter(s=>s.status==='qualified')
 const today=ledger.entries.filter(e=>e.origin===day)
 const complete=ledger.entries.filter(e=>['win','loss'].includes(e.status))
 const state={version:1,day,round,generatedAt:new Date().toISOString(),generation:(prev?.generation||0)+1,
  dataHash:digest.digest('hex'),source:process.env.GITHUB_SHA||'local',parents:[...nextParents.values()],cohort,ledger,excluded}
 const report=['# V1 paper research · '+day,'',
  'Generation '+state.generation+' tested '+budget+' new rules plus '+parents.length+' parents across '+data.size+' of '+symbols.length+' symbols.',
  'The live monitor and Slack alerts are independent. Repeated historical searches can overfit. Only forward outcomes count toward qualification.','',
  '## Forward results','','Category C counts moves strictly beyond 15% from the close in either direction within five sessions. Its direction is a hint.','',
  today.length+' paper predictions for this close. '+complete.length+' completed, '+complete.filter(e=>e.status==='win').length+' hits, '+ledger.entries.filter(e=>e.status==='missing').length+' unresolved. '+promoted.length+' active rules qualified for the research shortlist.','',
  '| Rule | Category | Hits / completed | Dates | Pending | Status |','|---|---|---|---|---|---|',
  ...cohort.map(r=>{const s=currentStats.find(s=>key(r)===key(s));return '| '+[r.id,r.category,s?metric(s):'—',s?.origins||0,s?.pending||0,s?.status||'collecting'].join(' | ')+' |'}),
  '','## Historical leaders by category','',
  '| Category | Rule | 2015–21 | 2022–25 | 2026 to Dec 16 |','|---|---|---|---|---|',
  ...categories.flatMap(c=>tests.filter(t=>t.category===c&&t.rank>0).slice(0,3).map(t=>'| '+[c,t.rule.id,metric(t.development),metric(t.validation),metric(t.replay)].join(' | ')+' |')),
  '','## Recent misses','',
  ...complete.filter(e=>e.status==='loss').slice(-12).map(e=>'- '+e.origin+' '+e.symbol+' '+e.category+' '+(e.direction===1?'bullish':'bearish')+' · '+e.id+' · '+e.reason+' · short by '+(e.shortfall*100).toFixed(2)+' pp'),
  '','Full rule definitions, failure analysis and ledger are saved alongside this report.','']
 for(const [name,body] of [['report.md',report.join('\n')],['candidates.json',JSON.stringify({day,seed,tests},null,2)],['failures.json',JSON.stringify(ledger.failures,null,2)],['state.json',JSON.stringify(state)]]){
  fs.writeFileSync(file(name+'.tmp'),body);fs.renameSync(file(name+'.tmp'),file(name))
 }
 console.log(report.slice(0,9).join('\n'))
}
module.exports={plan}
if(require.main===module)run()

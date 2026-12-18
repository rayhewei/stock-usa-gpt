'use strict'
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {simulate,idOf,validate}=require('./sandbox.cjs')
const {bars}=require('../scan.cjs')
const {canIssue,advance}=require('../lab/forward.cjs')
const {latest}=require('../calendar.cjs')
const out=path.join(__dirname,'output')
const file=n=>path.join(out,n+'.json')
const hash=x=>crypto.createHash('sha256').update(x).digest('hex')
const display=r=>r?.n?r.wins+'/'+r.n+' ('+(100*r.wins/r.n).toFixed(1)+'%)':'—'
const {categories,spec}=require('../categories.cjs')
function score(rows,signals,k,start,end,stat){
 const {h,t,either}=spec(categories[k])
 for(let i=63;i+h<rows.length;i++){
  const d=signals[i*2+(h===10?1:0)]
  if(!d||rows[i].date<start||rows[i+h].date>=end)continue
  let hit=false,reverse=false
  for(let j=i+1;j<=i+h;j++){
   const up=rows[j].high/rows[i].close-1>t+1e-10,down=1-rows[j].low/rows[i].close>t+1e-10
   if(either?up||down:d>0?up:down)hit=true
   if(d>0?down:up)reverse=true
  }
  stat.n++;if(hit)stat.wins++;else if(reverse)stat.opposite++
  if(d>0){stat.bull++;if(hit)stat.bullWins++}
  i+=h-1
 }
}
const empty=()=>({n:0,wins:0,opposite:0,bull:0,bullWins:0})
const encode=rows=>{
 const a=new Float64Array(rows.length*5)
 rows.forEach((r,i)=>a.set([r.open,r.high,r.low,r.close,r.volume],5*i))
 return a
}
async function run(){
 fs.mkdirSync(out,{recursive:true})
 const day=latest()
 const old=fs.existsSync(file('state'))?JSON.parse(fs.readFileSync(file('state'))):null
 if(old&&(old.version!==1||old.day>day))throw Error('Unexpected V1-B state')
 const list=[...new Set(fs.readFileSync('../StockTicker.txt','utf8').trim().split(/\s+/))]
 const data=new Map(),excluded=[]
 for(const s of list){
  try{const r=bars(s,day);if(r.length<64)throw Error();data.set(s,r)}
  catch{excluded.push(s)}
 }
 if(data.size<list.length*.9)throw Error('Insufficient current data')
 const candidates=old?.candidates||[]
 const proposed=[require('./bootstrap.json'),require('./seed.json')]
 if(process.env.PROPOSAL)proposed.push(JSON.parse(process.env.PROPOSAL))
 for(const p of proposed){
  validate(p)
  const id=idOf(p)
  if(!candidates.some(c=>c.id===id))candidates.push({id,p,added:day})
 }
 const symbols=[...data.keys()],series=[...data.values()],picks=[]
 const eligible=candidates.filter(c=>!c.error&&!c.archived)
 const incomplete=c=>categories.some(category=>!c.history?.some(r=>r.category===category))
 const all=eligible.some(incomplete)?series.map(encode):null
 const latestWindows=series.map(rows=>encode(rows.slice(-64)))
 const previous=old?.ledger
 for(const c of eligible){
  const fresh=incomplete(c)
  const inputs=fresh?all:latestWindows
  let results
  try{
   results=await simulate(c.p,inputs,120000)
   if(fresh){
    const check=await simulate(c.p,inputs.slice(0,3).map(a=>a.slice(-320)))
    if(check.some((v,i)=>v.at(-2)!==results[i].at(-2)||v.at(-1)!==results[i].at(-1)))throw Error('Window mismatch')
   }
  }catch(e){
   c.error=/timeout/i.test(e.message)?'timeout':'invalid execution'
   console.warn('Rejected candidate',c.id,c.error);continue
  }
  if(fresh)c.history=categories.map((category,k)=>{
   const prior=c.history?.find(r=>r.category===category)
   if(prior)return prior
   const dev=empty(),validation=empty(),replay=empty()
   series.forEach((r,i)=>{
    score(r,results[i],k,'2015','2022',dev)
    score(r,results[i],k,'2022','2026',validation)
    score(r,results[i],k,'2026','2026-12-17',replay)
   })
   return {category,dev,validation,replay,admitted:dev.n>=100&&validation.n>=50&&validation.wins/validation.n>.20}
  })
  for(const [k,category] of categories.entries()){
   const prior=previous?.stats.find(s=>s.id===c.id&&s.category===category)
   if(!c.history[k].admitted||prior?.status==='retired')continue
   const slate=[]
   for(const [i,r] of results.entries()){
    const direction=r.at(spec(category).h===5?-2:-1),symbol=symbols[i]
    if(direction)slate.push({id:c.id,symbol,category,direction})
   }
   slate.sort((a,b)=>hash(day+a.symbol).localeCompare(hash(day+b.symbol)))
   picks.push(...slate.slice(0,3))
  }
 }
 if(!candidates.some(c=>c.history&&!c.error))throw Error('No runnable algorithms')
 if(previous?.day!==day&&!canIssue(day))throw Error('Late paper forecast blocked')
 const ledger=advance(previous||null,day,data,picks)
 // Cap daily scoring cost. Keep qualified models and the latest 64 other designs.
 const protectedIds=new Set(ledger.stats.filter(s=>s.status==='qualified').map(s=>s.id))
 const pool=candidates.filter(c=>!c.archived&&!c.error&&!protectedIds.has(c.id))
 for(const c of pool.slice(0,Math.max(0,pool.length-64)))c.archived=day
 const state={version:1,day,ledger,candidates,excluded,source:process.env.GITHUB_SHA||'local'}
 const feedback=candidates.slice(-12).map(c=>({family:c.p.family,id:c.id,error:c.error||null,development:c.history?.map(r=>r.dev)||[]}))
 const report=['# V1-B research · '+day,'',data.size+' of '+list.length+' symbols passed. '+ledger.entries.filter(e=>e.origin===day).length+' paper forecasts originated on this close. '+ledger.failures.length+' completed misses across all dates.','',
 'Category C scores a move strictly above 15% in either direction from the signal close within the next five trading sessions. Direction is a hint only. Historical results are exploratory. Qualification uses only recorded forward outcomes. This job cannot alter live alerts.','',
 '| Family | Category | 2015–21 | 2022–25 | 2026 through Dec 16 | Forward | Pending | Research status |',
 '|---|---|---|---|---|---|---|---|']
 for(const c of candidates){
  if(c.error){report.push('| '+c.p.family+' | — | — | — | — | — | — | '+c.error+' |');continue}
  for(const r of c.history){
   const stat=ledger.stats.find(s=>s.id===c.id&&s.category===r.category)
   report.push('| '+[c.p.family,r.category,display(r.dev),display(r.validation),display(r.replay),display(stat),stat?.pending||0,c.archived?'archived':!r.admitted?'screened out':stat?.status||'collecting'].join(' | ')+' |')
  }
 }
 report.push('','## Recent paper misses','',...ledger.failures.slice(-10).map(e=>'- '+e.symbol+' '+e.category+' '+e.origin+' · '+e.reason+' · '+(100*e.shortfall).toFixed(2)+' percentage points short'))
 for(const [name,value] of [['feedback',feedback],['state',state]]){
  fs.writeFileSync(file(name)+'.tmp',JSON.stringify(value));fs.renameSync(file(name)+'.tmp',file(name))
 }
 fs.writeFileSync(path.join(out,'report.md'),report.join('\n')+'\n')
 console.log(report.slice(0,14).join('\n'))
}
module.exports={score,encode,empty}
if(require.main===module)run().catch(e=>{console.error(e.message);process.exitCode=1})

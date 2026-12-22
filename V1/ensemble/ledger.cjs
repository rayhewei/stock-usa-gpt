'use strict'
const {spec,targets}=require('../categories.cjs')
const {counts,rates}=require('../direction.cjs')
const {next}=require('../calendar.cjs')
const {decide,measures,status,key,qualify}=require('./consensus.cjs')
const pair=()=>({wins:0,n:0})
function tickerStat(state,symbol,m,category,d){
 const id=[symbol,m,category,d].join('/')
 // Legacy totals lack origin and regime evidence. Keep them out of the new gate.
 const old=state.byTicker[id]
 if(!old?.origins)state.byTicker[id]={...pair(),dates:0,origins:{},missing:0,rising:pair(),falling:pair(),unknown:pair(),...(old?{legacy:old}:{})}
 return state.byTicker[id]
}
function tickerPass(state,symbol,category,d,group){
 if(!symbol||!group||![1,-1].includes(d))return false
 return ['adaptive',group].every(m=>{
  const s=state.byTicker?.[[symbol,m,category,d].join('/')]
  return !!s?.origins&&s.n===s.dates&&Object.keys(s.origins).length===s.n&&s.missing===0&&
   [s,s.rising,s.falling,s.unknown].every(r=>r&&Number.isInteger(r.n)&&Number.isInteger(r.wins)&&r.wins>=0&&r.wins<=r.n)&&
   s.rising.n+s.falling.n+s.unknown.n===s.n&&s.rising.wins+s.falling.wins+s.unknown.wins===s.wins&&status(s)!=='research'
 })
}
function empty(){
 return {version:1,day:null,stats:{},open:[],training:[],recentMisses:[],byTicker:{},misses:{}}
}
function regime(data){
 const spy=data.get('SPY')
 if(!spy||spy.length<21)return 'unknown'
 return spy.at(-1).close>=spy.at(-21).close?'rising':'falling'
}
function tally(s,win,record){
 s.n++;if(win)s.wins++
 s.origins??={};if(!s.origins[record.origin]){s.dates++;s.origins[record.origin]=true}
 const r=s[record.regime];r.n++;if(win)r.wins++
}
function mature(state,day,data){
 if(state.day&&state.day>=day)throw Error('Close already issued or backdated')
 const remaining=[]
 const index=new Map()
 for(const s of Object.values(state.stats))s.missing=0
 for(const s of Object.values(state.byTicker))if(s.origins)s.missing=0
 for(const r of state.open){
  if(r.due>day){remaining.push(r);continue}
  const rows=data.get(r.symbol)
  if(rows&&!index.has(r.symbol))index.set(r.symbol,new Map(rows.map((b,i)=>[b.date,i])))
  const begin=index.get(r.symbol)?.get(r.origin)
  const {h,t,either}=spec(r.category)
  const missing=begin===undefined||rows[begin+h]?.date!==r.due||Math.abs(rows[begin].close/r.close-1)>.001
  if(missing){
   for(const [m,d] of Object.entries(r.decisions)){
    state.stats[key(m,r.category,d)].missing++
    tickerStat(state,r.symbol,m,r.category,d).missing++
   }
   remaining.push(r);continue
  }
  let first='neither',up=false,down=false,bestUp=-Infinity,bestDown=-Infinity
  for(let i=begin+1;i<=begin+h;i++){
   const a=rows[i].high/r.close-1,b=1-rows[i].low/r.close
   bestUp=Math.max(bestUp,a);bestDown=Math.max(bestDown,b)
   if(a>t+1e-10)up=true
   if(b>t+1e-10)down=true
   if(first==='neither'&&(up||down))first=up&&down?'both':up?'up':'down'
  }
  const {origin,symbol,category,regime,votes,due}=r
  state.training.push({origin,symbol,category,regime,votes,due,up,down,settled:day})
  for(const [m,d] of Object.entries(r.decisions)){
   const s=state.stats[key(m,category,d)],win=either?up||down:d===1?up:down
   const ticker=tickerStat(state,symbol,m,category,d)
   if(ticker.origins[origin])throw Error('Duplicate ticker origin')
   tally(ticker,win,r)
   if(either)(ticker.sides??=counts())[first]++
   tally(s,win,r)
   if(either)(s.sides??=counts())[first]++
   if(!win){
    const reason=(d===1?down:up)?'opposite':'insufficient'
    const mk=key(m,category,d)+'/'+reason
    state.misses[mk]=(state.misses[mk]||0)+1
    if(m==='adaptive'){
     const correct='ABCD'.split('').filter((_,i)=>votes[i]===1?up:votes[i]===-1&&down)
     state.recentMisses.push({symbol,category,origin,due,direction:d,regime,votes,correct,reason,
      shortfall:t-(either?Math.max(bestUp,bestDown):d===1?bestUp:bestDown)})
    }
   }
  }
 }
 state.open=remaining
 // Count dates globally per side and method, including later repairs of missing observations.
 for(const s of [...Object.values(state.stats),...Object.values(state.byTicker).filter(t=>t.origins)]){
  if(s.everQualified&&s.n&&10*s.wins<=9*s.n)s.retired=true
  s.tier=status(s)
  if(s.tier!=='research')s.everQualified=true
 }
 state.recentMisses=state.recentMisses.slice(-100)
 state.training=state.training.filter(r=>Date.parse(day)-Date.parse(r.origin)<366*86400000)
}
function issue(state,day,rows,model,cReady=true){
 const append=state.day===day&&cReady&&!state.cIssued&&rows.every(r=>r.category==='C')
 if(!cReady&&rows.some(r=>r.category==='C'))throw Error('C sources unavailable')
 if(state.day&&state.day>=day&&!append)throw Error('Close already issued or backdated')
 const blocked=new Set()
 for(const r of state.open)for(const m of Object.keys(r.decisions))blocked.add([r.symbol,r.category,m].join('/'))
 const alerts=[],issued=[]
 for(const r of rows){
  if(!r.votes.some(v=>v===1||v===-1))continue
  const pred=model.predict(r),decisions=decide(r.votes)
  for(const m of ['weighted','stack','adaptive'])decisions[m]=pred[m]
  const accepted={}
  for(const m of measures){
   const d=decisions[m]
   if(![1,-1].includes(d)||blocked.has([r.symbol,r.category,m].join('/')))continue
   const k=key(m,r.category,d)
   state.stats[k]??={method:m,category:r.category,direction:d,...pair(),missing:0,dates:0,rising:pair(),falling:pair(),unknown:pair(),tier:'research'}
   accepted[m]=d
  }
  if(!Object.keys(accepted).length)continue
  const through=next(day,spec(r.category).h)
  const record={symbol:r.symbol,category:r.category,regime:r.regime,origin:day,due:through,close:r.close,votes:r.votes,decisions:accepted}
  state.open.push(record)
  const pooled=qualify(record,state.stats)
  let qualified=null
  const adaptive=state.byTicker[[r.symbol,'adaptive',r.category,accepted.adaptive].join('/')]
  if(pooled&&tickerPass(state,r.symbol,r.category,accepted.adaptive,pooled.group)){
   const exact=state.byTicker[[r.symbol,pooled.group,r.category,accepted.adaptive].join('/')]
   qualified={...pooled,wins:exact.wins,n:exact.n,dates:exact.dates,level:status(exact),adaptiveWins:adaptive.wins,adaptiveN:adaptive.n}
  }
  const split=r.category==='C'?rates(adaptive?.sides):{}
  issued.push({...record,...split,weights:pred.weights,qualified})
  if(qualified){
   const d=accepted.adaptive,levels=targets(r.close,r.category)
   alerts.push({symbol:r.symbol,category:r.category,day,through,close:r.close,direction:d===1?'bull':'bear',
    threshold:d===1?levels.bullAbove:levels.bearBelow,...(spec(r.category).either?levels:{}),...qualified,...split})
  }
 }
 state.day=day;state.cIssued=cReady
 return {alerts,issued}
}
module.exports={empty,mature,issue,regime,tickerPass}

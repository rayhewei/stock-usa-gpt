'use strict'
const {won,categories,digest}=require('./validation.cjs')
const {spec}=require('../categories.cjs')
const {next}=require('../calendar.cjs')
const peers=['A','B','C','D','E','F','G','I']
const sectors=['XLB','XLC','XLE','XLF','XLI','XLK','XLP','XLRE','XLU','XLV','XLY']
// M. All features use the origin close or earlier.
function features(bars){
 if(!bars||bars.length<61)return null
 const r=bars.slice(-61),end=r.at(-1)
 const returns=r.slice(1).map((v,i)=>Math.log(v.close/r[i].close))
 const vol=a=>Math.sqrt(a.reduce((s,x)=>s+x*x,0)/a.length)
 const volume=r.slice(-21,-1).reduce((s,b)=>s+b.volume,0)/20
 return {base:end.close,trend:end.close/r.at(-21).close-1,week:end.close/r.at(-6).close-1,
  vol:vol(returns.slice(-20)),previous:vol(returns.slice(0,40)),
  relativeVolume:volume>0?end.volume/volume:null,gap:end.open/r.at(-2).close-1}
}
function regime(map){
 const s=map.get('SPY')
 if(!s)throw Error('Missing SPY')
 const breadth=[...map.values()].filter(f=>f.trend>0).length/map.size
 const rotation=sectors.filter(k=>map.has(k)).map(k=>[k,map.get(k).trend]).sort((a,b)=>b[1]-a[1])
 return {market:s.trend>=0?'rising':'falling',stress:s.week<-.05||breadth<.25,
  volatility:s.vol>s.previous*1.2?'high':s.vol<s.previous*.8?'low':'normal',breadth,rotation,spy:s}
}
// L. Attribute observed misses without inferring news or a causal explanation from prices.
function diagnose(done,missing){
 const failures=[],counts={},byAgent={}
 for(const {r,o} of done){
  const signals={...r.votes,...Object.fromEntries(Object.entries(r.calls).map(([k,v])=>[k,v.d]))}
  for(const [model,d] of Object.entries(signals)){
   if(won(r,o,d))continue
   const either=r.category==='C',best=either?Math.max(o.up,o.down):d===1?o.up:o.down
   const reason=!either&&won(r,o,-d)?'opposite barrier':best<=0?'no favorable move':
    best>=spec(r.category).t*.8?'near miss':'insufficient magnitude'
   const flags=[reason]
   if(r.stress)flags.push('market stress')
   if(Math.abs(r.gap)>.06)flags.push('large opening gap')
   if(!either&&best>.04&&o.last*d<0)flags.push('reversal')
   if(r.calls[model]?.p>.8)flags.push('overconfidence')
   if(model==='J')for(const f of flags)counts[f]=(counts[f]||0)+1
   const k=model+'/'+r.category
   byAgent[k]=(byAgent[k]||0)+1
   failures.push({model,category:r.category,origin:r.origin,due:r.due,symbol:r.symbol,direction:d,base:r.base,flags,shortfall:spec(r.category).t-best})
  }
 }
 return {counts,byAgent,failures,missing}
}
// N. Generate and test constrained hypotheses. No executable code is generated.
function evolve(day,previous,done,feedback){
 const choices={support:[1,2,3,4],margin:[0,.15,.3,.5],trend:['any','follow','reverse'],liquidity:[0,.75,1.25],risk:['any','normal','high']}
 const base={support:2,margin:.15,trend:'any',liquidity:0,risk:'any'}
 const population=previous?.population||[]
 const fitness=population.map(cfg=>{
  const rows=done.filter(x=>Object.values(x.r.calls).some(p=>p.id===cfg.id))
  const hits=rows.filter(({r,o})=>won(r,o,Object.values(r.calls).find(p=>p.id===cfg.id).d)).length
  return {cfg,n:rows.length,hits,dates:new Set(rows.map(x=>x.r.origin)).size,score:(hits+2)/(rows.length+4)}
 })
 const retired=new Set(previous?.retired||[])
 for(const x of fitness)if(x.dates>=10&&x.n>=30&&x.score<.35)retired.add(x.cfg.id)
 const keep=fitness.filter(x=>!retired.has(x.cfg.id)).sort((a,b)=>b.score-a.score).slice(0,3).map(x=>x.cfg)
 const nextPop=keep.slice()
 const focus=Object.entries(feedback.counts).sort((a,b)=>b[1]-a[1])[0]?.[0]
 const preferred=({'opposite barrier':'trend','near miss':'risk','insufficient magnitude':'risk','market stress':'margin','overconfidence':'support','reversal':'liquidity'})[focus]
 for(let i=0;i<160&&nextPop.length<4;i++){
  const {id,...cfg}=keep[i%Math.max(1,keep.length)]||base
  const seed=parseInt(digest([day,i]).slice(0,8),16)
  const k=i<8&&preferred?preferred:Object.keys(choices)[seed%5]
  cfg[k]=choices[k][(seed>>>8)%choices[k].length]
  const name=digest(cfg).slice(0,16)
  if(!retired.has(name)&&!nextPop.some(c=>c.id===name))nextPop.push({...cfg,id:name})
 }
 return {population:nextPop,fitness,retired:[...retired],focus:focus||'diversity',
  recommendation:feedback.missing.length?'Inspect missing or revised prices':preferred?'Experiment with '+preferred:'Collect independent outcomes'}
}
// J. Shrink small samples toward the broader category rate. Downweight correlated votes.
function knowledge(done){
 const table=new Map(),pairs=new Map()
 const add=(k,v)=>{const a=table.get(k)||[0,0];a[0]+=Number(v);a[1]++;table.set(k,a)}
 for(const {r,o} of done){
  const ids=Object.keys(r.votes)
  for(const id of ids){
   const hit=won(r,o,r.votes[id]),k=id+r.category
   for(const s of [k,k+'/'+r.market+'/'+r.volatility,k+'/'+r.symbol])add(s,hit)
   for(const other of ids)if(other>id){
    const tag=r.category+id+other
    const v=pairs.get(tag)||[0,0]
    v[0]+=Number(r.votes[id]===r.votes[other]);v[1]++;pairs.set(tag,v)
   }
  }
  for(const [id,p] of Object.entries(r.calls))add((p.id||id)+':'+r.category,won(r,o,p.d))
 }
 return {table,pairs}
}
function combine(rows,learned,population){
 const rate=(k,prior=.5,m=24)=>{const [w,n]=learned.table.get(k)||[0,0];return (w+m*prior)/(n+m)}
 for(const r of rows){
  const ids=Object.keys(r.votes).sort(),sign=d=>d===2?0:d
  const count=ids.length,c=r.category,either=c==='C'
  const votes=ids.reduce((s,k)=>s+sign(r.votes[k]),0)
  r.calls={}
  function put(name,d,id){
   r.calls[name]={d:d||(either?2:1),p:rate((id||name)+':'+c),...(id?{id}:{})}
  }
  put('equal',Math.sign(votes)||(either?2:sign(r.votes[ids[0]])))
  let score=0,total=0,quality=0
  r.weights={}
  for(const id of ids){
   const k=id+c,prior=rate(k),p=rate(k+'/'+r.symbol,rate(k+'/'+r.market+'/'+r.volatility,prior,30),40)
   let dependence=1
   for(const j of ids)if(j!==id){
    const [same,n]=learned.pairs.get(c+[id,j].sort().join(''))||[0,0]
    if(n>=20)dependence+=Math.max(0,2*same/n-1)
   }
   // Ensemble and downstream neural agents may reuse one another's signals.
   const w=Math.max(.02,p*p)/dependence/(['E','F','G'].includes(id)&&count>1?1.5:1)
   r.weights[id]=w;score+=w*sign(r.votes[id]);total+=w;quality+=p*w
  }
  const d=Math.sign(score)||r.calls.equal.d
  r.agreement=Math.abs(score)/total
  r.reliability=quality/total
  if(count>=2&&(either||r.agreement>=(r.stress ? .45 : .2))&&r.reliability>=.25)put('J',d)
  population.forEach((cfg,i)=>{
   if(count<cfg.support||(!either&&r.agreement<cfg.margin)||(r.relativeVolume??0)<cfg.liquidity)return
   if(cfg.risk!=='any'&&cfg.risk!==r.risk)return
   if(cfg.trend!=='any'&&(either||((r.trend*d>0)!==(cfg.trend==='follow'))))return
   put('N'+(i+1),d,cfg.id)
  })
 }
 return rows
}
function panel(day,map,sources,market){
 const groups=new Map()
 for(const id of peers){
  const source=sources[id]
  if(source?.day!==day)continue
  const uniq=new Map()
  source.rejected=0
  for(const a of source.picks){
   const f=map.get(a.symbol)
   if(!f||f.base!==a.base||!categories.includes(a.category)||a.origin!==day||
      a.due!==next(day,spec(a.category).h)||![1,-1,2].includes(a.direction)||a.direction===2&&a.category!=='C'){
    source.rejected++;continue
   }
   const k=a.symbol+'/'+a.category
   if(uniq.has(k)&&uniq.get(k).direction!==a.direction)uniq.get(k).direction=2
   else uniq.set(k,{...a})
  }
  source.accepted=0
  for(const [k,a] of uniq){
   if(a.direction===2&&a.category!=='C'){source.rejected++;continue}
   const f=map.get(a.symbol)
   if(!groups.has(k))groups.set(k,{origin:day,due:a.due,base:a.base,category:a.category,symbol:a.symbol,
    market:market.market,volatility:market.volatility,stress:market.stress,risk:f.vol>.035?'high':'normal',
    trend:f.trend,gap:f.gap,relativeVolume:f.relativeVolume,votes:{}})
   groups.get(k).votes[id]=a.direction;source.accepted++
  }
  source.collapsed=source.picks.length-source.rejected-source.accepted
 }
 return [...groups.values()].sort((a,b)=>(a.symbol+a.category).localeCompare(b.symbol+b.category))
}
function allocate(stats,feedback){
 const assignments=categories.map(c=>{
  const j=stats.find(s=>s.model==='J'&&s.category===c)
  const loss=j.n?1-j.precision:0
  return {category:c,loss,missing:j.unresolved,priority:loss+(j.unresolved?1:0)}
 }).sort((a,b)=>b.priority-a.priority)
 const gpu=stats.filter(s=>['I','G'].includes(s.model)&&s.blocks>=10&&s.selected>=30&&!s.unresolved&&s.lift>0)
  .sort((a,b)=>b.lift-a.lift)[0]
 return {assignments,extraGPU:gpu?{agent:gpu.model,category:gpu.category,lift:gpu.lift}:null,
  specialist:feedback.missing.length?'price reconciliation':feedback.counts.late?'horizon timing':
   feedback.counts['opposite barrier']?'direction reversal':'monitor calibration'}
}
module.exports={features,regime,diagnose,evolve,knowledge,combine,panel,peers,allocate}

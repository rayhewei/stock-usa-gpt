'use strict'
// V1-K is the sole owner of issue time, maturity, the comparison sample and vetoes.
const assert=require('node:assert/strict'),crypto=require('node:crypto')
const {session,next,latest}=require('../calendar.cjs')
const {spec,hitChange}=require('../categories.cjs')
const {canIssue}=require('../lab/forward.cjs')
const {windowFor}=require('../settlement.cjs')
const digest=obj=>crypto.createHash('sha256').update(JSON.stringify(obj)).digest('hex')
const categories=['A','B','C']
const models=['equal','J','N1','N2','N3','N4']
function clock(day,at){
 const date=new Date(at)
 const ny=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hourCycle:'h23',hour:'2-digit'}).formatToParts(date).map(x=>[x.type,x.value]))
 return /^20\d\d-\d\d-\d\d$/.test(day)&&session(day)&&
  [ny.year,ny.month,ny.day].join('-')+'T'+ny.hour>=day+'T16'&&canIssue(day,date)
}
function validate(s){
 assert(clock(s.day,s.recorded),'Outside issuance window')
 assert(s.requested>0&&s.scanned>=s.requested*.9&&s.scanned<=s.requested)
 if(s.minCloseExclusive!==undefined)assert(Number.isFinite(s.minCloseExclusive)&&s.minCloseExclusive>0)
 if(s.minVolumeExclusive!==undefined)assert(Number.isSafeInteger(s.minVolumeExclusive)&&s.minVolumeExclusive>=0)
 assert(s.trainedThrough<=s.day&&s.policy&&s.dataHash)
 const seen=new Set()
 for(const r of s.rows){
  assert(r.origin===s.day&&r.due===next(s.day,spec(r.category).h))
  assert(/^[A-Z.-]+$/.test(r.symbol)&&Number.isFinite(r.base)&&r.base>(s.minCloseExclusive??0))
  if(s.minVolumeExclusive!==undefined)assert(Number.isSafeInteger(r.volume)&&r.volume>s.minVolumeExclusive)
  const k=r.symbol+'/'+r.category
  assert(!seen.has(k));seen.add(k)
  assert(!['outcome','win','firstUp','firstDown','hit','settled'].some(k=>k in r))
  assert(Object.keys(r.votes).length>0)
  if(r.calls.J)assert(Object.keys(r.votes).length>=2)
  for(const [id,d] of Object.entries(r.votes)){
   assert(s.sources[id]?.day===s.day&&s.sources[id].hash&&[1,-1,2].includes(d))
   assert(d!==2||spec(r.category).either)
  }
  for(const [id,p] of Object.entries(r.calls)){
   assert(models.includes(id)&&([1,-1].includes(p.d)||spec(r.category).either&&p.d===2))
   assert(Number.isFinite(p.p)&&p.p>=0&&p.p<=1)
  }
  assert(r.calls.equal)
 }
}
function check(events){
 let head='root',last='',seen=new Map()
 for(const e of events){
  const {hash,...body}=e
  assert(body.prev===head&&digest(body)===hash,'Changed ledger')
  assert(e.day>=last,'Out of order event')
  if(e.kind==='issue'){
   assert(!seen.has(e.day),'Duplicate issue')
   validate(e.slate);assert(e.day===e.slate.day)
   seen.set(e.day,e.slate.rows.map(r=>({r})))
  }else{
   assert(e.kind==='settle')
   for(const o of e.outcomes){
    const item=seen.get(o.origin)?.[o.index]
    assert(item&&!item.outcome&&item.r.due<=e.day,'Premature or duplicate settlement')
    assert(Number.isFinite(o.up)&&Number.isFinite(o.down))
    item.outcome=o
   }
  }
  last=e.day;head=hash
 }
 return seen
}
function append(events,event){
 const body={prev:events.at(-1)?.hash||'root',...event}
 const row={...body,hash:digest(body)}
 check([...events,row])
 events.push(row)
}
function freeze(events,slate,now=new Date()){
 assert(slate.day===latest()&&clock(slate.day,now),'Stale forecast')
 if(check(events).has(slate.day))return false
 assert.equal(slate.minCloseExclusive,require('../universe.cjs').minimum,'Wrong price screen')
 assert.equal(slate.minVolumeExclusive,require('../universe.cjs').minimumVolume,'Wrong volume screen')
 append(events,{kind:'issue',day:slate.day,slate:{...slate,recorded:now.toISOString()}})
 return true
}
function settle(events,day,data){
 assert(day===latest())
 const outcomes=[],missing=[]
 for(const [origin,items] of check(events)){
  items.forEach(({r,outcome},index)=>{
   if(outcome||r.due>day)return
   const w=windowFor(data(r.symbol),origin,r.base,r.category,r.due)
   if(!w.bars){missing.push({symbol:r.symbol,category:r.category,origin,reason:w.missingReason});return}
   const up=w.bars.map(b=>b.high/r.base-1),down=w.bars.map(b=>1-b.low/r.base)
   const first=v=>w.bars[v.findIndex(x=>hitChange(x,r.category))]?.date||null
   outcomes.push({origin,index,up:Math.max(...up),down:Math.max(...down),firstUp:first(up),firstDown:first(down),last:w.bars.at(-1).close/r.base-1})
  })
 }
 if(outcomes.length)append(events,{kind:'settle',day,outcomes})
 return missing
}
function won(r,o,d){
 const {either}=spec(r.category)
 return hitChange(either?Math.max(o.up,o.down):d===1?o.up:o.down,r.category)
}
function history(events,policy){
 const done=[]
 const allowed=new Set(events.filter(e=>e.kind==='issue'&&e.slate.policy===policy).map(e=>e.day))
 for(const [day,items] of check(events))if(allowed.has(day))for(const {r,outcome:o} of items)if(o)done.push({r,o})
 return done
}
function audit(done,missing,category,model){
 const panel=done.filter(({r})=>r.category===category)
 const rows=panel.filter(({r})=>r.calls[model]||r.votes[model])
 const direction=r=>r.calls[model]?.d??r.votes[model]
 const hit=({r,o})=>won(r,o,direction(r))
 const wins=rows.filter(hit).length,n=rows.length
 const moves=panel.filter(({r,o})=>won(r,o,1)||won(r,o,-1)).length
 const quiet=panel.length-moves
 const brier=n&&models.includes(model)?rows.reduce((v,x)=>v+(x.r.calls[model].p-Number(hit(x)))**2,0)/n:null
 const dates=[...new Set(panel.map(x=>x.r.origin))].sort()
 let after='',total=0,selected=0,success=0,base=0
 const blocks=[],regimes={}
 for(const day of dates){
  if(day<after)continue
  const a=panel.filter(x=>x.r.origin===day),b=rows.filter(x=>x.r.origin===day)
  if(!b.length)continue
  const w=b.filter(hit).length,v=a.filter(({r,o})=>won(r,o,r.calls.equal.d)).length
  blocks.push(w/b.length-v/a.length)
  total+=a.length;base+=v;selected+=b.length;success+=w
  after=a[0].r.due
  const g=regimes[a[0].r.market]??={dates:0,wins:0,n:0}
  g.dates++;g.wins+=w;g.n+=b.length
 }
 const lift=blocks.length?blocks.reduce((a,b)=>a+b,0)/blocks.length:null
 const eValue=[.25,.5,.75,1].reduce((a,b)=>a+blocks.reduce((v,d)=>v*(1+b*d),1),0)/4
 const unresolved=missing.filter(m=>m.category===category).length
 const veto=[]
 if(model!=='J')veto.push('diagnostic only')
 if(unresolved)veto.push('missing outcomes')
 if(blocks.length<20||selected<50)veto.push('sample')
 if(!(n&&wins*10>9*n&&success*10>9*selected))veto.push('precision')
 if(!['rising','falling'].every(k=>regimes[k]?.dates>=5&&regimes[k].wins*10>9*regimes[k].n))veto.push('market regimes')
 if(!(lift>=.02&&success*total>base*selected))veto.push('paired improvement')
 // 3 categories x 5 policies. N variants are never authorized individually.
 if(eValue<300)veto.push('multiple comparisons')
 return {category,model,wins,n,precision:n?wins/n:null,recall:moves?wins/moves:null,
   coverage:panel.length?n/panel.length:null,falsePositiveRate:quiet?rows.filter(({r,o})=>!won(r,o,1)&&!won(r,o,-1)).length/quiet:null,
   brier,blocks:blocks.length,selected,success,base,total,lift,eValue,regimes,unresolved,veto,eligible:!veto.length}
}
module.exports={categories,models,clock,check,digest,validate,freeze,settle,won,history,audit}

'use strict'
const {categories,spec}=require('../categories.cjs')

// Each horizon learns separately. Both barriers may be hit, so model each
// direction's event independently instead of treating them as complements.
const indices = [0,1,2,3]
const count = () => ({wins:0,n:0})
const counters = () => indices.map(count)
const rate = (s,prior=.5,strength=12) =>
  (s.wins + prior*strength)/(s.n + strength)
function add(s,hit){
  s.n++
  if(hit)s.wins++
}
function bucket(map,key){
  if(!map.has(key))map.set(key,counters())
  return map.get(key)
}
function side(){
  return {global:counters(),recent:counters(),ticker:new Map(),regime:new Map(),
    coeff:Array(11).fill(0),examples:0}
}
function horizon(){
  return {sides:{1:side(),'-1':side()},pairs:indices.map(counters),
    trials:{weighted:count(),stack:count()},through:null,records:0}
}
function advance(h,date){
  if(h.through===date)return
  if(h.through){
    const decay=2**(-(Date.parse(date)-Date.parse(h.through))/(45*86400000))
    for(const s of Object.values(h.sides))for(const c of s.recent){
      c.wins*=decay
      c.n*=decay
    }
  }
  h.through=date
}
function reliability(s,r,i){
  const base=rate(s.global[i])
  const local=s.ticker.get(r.symbol)?.[i]
  const regime=s.regime.get(r.regime)?.[i]
  return .25*base+.25*rate(s.recent[i],base,10)
    +.3*(local?rate(local,base,8):base)+.2*(regime?rate(regime,base,16):base)
}
function weight(h,r,i){
  const d=r.votes[i]
  if(!h.sides[d])return 0
  // Shrink signed vote agreement towards zero on sparse shared histories.
  let redundancy=0
  for(const j of indices)if(j!==i&&r.votes[j]===d){
    const pair=h.pairs[i][j]
    redundancy+=Math.max(0,(2*pair.wins-pair.n)/(pair.n+12))
  }
  return reliability(h.sides[d],r,i)/(1+redundancy)
}
function features(r,d){
  return [1,...r.votes.map(v=>+(v===d)),...r.votes.map(v=>+(v===-d)),
    +(r.regime==='rising'),+(r.regime==='falling')]
}
const logistic=(s,x)=>1/(1+Math.exp(-s.coeff.reduce((z,b,i)=>z+b*x[i],0)))
function method(h){
  const {weighted,stack}=h.trials
  return stack.n>=12&&rate(stack)>rate(weighted)+.025?'stack':'weighted'
}
function predict(h,r){
  const weights=indices.map(i=>weight(h,r,i))
  const result={weighted:0,stack:0,adaptive:0,weights}
  const d=Math.sign(r.votes.reduce((n,v)=>n+(v===1||v===-1?v:0),0))
  if(!d||r.votes.filter(v=>v===d).length<2)return result
  const s=h.sides[d]
  let support=0,opposition=0,mass=0
  for(const i of indices){
    if(r.votes[i]===d){
      support+=weights[i]
      mass+=weights[i]/reliability(s,r,i)
    }else opposition+=weights[i]
  }
  if(support>=.45*mass&&support>1.25*opposition)result.weighted=d
  if(s.examples>=20&&logistic(s,features(r,d))>=.55)result.stack=d
  result.adaptive=result[method(h)]
  return result
}
function settle(h,r,pred){
  h.records++
  const hit=d=>spec(r.category).either?r.up||r.down:d===1?r.up:r.down
  for(const m of ['weighted','stack'])if(pred[m])add(h.trials[m],hit(pred[m]))
  for(const i of indices){
    const d=r.votes[i],s=h.sides[d]
    if(!s)continue
    for(const group of [s.global,s.recent,bucket(s.ticker,r.symbol),bucket(s.regime,r.regime)])
      add(group[i],hit(d))
    for(const j of indices)if(i!==j&&h.sides[r.votes[j]])add(h.pairs[i][j],d===r.votes[j])
  }
  for(const d of [1,-1]){
    if(r.votes.filter(v=>v===d).length<2)continue
    const s=h.sides[d],x=features(r,d)
    const error=Number(hit(d))-logistic(s,x)
    const step=.12/Math.sqrt(1+s.examples++/100)
    s.coeff=s.coeff.map((b,i)=>b+step*(error*x[i]-.01*b))
  }
}
function fit(records,day){
  const models=Object.fromEntries(categories.map(c=>[c,horizon()]))
  // Delayed repairs are visible only at settlement. Replay the prediction
  // before consuming its label, even for overlapping forecast windows.
  const pending=records.filter(r=>r.origin<r.due&&r.due<=day&&
    (!r.settled||r.settled<=day)&&typeof r.up==='boolean'&&typeof r.down==='boolean')
    .map(r=>({r,date:r.settled>r.due?r.settled:r.due}))
  const byOrigin=pending.slice().sort((a,b)=>a.r.origin.localeCompare(b.r.origin))
  pending.sort((a,b)=>a.date.localeCompare(b.date)||a.r.origin.localeCompare(b.r.origin)
    ||a.r.symbol.localeCompare(b.r.symbol))
  let next=0
  function consume(date){
    while(next<pending.length&&pending[next].date<=date){
      const event=pending[next++],h=models[event.r.category]
      advance(h,event.date)
      settle(h,event.r,event.pred)
    }
  }
  for(const event of byOrigin){
    const r=event.r,h=models[r.category]
    consume(r.origin)
    advance(h,r.origin)
    event.pred=predict(h,r)
  }
  consume(day)
  const summary={day,halfLifeDays:45}
  for(const [category,h] of Object.entries(models)){
    advance(h,day)
    summary[category]={records:h.records,selected:method(h),trials:h.trials,
      up:h.sides[1].global,down:h.sides[-1].global}
  }
  return {predict:r=>predict(models[r.category],r),summary}
}
function train(records,day){
  // Keep the combined comparison for research. Never use its weights,
  // abstentions or choice of model to decide a symbol's live vote.
  const groups=new Map(),fitted=new Map()
  for(const r of records){
    if(!groups.has(r.symbol))groups.set(r.symbol,[])
    groups.get(r.symbol).push(r)
  }
  const neutral=fit([],day)
  const comparison=records.length?fit(records,day):neutral
  const summary={...comparison.summary,scope:'market research',predictionScope:'ticker'}
  return {summary,predict(r){
    if(!fitted.has(r.symbol)){
      const history=groups.get(r.symbol)
      fitted.set(r.symbol,!history?neutral:groups.size===1?comparison:fit(history,day))
    }
    const model=fitted.get(r.symbol)
    return {...model.predict(r),selected:model.summary[r.category].selected}
  }}
}
module.exports={train}

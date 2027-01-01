'use strict'

// A/C/I paper challengers. The caller supplies one ticker through the signal
// close. Keep decisions independent so each filter earns its own evidence.
const {eligible}=require('../universe.cjs')
const round=x=>Number(x.toFixed(4))
const tr=(bar,prev)=>Math.max(bar.high,prev.close)-Math.min(bar.low,prev.close)
function context(rows,h,d,t){
 if(!Array.isArray(rows)||rows.length<22||![5,10].includes(h)||![-1,0,1].includes(d)||
    !Number.isFinite(t)||t<=0||t>=1)return null
 const r=rows.slice(-61),end=r.length-1
 if(!eligible(r[end]?.close))return null
 for(let i=0;i<=end;i++){
  const b=r[i]
  if(!b||b.date==null||(i&&r[i-1].date>=b.date)||
     ![b.open,b.high,b.low,b.close].every(x=>Number.isFinite(x)&&x>0)||
     b.low>Math.min(b.open,b.close)+.001||b.high<Math.max(b.open,b.close)-.001)return null
 }
 // An unusual signal bar must not dilute its own surprise.
 let atr=0
 for(let i=end-20;i<end;i++)atr+=tr(r[i],r[i-1])/20
 return Number.isFinite(atr)&&atr>0?{r,end,atr}:null
}

function exhaustion(rows,h,d,t){
 const ctx=context(rows,h,d,t)
 if(!ctx)return {accept:false,reason:'insufficient or invalid bars'}
 const {r,end,atr}=ctx,bar=r[end],close=bar.close
 const recent=close-r[end-3].close
 const quiet=Math.abs(recent)<=.5*atr&&
  [end-2,end-1,end].reduce((sum,i)=>sum+tr(r[i],r[i-1]),0)<=3*.65*atr
 function inspect(side){
  // Compare a two-horizon impulse with the pullback from its recent extreme.
  const edge=side>0?'high':'low'
  let peak=side*bar[edge]
  for(let i=end-h;i<end;i++)peak=Math.max(peak,side*r[i][edge])
  const extension=(peak-side*r[end-2*h].close)/atr
  const retreat=(peak-side*close)/atr
  const wick=side>0?bar.high-Math.max(close,bar.open):Math.min(close,bar.open)-bar.low
  const extended=extension>=2,range=bar.high-bar.low
  const rejection=extended&&range>=atr&&wick>=range*.5&&side*(bar[edge]-close)>=range*2/3
  const reversal=extended&&retreat>=1&&side*recent<0
  const stall=extended&&quiet
  return {side,extensionATR:round(extension),retreatATR:round(retreat),rejection,reversal,stall}
 }
 if(!d){
  // A reversal can still win C. Only a quiet stall after an impulse is adverse.
  const up=inspect(1),down=inspect(-1)
  const x=up.stall!==down.stall?(up.stall?up:down):(up.extensionATR>=down.extensionATR?up:down)
  return {accept:!x.stall,...x}
 }
 const x=inspect(d)
 return {accept:!(x.rejection||x.reversal||x.stall),...x}
}

// Inspect prior bars only. Reflect lows to run the same algorithm on both sides.
function obstacle(r,end,atr,side){
 const edge=side>0?'high':'low',price=i=>side*r[i][edge]
 const base=side*r[end].close
 let nearest=Infinity
 const band=Math.max(...r.slice(end-20,end).map(b=>side*b[edge]))
 if(band>=base)nearest=band
 // Two distinct confirmed swings within a quarter ATR form a tested zone.
 // Ignore a zone after a close through its outer edge. Even the newer pivot
 // must have both confirmation bars completed before the signal session.
 const pivots=[]
 let lastMax=-Infinity
 for(let i=end-1;i>=2;i--){
  lastMax=Math.max(lastMax,side*r[i].close)
  if(i>end-3)continue
  const p=price(i)
  if(p<=price(i-1)||p<price(i-2)||p<=price(i+1)||p<price(i+2))continue
  for(const newer of pivots){
   if(newer.i-i<3||Math.abs(p-newer.p)>.25*atr)continue
   const outer=Math.max(p,newer.p)
   if(outer>=base&&lastMax<=outer)nearest=Math.min(nearest,outer)
  }
  pivots.push({i,p})
 }
 return nearest===Infinity?null:side*nearest
}
function levels(rows,h,d,t){
 const ctx=context(rows,h,d,t)
 if(!ctx)return {accept:false,reason:'insufficient or invalid bars'}
 const {r,end,atr}=ctx,base=r[end].close
 const support=obstacle(r,end,atr,-1),resistance=obstacle(r,end,atr,1)
 // Targets require a strict crossing, so touching a level at the threshold
 // still requires a breakout. Preserve the independent either-side objective.
 const upOpen=resistance===null||resistance/base-1>t+1e-10
 const downOpen=support===null||1-support/base>t+1e-10
 return {accept:d===1?upOpen:d===-1?downOpen:upOpen||downOpen,support,resistance,upOpen,downOpen}
}
module.exports={exhaustion,levels}

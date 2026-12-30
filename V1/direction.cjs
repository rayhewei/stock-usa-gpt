'use strict'
function counts(){return {up:0,down:0,both:0,neither:0}}
function rates(c){
 const n=c?c.up+c.down+c.both+c.neither:0
 const pct=k=>n?+(100*c[k]/n).toFixed(1):null
 return {directionN:n,bullFirstPct:pct('up'),bearFirstPct:pct('down'),bothSameDayPct:pct('both'),neitherPct:pct('neither')}
}
function label(r){
 if(!r.directionN)return 'Either direction (no completed history)'
 return 'Bullish first '+r.bullFirstPct+'% / Bearish first '+r.bearFirstPct+'%'+
  (r.bothSameDayPct?' / Both same day '+r.bothSameDayPct+'%':'')+
  (r.neitherPct?' / Neither '+r.neitherPct+'%':'')+' (historical n='+r.directionN+')'
}
// These rates use all completed windows of the same method and hint, not
// just wins. Keep simultaneous crossings and misses out of both first sides.
function firstMove(r){
 const values=[r.bullFirstPct,r.bearFirstPct,r.bothSameDayPct,r.neitherPct]
 if(!Number.isSafeInteger(r.n)||r.n<1||r.directionN!==r.n||
    !Number.isSafeInteger(r.wins)||r.wins<0||r.wins>r.n||
    !values.every(p=>Number.isFinite(p)&&p>=0&&p<=100)||
    Math.abs(values.reduce((a,b)=>a+b,0)-100)>.200001||
    Math.abs(r.neitherPct-100*(r.n-r.wins)/r.n)>.050001)
  throw Error('Invalid first-move distribution')
 return {bullPct:values[0],bearPct:values[1],bothPct:values[2],neitherPct:values[3]}
}
module.exports={counts,rates,label,firstMove}

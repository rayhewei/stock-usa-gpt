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
module.exports={counts,rates,label}

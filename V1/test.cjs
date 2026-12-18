const assert=require('node:assert/strict'),{score,outcome}=require('./scan.cjs'),{next}=require('./calendar.cjs')
assert.equal(next('2026-12-15',5),'2026-12-22')
assert.equal(next('2026-12-15',10),'2026-12-30')
const rows=Array.from({length:12},(_,i)=>({date:next('2025-12-31',i+1),close:100,high:111,low:89}))
rows[0].high=130;rows[6].high=112;rows[5].low=88
assert.equal(outcome(rows,0,5,.11,1).firstHit,'')
assert.equal(outcome(rows,0,5,.11,-1).firstHit,rows[5].date)
assert.deepEqual(score(rows,rows.map(()=>1),5,.11,1,'2026','2027'),{w:1,n:2,pct:50})
assert.equal(score(rows,rows.map(()=>1),5,.11,1,'2026',rows[5].date).n,0)
console.log('calendar, strict boundaries, direction, maturity and overlap passed')
const c=rows.map(r=>({...r,high:115,low:85}))
c[0].high=c[6].high=125
assert.equal(outcome(c,0,5,.15,1).firstHit,'')
c[5].low=84.99
assert.equal(outcome(c,0,5,.15,1).firstSide,'down')
assert.equal(outcome(c,0,5,.15,1).firstHit,c[5].date)
assert.equal(outcome(c,0,5,.15,1).hintHit,false)
c[5].high=115.01
assert.equal(outcome(c,0,5,.15,-1).firstSide,'both')
assert.equal(score(c.slice(0,6),c.map(()=>1),5,.15,1,'2026','2027').w,1)
c[1].high=116
assert.equal(outcome(c,0,5,.15,-1).firstSide,'up')
assert.equal(outcome(c,0,5,.15,-1).firstHit,c[1].date)
const {counts,rates,label}=require('./direction.cjs')
assert.deepEqual(rates({up:2,down:1,both:1,neither:1}),{directionN:5,bullFirstPct:40,bearFirstPct:20,bothSameDayPct:20,neitherPct:20})
assert.match(label(rates(counts())),/no completed history/)
assert.equal(label(rates({up:1,down:2,both:0,neither:0})),'Bullish first 33.3% / Bearish first 66.7% (historical n=3)')

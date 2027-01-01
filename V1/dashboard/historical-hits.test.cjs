'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {spec}=require('../categories.cjs')
const {next}=require('../calendar.cjs')
const {prices}=require('../learning/scanner.cjs')
const {historical}=require('./historical-hits.cjs')
const start='2026-01-02'
test('recover only corroborated Slack prices and never modify the live history',async t=>{
 const fs=require('node:fs'),path=require('node:path')
 const {signalPrices,recover}=require('./signal-prices.cjs')
 const dir=fs.mkdtempSync(path.join(__dirname,'.price-test-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 fs.mkdirSync(path.join(dir,'OptionUniverse'))
 fs.writeFileSync(path.join(dir,'OptionUniverse/universe.csv'),'symbol,venue,fund\nXYZ,Q,Y\n')
 const live=path.join(dir,'XYZ.csv')
 fs.writeFileSync(live,'frozen')
 const {r,m,index,rows,expected}=sample('A')
 Object.assign(r,{level:0,delivered:true,methods:[m]})
 rows[index+1].high=116
 const nasdaq={symbol:'XYZ',tradesTable:{rows:rows.map(b=>{
  const [y,month,d]=b.date.split('-')
  return {...b,date:[month,d,y].join('/')}
 }).reverse()}}
 const other=rows.map(b=>({t:b.date,o:b.open,h:b.high,l:b.low,c:b.close}))
 let calls=0
 const options={dir,get:async url=>{
  calls++
  assert.match(url,/quote\/XYZ\/historical\?assetclass=etf|symbol\/e\/XYZ\/history/)
  return Response.json({data:url.includes('nasdaq')?nasdaq:other})
 }}
 const run=()=>recover([{signals:{rows:[r]}}],options)
 r.delivered=false
 assert.equal(await run(),0)
 assert.equal(calls,0)
 r.delivered=true
 other[index+1].h=118
 assert.equal(await run(),0)
 other[index+1].h=116
 m.hits=2
 assert.equal(await run(),0)
 m.hits=1
 assert.equal(await run(),1)
 const loaded=signalPrices('XYZ',r.origin,dir)
 assert.deepEqual(loaded,rows)
 assert.deepEqual(historical(r,m,()=>loaded),expected)
 assert.equal(await run(),0)
 assert.equal(calls,6)
 assert.equal(fs.readFileSync(live,'utf8'),'frozen')
})
test('full replay includes the 2015 training cutoff and leaves the default research loader unchanged',t=>{
 const fs=require('node:fs')
 const text=['date,open,high,low,close,volume','2014-12-31,100,101,99,100,1000']
 for(let date='2015-01-02';date<=next(start);date=next(date))text.push(date+',100,101,99,100,1000')
 const read=fs.readFileSync
 t.mock.method(fs,'readFileSync',(file,...args)=>String(file).endsWith('XYZ.csv')?text.join('\n'):read(file,...args))
 const all=prices('XYZ',start,{full:true})
 assert.equal(all[0].date,'2015-01-02')
 assert.equal(all.at(-1).date,start)
 assert.deepEqual(prices('XYZ',start),all.slice(-521))
})
function sample(category,hint='bull'){
 const {h,either}=spec(category),origin=next(start,h*2)
 const rows=[]
 for(let date='2025-07-01';date<=origin;date=next(date)){
  rows.push({date,open:100,high:101,low:99,close:100,volume:1000})
 }
 const index=rows.findIndex(r=>r.date===start)
 function gap(offset){
  const d=hint==='bull'?1:-1,i=index+offset,price=100-d*9
  Object.assign(rows[i-1],{open:price,close:price,high:price+1,low:price-1})
  Object.assign(rows[i],{open:100-d,volume:5000})
 }
 // A pre-2026 trigger and overlapping signal do not count. The second
 // eligible signal falls on the last session of the previous window.
 for(const i of [-h,0,2,h,h*2])gap(i)
 const direction=either?'either':hint
 const r={ticker:'XYZ',origin,category,due:next(origin,h),close:100,direction}
 const m={method:'GapFollowThrough',hits:1,completed:2,direction,...(either?{hint}:{})}
 const expected=[{origin:start,due:next(start,h),base:100}]
 const load=()=>rows
 return {rows,r,m,h,index,gap,load,expected}
}
test('A and B reconstruct directional legacy evidence as of the signal, with exact monitoring samples',()=>{
 for(const category of ['A','B']){
  const {rows,r,m,h,index,expected}=sample(category)
  rows[index+3].high=116
  rows[index+h+3].high=category==='A'?111:115
  rows[index+h+3].low=80
  let args
  const result=historical(r,m,(...call)=>{args=call;return rows})
  assert.deepEqual(args,['XYZ',r.origin,{full:true}])
  assert.deepEqual(result,expected)
 }
})
test('C scores the forecast side at exactly 50%, D scores both and checks the first-side distribution',()=>{
 for(const category of ['C15','D']){
  const {rows,r,m,h,index,load,expected}=sample(category,'bear')
  rows[index+3].low=50
  rows[index+h+3].high=150
  if(category==='D'){
   Object.assign(m,{hits:2,bullPct:50,bearPct:50,bothPct:0,neitherPct:0})
   expected.push({origin:next(start,h),due:r.origin,base:100})
   assert.equal(historical(r,{...m,bullPct:0},load),null)
  }
  assert.deepEqual(historical(r,m,load),expected)
 }
})
test('X needs strictly more than 15%, includes same-day ties once and does not guess a missing hint',()=>{
 const {rows,r,m,h,index,load,expected}=sample('C','bull')
 Object.assign(rows[index+3],{high:116,low:84})
 Object.assign(rows[index+h+3],{high:115,low:85})
 Object.assign(m,{bullPct:0,bearPct:0,bothPct:50,neitherPct:50})
 assert.deepEqual(historical(r,m,load),expected)
 assert.equal(historical(r,{...m,hint:null},load),null)
 assert.equal(historical(r,{...m,hint:'bear'},load),null)
 assert.equal(historical(r,{...m,bothPct:0},load),null)
})
test('missing evidence stays unavailable and cannot contaminate a later retry',()=>{
 const {r,m,h,rows,load,index,gap}=sample('A')
 m.hits=0
 assert.equal(historical(r,m,()=>{throw Error('stale')}),null)
 assert.deepEqual(historical(r,m,load),[])
 assert.equal(historical({...r,close:99},m,load),null)
 assert.equal(historical({...r,due:next(r.due)},m,load),null)
 assert.equal(historical(r,m,()=>rows.slice(0,-1)),null)
 for(const change of [{basis:'forward'},{method:'unavailable'},{hits:1},{completed:3},{direction:'bear'}]){
  assert.equal(historical(r,{...m,...change},load),null)
 }
 // The last signal is still active in isolation, but its rolling series
 // would have been blocked by a prior uncompleted call.
 rows[index+h].volume=1000
 gap(h+2)
 assert.equal(historical(r,{...m,completed:1},load),null)
})

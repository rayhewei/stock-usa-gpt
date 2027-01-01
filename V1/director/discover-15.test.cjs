'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {next}=require('../calendar.cjs')
const {replay}=require('./discover.cjs')

// A strong close at each origin activates the same volume filter. Windows
// are disjoint and all historical first side observations use daily bars.
function tape(outcomes,category='D',side='bull'){
 const rows=[],events=[]
 let date='2026-01-02'
 for(let i=0;i<=21+outcomes.length*16;i++){
  rows.push({date,open:100,high:101,low:99,close:100,volume:10})
  date=next(date)
 }
 for(const [j,outcome] of outcomes.entries()){
  const i=20+j*16
  rows[i].volume=30
  const b=rows[i+15]
  if(['up','both'].includes(outcome))b.high=150
  if(['down','both'].includes(outcome))b.low=50
  const success=category==='D'?outcome!=='none':outcome==='both'||outcome===(side==='bull'?'up':'down')
  events.push(['Z',category,'rule',side,rows[i].date,100,b.date,success?b.date:''])
 }
 const day=rows.at(-1).date
 rows.at(-1).volume=100001
 const active=[{symbol:'Z',category,method:'rule',origin:day,direction:side==='bull'?1:-1,base:100}]
 return {rows,events,run:()=>replay('Z',rows,events,active,day)}
}
test('an active candidate needs current share volume above the cutoff',()=>{
 const {rows,run}=tape(['up','down'])
 rows.at(-1).volume=100000
 assert.throws(run)
 rows.at(-1).volume=100001
 assert.equal(run().n,2)
})
test('D first moves use per-filter completed OHLC histories independently of hints',()=>{
 const {rows,events,run}=tape(['up','up','up','down','down','down','down','down','down','both','none'],'D','bear')
 const {records,proposals,n,w}=run()
 assert.equal(n,11)
 assert.equal(w,10)
 const row=records.find(r=>r.method==='rule + volume')
 assert.deepEqual([row.direction,row.hits,row.completed,row.bullPct,row.bearPct,row.bothPct,row.neitherPct],
  [-1,10,11,27.3,54.5,9.1,9.1])
 assert.deepEqual(proposals[0].prior.volume,{hits:10,completed:11})
 // The same method drops below the threshold with one fewer win.
 rows[20].volume=10
 assert.equal(run().records.find(r=>r.method==='rule + volume'),undefined)
 rows[20].volume=30
 // A previously unobserved down touch must take priority over the later up.
 rows[21].low=50
 assert.throws(run,/Revised first crossing/)
 events[0][7]=rows[21].date
 const updated=run().records.find(r=>r.method==='rule + volume')
 assert.deepEqual([updated.bullPct,updated.bearPct],[18.2,63.6])
})
test('C15 hits exactly 50% on the indicated side at session 15, preserves the score schema and excludes later hits',()=>{
 for(const [side,hit,miss] of [['bull','up','down'],['bear','down','up']]){
  const win=tape([hit],'C15',side).run()
  assert.equal(win.w,1)
  assert(!('bullPct' in win.records[0]))
  const loss=tape([miss],'C15',side)
  loss.rows[36].high=160
  loss.rows[36].low=40
  assert.equal(loss.run().w,0)
  loss.events[0][6]=loss.rows[34].date
  assert.throws(loss.run,/Mismatched event/)
 }
})

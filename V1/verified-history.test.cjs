'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const {next}=require('./calendar.cjs')
const {reconcile}=require('./verified-history.cjs')
function fixture(){
 const sa=Array.from({length:70},(_,i)=>({t:next('2026-01-02',i),o:10,h:11,l:9,c:10,v:300000.7})).reverse()
 const sina=sa.map(r=>({...r,d:r.t,v:300002}))
 const old=sina.slice(0,30).reverse().map(r=>[r.d,10,11,9,10,300005])
 return {old,sa,sina,day:sa[0].t}
}
test('extend confirmed prices, retain existing overlap, normalize fractional volume',()=>{
 const {old,sa,sina,day}=fixture(),r=reconcile(old,sa,sina,day)
 assert.equal(r.rows.length,70)
 assert.equal(r.rows[0][5],300001)
 assert.deepEqual(r.rows.slice(-30),old)
 assert.equal(r.retained,30)
})
test('a conflicting flat low-volume bar needs two matching liquid alternatives',()=>{
 const {old,sa,sina,day}=fixture()
 old[0]=[old[0][0],12,12,12,12,100]
 const r=reconcile(old,sa,sina,day)
 assert.deepEqual(r.corrected,[old[0][0]])
 assert.equal(r.rows[40][4],10)
 sina[29].v=1
 assert.throws(()=>reconcile(old,sa,sina,day))
 sina[29].v=300000
 old[0][5]=50000
 assert.throws(()=>reconcile(old,sa,sina,day))
})
test('reject gaps, duplicates, unavailable prices, conflicting prices and scale changes',()=>{
 for(const change of [x=>x.sa.splice(4,1),x=>x.sina.pop(),x=>x.sina.push(x.sina[1]),x=>x.sa[0].v=null,
  x=>x.sina[10].c=9.9,x=>x.sina[11].h=12,x=>x.sa.shift(),x=>x.sa[30].l=11,x=>x.sa[30].v=-1]){
  const x=fixture()
  change(x)
  assert.throws(()=>reconcile(x.old,x.sa,x.sina,x.day))
 }
})


test('two anomalously thin flat sessions need verification in otherwise liquid data',()=>{
 const {suspicious}=require('./verified-history.cjs')
 const {old}=fixture()
 assert(!suspicious(old))
 old[0]=['2026-01-01',11,11,11,11,100]
 assert(!suspicious(old))
 old[1]=['2026-01-02',10,10,10,10,200]
 assert(suspicious(old))
 assert(!suspicious(old.map(r=>[...r.slice(0,5),200])))
})

const test=require('node:test'),assert=require('node:assert/strict')
const {choose}=require('./publish.cjs')
const {advance}=require('../lab/forward.cjs')
test('selection uses forward records only after both models mature',()=>{
 const stats=['base','compact'].map((id,i)=>({category:'C',id,wins:15+i,n:20,origins:19}))
 assert.equal(choose(stats,'C','base'),'base')
 stats.forEach(s=>s.origins++)
 assert.equal(choose(stats,'C','base'),'compact')
 stats[1].status='retired'
 assert.equal(choose(stats,'C','base'),'base')
})
test('repeated forecast cannot change the same-day paper ledger',()=>{
 const day='2026-12-17',now=new Date('2026-12-17T22:00:00Z')
 const data=new Map([['TEST',[{date:day,close:100}]]])
 const pick={symbol:'TEST',category:'C',direction:1,id:'adaptive-G'}
 const a=advance(null,day,data,[pick],now)
 const b=advance(a,day,data,[{...pick,direction:-1}],now)
 assert.deepEqual(a,b)
 assert.equal(a.entries[0].due,'2026-12-24')
})

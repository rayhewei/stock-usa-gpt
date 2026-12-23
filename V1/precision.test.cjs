const test=require('node:test'),assert=require('node:assert/strict')
const {refine}=require('./precision.cjs'),{next}=require('./calendar.cjs')
function sample(){
 const old=[],sa={data:[]},n={data:{symbol:'TEST',tradesTable:{rows:[]}}}
 let day
 for(let i=0;i<=15;i++){
  day=next('2026-11-30',i)
  const [y,m,d]=day.split('-')
  if(i<15)old.push([day,.48,.5,.47,.48,1234])
  sa.data.push({t:day,o:.4801,h:.5,l:.47,c:.484,v:987.95})
  n.data.tradesTable.rows.push({date:m+'/'+d+'/'+y,open:.4801,high:.5,low:.47,close:.484,volume:900})
 }
 return {old,day,sa,n}
}
test('sub-dollar corrections preserve raw volume and never mutate the input',()=>{
 const {old,day,sa,n}=sample()
 const r=refine(old,day,'TEST',sa,n)
 assert.equal(old[0][4],.48)
 assert.equal(r.rows[0][4],.484)
 assert.equal(r.rows[0][5],1234)
 assert.equal(r.rows.at(-1)[5],988)
 assert.equal(r.precision.verified.length,16)
 assert.equal(refine(old,day,'TEST',sa,null).precision.changed.length,0)
})
test('reject stale, conflicting, duplicate or wrong-symbol confirmations and gaps',()=>{
 for(const change of [x=>x.sa.data.pop(),x=>x.n.data.symbol='OTHER',x=>x.n.data.tradesTable.rows[0].close=.49,
 x=>x.n.data.tradesTable.rows.push(x.n.data.tradesTable.rows[0]),x=>x.old.pop()&&x.sa.data.splice(14,1),
 x=>x.old[0][4]=.51]){
  const x=sample();change(x)
  assert.throws(()=>refine(x.old,x.day,'TEST',x.sa,x.n))
 }
})

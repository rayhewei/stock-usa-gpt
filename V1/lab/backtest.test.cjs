const test=require('node:test'),assert=require('node:assert/strict')
const {evaluate}=require('./backtest.cjs')
test('replay cannot change development rank, strict crossing and purge',()=>{
 const rule={id:'always',a:0,min:0,b:0,confirm:0,align:1,side:-1,g:11,above:1,cut:0}
 const rows=Array.from({length:300},(_,i)=>({date:i<200?'2020':i<250?'2024':'2026-01',open:100,close:100,high:111,low:89,volume:100}))
 const run=()=>evaluate(new Map([['X',rows]]),[rule]).tests.find(t=>t.category==='A')
 const a=run()
 assert.equal(a.validation.n,9)
 assert.equal(a.validation.wins,0)
 rows[250].high=150; rows[251].high=150
 const b=run()
 assert.deepEqual(b.validation,a.validation);assert.equal(a.rank,b.rank);assert.equal(b.replay.wins,1)
})
test('two independent horizons match a direct nonoverlapping reference',()=>{
 const {signal,features,generate}=require('./discover.cjs')
 const rows=Array.from({length:500},(_,i)=>{
  const close=100+15*Math.sin(i/5)
  return {date:i<200?'2020':i<400?'2024':'2026-02',open:close+Math.sin(i)*4,high:close+8,low:close-8,close,volume:100+i%15}
 })
 const f=features(rows)
 for(const t of evaluate(new Map([['X',rows]]),generate('check',[],96)).tests){
  const h=t.category==='B'?10:5
  for(const [name,start,end] of [['development',0,200],['validation',200,400],['replay',400,500]]){
   const expected={wins:0,n:0,bull:0,bullWins:0}
   for(let i=start;i+h<end;i++){
    const d=signal(t.rule,f[i])
    if(!d)continue
    expected.n++;if(d===1)expected.bull++
    if(rows.slice(i+1,i+h+1).some(r=>t.category==='C'?
      Math.max(r.high/rows[i].close-1,1-r.low/rows[i].close)>.15+1e-10:
      d*((d===1?r.high:r.low)/rows[i].close-1)>(h===5?.11:.15)+1e-10)){
     expected.wins++;if(d===1)expected.bullWins++
    }
    i+=h-1
   }
   assert.deepEqual(t[name],expected)
  }
 }
})

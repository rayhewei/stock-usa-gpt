const {test}=require('node:test'),assert=require('node:assert/strict')
const {plan,decide}=require('./cloud.cjs'),{pass,screen,ensemblePass}=require('./gate.cjs')
const day='2026-12-18',now=Date.parse('2026-12-19T10:00Z')
const old={status:'completed',conclusion:'failure',created_at:'2026-12-19T08:00Z'}
test('avoid duplicate delivery and bound retries',()=>{
 assert.equal(decide('monitor',old,null,day,now,0),'delivery review')
 assert.equal(decide('B',old,null,day,now,1),'retry')
 assert.equal(decide('B',old,null,day,now,2),'review')
 assert.equal(decide('B',{...old,status:'in_progress'},null,day,now,0),'stalled')
 assert.equal(decide('E',old,null,day,Date.parse('2026-12-21T15:00Z'),0),'window closed')
})
test('prioritize observed errors and distribute assignments',()=>{
 const p=plan({A:{scores:{C:{n:10,wins:1}}}},2)
 assert.equal(p.B,'C');assert.notEqual(p.B,p.D)
})
test('strict forward, regime, retirement and maturity gates',()=>{
 const s={id:'a',category:'A',status:'qualified',wins:20,n:20,origins:20}
 const rows=Array.from({length:20},(_,i)=>({...s,status:'win',origin:i,regime:i<10?'rising':'falling'}))
 assert(pass(s,rows))
 for(const change of [{wins:18},{origins:19},{missing:1},{status:'retired'}])assert(!pass({...s,...change},rows))
 assert(!pass(s,rows.slice(0,10)))
})
test('new screen is frozen, never instant qualification',()=>{
 const a={symbol:'ABC',category:'A',direction:'bull',method:'m',close:10,valN:50,valWins:20}
 const x={day,alerts:[a],scanned:1,requested:1},data=new Map([['ABC',[{date:day,close:10}]]])
 const f=screen(x,null,data,[],new Date(now))
 assert.equal(f.approved.length,0);assert.equal(f.ledger.entries.length,1)
 assert.deepEqual(screen(x,f.ledger,data,[],new Date(now)).ledger,f.ledger)
 assert.equal(screen(x,null,data,[],new Date('2026-12-21T16:00Z')).ledger.entries.length,0)
})
test('ensemble requires historical and both independent forward gates',()=>{
 const s={n:20,dates:20,wins:20,rising:{wins:10,n:10},falling:{wins:10,n:10}}
 const a={category:'C',direction:'bear',group:'AB'}
 const r=[['AB','C','-1',0,0,8,12]]
 const state={stats:{'adaptive/C/-1':s,'AB/C/-1':s}}
 assert(ensemblePass(a,state,r));assert(!ensemblePass(a,state,[]))
 s.retired=true;assert(!ensemblePass(a,state,r))
})
test('bound search budgets and leave sparse evidence alone',()=>{
 const {budgets}=require('./cloud.cjs')
 assert.deepEqual(budgets({}),{A:96,C:48})
 assert.deepEqual(budgets({A:{scores:{A:{n:20,wins:15}}},C:{health:'stalled'}}),{A:120,C:36})
})

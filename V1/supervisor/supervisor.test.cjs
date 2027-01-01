const {test}=require('node:test'),assert=require('node:assert/strict')
const {plan,decide}=require('./cloud.cjs'),{pass,screen:screenWithRoster,ensemblePass}=require('./gate.cjs')
const screen=(...args)=>screenWithRoster(...args,()=>true)
const {next}=require('../calendar.cjs')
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
 const x={day,alerts:[a],scanned:1,requested:1},data=new Map([['ABC',[{date:day,close:10,volume:100001}]]])
 const f=screen(x,null,data,[],new Date(now))
 assert.equal(f.approved.length,0);assert.equal(f.ledger.entries.length,1)
 assert.deepEqual(screen(x,f.ledger,data,[],new Date(now)).ledger,f.ledger)
 assert.equal(screen(x,null,data,[],new Date('2026-12-21T16:00Z')).ledger.entries.length,0)
})
test('a changed option listing or thin trading cannot authorize a new signal or restore a frozen one',()=>{
 const a={symbol:'AAA',category:'A',direction:'bull',method:'solo',close:4,n:5,wins:5}
 const quotes=[{symbol:'AAA',status:'matched',close:4}]
 const run=(change={},listed=true,prior=null)=>screenWithRoster(
  {day,alerts:[a],scanned:1,requested:1},prior,
  new Map([['AAA',[{date:day,close:4,volume:100001,...change}]]]),quotes,new Date(now),
  (symbol,date,close)=>listed&&symbol==='AAA'&&date===day&&close===4)
 const first=run()
 assert.equal(first.notifications.length,1)
 for(const result of [run({volume:100000}),run({volume:undefined}),run({date:'2026-12-17'}),run({},false)]){
  assert.equal(result.ledger.entries.length,0)
  assert.equal(result.notifications.length,0)
 }
 const held=run({volume:100000},true,first.ledger)
 assert.equal(held.notifications.length,0)
 assert.deepEqual(held.ledger.entries,first.ledger.entries)
})
test('historical opportunity requires five completed predictions and all operational checks',()=>{
 const a={symbol:'AAA',category:'A',direction:'bull',method:'solo',close:10,n:5,wins:5,valN:0,valWins:0}
 const quotes=[{symbol:'AAA',status:'matched',close:10}]
 const run=(changes={},checks=quotes,prior=null,time=now,scanned=1)=>screen(
  {day,alerts:[{...a,...changes}],scanned,requested:1},prior,
  new Map([['AAA',[{date:day,close:10,volume:100001}]]]),checks,new Date(time))
 const first=run()
 assert.equal(first.notifications[0].level,1)
 assert.equal(first.approved.length,0)
 assert.deepEqual(run({},quotes,first.ledger).notifications,first.notifications)
 for(const result of [run({wins:4,n:4}),run({wins:9,n:10}),run({},[]),run({close:3}),
   run({},quotes,null,now,0),run({},quotes,null,'2026-12-21T16:00Z'),run({method:'other'},quotes,first.ledger)]){
  assert.deepEqual(result.notifications,[])
 }
})
test('same method on a losing stock cannot veto a standard alert',()=>{
 const a={symbol:'AAA',category:'A',direction:'bull',method:'shared',close:10,valN:12,valWins:3,wins:5,n:5}
 const prior={day:'2026-12-17',stats:[],entries:[]}
 const dates=Array.from({length:20},(_,i)=>next('2025-01-02',5*i))
 for(const [i,origin] of dates.entries())for(const symbol of ['AAA','BBB']){
  prior.entries.push({symbol,id:symbol+'/shared/bull',category:'A',direction:1,origin,
   due:next(origin,5),base:10,regime:i<10?'rising':'falling',status:symbol==='AAA'?'win':'loss'})
 }
 const data=new Map([['AAA',[{date:day,close:10,volume:100001}]],['SPY',Array(21).fill({close:100})]])
 const quotes=[{symbol:'AAA',status:'matched',close:10}]
 const check=()=>screen({day,alerts:[a],scanned:2,requested:2},prior,data,quotes,new Date(now))
 assert.equal(check().approved.length,1)
 assert.deepEqual(check().notifications.map(x=>x.level),[2])
 a.valN=9
 assert.deepEqual(check().notifications.map(x=>x.level),[1])
 a.valN=12
 for(const e of prior.entries)e.status=e.status==='win'?'loss':'win'
 assert.equal(check().approved.length,0)
 assert.deepEqual(check().notifications.map(x=>x.level),[1])
})
test('15-day C and D retain independent history, price checks and level gates for the same ticker',()=>{
 const quote={symbol:'AAA',status:'matched',close:100}
 const a={symbol:'AAA',category:'C15',day,through:next(day,15),method:'solo',direction:'bull',close:100,n:5,wins:5,valN:12,valWins:2}
 const d={...a,category:'D'}
 const data=new Map([['AAA',[{date:day,close:100,volume:100001}]],['SPY',Array(21).fill({close:100})]])
 const prior={day:'2026-12-17',entries:[],stats:[]}
 for(let i=0;i<20;i++)for(const symbol of ['AAA','BBB']){
  const origin=next('2025-01-02',15*i)
  prior.entries.push({symbol,origin,due:next(origin,15),category:'C15',id:symbol+'/solo/bull',direction:1,
   base:100,regime:i<5?'rising':'falling',status:symbol==='AAA'?'win':'loss'})
 }
 const run=(alerts,checks=[quote],previous=prior)=>screen({day,alerts,scanned:2,requested:2},previous,data,checks,new Date(now))
 const result=run([a,d,{...a,method:'weak',n:10,wins:9}])
 assert.deepEqual(result.notifications.map(x=>[x.level,x.alert.category,x.forward.n]),[[2,'C15',20],[1,'D',0]])
 assert.deepEqual(result.approved,[a])
 assert.deepEqual(run([a,d],[],prior).notifications,[])
 assert.deepEqual(run([a,d],[{...quote,close:100.01}],prior).notifications,[])
 assert.deepEqual(run([{...a,through:next(day,5)},{...d,category:'C'}]).notifications,[])
 assert.deepEqual(run([{...d,method:'alternate'}],[quote],result.ledger).notifications,[])
 prior.entries[0].status='loss'
 assert.equal(run([a]).notifications[0].level,1)
})
test('ensemble approval uses only the matching ballot and triggering ticker record',()=>{
 const s={n:20,dates:20,wins:20,rising:{wins:10,n:10},falling:{wins:10,n:10}}
 const a={symbol:'TEST',category:'C',direction:'bear',group:'AB',day,through:'2026-12-28',close:100,volume:100001,wins:20,n:20}
 const state={stats:{'adaptive/C/-1':s,'AB/C/-1':s}}
 assert(!ensemblePass(a,state))
 const origins=Object.fromEntries(Array.from({length:20},(_,i)=>[String(i),true]))
 const t={...s,origins,unknown:{wins:0,n:0},missing:0}
 state.byTicker={'TEST/AB/C/-1':t,'TEST/adaptive/C/-1':structuredClone(t)}
 state.open=[{symbol:'TEST',category:'C',origin:day,close:100,volume:100001,due:a.through,regime:'rising',votes:[-1,-1,0,0],decisions:{adaptive:-1,AB:-1}}]
 assert(ensemblePass(a,state))
 for(const volume of [100000,100002,undefined])assert(!ensemblePass({...a,volume},state))
 for(const changes of [{symbol:'ELSE'},{close:101},{wins:19},{direction:'bull'},{group:'AD'},{through:'2026-12-29'}])assert(!ensemblePass({...a,...changes},state))
 for(const changes of [{missing:1},{dates:19},{retired:true},{origins:{}},{falling:{wins:4,n:4}}]){
  state.byTicker['TEST/AB/C/-1']={...t,...changes};assert(!ensemblePass(a,state))
 }
 state.byTicker['TEST/AB/C/-1']=t
 Object.assign(s,{retired:true,missing:1,wins:1})
 assert(ensemblePass(a,state))
 delete state.stats
 assert(ensemblePass(a,state))
 state.byTicker['TEST/adaptive/C/-1'].retired=true
 assert(ensemblePass(a,state))
 assert(!ensemblePass({...a,group:'adaptive'},state))
 delete state.open[0].decisions.adaptive
 assert(ensemblePass(a,state))
 delete state.open[0].decisions.AB
 assert(!ensemblePass(a,state))
})
test('bound search budgets and leave sparse evidence alone',()=>{
 const {budgets}=require('./cloud.cjs')
 assert.deepEqual(budgets({}),{A:96,C:48})
 assert.deepEqual(budgets({A:{scores:{A:{n:20,wins:15}}},C:{health:'stalled'}}),{A:120,C:36})
})
test('coordinate downstream retries and allow long-running expanded close',()=>{
 const {upstream}=require('./cloud.cjs')
 assert.deepEqual(upstream('E'),['A','B','C','D'])
 assert.deepEqual(upstream('F'),['E'])
 assert.deepEqual(upstream('J'),['monitor'])
 assert.deepEqual(upstream('I'),['monitor'])
 assert.equal(decide('monitor',{...old,status:'in_progress'},null,day,now,0),'running')
 assert.equal(decide('J',old,null,day,now,2),'review')
})

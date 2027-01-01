'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const {next}=require('../calendar.cjs'),{outcome,picks}=require('./trials.cjs')
const day='2026-12-21'
function prices(){return Array.from({length:11},(_,i)=>({date:next(day,i),close:100,high:115,low:85}))}
test('US holidays and maturity dates',()=>{
 const a=prices()
 assert.equal(a[5].date,'2026-12-29')
 assert.equal(a[10].date,'2027-01-06')
 assert.equal(outcome(a.slice(0,5),day,100,'C'),null)
 assert.equal(outcome(a.slice(0,10),day,100,'B'),null)
})
test('strict targets and both directions',()=>{
 const a=prices()
 assert.deepEqual(outcome(a,day,100,'C'),[false,false])
 a[5].high=115.01
 a[6].low=84.99
 assert.deepEqual(outcome(a,day,100,'C'),[true,false])
 assert.deepEqual(outcome(a,day,100,'B'),[true,true])
 for(const row of a){row.high=111;row.low=89}
 assert.deepEqual(outcome(a,day,100,'A'),[false,false])
 a[1].low=88.99
 assert.deepEqual(outcome(a,day,100,'A'),[false,true])
})
test('missing, invalid and revised data cannot be treated as misses',()=>{
 const a=prices()
 assert.equal(outcome(a,day,95,'C'),null)
 a[3].date=a[4].date
 assert.equal(outcome(a,day,100,'C'),null)
 const b=prices()
 b[2].high=NaN
 assert.equal(outcome(b,day,100,'C'),null)
})
test('nonoverlap is independent for each screen and horizon',()=>{
 const rows=[.9,.8,.7,.5,.2].map((x,i)=>['T'+i,100,[[x,0,0,x,x,0,0,1-x]]])
 const history=[{day,picks:picks(rows,['control'],[],day)}]
 const d=picks(rows,['control'],history,next(day,1))
 assert.deepEqual(d[2][0].top,['T3','T4'])
 assert.deepEqual(d[2][0].screen,[])
 const e=picks(rows,['control'],history,next(day,5))
 assert.equal(e[2][0].screen.length,4)
 assert.equal(e[1][0].screen.length,0)
})


test('matched comparisons distinguish pending from losses and weight by window count',()=>{
 const {summarize}=require('./trials.cjs')
 const g={category:'A',model:'control',top:[{win:1}],screen:[],n:1,brier:.1}
 const stats=summarize([g,{...g,n:3,brier:.5,top:[{win:0}]}],['control'])
 assert.equal(stats[0].top.rate,.5)
 assert.equal(stats[0].brier,.4)
 assert.equal(stats[0].screen.rate,null)
 assert.equal(stats[1].brier,null)
})


const {pool,blendModels}=require('./trials.cjs')
function sample(s,a,b){
 return pool([s,100,[a,b,b,b,b].map(x=>[x,.1,x,.1,x,0,0,1-x])])
}
test('agreement checks every member and matches control counts by category',()=>{
 const rows=[sample('X',.99,.1),sample('Y',.2,.95),sample('Z',.5,.5)]
 const slate=picks(rows,blendModels,[],day)
 for(const category of slate){
  assert.deepEqual(category.map(g=>g.screen),[['X','Z'],['Y','Z'],['Z'],['X','Z'],['X']])
 }
 const h=[{day,picks:slate}]
 const later=picks(rows,blendModels,h,next(day,1))
 for(const category of later)assert.deepEqual(category.map(g=>g.screen),[[],[],[],[],[]])
})
test('agreement reflects the same direction in A and B, either move in C',()=>{
 const p=[.9,.05,.1,.8,.9,0,0,.1]
 const q=[.1,.8,.8,.1,0,.8,0,.2]
 const row=pool(['S',100,[p,p,p,p,q]])
 assert.deepEqual(row[3],[.1,.1,.8])
 assert.throws(()=>pool(['S',100,[p,p]]))
 assert.throws(()=>pool(['S',100,[p,p,p,p,[...p,0]]]))
})


test('matched controls must agree on every date, even when totals match',()=>{
 const {differences}=require('./trials.cjs')
 const group={model:'mean',category:'C',day,screen:[{win:1}]}
 const ref={...group,model:'controlForMean',screen:[{win:0}]}
 assert.equal(differences([group,ref])[4].changePP,100)
 assert.throws(()=>differences([group,{...ref,day:next(day,1)}]),/daily count/)
 assert.equal(differences([])[0].changePP,null)
})
test('a missing bar holds the paired group, recovered outcomes then stay frozen',t=>{
 const fs=require('node:fs'),path=require('node:path')
 const {record}=require('./trials.cjs')
 const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'v1g-test-'))
 t.after(()=>{for(const f of fs.readdirSync(root))fs.unlinkSync(path.join(root,f));fs.rmdirSync(root)})
 const rows=[sample('X',.99,.1),sample('Y',.2,.95),sample('Z',.5,.5)]
 const frozen={day,models:blendModels,rows,picks:picks(rows,blendModels,[],day)}
 fs.writeFileSync(path.join(root,day+'.json'),JSON.stringify(frozen))
 const data=new Map(rows.map(([s])=>[s,prices()]))
 const read=()=>JSON.parse(fs.readFileSync(path.join(root,'summary.json')))
 function settle(h){record(root,next(day,h),blendModels,{seed:203},data,null)}
 data.get('X')[1].high=NaN
 settle(5)
 assert.equal(read().missing.length,2)
 assert.equal(read().stats.length,0)
 data.get('X')[1].high=116
 settle(5)
 assert.equal(read().stats.length,10)
 assert.deepEqual(read().pending,[[day,'B']])
 assert.equal(read().matched[5].changePP,-100)
 data.get('X')[1].high=115
 settle(10)
 assert.equal(read().stats.length,15)
 assert.equal(read().matched[5].changePP,-100)
 assert.equal(read().matched[3].changePP,0)
})

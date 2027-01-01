'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {analyze,verify}=require('./evaluate.cjs')
const ML=require('../ml/ledger.cjs')
const {decide}=require('../learning/contest.cjs')
const {next}=require('../calendar.cjs')
const {digest}=require('../organization/validation.cjs')

const day='2026-10-01'
const time=d=>new Date(d+'T21:00:00Z')
function call(origin=day,method='S4-lstm',symbol='XYZ',head=0){
 return {kind:'agent',method,symbol,head,category:ML.heads[head][0],
  direction:head===4?0:head%2?-1:1,origin,base:100,due:next(origin,[2,3].includes(head)?10:5),prob:.7}
}
function control(r,method='scanner1',direction=r.direction){
 return {...r,method,direction,kind:'control',accept:['S4-lstm']}
}
function issue(ml,rows,policy='s1'){
 const d=rows[0].origin
 ML.freeze(ml,d,rows,{policy,input:'fixture'},time(d))
}
const fixture=()=>({day,now:()=>time(day),eligible:new Set(['XYZ']),closes:new Map([['XYZ',100]]),
 ml:[],events:[],learning:[]})
function bars(high=112,low=90,n=5){
 return Array.from({length:n+1},(_,i)=>({date:next(day,i),close:100,high:i?high:150,low:i?low:50}))
}
test('forward evaluation counts exact 50% thresholds, including the opposite side only for D',()=>{
 const due=next(day,15),data=()=>bars(150,90,15)
 const r={symbol:'XYZ',origin:day,due,base:100,direction:-1,category:'D',status:'win',
  outcome:{hit:true,up:.5,down:1-90/100,last:0}}
 assert.equal(verify(r,due,data),'win')
 assert.equal(verify({...r,category:'C15'},due,data),'disputed')
 assert.equal(verify({...r,category:'C15',direction:1},due,data),'win')
 assert.equal(verify({...r,category:'C15',outcome:{hit:true,up:110/100-1,down:.5,last:0}},due,()=>bars(110,50,15)),'win')
})
function vision(){
 const evidence={magnitude:{accept:true},levels:{accept:true},exhaustion:{accept:true}}
 const r={...call(day,'I/standalone'),owner:'I',source:'vision',evidence,focus:'levels',flags:decide(evidence,'levels')}
 const body={prev:'root',kind:'issue',day,at:time(day).toISOString(),policy:'i1',rows:[r],liveEnabled:false}
 return {...body,hash:digest(body)}
}
test('aligned peers freeze once, late inputs never receive backdated forecasts',()=>{
 const x=fixture(),s=call()
 issue(x.ml,[s,call(day,'S1-xgb'),control(s),control(s,'scanner2')])
 const b=analyze(x)
 assert.equal(b.summary.distinct,1)
 assert.equal(b.summary.matched,1)
 assert.equal(b.summary.agreementCalls,2)
 assert.equal(b.summary.controls,2)
 assert.equal(b.summary.pending,2)
 assert.equal(b.summary.completed,0)
 assert.equal(b.liveEnabled,false)
 assert.deepEqual(analyze(x),b)
 x.learning.push(vision())
 const late=()=>new Date(next(day)+'T16:00:00Z')
 assert.deepEqual(analyze({...x,now:late}),b)
 assert.equal(analyze(x).summary.agreementCalls,3)
 assert.equal(x.events.length,3)
 const bad=structuredClone(x.events)
 bad[0].calls[0][1]=false
 assert.throws(()=>analyze({...x,events:bad}),/Changed/)
 assert.throws(()=>analyze({...x,learning:[]}),/agreement source/)
 assert.throws(()=>analyze({...x,events:[...x.events,x.events[0]]}))
})
test('screen and close alignment apply to new agreements, existing calls continue to maturity',()=>{
 const x=fixture(),s=call()
 issue(x.ml,[s,call(day,'S1-xgb'),control(s)])
 for(const closes of [new Map(),new Map([['XYZ',9]]),new Map([['XYZ',100.01]])]){
  assert.equal(analyze({...x,closes}).summary.agreementCalls,0)
 }
 assert.equal(analyze({...x,eligible:new Set()}).methods.length,0)
 assert.equal(x.events.length,0)
 assert.equal(analyze(x).summary.agreementCalls,2)
 const data=()=>bars()
 ML.settle(x.ml,s.due,data,time(s.due))
 const r=analyze({...x,day:s.due,eligible:new Set(),data})
 assert.equal(r.summary.agreementCompleted,2)
 assert.equal(r.summary.completed,2)
 assert.equal(r.methods.length,0)
 assert.equal(r.agreements.length,0)
})
test('strict boundaries, C either side, independent data disputes, and five vs ten-session maturity',()=>{
 const x=fixture(),s=call(),c=call(day,'S4-lstm','XYZ',4)
 issue(x.ml,[s,c,call(day,'S4-lstm','XYZ',2),control(c,'C1',1),control(c,'C2',-1)])
 const data=()=>bars(111,84)
 x.day=s.due
 x.data=data
 assert.equal(analyze(x).summary.missing,2)
 ML.settle(x.ml,x.day,data,time(x.day))
 const r=analyze(x)
 assert.equal(r.summary.completed,2)
 assert.equal(r.summary.hits,1)
 assert.equal(r.summary.pending,1)
 assert.equal(r.summary.distinct,3)
 assert.equal(r.summary.standalone,2)
 assert.equal(r.methods.find(g=>g.category==='C').matched.hits,1)
 assert.equal(r.methods.find(g=>g.category==='A').standalone.hits,0)
 assert.equal(r.filters[0].kept['S4-lstm'].hits,1)
 const disputed=analyze({...x,data:()=>bars(117,90)})
 assert.equal(disputed.summary.disputed,2)
 assert.equal(disputed.summary.completed,0)
 assert.equal(disputed.problems.length,4)
 assert.equal(analyze({...x,data:()=>null}).summary.missing,2)
})
test('a weaker method and an unrelated loser cannot veto a single winning method, exactly 90% fails',()=>{
 const x=fixture(),a=bars(103,97,55),b=bars(103,97,55)
 x.eligible.add('BAD')
 x.data=s=>s==='BAD'?b:a
 for(let i=0;i<11;i++){
  const d=next(day,i*5),s=call(d)
  const rows=[s,call(d,'S4-lstm','BAD'),control(s)]
  if(i===4)rows[2].accept=[]
  if(i<10)rows.push(call(d,'S1-xgb'))
  if(i!==3)a[i*5+1].high=111.5
  issue(x.ml,rows)
  x.day=d
  x.now=()=>time(d)
  analyze(x)
 }
 x.day=next(day,55)
 ML.settle(x.ml,x.day,x.data,time(x.day))
 const result=analyze(x)
 const [good,bad,weak]=result.methods
 assert.deepEqual([good.completed,good.hits,good.above90],[11,10,true])
 assert(good.interval95[0]<good.accuracy&&good.interval95[1]>good.accuracy)
 assert.deepEqual([weak.completed,weak.hits,weak.above90],[10,9,false])
 assert.deepEqual([bad.hits,bad.above90],[0,false])
 const pair=result.agreements.find(g=>g.method.endsWith('S1-xgb'))
 assert.equal(pair.control.completed,11) // S1 abstained on the final day.
 assert.equal(pair.completed,10)
 assert.equal(pair.skippedWins,1)
 const filter=result.filters[0].kept['S4-lstm']
 assert.equal(filter.completed,10)
 assert.equal(filter.skippedWins,1)
 assert.equal(filter.avoidedMisses,0)
 assert(filter.lift<0)
})
test('unmatched calls use the frozen same-method, same-window guided filter as a separate benchmark',()=>{
 const x=fixture(),s=call()
 issue(x.ml,[s,call(day,'S1-xgb')])
 const {hash,...body}=vision()
 const r={...body.rows[0],source:'ml/S4',owner:'G',method:'S4-lstm/s1'}
 body.rows=[r,{...r,source:'ml/S1',owner:'B',method:'S1-xgb/old-policy'}]
 x.learning=[{...body,hash:digest(body)}]
 x.day=s.due
 x.data=()=>bars()
 ML.settle(x.ml,x.day,x.data,time(x.day))
 const result=analyze(x)
 assert.equal(result.summary.standalone,1)
 assert.equal(result.summary.standalonePaired,1)
 assert.equal(result.summary.standaloneKept,1)
 assert.equal(result.methods.length,2)
 const [g]=result.standaloneTests
 assert.equal(g.method,'S4-lstm & guided')
 assert.equal(g.control.completed,1)
 assert.equal(g.hits,1)
 assert.equal(g.lift,0)
})
test('no false matches across prices, directions or policies and no reused windows',()=>{
 const x=fixture(),s=call()
 issue(x.ml,[s,control(s,'wrong direction',-1),{...control(s),base:99}])
 assert.equal(analyze(x).summary.standalone,1)
 assert.equal(analyze(x).summary.agreementCalls,0)
 assert.throws(()=>issue(x.ml,[call(next(day))]),/overlapping/)
 issue(x.ml,[call(s.due)],'new-policy')
 const r=analyze({...x,day:s.due})
 assert.deepEqual(r.methods.map(g=>g.policy),['s1','new-policy'])
 x.ml[0].rows[0].base=9
 assert.throws(()=>analyze(x),/Changed/)
})

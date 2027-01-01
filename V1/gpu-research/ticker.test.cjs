'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const {clock,market,evidence,settle,select}=require('./ticker.cjs')
const {next}=require('../calendar.cjs')
const {blendModels,pool,picks}=require('./trials.cjs')
const origin='2026-12-21',now=new Date('2026-12-22T14:29:59Z')
const e={origin,id:'203/mean/top/X/bull',direction:1,category:'C',due:next(origin,5),symbol:'X',base:100,status:'pending'}
function prices(){return Array.from({length:11},(_,i)=>({date:next(origin,i),high:115,low:85,close:100}))}
test('only completed closes before the next opening bell',()=>{
 assert.equal(clock(origin,'2026-12-21T20:59:59Z',now),false)
 assert.equal(clock(origin,'2026-12-21T21:00:00Z',now),true)
 assert.equal(clock(origin,'2026-12-22T14:30:00Z',new Date('2026-12-22T15:00Z')),false)
 assert.equal(clock('2026-12-18','2026-12-20T12:00Z',now),true)
})
test('SPY first, QQQ fallback, reject changed benchmark',()=>{
 const rows=Array.from({length:21},(_,i)=>({date:next('2026-11-20',i),close:100-i}))
 const m=new Map([['SPY',80],['QQQ',80]])
 assert.equal(market(()=>rows,origin,m).symbol,'SPY')
 assert.equal(market(s=>s==='SPY'?null:rows,origin,m).regime,'falling')
 assert.throws(()=>market(()=>rows,origin,m.set('SPY',81)))
})
test('independent screens with different seeds do not combine, controls are not counted twice',()=>{
 const rows=[['X',100,Array.from({length:5},()=>[.55,.15,.65,.1,.55,.15,.01,.29])]]
 const raw={models:['control','large','long','tcn','patch'],signature:'test',rows,day:origin,issuedAt:'2026-12-22T12:00Z'}
 raw.picks=picks(rows,raw.models,[],origin)
 const blend={...raw,models:blendModels,rows:rows.map(pool),sourceIssuedAt:raw.issuedAt}
 blend.picks=picks(blend.rows,blend.models,[],origin)
 const both=['102','203'].flatMap(seed=>select(seed,raw,blend,{regime:'falling'},now))
 assert.equal(both.length,2*7*3*2)
 assert.equal(select('203',raw,blend,{regime:'falling'},now,()=>false).length,0)
 assert.equal(evidence(both,[]).length,both.length)
 assert.throws(()=>select('203',raw,blend,{},new Date('2026-12-22T14:30Z')))
 blend.rows[0][2][1][0]=0
 assert.throws(()=>select('203',raw,blend,{},now))
})
test('C counts either move but tracks first side, ties, and misses independently',()=>{
 const p=prices()
 assert.equal(settle(e,next(origin,4),()=>p),e)
 const neither=settle(e,e.due,()=>p)
 assert.equal(neither.status,'loss')
 assert.equal(neither.side,'neither')
 p[1].low=84;p[3].high=116
 const down=settle(e,e.due,()=>p)
 assert.equal(down.status,'win')
 assert.equal(down.side,'bear')
 assert.equal(evidence([down],[])[0].firstSide.correct,0)
 p[1].high=116
 assert.equal(settle(e,e.due,()=>p).side,'sameBar')
 assert.equal(settle(down,e.due,()=>p),down)
})
test('directional outcomes require the selected side and all ten B bars',()=>{
 const p=prices(),b={...e,category:'B',due:next(origin,10)}
 p[2].low=84
 assert.equal(settle(b,b.due,()=>p).status,'loss')
 assert.equal(settle({...b,direction:-1},b.due,()=>p).status,'win')
 p[10].high=116
 const missing=settle(b,b.due,()=>p.slice(0,10))
 assert.equal(missing.status,'missing')
 assert.equal(settle(missing,b.due,()=>p).status,'win')
})
test('forward gate requires both regimes, 20 dates, strict rate, no missing and honors retirement',()=>{
 const rows=Array.from({length:20},(_,i)=>({...e,origin:next('2025-01-02',i*5),regime:i<5?'falling':'rising',status:'win',side:'bull'}))
 const check=(list,prior=[])=>evidence(list,prior)[0]
 assert.equal(check(rows.slice(1)).forwardGate,false)
 const good=check(rows)
 assert.equal(good.forwardGate,true)
 assert.equal(check([...rows,{...e,status:'missing'}]).forwardGate,false)
 rows[0].status='loss'
 assert.equal(check(rows).forwardGate,false)
 rows[1].status='loss'
 const bad=check(rows,[good])
 assert.equal(bad.rate,.9)
 assert.equal(bad.status,'retired')
 rows[0].status=rows[1].status='win'
 assert.equal(check(rows,[bad]).forwardGate,false)
})


const {freeze,compare}=require('./calendar_control.cjs')
test('calendar control uses one slate across seeds and waits for exchange sessions',()=>{
 const state={dates:{},entries:[]}
 const raw={day:origin,issuedAt:'2026-12-22T12:00Z',rows:[['X',100]]}
 freeze(state,raw,'203',now,clock)
 freeze(state,raw,'304',now,clock)
 assert.equal(state.entries.length,5)
 assert.equal(state.dates[origin].seed,'203')
 const issue=(day,iso)=>freeze(state,{...raw,day,issuedAt:iso},'203',new Date(iso),clock)
 issue('2026-12-28','2026-12-28T22:00Z')
 assert.equal(state.entries.length,5)
 issue('2026-12-29','2026-12-29T22:00Z')
 assert.equal(state.entries.length,8)
 issue('2027-01-06','2027-01-06T22:00Z')
 assert.equal(state.entries.length,13)
})
test('calendar never backfills and excludes missing outcomes from comparisons',()=>{
 const state={dates:{},entries:[]}
 const raw={day:origin,issuedAt:'2026-12-22T12:00Z',rows:[['X',100]]}
 freeze(state,raw,'203',new Date('2026-12-22T14:30:00Z'),clock)
 assert.equal(state.entries.length,0)
 freeze(state,raw,'203',now,clock)
 const c=state.entries.find(r=>r.category==='C')
 const matched=()=>compare(state,[{...e,status:'win'}])[0]
 assert.equal(matched().descriptiveChangePP,null)
 c.status='win'
 assert.equal(matched().sharedDates,1)
 assert.equal(matched().descriptiveChangePP,0)
 c.status='missing'
 assert.equal(matched().descriptiveChangePP,null)
})


test('sub-dollar origin checks separate disagreement from unavailable evidence',()=>{
 const {classify}=require('./check-origin.cjs')
 assert.equal(classify(.8,.803,.803),'revised')
 assert.equal(classify(.8,.8,.803),'disagreement')
 assert.equal(classify(.8,.8,null),'unavailable')
 assert.equal(classify(.8,.8008,.8),'verified')
})

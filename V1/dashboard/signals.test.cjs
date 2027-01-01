'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const {signals,signalDays,signalBook}=require('./signals.cjs')
const {next}=require('../calendar.cjs')
const {targets,spec}=require('../categories.cjs')
const {receipt}=require('../director/deliveries.cjs')
const {save}=require('../director/io.cjs')
const {digest}=require('../organization/validation.cjs')
const {summarize}=require('../lab/forward.cjs')
const day='2026-12-22',due=next(day,5),now=new Date(day+'T21:10:00Z')
const response={ok:true,channel:'DFIXTURE',ts:now.getTime()/1000+'.000001'}
function fixture(t){
 const dir=fs.mkdtempSync(path.join(__dirname,'.signals-test-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const monitor=path.join(dir,'cloud-monitor.json.gz')
 const csv=path.join(dir,'slack-signals-'+day+'.csv')
 function send(source,items=[]){
  const event=receipt({day,source,items,response:items.length?response:null,now})
  save(path.join(dir,'receipts',source+'.json'),[event])
 }
 function audit(...alerts){
  const entries=alerts.map(a=>({id:[a.symbol,a.method,a.direction].join('/'),category:a.category,symbol:a.symbol,
   origin:day,base:a.close,due:a.through,direction:a.direction==='bull'?1:-1,status:'pending'}))
  const body={kind:'monitor',day,ledger:{day,entries,stats:summarize(entries,[])},
   audit:{day,approved:[],notifications:alerts.map(alert=>({alert,level:1,forward:{wins:0,n:0,dates:0}}))}}
  save(monitor,{...body,hash:digest(body)})
 }
 return {dir,asOf:day,audit,send,monitor,csv}
}
function alert(symbol='TST',category='C',direction='bear',method='VolatileMomentum'){
 const t=targets(100,category)
 return {symbol,category,direction,method,day,close:100,wins:5,n:5,through:next(day,spec(category).h),...t,
  threshold:direction==='bull'?t.bullAbove:t.bearBelow,bullFirstPct:60,bearFirstPct:40,bothSameDayPct:0,neitherPct:0}
}
const bars=(high=116,low=95)=>Array.from({length:11},(_,i)=>({date:next(day,i),high:i?high:200,low:i?low:1,close:100}))
const csvHeader='closeDate,ticker,category,level,slackDelivered,method,hits,completed,historicalEitherDirectionAccuracyPct,bullishFirstPct,bearishFirstPct,neitherPct,close,aboveUSD,belowUSD,through,forwardHits,forwardCompleted'
const line=(symbol,delivered)=>[day,symbol,'C',1,delivered,'VolatileMomentum',5,5,'100.00',60,40,0,100,115,85,due,0,0].join(',')

test('D receipts retain the four first-touch rates without an audit and settle separately from X and directional C',t=>{
 const f=fixture(t),last=next(day,15)
 const d={...alert('TST','D'),wins:11,n:12,directionN:12,bullFirstPct:50,bearFirstPct:33.3,bothSameDayPct:8.3,neitherPct:8.3}
 const alerts=[d,alert('TST','C15','bull'),alert('TST','C15','bear'),alert('TST','C')]
 f.send('monitor',alerts.map((alert,line)=>({alert,line,level:1})))
 f.send('ensemble')
 const first=signals(day,f)
 assert.equal(first.coverage,'observed')
 assert.equal(first.rows.length,4)
 const r=first.rows.find(r=>r.category==='D'),m=r.methods[0]
 assert.deepEqual([r.direction,r.upper,r.lower,r.due,r.delivered,r.approved,r.status],['either',150,50,last,true,null,'pending'])
 assert.deepEqual([m.hits,m.completed,m.hint,m.bullPct,m.bearPct,m.bothPct,m.neitherPct],[11,12,'bear',50,33.3,8.3,8.3])
 assert.equal(first.rows.find(r=>r.category==='C').methods[0].bullPct,null)
 const settle=(high,low)=>{
  const load=()=>Array.from({length:16},(_,i)=>({date:next(day,i),high:i===15?high:100,low:i===15?low:100,close:100}))
  const rows=signals(day,{...f,asOf:last,prior:first,load}).rows
  assert.equal(rows.length,4)
  assert.ok(rows.every(r=>r.methods.length===1))
  return Object.fromEntries(rows.map(r=>[r.category+'/'+r.direction,r.status]))
 }
 assert.deepEqual(settle(150,100),{'D/either':'win','C15/bull':'win','C15/bear':'loss','C/either':'loss'})
 assert.deepEqual(settle(100,50),{'D/either':'win','C15/bull':'loss','C15/bear':'win','C/either':'loss'})
 assert.equal(settle(149.99,50.01)['D/either'],'loss')
 assert.throws(()=>f.send('monitor',[{line:0,level:1,alert:{...d,directionN:11}}]),/first-move/)
})
test('a verified web receipt can arrive first, with no duplicate or conflicting history replacement',t=>{
 const f=fixture(t), web=fixture(t)
 const extraReceipts=path.join(web.dir,'receipts')
 const item={alert:alert(),line:0,level:1}
 f.audit(item.alert)
 web.send('monitor',[item])
 const fromBoth=()=>signals(day,{...f,extraReceipts})
 assert.equal(fromBoth().rows[0].delivered,true)
 f.send('monitor',[item])
 assert.equal(fromBoth().rows.length,1)
 assert.equal(fromBoth().rows[0].methods.length,1)
 web.send('monitor',[{...item,alert:alert('ALT')}])
 const actual=fromBoth()
 assert.equal(actual.rows.length,1)
 assert.equal(actual.rows[0].ticker,'TST')
 assert(actual.notes.some(note=>note.includes('inconsistent web')))
})
test('a GitHub approval with no receipts never proves delivery and an empty receipt has its own date',t=>{
 const f=fixture(t)
 assert.deepEqual(signalDays(f),[])
 f.audit(alert())
 const a=signals(day,f)
 assert(a.auditAvailable)
 assert.equal(a.rows[0].approved,true)
 assert.equal(a.rows[0].delivered,null)
 assert.equal(a.rows[0].status,null)
 assert.equal(a.coverage,'unavailable')
 f.send('ensemble')
 assert.equal(signals(day,f).coverage,'partial')
 const book=signalBook({...f,asOf:due})
 assert.deepEqual(book.days,[day])
 assert.equal(book.get(due).coverage,'unavailable')
 assert.deepEqual(book.get(due,a).rows,[])
 assert.throws(()=>book.get(next(due)))
})

test('manual reconciliation preserves verified skips, groups by ticker, and checks each side and horizon',t=>{
 const f=fixture(t)
 f.audit(alert(),alert('ALT'))
 f.send('ensemble')
 fs.writeFileSync(f.csv,[csvHeader,line('TST','yes'),line('ALT','no')].join('\r\n'))
 const a=signals(day,f)
 assert.equal(a.coverage,'observed')
 assert.equal(a.rows.length,2)
 assert.deepEqual(a.rows.map(r=>r.delivered),[true,false])
 assert.deepEqual(a.rows.map(r=>r.status),['pending',null])
 const [r]=a.rows
 assert.equal(r.direction,'either')
 assert.equal(r.methods.length,1)
 assert.equal(r.methods[0].hint,'bear')
 assert.deepEqual([r.methods[0].bullPct,r.methods[0].bearPct],[60,40])
 assert.deepEqual(signals(day,{...f,prior:a}),a)
 for(const [load,expected] of [[()=>bars(),'win'],[()=>bars(115,85),'loss'],[()=>bars(105,84.9),'win'],[()=>bars().slice(0,4),'missing']]){
  const settled=signals(day,{...f,prior:a,asOf:due,load})
  assert.deepEqual(settled.rows.map(x=>x.status),[expected,null])
 }
})

test('late receipts preserve a prior approval when the mirror advances, match methods and group lines',t=>{
 const f=fixture(t)
 const one=alert(),two=alert('TST','C','bull','Other')
 f.audit(one,two,alert('ALT'))
 const prior=signals(day,f)
 fs.unlinkSync(f.monitor)
 f.send('monitor',[{line:0,level:1,alert:one},{line:0,level:1,alert:two}])
 f.send('ensemble')
 const update=signals(day,{...f,prior})
 assert.deepEqual(update.rows.map(r=>r.delivered),[true,false])
 assert.equal(update.rows[0].methods.length,2)
 assert.equal(update.rows[0].approved,true)
 assert.equal(update.coverage,'observed')
 assert.deepEqual(prior.rows.map(r=>r.delivered),[null,null])
 const onlyReceipts=signals(day,f)
 assert(!onlyReceipts.auditAvailable)
 assert.equal(onlyReceipts.rows[0].approved,null)
 assert.equal(onlyReceipts.rows[0].delivered,true)
})

test('keep separate directions, independent Level 2 ensemble evidence, and distinct trading windows',t=>{
 const f=fixture(t)
 f.send('monitor',[{line:0,level:1,alert:alert('TST','A','bull')},{line:1,level:1,alert:alert('TST','A','bear')},
  {line:2,level:1,alert:alert('TST','B','bull')}])
 f.send('ensemble',[{line:0,level:2,alert:{...alert('TST','A','bull'),group:'AB',wins:21,n:21}}])
 const a=signals(day,{...f,asOf:due,load:()=>bars()})
 assert.equal(a.rows.length,4)
 assert.equal(a.rows[0].lower,null)
 assert.equal(a.rows[1].upper,null)
 assert.deepEqual(a.rows.map(r=>r.status),['win','loss','pending','win'])
 assert.equal(a.rows[3].methods[0].basis,'forward')
 assert.equal(a.rows[3].level,2)
 assert.equal(a.rows[2].due,next(day,10))
 const {rows}=signals(day,{...f,asOf:next(day,10),load:()=>bars()})
 assert.equal(rows[2].status,'win')
})

test('tampering, exact 90% and an origin at the $9 floor cannot create a new signal',t=>{
 const f=fixture(t)
 f.audit({...alert(),wins:9,n:10})
 assert.equal(signals(day,f).rows.length,0)
 f.audit({...alert(),close:9})
 assert.equal(signals(day,f).rows.length,0)
 fs.writeFileSync(f.csv,[csvHeader,line('TST','yes').replace('115,85','113,85')].join('\n'))
 save(path.join(f.dir,'receipts','monitor.json'),[{day,kind:'accepted'}])
 const rejected=signals(day,f)
 assert.equal(rejected.rows.length,0)
 assert.equal(rejected.coverage,'unavailable')
 assert(rejected.notes.some(n=>n.includes('invalid Slack')))
})

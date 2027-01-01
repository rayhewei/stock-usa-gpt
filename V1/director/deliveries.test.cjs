'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const {deliveries,receipt,check}=require('./deliveries.cjs')
const {append,decrypt,store,sync}=require('./receipt-sync.cjs')
const {initialize}=require('./receipt-crypto.cjs')
const {next}=require('../calendar.cjs')
const {digest}=require('../organization/validation.cjs')
const day='2026-12-22',due=next(day,5),now=new Date(day+'T21:10Z')
const response={ok:true,channel:'DFICTION',ts:Date.parse(day+'T21:30Z')/1000+'.123456',message:'private'}
const alert={day,through:due,category:'A',method:'TrendPullback',direction:'bull',wins:5,n:5,symbol:'TEST',close:100,threshold:111}
const item=(line=0,extra={},level=1)=>({line,level,alert:{...alert,...extra}})
const accepted=(...items)=>receipt({day,source:'monitor',response,items})
const empty=source=>receipt({day,source,items:[],now})
const bars=(n=5,high=112,low=95)=>Array.from({length:n+1},(_,i)=>({date:next(day,i),high:i?high:190,low:i?low:10,close:100}))
function fixture(t){
 const dir=fs.mkdtempSync(path.join(__dirname,'.test-dm-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 return {dir,day,eligible:new Set(['TEST']),load:()=>bars()}
}
test('unknown and genuinely empty notification runs are distinct',t=>{
 const options=fixture(t)
 assert.equal(deliveries(options).summary.coverage,'unavailable')
 for(const source of ['monitor','ensemble'])store([empty(source)],source,day,options.dir)
 const result=deliveries(options)
 assert.equal(result.summary.coverage,'observed')
 assert.equal(result.summary.delivered,0)
 assert.equal(result.summary.accuracy,null)
 assert.deepEqual(result.summary.currentDay,{monitor:'empty',ensemble:'empty'})
})
test('count one accepted signal per line, retain methods, levels and pending outcomes separately',t=>{
 const options=fixture(t)
 const event=accepted(item(),item(),item(0,{method:'Other'}),item(1,{method:'Third',direction:'bear',threshold:89},2))
 store([event],'monitor',day,options.dir)
 const before=deliveries({...options,day:next(day,4)})
 assert.equal(before.summary.pending,2)
 assert.equal(before.summary.completed,0)
 assert.equal(before.rows.length,3)
 assert.equal(before.summary.messages,1)
 const result=deliveries({...options,day:due,eligible:new Set()})
 assert.equal(result.summary.accuracy,.5)
 assert.equal(result.summary.levels[1].hits,1)
 assert.equal(result.summary.levels[2].misses,1)
 assert.equal(result.summary.coverage,'partial')
 assert.equal(result.rows.every(r=>!r.eligible),true)
 assert.deepEqual(result.rows.map(r=>r.hit),[true,true,false])
})
test('strict thresholds, no backdating, Category C scores both sides and B waits ten sessions',t=>{
 const options=fixture(t)
 const event=accepted(item(),item(1,{category:'B',direction:'bear',threshold:85,through:next(day,10)}),
  item(2,{category:'C',threshold:115,bullAbove:115,bearBelow:85}))
 store([event],'monitor',day,options.dir)
 const score=(asof,low)=>deliveries({...options,day:asof,load:()=>bars(10,111,low)})
 assert.deepEqual(score(due,85).rows.map(r=>r.hit),[false,null,false])
 assert.deepEqual(score(next(day,10),84.99).rows.map(r=>r.hit),[false,true,true])
 assert.deepEqual(score('2026-12-21',84.99).rows,[])
})
test('X receipts preserve each delivered method’s first moves including ties and misses',()=>{
 const x={category:'C',bullAbove:115,bearBelow:85,wins:11,n:12,directionN:12,
  bullFirstPct:50,bearFirstPct:33.3,bothSameDayPct:8.3,neitherPct:8.3}
 const event=accepted(item(0,x),item(1,{...x,method:'Other',bullFirstPct:0,bearFirstPct:83.3}))
 assert.deepEqual(event.items.map(r=>r.first),[
  {bullPct:50,bearPct:33.3,bothPct:8.3,neitherPct:8.3},
  {bullPct:0,bearPct:83.3,bothPct:8.3,neitherPct:8.3}
 ])
 const unverified=item(0,{...x,directionN:11})
 for(const items of [[unverified,item(0,x)],[item(0,x),unverified]]){
  assert.deepEqual(accepted(...items).items,[event.items[0]])
 }
 const ensemble=change=>receipt({day,source:'ensemble',response,items:[item(0,{...x,group:'adaptive',...change},2)]})
 assert.deepEqual(ensemble({}).items[0].first,event.items[0].first)
 for(const patch of [{directionN:11},{bothSameDayPct:undefined},{bullFirstPct:58.3,neitherPct:0}]){
  const old=ensemble(patch)
  assert(!Object.hasOwn(old.items[0],'first'))
  assert.deepEqual(check([old],'ensemble'),[old])
 }
})
test('X permits legacy receipts but validates present first moves, D requires them and A rejects them',()=>{
 const x={category:'C',bullAbove:115,bearBelow:85}
 const legacy=accepted(item(0,x))
 assert(!Object.hasOwn(legacy.items[0],'first'))
 assert.deepEqual(check([legacy],'monitor'),[legacy])
 const first={bullPct:60,bearPct:40,bothPct:0,neitherPct:0}
 const changed=(event,fields)=>{
  const {hash,...body}=event
  body.items=[{...body.items[0],...fields}]
  return {...body,hash:digest(body)}
 }
 for(const invalid of [null,{...first,extra:0},{...first,bearPct:35},{...first,bearPct:20,neitherPct:20}]){
  assert.throws(()=>check([changed(legacy,{first:invalid})],'monitor'))
 }
 assert.throws(()=>check([changed(legacy,{category:'D',due:next(day,15)})],'monitor'))
 assert.throws(()=>check([changed(accepted(item()),{first})],'monitor'))
})
test('incomplete or revised history is unresolved and earns zero credit',t=>{
 const options=fixture(t)
 store([accepted(item())],'monitor',day,options.dir)
 const changed=bars()
 changed[0].close=99
 for(const load of [()=>changed,()=>bars(3),()=>{throw Error('no data')}]){
  const result=deliveries({...options,day:due,load})
  assert.equal(result.summary.completed,0)
  assert.equal(result.summary.missing,1)
  assert.equal(result.rows[0].hit,null)
 }
})
test('reject late, unaccepted, off-screen, unqualified, malformed and changed records',()=>{
 for(const patch of [{ok:false},{channel:'CROOM'},{ts:Date.parse(next(day)+'T14:30Z')/1000+'.000001'}]){
  assert.throws(()=>receipt({day,source:'monitor',response:{...response,...patch},items:[item()]}))
 }
 for(const patch of [{wins:9,n:10},{wins:4,n:4},{close:9,threshold:9.99},{symbol:'../TEST'}]){
  assert.throws(()=>accepted(item(0,patch)))
 }
 const event=accepted(item())
 assert.doesNotMatch(JSON.stringify(event),/DFICTION|private|123456/)
 event.items[0].base=110
 assert.throws(()=>check([event],'monitor'))
})
test('receipt import is idempotent, tolerates a quiet run before quote recheck and rejects rollback',async t=>{
 const options=fixture(t)
 const pub=path.join(options.dir,'public.pem'),priv=path.join(options.dir,'private.pem')
 assert.equal(initialize(pub,priv),true)
 assert.equal(initialize(pub,priv),false)
 const publicKey=fs.readFileSync(pub),key=require('node:crypto').createPrivateKey(fs.readFileSync(priv))
 const quiet=empty('monitor'),event=accepted(item())
 const start=append([],quiet,'monitor',publicKey)
 const events=append(start,event,'monitor',publicKey)
 assert.equal(events[0].length,events[1].length)
 assert.doesNotMatch(JSON.stringify(events),/TrendPullback|2026-12-22|accepted/)
 assert.deepEqual(decrypt(events,'monitor',key),[quiet,event])
 const duplicate=append(events,event,'monitor',publicKey)
 assert.notEqual(duplicate[2],events[1])
 assert.deepEqual(decrypt(duplicate,'monitor',key),[quiet,event])
 assert.throws(()=>decrypt([...events].reverse(),'monitor',key))
 assert.throws(()=>decrypt(events,'ensemble',key))
 const damaged=Buffer.from(events[0],'base64')
 damaged[damaged.length-1]^=1
 assert.throws(()=>decrypt([damaged.toString('base64')],'monitor',key))
 const conflict=append(events,accepted(item(0,{method:'Another'})),'monitor',publicKey)
 assert.throws(()=>decrypt(conflict,'monitor',key))
 const get=async url=>({ok:url.includes('-monitor/'),text:async()=>JSON.stringify(events)})
 assert.deepEqual(await sync({...options,get,key}),['ensemble'])
 assert.throws(()=>store([quiet],'monitor',day,options.dir))
 assert.equal(deliveries(options).summary.delivered,1)
 fs.writeFileSync(path.join(options.dir,'ensemble.json'),'broken')
 assert.equal(deliveries(options).issues.length,1)
 assert.equal(deliveries(options).summary.delivered,1)
 fs.unlinkSync(priv)
 assert.throws(()=>initialize(pub,priv))
 assert.equal(fs.existsSync(priv),false)
})

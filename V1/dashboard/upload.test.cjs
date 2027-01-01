'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const crypto=require('node:crypto'),z=require('node:zlib')
const {init,upload,snapshot}=require('./upload.cjs')
const sha=b=>crypto.createHash('sha256').update(b).digest('hex')
const initStatus=()=>({generatedAt:null,days:[]})
function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'stock-dashboard-'))
 const sessions=path.join(dir,'sessions')
 fs.mkdirSync(sessions)
 const files=new Set([path.join(dir,'online-private.pem')])
 t.after(()=>{
  for(const file of files)if(fs.existsSync(file))fs.unlinkSync(file)
  fs.rmdirSync(sessions)
  fs.rmdirSync(dir)
 })
 const spki=init(dir)
 const publicKey=crypto.createPublicKey({key:Buffer.from(spki,'base64'),format:'der',type:'spki'})
 const rows=[{ticker:'TEST',category:'A',close:12,methods:[{
  method:'Sample',source:'A',direction:'bull',hits:5,completed:5
 }],forward:[]}]
 const day='2026-12-23'
 const first={day,scope:'V1-A only',complete:false,notes:[],
  signals:{day,rows:[],notes:[],coverage:'unavailable'}}
 const last={day:'2026-12-24',scope:'Signals only',complete:false,notes:[],
  signals:{rows:[],notes:['Check D:\\private\\input.json'],coverage:'unavailable'}}
 const data={version:1,asOf:last.day,generatedAt:'2026-12-24T23:46:00.000Z',
  days:[first,last],warnings:['D:\\private\\secret.json']}
 function write(file,value){
  files.add(file)
  fs.writeFileSync(file,value)
 }
 const save=()=>write(path.join(dir,'manifest.js'),'window.__STOCK_DAYS__='+JSON.stringify(data)+';\n')
 const savePanel=()=>{
  const raw=JSON.stringify(rows),rev=sha(raw).slice(0,24)
  first.revision=rev
  const out={day,rev,data:z.gzipSync(raw).toString('base64')}
  write(path.join(sessions,day+'.js'),'window.__STOCK_PANEL__='+JSON.stringify(out)+';\n')
  save()
 }
 savePanel()
 const calls=[]
 let status=initStatus()
 async function send(url,options){
  const u=new URL(url),{headers,method,body='',redirect}=options
  assert.equal(u.origin,'https://stockusa-signals-v1.open-mole-5662.chatgpt.site')
  assert.equal(redirect,'error')
  const time=headers['x-stock-time']
  assert.match(time,/^\d{13}$/)
  const signature=Buffer.from(headers['x-stock-signature'],'base64')
  assert.equal(signature.length,64)
  assert(crypto.verify('sha256',Buffer.from([method,u.pathname,time,sha(body)].join('\n')),
   {key:publicKey,dsaEncoding:'ieee-p1363'},signature))
  calls.push(u.pathname)
  assert.doesNotMatch(body,/window\.|private|secret/i)
  if(method==='GET'){
   assert.equal(u.pathname,'/sync/status')
   assert.equal(body,'')
   return Response.json(status)
  }
  assert.equal(method,'PUT')
  const value=JSON.parse(body)
  if(u.pathname==='/sync/manifest'){
   assert(value.warnings.length)
   status={generatedAt:value.generatedAt,days:value.days.map(d=>({day:d.day,revision:d.revision??null}))}
  }else{
   assert.equal(u.pathname,'/sync/panel/'+day+'/'+first.revision)
   assert.equal(value.rev,first.revision)
   assert.deepEqual(JSON.parse(z.gunzipSync(Buffer.from(value.data,'base64'))),rows)
  }
  return Response.json({ok:true})
 }
 return {dir,calls,send,spki,save,savePanel,rows,data}
}
test('signs every request, uploads only changed panels, publishes manifest last and verifies readback',async t=>{
 const f=fixture(t)
 assert.equal(init(f.dir),f.spki)
 if(process.platform!=='win32')assert.equal(fs.statSync(path.join(f.dir,'online-private.pem')).mode&0o777,0o600)
 const result=await upload(f)
 assert.equal(result.uploaded,1)
 assert.deepEqual(f.calls.splice(0),['/sync/status','/sync/panel/2026-12-23/'+f.data.days[0].revision,
  '/sync/manifest','/sync/status'])
 await upload(f)
 assert.deepEqual(f.calls.splice(0),['/sync/status'])
 f.data.generatedAt='2026-12-24T23:48:00.000Z'
 f.save()
 assert.equal((await upload(f)).uploaded,0)
 assert.deepEqual(f.calls,['/sync/status','/sync/manifest','/sync/status'])
})
test('signed uploads limit movement data to validated delivered method windows',t=>{
 const f=fixture(t),last=f.data.days.at(-1)
 const x={origin:'2026-12-16',due:'2026-12-23',first:'2026-12-17',base:20,lowDate:'2026-12-18',lowPct:-16}
 const m={method:'Momentum',direction:'bear',hits:1,completed:1,delivered:true,historyMoves:[x],
  forwardHits:0,forwardCompleted:0,forwardMoves:[]}
 const r={ticker:'AB',category:'A',direction:'bear',level:0,origin:last.day,due:'2027-01-04',close:20,
  lower:17.8,upper:null,methods:[m],approved:null,delivered:true,status:'pending',source:'Legacy Slack'}
 last.signals.rows.push(r)
 f.save()
 assert.equal(snapshot(f.dir).days.at(-1).signals.rows[0].methods[0].historyMoves[0].lowPct,-16)
 for(const [item,values] of [[x,{other:'sensitive'}],[x,{lowPct:16}],[x,{first:'2026-12-24'}],[x,{base:-1}],
     [m,{completed:0}],[m,{hits:2}],[m,{delivered:false}],[r,{outcomeMove:x}],[r,{category:'C15'}]]){
  const prior={...item}
  Object.assign(item,values)
  f.save()
  assert.throws(()=>snapshot(f.dir),JSON.stringify(values))
  for(const k of Object.keys(values))delete item[k]
  Object.assign(item,prior)
 }
})
test('rejects paths, unknown fields, wrong revisions and unreviewed panel contents',async t=>{
 const f=fixture(t)
 const first=f.data.days[0]
 first.day='../online-private.pem'
 f.save()
 assert.throws(()=>snapshot(f.dir))
 first.day='2026-12-23'
 first.token='sensitive'
 f.save()
 assert.throws(()=>snapshot(f.dir))
 delete first.token
 first.revision='0'.repeat(24)
 f.save()
 await assert.rejects(upload(f))
 f.rows[0].notes='sensitive'
 f.savePanel()
 await assert.rejects(upload(f))
 assert.deepEqual(f.calls,['/sync/status','/sync/status'])
})
test('rejects redirects, bad acknowledgements, stale updates and inconsistent readback',async t=>{
 const f=fixture(t)
 await assert.rejects(upload({...f,send:async()=>new Response(null,{status:302})}),/HTTP 302/)
 await assert.rejects(upload({...f,send:async()=>Response.json({generatedAt:'2026-12-28T15:00:00.000Z',days:[]})}))
 await assert.rejects(upload({...f,send:async(u,o)=>Response.json(o.method==='GET'?initStatus():{ok:false})}))
 await assert.rejects(upload({...f,send:async(u,o)=>Response.json(o.method==='GET'?initStatus():{ok:true})}))
 await assert.rejects(upload({...f,send:async(u,o)=>{
  if(u.endsWith('/sync/status')&&f.calls.length>1){
   return Response.json({generatedAt:f.data.generatedAt,days:[{day:'2026-12-23',revision:null}]})
  }
  return f.send(u,o)
 }}))
})

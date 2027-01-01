'use strict'
// The local signing key never leaves this PC. The online verifier uses only
// the public SPKI returned by init. Rerunning init preserves the same key.
const fs=require('node:fs'),path=require('node:path')
const crypto=require('node:crypto'),z=require('node:zlib')
const {execFileSync,execFile}=require('node:child_process')
const assert=require('node:assert/strict')
const {session}=require('../calendar.cjs')
const home=path.join(__dirname,'work')
const origin='https://stockusa-signals-v1.open-mole-5662.chatgpt.site'
// Use the same Windows networking stack as the supervisor. Each request
// travels on stdin, never in shell arguments. Keys stay in this process.
function windowsSend(url,options){
 assert(url.startsWith(origin+'/sync/'))
 const client=path.join(process.env.USERPROFILE,'.cache','codex-runtimes','codex-primary-runtime','dependencies','native','powershell','pwsh.exe')
 const bridge=path.join(__dirname,'upload-windows.ps1')
 return new Promise((resolve,reject)=>{
  const child=execFile(client,['-NoProfile','-NonInteractive','-File',bridge],
   {windowsHide:true,signal:options.signal,timeout:16000,maxBuffer:780000,encoding:'utf8'},
   (error,out)=>{
    if(error)return reject(Error('Dashboard connection failed'))
    try{
     const {status,data}=JSON.parse(out)
     resolve(new Response(Buffer.from(data,'base64'),{status}))
    }catch{reject(Error('Bad dashboard reply'))}
   })
  child.stdin.on('error',reject)
  child.stdin.end(JSON.stringify({path:url.slice(origin.length),method:options.method,
   time:options.headers['x-stock-time'],signature:options.headers['x-stock-signature'],
   body:Buffer.from(options.body||'').toString('base64')})+'\n')
 })
}
const keyName='online-private.pem'
function signingKey(dir){
 const file=path.join(dir,keyName),st=fs.lstatSync(file)
 assert(st.isFile()&&st.nlink===1&&st.size<4096)
 if(process.platform!=='win32')assert(!(st.mode&0o077))
 const key=crypto.createPrivateKey(fs.readFileSync(file))
 assert(key.asymmetricKeyType==='ec'&&key.asymmetricKeyDetails.namedCurve==='prime256v1')
 return key
}
function init(dir=home){
 fs.mkdirSync(dir,{recursive:true})
 assert(fs.lstatSync(dir).isDirectory())
 const file=path.join(dir,keyName)
 if(!fs.existsSync(file)){
  const {privateKey}=crypto.generateKeyPairSync('ec',{namedCurve:'prime256v1'})
  const fd=fs.openSync(file,'wx',0o600)
  try{
   if(process.platform==='win32'){
    // Mode bits do not restrict Windows readers. Set an owner-only ACL
    // before writing any key bytes, using the current user's numeric SID.
    const system=path.join(process.env.SystemRoot,'System32')
    const user=execFileSync(path.join(system,'whoami.exe'),['/user','/fo','csv','/nh'],{encoding:'utf8'})
    const sid=user.match(/"(S-[0-9-]+)"\s*$/)?.[1]
    assert(sid)
    execFileSync(path.join(system,'icacls.exe'),[file,'/inheritance:r','/grant:r','*'+sid+':(F)'],{stdio:'ignore'})
   }
   fs.writeFileSync(fd,privateKey.export({type:'pkcs8',format:'pem'}))
  }finally{fs.closeSync(fd)}
 }
 return crypto.createPublicKey(signingKey(dir)).export({type:'spki',format:'der'}).toString('base64')
}

// Accept only the two JSON assignments produced by build.cjs. Never execute
// a snapshot, enumerate the directory, or use a path supplied by the server.
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex')
function assignment(dir,name,prefix){
 const file=path.join(dir,name),st=fs.lstatSync(file)
 assert(st.isFile()&&st.nlink===1&&st.size<=16*1024*1024)
 const js=fs.readFileSync(file,'utf8').trim()
 assert(js.startsWith(prefix)&&js.endsWith(';'))
 return JSON.parse(js.slice(prefix.length,-1))
}
const match=re=>v=>typeof v==='string'&&re.test(v)
const isDay=v=>match(/^20\d\d-\d\d-\d\d$/)(v)&&Number.isFinite(Date.parse(v))&&
 new Date(v).toISOString().slice(0,10)===v&&session(v)
const isTime=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v
const revision=match(/^[0-9a-f]{24}$/)
const count=v=>Number.isSafeInteger(v)&&v>=0
const bool=v=>typeof v==='boolean'
const nullable=test=>v=>v===null||test(v)
const oneOf=(...allowed)=>v=>allowed.includes(v)
const list=test=>arr=>Array.isArray(arr)&&arr.every(test)
// Unknown fields must be reviewed before transmission, even in compressed
// research panels. Optional fields are emitted only by some data sources.
function record(required,optional={}){
 const tests={...required,...optional},keys=Object.keys(required)
 return obj=>!!obj&&typeof obj==='object'&&!Array.isArray(obj)&&
  keys.every(k=>Object.hasOwn(obj,k))&&Object.keys(obj).every(k=>Object.hasOwn(tests,k)&&tests[k](obj[k]))
}
const ticker=match(/^[A-Z0-9][A-Z0-9.-]{0,23}$/)
const category=oneOf('A','B','C','C15','D'),direction=oneOf('bull','bear','either')
const text=match(/^[a-zA-Z0-9 .,()&+%_·'\-]{1,250}$/)
const method={method:match(/^(?:E\/)?[\w][\w.+ -]{0,99}$/),direction,hits:count,completed:count}
const pct=nullable(n=>Number.isFinite(n)&&n>=0&&n<=100)
const methodRow=record({...method,source:text},{hint:direction,policy:match(/^[a-f0-9]{64}$/),validated:bool,
 bullPct:pct,bearPct:pct,bothPct:pct,neitherPct:pct})
const panelRows=list(record({ticker,category,close:Number.isFinite,methods:list(methodRow),forward:list(methodRow)},{additional:bool}))
const move=record({origin:isDay,due:isDay,base:Number.isFinite,first:isDay},
 {highDate:isDay,highPct:Number.isFinite,lowDate:isDay,lowPct:Number.isFinite})
const signalMethod=record(method,{hint:nullable(direction),approved:nullable(bool),delivered:nullable(bool),
 basis:oneOf('historical','forward'),evidence:list(text),bullPct:pct,bearPct:pct,bothPct:pct,neitherPct:pct,
 forwardHits:nullable(count),forwardCompleted:nullable(count),historyMoves:list(move),forwardMoves:list(move)})
const signal=record({ticker,category,direction,level:oneOf(0,1,2),origin:isDay,due:isDay,close:Number.isFinite,
 upper:nullable(Number.isFinite),lower:nullable(Number.isFinite),methods:list(signalMethod),approved:nullable(bool),
 delivered:nullable(bool),status:oneOf(null,'pending','missing','win','loss'),source:text},{outcomeMove:move})
const receipt=oneOf(null,'verified','accepted','empty')
const signals=record({rows:list(signal),coverage:oneOf('partial','observed','unavailable'),notes:list(text)},
 {day:isDay,receiptSources:record({monitor:receipt,ensemble:receipt}),auditAvailable:bool})
const totals=record({total:count,A:count,B:count,C:count},{C15:count,D:count})
const dayRow=record({day:isDay,scope:text,complete:bool,notes:list(text),signals},{
 revision,coverageId:match(/^(?:\d+|unknown)\/[ABC]*(?:C15)?D?(?:\/P3V100000)?$/),all:totals,five:totals,forward:totals,
 validated:totals,members:list(ticker),changes:nullable(record({day:isDay,added:list(ticker),removed:list(ticker)})),
 researchAt:isTime,roster:record({above:count,total:count,missing:count},
  {minimum:oneOf(3),minimumVolume:oneOf(100000),optionable:count,lowVolume:count,atOrBelow:count}),completeForward:bool,aligned:count})
const manifestShape=record({version:oneOf(1),asOf:isDay,generatedAt:isTime,warnings:list(text),days:list(dayRow)})
function snapshot(dir){
 assert(fs.lstatSync(dir).isDirectory())
 const m=assignment(dir,'manifest.js','window.__STOCK_DAYS__=')
 // Raw exceptions can contain machine paths. Keep diagnostic details local.
 assert(Array.isArray(m.warnings)&&Array.isArray(m.days)&&m.days.length)
 m.warnings=m.warnings.length?['Some sources could not refresh. Check the local dashboard.']:[]
 for(const d of m.days){
  for(const item of [d,d.signals]){
   assert(Array.isArray(item.notes))
   item.notes=item.notes.map(note=>text(note)?note:'See local data status for details.')
  }
 }
 assert(manifestShape(m))
 let previous=''
 for(const d of m.days){
  assert(d.day>previous&&d.day<=m.asOf&&(!d.signals.day||d.signals.day===d.day))
  assert(d.signals.rows.every(s=>s.origin===d.day&&require('./hit-moves.cjs').validEvidence(s,m.asOf)))
  previous=d.day
 }
 return m
}
function panel(dir,{day,revision:rev}){
 assert(isDay(day)&&revision(rev))
 const sessions=path.join(dir,'sessions')
 assert(fs.lstatSync(sessions).isDirectory())
 const p=assignment(sessions,day+'.js','window.__STOCK_PANEL__=')
 assert(record({day:oneOf(day),rev:oneOf(rev),data:match(/^[a-zA-Z0-9+/]+={0,2}$/)})(p))
 const raw=z.gunzipSync(Buffer.from(p.data,'base64'),{maxOutputLength:64*1024*1024})
 assert(sha(raw).slice(0,24)===rev)
 const rows=JSON.parse(raw)
 assert(panelRows(rows)&&JSON.stringify(rows)===raw.toString())
 // Rebuild the envelope so trailing bytes or gzip metadata cannot hitch a ride.
 return {day,rev,data:z.gzipSync(raw,{level:4}).toString('base64')}
}
const statusShape=record({generatedAt:nullable(isTime),days:list(record({day:isDay,revision:nullable(revision)}))})
function revisions(status){
 assert(statusShape(status))
 assert(status.generatedAt!==null||!status.days.length)
 const entries=new Map(status.days.map(d=>[d.day,d.revision??null]))
 assert(entries.size===status.days.length)
 return entries
}
// Never follow a redirect with a signed body. Bound the total cycle and all
// reply bodies, including responses from an unavailable hosting provider.
async function request(key,send,signal,pathname,value){
 signal.throwIfAborted()
 const method=value?'PUT':'GET',body=value?JSON.stringify(value):'',time=String(Date.now())
 const signed=Buffer.from([method,pathname,time,sha(body)].join('\n'))
 const signature=crypto.sign('sha256',signed,{key,dsaEncoding:'ieee-p1363'}).toString('base64')
 const response=await send(origin+pathname,{method,signal,redirect:'error',cache:'no-store',
  headers:{'x-stock-time':time,'x-stock-signature':signature,'content-type':'application/json'},
  body:value?body:undefined})
 if(response.status!==200){
  await response.body?.cancel()
  throw new Error('HTTP '+Number(response.status))
 }
 const parts=[]
 let size=0
 for await(const part of response.body){
  size+=part.length
  assert(size<=512*1024)
  parts.push(part)
 }
 const json=JSON.parse(Buffer.concat(parts).toString())
 if(value)assert(json?.ok===true)
 return json
}
async function upload({dir=home,send=globalThis.fetch,timeout=75000}={}){
 const signal=AbortSignal.timeout(timeout),m=snapshot(dir),key=signingKey(dir)
 const call=(endpoint,value)=>request(key,send,signal,endpoint,value)
 const before=await call('/sync/status')
 const remote=revisions(before)
 const local=new Map(m.days.map(d=>[d.day,d.revision??null]))
 // Preserve the server's newest close and all prior qualification records.
 assert(!before.generatedAt||before.generatedAt<=m.generatedAt)
 for(const [day,rev] of remote)assert(local.has(day)&&(!rev||local.get(day)))
 const matches=status=>{
  const actual=revisions(status)
  assert(status.generatedAt===m.generatedAt)
  assert(actual.size===local.size)
  for(const [day,rev] of local)assert(actual.get(day)===rev)
 }
 let uploaded=0
 if(before.generatedAt!==m.generatedAt){
  for(const d of m.days){
   if(!d.revision||remote.get(d.day)===d.revision)continue
   const payload=panel(dir,d)
   await call('/sync/panel/'+d.day+'/'+d.revision,payload)
   uploaded++
  }
  await call('/sync/manifest',m)
  matches(await call('/sync/status'))
 }else matches(before)
 return {ok:true,generatedAt:m.generatedAt,latest:m.days.at(-1).day,days:m.days.length,uploaded}
}
module.exports={init,snapshot,panel,upload}
if(require.main===module){
 const arg=process.argv[2]
 if(arg==='init'){
  try{console.log(init())}catch{console.error('Dashboard signing key initialization failed.');process.exitCode=1}
 }else if(arg===undefined||arg==='--scheduled'||arg==='--enable'){
  const timeout=75000
  setTimeout(()=>{console.error('Dashboard sync timed out.');process.exit(1)},timeout+1000).unref()
  upload({timeout,send:process.platform==='win32'?windowsSend:globalThis.fetch}).then(result=>{
   if(arg==='--enable'&&!fs.existsSync(path.join(home,'online-enabled')))
    fs.writeFileSync(path.join(home,'online-enabled'),result.generatedAt+'\n',{flag:'wx',mode:0o600})
   console.log(JSON.stringify(result))
  }).catch(e=>{
   const detail=/^HTTP [1-5]\d\d$/.test(e.message)?' '+e.message:''
   console.error('Dashboard sync failed.'+detail)
   process.exitCode=1
  })
 }else process.exitCode=2
}

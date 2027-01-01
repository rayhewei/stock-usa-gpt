'use strict'
// Preserve the dated inputs beside this script. After the scanner rolls
// forward, the same exports can be regenerated without fetching any prices.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const day='2026-12-31'
const here=__dirname,root=path.resolve(here,'../../../..'),v1=path.join(root,'V1')
const snapshots=path.resolve(here,'../../snapshots/20261231'),inputs=path.join(here,'export-inputs')
const read=f=>fs.readFileSync(f,'utf8')
const lines=s=>s.trimEnd().split(/\r?\n/)
const save=(file,text)=>{
 if(fs.existsSync(file)&&read(file)===text)return
 const tmp=file+'.'+process.pid+'.tmp'
 fs.writeFileSync(tmp,text,{flag:'wx'})
 fs.renameSync(tmp,file)
}
const capture=process.argv.includes('--capture')
if(capture){
 const stamp=()=>['summary.json','screen.csv','universe.csv'].map(x=>fs.statSync(path.join(v1,x)).mtimeMs)
 const before=stamp()
 const {day:d,priceScreen,scanned,requested}=JSON.parse(read(path.join(v1,'summary.json')))
 assert(d===day&&priceScreen.above===4035&&priceScreen.missing===73&&before[0]>=Math.max(...before.slice(1)))
 const copies={'summary.json':JSON.stringify({day:d,priceScreen,scanned,requested},null,2)+'\n',
  'screen.csv':read(path.join(v1,'screen.csv')),'universe.csv':read(path.join(v1,'universe.csv')),
  'roster.txt':read(path.join(root,'StockTicker.txt')),'confirmed.json':read(path.join(here,'confirmed.json')),
  'exceptions.csv':read(path.join(here,'exceptions.csv'))}
 assert.deepEqual(stamp(),before)
 fs.mkdirSync(inputs,{recursive:true})
 for(const [name,data] of Object.entries(copies))save(path.join(inputs,name),data)
}
const src=name=>read(path.join(inputs,name))
const parse=(file,header)=>{
 const raw=lines(src(file))
 assert.equal(raw.shift(),header)
 const list=raw.map(row=>JSON.parse('['+row+']')),map=new Map(list.map(r=>[r[0],r]))
 assert.equal(list.length,map.size)
 return map
}
const {priceScreen,scanned}=JSON.parse(src('summary.json'))
assert.equal(priceScreen.minimum,3)
assert.equal(priceScreen.minimumVolume,100000)
const screen=parse('screen.csv','symbol,day,optionable,close,volume,status,reason')
const history=parse('universe.csv','symbol,status,first,last,rows,reason,close')
const confirmed=new Map(JSON.parse(src('confirmed.json')).map(r=>[r.symbol,r]))
const [cols,...values]=lines(src('exceptions.csv'))
const extras=new Map(values.map(line=>{
 const f=line.split(','),r=Object.fromEntries(cols.split(',').map((k,i)=>[k,f[i]]))
 return [r.symbol,r]
}))
const universe=new Map(lines(read(path.join(snapshots,'universe.csv'))).slice(1).map(l=>l.split(',')).map(r=>[r[0],r]))
const securities=new Map(lines(read(path.join(snapshots,'nasdaq'))).slice(1,-1).map(l=>l.split('|')).filter(r=>r[7]==='N').map(r=>[r[1],r]))
const symbols=src('roster.txt').trim().split(/\s+/).sort()
assert.equal(new Set(symbols).size,priceScreen.total)
assert.equal(symbols.length,priceScreen.total)
assert.equal(universe.size,priceScreen.optionable)
const all=[],eligible=[],counts={},primary={price:0,volume:0}
const header=['US session','Ticker','Security name','ETF','Options listed','Close USD','Shares traded','Screen status',
 'Scanner status','First session','Last session','Sessions available','Exclusion reason','Price source']
for(const symbol of symbols){
 const [,date,active,localPrice,localVolume,status,why]=screen.get(symbol)
 const [,hStatus,first,last,n,reason,barClose]=history.get(symbol)
 assert(date===day&&active===universe.has(symbol)&&status===hStatus&&why===reason&&localPrice===barClose)
 const sec=securities.get(symbol),etf=sec?.[5]
 if(active)assert(sec&&etf===universe.get(symbol)[2])
 let close=localPrice,volume=localVolume,source=active?'StockData':''
 if(active&&close===''){
  const e=extras.get(symbol)
  assert(status==='excluded'&&e.group==='missing'&&e.status==='outside'&&e.naDay===day&&e.saDay===day&&e.sameScreen==='true')
  close=+e.naClose
  volume=+e.naVolume
  assert((close<=3||volume<=100000)&&(+e.saClose<=3||+e.saVolume<=100000))
  source='Nasdaq and Stock Analysis screen check'
  primary[close<=3?'price':'volume']++
 }else if(confirmed.has(symbol)){
  const x=confirmed.get(symbol)
  assert(x.close===close&&x.volume===volume&&x.first===first&&x.rows===n)
  source=symbol==='ET'?'Stock Analysis and Sina':'StockData with Nasdaq and Stock Analysis check'
 }
 if(active)assert(Number.isFinite(close)&&close>0&&Number.isSafeInteger(volume)&&volume>=0)
 const statusKey=!active?'unlisted':close<=3?'price':volume<=100000?'volume':status==='scanned'?'scanned':'short'
 const passes=['short','scanned'].includes(statusKey)
 const ready=statusKey==='scanned'
 if(passes){
  assert(n>0&&first&&first<=day&&last===day)
  assert(ready?n>=61:n<61&&why.includes('Insufficient history'))
 }
 const group=active?(etf==='Y'?'ETF':'nonETF'):'other'
 const bucket=counts[group]??={}
 bucket[statusKey]=(bucket[statusKey]||0)+1
 const exclusion={price:'Close at or below $3',volume:'Volume at or below 100000 shares',
   unlisted:'No confirmed current option listing',scanned:'',short:'Fewer than 61 trading sessions of history'}[statusKey]
 const row=[day,symbol,sec?.[2]?.trim()||'',etf==='Y'?'Yes':etf==='N'?'No':'',active?'Yes':'No',close,volume,
  passes?'Eligible':'Excluded',ready?'Scanned':passes?'Insufficient history':'Outside screen',
  passes?first:'',passes?last:'',passes?n:'',exclusion,source]
 all.push(row)
 if(passes)eligible.push(row)
}
assert.equal(eligible.length,4035)
assert.equal(eligible.filter(r=>r[8]==='Scanned').length,scanned)
assert.deepEqual(primary,{price:68,volume:5})
const quote=x=>typeof x==='number'?String(x):'"'+String(x).replace(/^[=+@-]/,"'$&").replaceAll('"','""')+'"'
for(const [key,list] of [['eligible',eligible],['screen',all]]){
 const csv=[header,...list].map(r=>r.map(quote).join(',')).join('\r\n')+'\r\n'
 save(path.join(v1,key+'-'+day+'.csv'),csv)
}
console.log({day,total:all.length,eligible:eligible.length,scanned,primary,counts})

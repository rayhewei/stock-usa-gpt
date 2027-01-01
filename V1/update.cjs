const fs=require('node:fs'), path=require('node:path')
async function fetchHistory(url){
 const r=await fetch(url,{headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(16000)})
 if(!r.ok)throw Error('History HTTP '+r.status)
 return (await r.json()).data
}
const {latest,session,next}=require('./calendar.cjs')
const out=path.join(__dirname,'../StockData'), report=path.join(__dirname,'coverage.json')
const symbols=[...new Set(fs.readFileSync(path.join(__dirname,'../StockTicker.txt'),'utf8').trim().split(/\s+/))]
const day=process.argv.slice(2).find(a=>!a.startsWith('--'))||latest()
if(!/^\d{4}-\d\d-\d\d$/.test(day)||!session(day)||symbols.some(s=>!/^[A-Z.-]+$/.test(s))) throw Error('Invalid input')
fs.mkdirSync(out,{recursive:true})
const target=process.argv.find(a=>a.startsWith('--confirm='))?.slice(10)
if(target!==undefined&&(!symbols.includes(target)||process.argv.includes('--offline')))throw Error('Invalid confirmation request')

const header='date,open,high,low,close,volume'
function write(p,data){
 const tmp=p+'.'+process.pid+'.tmp'
 fs.writeFileSync(tmp,data)
 fs.renameSync(tmp,p)
}
async function download(s,type){
 const url='https://api.nasdaq.com/api/quote/'+s+'/historical?assetclass='+type+'&fromdate=2015-01-01&todate='+day+'&limit=5000'
 const data=await fetchHistory(url)
 const bars=data?.tradesTable?.rows
 if(data?.symbol!==s||!bars?.length)throw Error('No matching symbol data')
 return bars.reverse().map(r=>{
  const [m,d,y]=r.date.split('/')
  return [[y,m,d].join('-'),...[r.open,r.high,r.low,r.close,r.volume].map(x=>Number(String(x).replace(/[$,]/g,'')))]
 })
}
const previous=fs.existsSync(report)?JSON.parse(fs.readFileSync(report,'utf8')):{}
const coverage={},queue=target?[target]:process.argv.includes('--precision')?symbols.filter(s=>previous[s]?.last<day&&previous[s]?.reason==='Inconsistent overlap'&&previous[s]?.rows>=20&&read(path.join(out,require('./price-file.cjs').priceFile(s))).at(-1)?.[4]<=1):symbols.slice()
// An already running full updater holds its own roster and coverage map.
// Add just the missing new files without replacing that process's report.
const additions=process.argv.includes('--new-listings')
const catchUp=process.argv.includes('--catch-up')
if(catchUp){
 if(additions||target||process.argv.includes('--offline'))throw Error('Invalid catch-up request')
 const active=require('./universe.cjs').optionable()
 const tail=queue.filter(s=>active.has(s)&&previous[s]?.last<day).reverse()
 queue.splice(0,queue.length,...tail)
}
if(additions){
 if(target||process.argv.includes('--offline'))throw Error('Expected a fresh listing update')
 const active=require('./universe.cjs').optionable()
 const missing=queue.filter(s=>active.has(s)&&!previous[s]&&!fs.existsSync(path.join(out,require('./price-file.cjs').priceFile(s))))
 queue.splice(0,queue.length,...missing)
}
const funds=new Set('SPY QQQ IWM DIA VOO IVV VTI RSP SPYM OEF MDY IJH IJR IWN IWO IWF IWD XLB XLC XLE XLF XLI XLK XLP XLRE XLU XLV XLY SMH SOXX IGV XBI KRE KBE GDX XOP XME XRT XHB JETS MSOS MOO DRAM MAGS ARKK EEM EFA IEFA IEMG VEA KWEB FXI EWZ EWY EWJ ASHR TQQQ SQQQ SOXL SOXS SPXL SPXS UPRO TNA TZA TSLL TSLR NVDL AMDL MSTU SMCX CONL'.split(' '))
const optionList=require('./universe.cjs').optionFile()
if(!fs.existsSync(optionList)){
 for(const symbol of fs.readFileSync(path.join(__dirname,'etfs.txt'),'utf8').trim().split(/\s+/))funds.add(symbol)
}else{
 for(const line of fs.readFileSync(optionList,'utf8').split(/\r?\n/).slice(1)){
  const [symbol,,etf]=line.split(',')
  if(etf==='Y')funds.add(symbol)
 }
}
async function alternate(s,range='Max'){
 const url='https://api.stockanalysis.com/api/symbol/'+(funds.has(s)?'e':'s')+'/'+s+'/history?range='+range
 const data=await fetchHistory(url)
 if(!Array.isArray(data)||!data.length)throw Error('No alternate data')
 return data.reverse().filter(r=>r.t>= '2015-01-01'&&r.t<=day).map(r=>[r.t,r.o,r.h,r.l,r.c,Number.isFinite(r.v)?Math.round(r.v):NaN])
}
// Sina is unadjusted. Keep only a contiguous suffix ending before any suspected split.
async function sina(s){
 const url='https://stock.finance.sina.com.cn/usstock/api/json_v2.php/US_MinKService.getDailyK?symbol='+s
 const response=await fetch(url,{signal:AbortSignal.timeout(16000)})
 const data=await response.json(),result=[]
 for(const r of data.reverse()){
  if(r.d>day)continue
  const bar=[r.d,+r.o,+r.h,+r.l,+r.c,+r.v]
  if(r.d<'2015-01-01'||!valid(bar)||result.length&&(next(r.d)!==result.at(-1)[0]||Math.abs(Math.log(result.at(-1)[1]/bar[4]))>.27))break
  result.push(bar)
 }
 return result.reverse()
}
function valid([d,o,h,l,c,v,...extra]){
 return !extra.length&&/^\d{4}-\d\d-\d\d$/.test(d)&&session(d)&&[o,h,l,c].every(x=>Number.isFinite(x)&&x>0)&&
  l<=Math.min(o,c)+.001&&h>=Math.max(o,c)-.001&&Number.isSafeInteger(v)&&v>=0
}
function validate(rows){
 let start=0,reason=''
 for(let i=0;i<rows.length;i++){
  const d=rows[i][0]
  if(!valid(rows[i])){
   start=i+1;reason='invalid bar '+d
  }else if(i>start&&next(rows[i-1][0])!==d){
   start=i;reason='gap before '+d
  }
 }
 return [rows.slice(start),reason]
}
function read(p){
 if(!fs.existsSync(p))return []
 const [head,...lines]=fs.readFileSync(p,'utf8').trim().split(/\r?\n/)
 if(head!==header)throw Error('Unexpected CSV header')
 return lines.map(line=>{let [d,...a]=line.split(',');return [d,...a.map(x=>x===''?NaN:Number(x))]})
}
// Preserve all valid pre-window prices. A new split changes the scale across the overlap.
function merge(old,rows){
 if(!old.length||old[0][0]>=rows[0][0])return rows
 const prices=new Map(rows.map(r=>[r[0],r[4]]))
 const sample=old.filter(r=>prices.has(r[0])).slice(-20)
 const ratios=sample.map(r=>prices.get(r[0])/r[4]).sort((a,b)=>a-b)
 let scale=ratios[Math.floor(ratios.length/2)]
 if(!scale||ratios.filter(x=>Math.abs(x/scale-1)<.005).length<Math.min(10,ratios.length))throw Error('Inconsistent overlap')
 if(Math.abs(scale-1)<.001)scale=1
 const prefix=old.filter(r=>r[0]<rows[0][0])
 if(next(prefix.at(-1)[0])!==rows[0][0])throw Error('Gap joining retained history')
 return prefix.map(([d,...a])=>[d,...a.slice(0,4).map(x=>+(x*scale).toFixed(8)),Math.round(a[4]/scale)]).concat(rows)
}
async function update(s){
 const p=path.join(out,require('./price-file.cjs').priceFile(s))
 let precision=previous[s]?.precision,old=[],reason='',source=previous[s]?.source||'cached',rows=[],confirmation=previous[s]?.confirmation
 try{
  old=read(p)
  rows=old
  const repair=target===s||process.argv.includes('--repair')&&previous[s]?.reason
  if(catchUp){
   // A separate full refresh may be reading this roster in normal order.
   // Only append a corroborated tail and leave its coverage report alone.
   if(!old.length||old.at(-1)[0]>=day||confirmation)return
   const recent=await alternate(s,'1M')
   if(!recent.length||recent.at(-1)[0]!==day||validate(recent)[1])throw Error('No current bars')
   const common=new Map(recent.map(b=>[b[0],b]))
   const overlap=old.filter(b=>common.has(b[0])).slice(-10)
   if(overlap.length<5||overlap.some(b=>[1,2,3,4].some(k=>Math.abs(common.get(b[0])[k]/b[k]-1)>.001)))throw Error('Recheck full history')
   const tail=recent.filter(b=>b[0]>old.at(-1)[0])
   if(next(old.at(-1)[0])!==tail[0]?.[0]||JSON.stringify(read(p))!==JSON.stringify(old))throw Error('Changed or incomplete history')
   rows=old.concat(tail)
   source='StockAnalysis with matching overlap'
   write(p,header+'\n'+rows.map(r=>r.join(',')).join('\n')+'\n')
  }else if(process.argv.includes('--offline')){
   reason=validate(rows)[1]||previous[s]?.reason||''
   if(validate(rows)[1])throw Error(reason)
  }else if(!repair&&!confirmation&&old.length>=20&&old.at(-1)[0]<day&&old.at(-1)[4]<=1&&!validate(old)[1]){
   const fix=await require('./precision.cjs').recent(s,day,old,funds.has(s))
   rows=fix.rows
   if(validate(rows)[1]||JSON.stringify(read(p))!==JSON.stringify(old))throw Error('Invalid or changed price history')
   precision=fix.precision
   source='StockAnalysis with Nasdaq overlap checks'
   write(p,header+'\n'+rows.map(r=>r.join(',')).join('\n')+'\n')
  }else if(old.at(-1)?.[0]!==day||repair||validate(old)[1]){
   if(old.at(-1)?.[0]>day)throw Error('Cache newer than requested date')
   source='Nasdaq'
   let error
   const review=target||confirmation||(!funds.has(s)&&require('./verified-history.cjs').suspicious(old))
   if(!review)try{rows=await download(s,funds.has(s)?'etf':'stocks')}catch(e){error=e;rows=[]}
   const suspect=rows.length>=250&&rows.filter(r=>!valid(r)).length>rows.length*.25
   if(review||(!funds.has(s)&&suspect&&old.length<513)){
    const reconciled=await require('./verified-history.cjs').retrieve(s,validate(old)[0],day)
    rows=reconciled.rows
    source='StockAnalysis verified with Sina'
    confirmation={day,retained:reconciled.retained,corrected:reconciled.corrected,rounding:reconciled.rounding}
    if(validate(rows)[1])throw Error('Invalid verified history')
   }else if(rows.at(-1)?.[0]!==day||validate(rows)[1]){
    try{
     const alt=(await alternate(s)).filter(valid)
     if(alt.length&&(!rows.length||alt.at(-1)[0]>rows.at(-1)[0])){
      rows=alt;source='StockAnalysis'
     }else if(alt.length){
      const patch=new Map(alt.map(r=>[r[0],r]))
      rows=rows.map(r=>!valid(r)&&patch.has(r[0])?patch.get(r[0]):r)
      source='Nasdaq + StockAnalysis'
     }
    }catch(e){error=error||e}
    if(rows.at(-1)?.[0]!==day||validate(rows)[1]){
     try{
      const supplement=await sina(s)
      const [tail]=validate(rows)
      if(supplement.length&&(!tail.length||supplement.at(-1)[0]>tail.at(-1)[0]||
         supplement.at(-1)[0]===tail.at(-1)[0]&&supplement.length>tail.length&&source==='StockAnalysis')){
       rows=supplement;source='Sina'
      }else if(supplement.length){
       const patch=new Map(supplement.map(r=>[r[0],r]))
       rows=rows.map(r=>{
        const corrected=patch.get(r[0])
        if(valid(r)||!corrected||Math.abs(corrected[4]/r[4]-1)>.005)return r
        return corrected
       })
       source+=' + Sina'
      }
     }catch(e){error=error||e}
    }
    if(!rows.length&&error)throw error
   }
   ;[rows,reason]=validate(rows)
   if(!rows.length)throw Error(reason||'No data')
   if(old.at(-1)?.[0]>rows.at(-1)[0])throw Error('Feed older than cache')
   rows=merge(validate(old)[0],rows)
   if(confirmation&&JSON.stringify(read(p))!==JSON.stringify(old))throw Error('Concurrent price refresh')
   write(p,header+'\n'+rows.map(r=>r.join(',')).join('\n')+'\n')
  }else reason=previous[s]?.reason||''
  if(rows.at(-1)?.[0]!==day)throw Error('stale through '+rows.at(-1)?.[0])
  coverage[s]={status:'ok',reason,source,confirmation,precision}
 }catch(e){
  try{rows=read(p)}catch{rows=[]}
  coverage[s]={status:'error',confirmation,reason:(e.stderr||e.message).trim(),source:rows.length?source:'unavailable'}
 }
 Object.assign(coverage[s],{first:rows[0]?.[0]||null,last:rows.at(-1)?.[0]||null,rows:rows.length})
 if(Object.keys(coverage).length%20===0)save()
}
function save(){
 if(catchUp){
  const dir=path.join(__dirname,'supervisor/private')
  fs.mkdirSync(dir,{recursive:true})
  write(path.join(dir,'catch-up.json'),JSON.stringify({day,coverage}))
 }else if(additions)console.log('New listings',JSON.stringify(coverage))
 else write(report,JSON.stringify(Object.fromEntries(symbols.map(s=>[s,coverage[s]||previous[s]])),null,2)+'\n')
 console.log(Object.keys(coverage).length,'done',Object.values(coverage).filter(r=>r.status==='ok').length,'ok')
}
async function worker(){while(queue.length)await update(queue.shift())}
Promise.all(Array.from({length:catchUp?8:12},worker)).then(()=>{
 if(target&&coverage[target].status!=='ok')throw Error(coverage[target].reason)
 save()
})

const {counts,rates}=require('./direction.cjs')
const {monitorCategories,spec,targets}=require('./categories.cjs')
const {research,scoringRule}=require('./research.cjs')
const fs=require('node:fs'),{next,latest,session}=require('./calendar.cjs')
if(require('node:worker_threads').isMainThread)process.chdir(__dirname)
const read=p=>fs.readFileSync(p,'utf8').trim()
const {universe,passesScreen,minimum,minimumVolume,summary:screenSummary}=require('./universe.cjs')
const {above90}=require('./qualification.cjs')
const day=latest()
const isolated=require.main===module&&process.argv.includes('--fifteen-only')
const output=isolated?'supervisor/private/fifteen/':''
const write=(p,s)=>{p=output+p;fs.writeFileSync(p+'.tmp',s);fs.renameSync(p+'.tmp',p)}
const csv=(p,rows,emptyHeader)=>write(p,[rows.length?Object.keys(rows[0]).join(','):emptyHeader,...rows.map(r=>Object.values(r).map(v=>JSON.stringify(v)).join(','))].join('\n')+'\n')
function bars(symbol,asOf=day){
 if(!/^[A-Z.-]+$/.test(symbol))throw Error(symbol)
 let [header,...lines]=read('../StockData/'+require('./price-file.cjs').priceFile(symbol)).split(/\r?\n/)
 if(header.toLowerCase()!=='date,open,high,low,close,volume')throw Error(header)
 let last=null
 const rows=lines.filter(l=>l>='2015'&&l.slice(0,10)<=day).map(l=>{
 const [date,...v]=l.split(','),[open,high,low,close,volume]=v.map(Number)
 if(!/^\d{4}-\d\d-\d\d$/.test(date)||!session(date)||(last&&date!==next(last))||v.length!==5||!v.every(x=>x&&Number.isFinite(+x))||low<=0||low>Math.min(open,close)+.001||high<Math.max(open,close)-.001||volume<0)throw Error(symbol+' expected '+(last?next(last):'initial bar')+' got '+l)
 last=date;return {date,open,high,low,close,volume}
 })
 if(last!==asOf)throw Error(symbol+' stale '+last+' expected '+asOf)
 return rows
}
function outcome(rows,i,h,t,d,category,rule=scoringRule(h,t,category)){
 const base=rows[i].close
 if(rule.either){
  let firstHit='',firstSide='',extreme=0,upHit=false,downHit=false
  for(const r of rows.slice(i+1,i+h+1)){
   const up=r.high/base-1,down=1-r.low/base
   const u=rule.hit(up),v=rule.hit(down)
   if(!firstHit&&(u||v)){firstHit=r.date;firstSide=u&&v?'both':u?'up':'down'}
   upHit||=u;downHit||=v
   if(up>Math.abs(extreme))extreme=up
   if(down>Math.abs(extreme))extreme=-down
  }
  return {firstHit,extremePct:+(100*extreme).toFixed(4),firstSide,hintHit:d===1?upHit:downHit}
 }
 let hit='',max=-Infinity
 for(let j=i+1;j<=i+h;j++){
 let r=rows[j],change=d*((d===1?r.high:r.low)/base-1)
 if(rule.hit(change)&&!hit)hit=r.date
 max=Math.max(max,change)
 }
 return {firstHit:hit,extremePct:+(100*d*max).toFixed(4),firstSide:hit?(d===1?'up':'down'):'',hintHit:!!hit}
}
function startIndex(rows,start){
 let lo=0,hi=rows.length
 while(lo<hi){
  const mid=(lo+hi)>>>1
  if(rows[mid].date<start)lo=mid+1
  else hi=mid
 }
 return lo
}
function score(rows,signals,h,t,d,start,end,log,category){
 const rule=scoringRule(h,t,category)
 let n=0,w=0
 for(let i=startIndex(rows,start);i+h<rows.length&&rows[i+h].date<end;i++){
 if(signals[i]!==d)continue
 let result=outcome(rows,i,h,t,d,category,rule)
 n++;if(result.firstHit)w++
 if(log)log({date:rows[i].date,close:rows[i].close,through:rows[i+h].date,...result})
 i+=h-1
 }
 return {w,n,pct:n?+(w*100/n).toFixed(2):''}
}
module.exports={score,outcome,bars,evaluate}
function evaluate(symbols,coverage,{categories=monitorCategories,challengers=true}={}){
 const groups=categories.map(c=>[c,spec(c).h,spec(c).t,spec(c).either])
 const audit=[],shadow=[],stats=[],events=[],watch=[],snapshot=[],alerts=[]
 for(const symbol of symbols){
 let rows
 try {
   if(coverage[symbol]?.status==='error')throw Error(coverage[symbol].reason||'refresh failed')
   rows=bars(symbol)
   if(!passesScreen(rows.at(-1).close,rows.at(-1).volume))throw Error('Close or volume outside screen')
   if(rows.length<61)throw Error('Insufficient history for 60-session features')
 }catch(e){
   audit.push({symbol,status:'excluded',first:coverage[symbol]?.first||'',last:coverage[symbol]?.last||'',rows:coverage[symbol]?.rows||0,reason:e.message.replaceAll('"',"'")})
   continue
 }
 audit.push({symbol,status:'scanned',first:rows[0].date,last:day,rows:rows.length,reason:''})
 const {close}=rows.at(-1)
 const firstLive=startIndex(rows,'2026')
 for(const [category,h,t,either] of groups){
 const methods=research(rows,h,t,'2026',.04,.25,null,category)
 if(challengers)shadow.push(...require('./evolve.cjs')(rows,h,t,score,symbol,category))
 let pool=[]
 for(const {name,signals} of methods){
 if(signals.length!==rows.length)throw Error(name)
 for(const d of [1,-1]){
 const key={symbol,category,method:name,direction:d===1?'bull':'bear'}
 const val=score(rows,signals,h,t,d,'2022','2026',undefined,category)
 const test=score(rows,signals,h,t,d,'2026','2027',r=>events.push({...key,...r}),category)
 const sides=either?counts():null
 const live=score(rows,signals,h,t,d,'2026','9999',sides?e=>sides[e.firstSide||'neither']++:undefined,category)
 const split=rates(sides)
 let eligible=0
 for(let i=firstLive;i<rows.length-1;i++){
  if(i>=eligible&&signals[i]===d)eligible=i+h
 }
 const active=signals.at(-1)===d && rows.length-1>=eligible
 const r={...key,valWins:val.w,valN:val.n,valPct:val.pct,testWins:test.w,testN:test.n,testPct:test.pct,monitorWins:live.w,monitorN:live.n,active,selected:false,...split}
 stats.push(r);pool.push(r)
 if(above90(live.w,live.n)){
 const item={...key,day,close,...targets(close,category),through:next(day,h),valWins:val.w,valN:val.n,threshold:+(close*(1+d*t)).toFixed(6),wins:live.w,n:live.n,active,...split}
 watch.push(item)
 if(active)alerts.push(item)
 }
 }}
 // Rank only on pre-2026 evidence. Smoothed rate penalizes rare signals.
 const rank=r=>(r.valWins+1)/(r.valN+4)
 const best=pool.filter(r=>r.valN>=10).sort((a,b)=>rank(b)-rank(a))[0]
 if(best)best.selected=true
 snapshot.push({symbol,category,day,...Object.fromEntries(Object.entries(rates()).map(([k,v])=>[k,best?.[k]??v])),close,through:next(day,h),bullAbove:+(close*(1+t)).toFixed(6),bearBelow:+(close*(1-t)).toFixed(6),method:best?.method||'',selectedDirection:best?.direction||'',forecast:best?.active?best.direction:'abstain',wins:best?.testWins||0,n:best?.testN||0,signals:pool.filter(r=>r.active).map(r=>r.direction+' '+r.method).join(' | ')})
 }}
 return {audit,shadow,stats,events,watch,snapshot,alerts}
}
async function main(){
 // A catch-up research run cannot replace live evidence or publish forecasts.
 const categories=isolated?['C15','D']:monitorCategories
 const options=isolated?{categories,challengers:false}:{}
 if(isolated)fs.mkdirSync(output,{recursive:true})
 const coverage=fs.existsSync('coverage.json')?JSON.parse(read('coverage.json')):{}
 const screen=universe(day)
 const {all,symbols,requested,closes,volumes}=screen
 const inactive=new Set(screen.inactive)
 const {audit,shadow,stats,events,watch,snapshot,alerts}=symbols.length>=1000?
  await require('./parallel-scan.cjs').run(symbols,coverage,day,false,options):evaluate(symbols,coverage,options)
 if(latest()!==day||audit.length!==symbols.length||audit.some((r,i)=>r.symbol!==symbols[i]))throw Error('Scan date or symbol order changed')
 if(snapshot.some(r=>r.close!==closes.get(r.symbol)))throw Error('Close changed during scan')
 const bySymbol=new Map(audit.map(r=>[r.symbol,r]))
 const records=all.map(symbol=>{
  const meta=coverage[symbol],close=closes.get(symbol)
  const status=inactive.has(symbol)?'unlisted':close===undefined?'excluded':close<=minimum?'price':'volume'
  const row=bySymbol.get(symbol)||{symbol,status,first:meta?.first||'',last:meta?.last||'',rows:meta?.rows||0,
   reason:status==='unlisted'?'No current option listing':status==='excluded'?'No valid daily bar for '+day:
    status==='volume'?'Volume at or below '+minimumVolume:'Close at or below $'+minimum}
  return {...row,close:close??''}
 })
 csv('universe.csv',records,'symbol,status,first,last,rows,reason,close')
 csv('screen.csv',records.map(r=>({symbol:r.symbol,day,optionable:!inactive.has(r.symbol),
  close:r.close,volume:volumes.get(r.symbol)??'',status:r.status,reason:r.reason})))
 const excluded=records.filter(x=>x.status==='excluded')
 csv('challengers.csv',shadow,'symbol,category,step,floor,direction,recentWins,recentN,forwardWins,forwardN,active,leader')
 csv('scores.csv',stats,'symbol,category,method,direction,valWins,valN,valPct,testWins,testN,testPct,monitorWins,monitorN,active,selected,directionN,bullFirstPct,bearFirstPct,bothSameDayPct,neitherPct')
 csv('snapshot.csv',snapshot,'symbol,category,day,directionN,bullFirstPct,bearFirstPct,bothSameDayPct,neitherPct,close,through,bullAbove,bearBelow,method,selectedDirection,forecast,wins,n,signals')
 if(events.length)csv('events.csv',events);else write('events.csv','symbol,category,method,direction,date,close,through,firstHit,extremePct,firstSide,hintHit\n')
 watch.sort((a,b)=>b.n-a.n)
 alerts.sort((a,b)=>b.n-a.n)
 for(const [name,items] of [['watch',watch],['alerts',alerts]]){
   if(items.length)csv(name+'.csv',items)
   else write(name+'.csv','symbol,category,method,direction,day,close,bullAbove,bearBelow,through,valWins,valN,threshold,wins,n,active,directionN,bullFirstPct,bearFirstPct,bothSameDayPct,neitherPct\n')
 }
 const summary=categories.map(category=>{
   const picks=stats.filter(r=>r.selected&&r.category===category)
   const n=picks.reduce((a,r)=>a+r.testN,0),hits=picks.reduce((a,r)=>a+r.testWins,0)
   const subset=watch.filter(x=>x.category===category)
   return {category,selected:picks.length,hits,n,pct:n?+(100*hits/n).toFixed(2):null,watch:subset.length,perfect:subset.filter(x=>x.wins===x.n).length,maxN:Math.max(0,...subset.map(x=>x.n)),alerts:subset.filter(x=>x.active).length}
 })
 const priceScreen=screenSummary(screen)
 const report={day,requested,priceScreen,scanned:snapshot.length/categories.length,excluded,summary,alerts}
 const result={...report,watch,snapshot,leaders:shadow.filter(x=>x.leader)}
 if(isolated){report.researchOnly=true;result.researchOnly=true}
 write('latest.json',JSON.stringify(result,null,2))
 write('summary.json',JSON.stringify(report,null,2))
 if(!isolated){
  fs.mkdirSync('history',{recursive:true})
  const id=require('node:crypto').createHash('sha256').update(JSON.stringify([categories,priceScreen,records])).digest('hex').slice(0,12)
  const path='history/'+day+'-'+id+'.json'
  if(!fs.existsSync(path))write(path,JSON.stringify(result,null,2))
 }
 console.log(JSON.stringify({day,priceScreen,scanned:report.scanned,excluded:excluded.length,summary}))
 if(!snapshot.length&&requested)throw Error('No valid history. See universe.csv')
}

if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1})

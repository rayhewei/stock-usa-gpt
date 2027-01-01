'use strict'
;(()=>{
const $=id=>document.getElementById(id)
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const shapes={
 refresh:'<path d="M20 10a8 8 0 0 0-14-4L3 9m0-6v6h6M4 14a8 8 0 0 0 14 4l3-3m0 6v-6h-6"/>',
 info:'<circle cx="12" cy="12" r="9"/><path d="M12 16v-5m0-3v-.1"/>',
 check:'<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
 alert:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5m0 4v.1"/>',
 clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
 calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18"/>',
 left:'<path d="m15 6-6 6 6 6"/>',right:'<path d="m9 6 6 6-6 6"/>',chev:'<path d="m6 9 6 6 6-6"/>',
 up:'<path d="M5 18 18 5H8m10 0v10"/>',down:'<path d="m5 6 13 13H8m10 0V9"/>',
 screen:'<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M7 16v-4m5 4V7m5 9V9"/>',
 wave:'<path d="M2 12h5l3-9 4 18 3-9h5"/>',
 bell:'<path d="M6 9a6 6 0 0 1 12 0c0 4 1 5 2 7a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1c1-2 2-3 2-7m4 11a2.5 2.5 0 0 0 4 0"/>',
 search:'<circle cx="10.5" cy="10.5" r="6.8"/><path d="m16 16 5 5"/>',
 export:'<path d="M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
 close:'<path d="M6 6l12 12M6 18 18 6"/>',
 send:'<path d="m21 3-7 18-4-8-8-4 19-6Zm0 0L10 13"/>'
}
const icon=name=>'<svg class="glyph" viewBox="0 0 24 24" aria-hidden="true">'+shapes[name]+'</svg>'
const format=(day,opts={})=>new Date(day+'T12:00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC',...opts})
const et=iso=>new Date(iso).toLocaleString('en-US',{timeZone:'America/New_York',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})+' ET'
const price=n=>Number.isFinite(n)?'$'+n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:8}):'—'
const num=n=>Number.isFinite(n)?n.toLocaleString('en-US'):'—'
const pct=n=>Number.isFinite(n)?+n.toFixed(2)+'%':'—'
const rate=m=>m?.completed?100*m.hits/m.completed:null
const count=(a,p)=>a.filter(p).length
const cap=s=>s==='either'?'Either direction':s==='bull'?'Bullish':s==='bear'?'Bearish':'—'
// Translate stored evidence only at the display boundary, including historical
// sessions. A method source named C still identifies the V1-C research agent.
const viewRow=r=>{
 const key=r.evidenceCategory??r.category
 if(key==='C'||key==='C15')return {...r,evidenceCategory:key,category:key==='C'?'X':'C'}
 return r
}
const inclusive=c=>c==='C'||c==='D'
const twoSided=c=>c==='X'||c==='D'
function viewIndex(index){
 return {...index,days:index.days.map(day=>({...day,
  five:day.five?{...day.five,X:day.five.X??day.five.C,C:day.five.C15}:day.five,
  signals:{...day.signals,rows:day.signals.rows.map(viewRow)}
 }))}
}
const cats={A:'11% · 5d',B:'15% · 10d',C:'≥50% · 15d',D:'±50% · 15d',X:'±15% · 5d'}
const descriptions={
 A:'Over 11% in the predicted direction within 5 trading sessions.',
 B:'Over 15% in the predicted direction within 10 trading sessions.',
 C:'At least 50% up for a bullish call or 50% down for a bearish call within 15 trading sessions.',
 D:'At least 50% in either direction within 15 trading sessions.',
 X:'Over 15% in either direction within 5 trading sessions.'
}
const categoryNames=Object.keys(cats)
const lacksCoverage=(d,c)=>inclusive(c)&&!Number.isFinite(d.five?.[c])&&!d.signals.rows.some(r=>r.category===c)
const levels=['Legacy','Level 1','Level 2'], fullLevels=['Legacy alert','Historical opportunity','Forward validated']
const sampleNames={five:'5+ historical',all:'All historical',forward:'Forward above 90%',validated:'Forward validated',additional:'Additional V1-T',added:'New since prior close'}
const rank=(a,b)=>b.completed-a.completed||rate(b)-rate(a)||a.method.localeCompare(b.method)
const tag=c=>'<span class="category '+c+'" title="'+descriptions[c]+'">'+c+'</span>'
const category=c=>tag(c)+'<span class="cat-label">'+cats[c]+'</span>'
const pill=s=>s===true?'<span class="pill">'+icon('check')+'Delivered</span>':s===false?'<span class="pill miss">'+icon('alert')+'Not sent</span>':'<span class="pill unknown">'+icon('clock')+'Unknown</span>'
const deliveryText=r=>r.delivered===true?'Delivered':r.delivered===false?'Not sent':'Unknown'
const stateName=s=>({pending:'Pending',win:'Hit',loss:'Miss',missing:'Missing prices'}[s]||'—')
const methodName=m=>esc(m.method.replace(/([a-z])([A-Z])/g,'$1 $2'))
const score=m=>m?.completed?'<span class="strong">'+pct(rate(m))+'</span><span class="fraction">'+m.hits+'/'+m.completed+'</span>':'—'
const action=(doit,label,buttonClass='',extra='')=>'<button class="'+buttonClass+'" data-do="'+doit+'" '+extra+'>'+label+'</button>'
const ib=(code,shape,label,disabled=false)=>action(code,icon(shape),'icon','title="'+label+'" aria-label="'+label+'"'+(disabled?' disabled':''))
function field(id,label,options,value,prefix=''){
 return '<div class="field">'+prefix+'<select id="'+id+'" aria-label="'+label+'">'+options.map(([v,k])=>'<option value="'+esc(v)+'" '+(String(v)===String(value)?'selected':'')+'>'+esc(k)+'</option>').join('')+'</select>'+icon('chev')+'</div>'
}
let manifest,current=null,tab='signals',view='daily',follow=true,loading=false,panelDay=null,rows=[],revision='',result=[],page=0,sort='',desc=false,timeout
const blank=()=>({q:'',category:'all',level:'any',delivery:'any',sample:'five'})
let filters=blank()
const size=25
$('refresh').innerHTML=icon('refresh')
$('help').innerHTML=icon('info')
function toast(text){
 clearTimeout(timeout);$('toast').hidden=false;$('toast').textContent=text
 timeout=setTimeout(()=>$('toast').hidden=true,2800)
}
function load(name){
 return new Promise((resolve,reject)=>{
  const script=document.createElement('script')
  script.src='work/'+name+'.js?v='+Date.now()
  script.onload=()=>{script.remove();resolve()}
  script.onerror=()=>{script.remove();reject(Error('Data file unavailable'))}
  document.head.append(script)
 })
}
async function update(manual=false){
 if(loading)return
 loading=true
 $('refresh').classList.add('busy')
 try{
  await load('manifest')
  const next=window.__STOCK_DAYS__
  if(next?.version!==1||!next.days?.length)throw Error('No dated records')
  const changed=manifest?.generatedAt!==next.generatedAt
  manifest=viewIndex(next)
  if(changed||manual){
   const oldDate=current?.day
   current=(!follow&&manifest.days.find(d=>d.day===oldDate))||manifest.days.at(-1)
   if(oldDate!==current.day){reset();$('detail').close()}
   if(view==='daily'&&tab==='qualified'&&(current.revision!==revision||current.day!==panelDay))await loadPanel()
   render()
  }
  syncStatus()
  if(manual)toast(changed?'Latest snapshot loaded':'Already up to date')
 }catch(e){
  $('warning').textContent='Could not load the local data. Keep this HTML file together with its dashboard folder. V1-H will try again on its next cycle.'
  $('sync').textContent='Data unavailable';$('sync').parentElement.classList.add('stale')
 }finally{loading=false;$('refresh').classList.remove('busy')}
}
function syncStatus(){
 const stale=Date.now()-Date.parse(manifest.generatedAt)>50*60000
 $('sync').textContent=stale?'Last saved data':'Auto-refresh'
 $('sync').parentElement.classList.toggle('stale',stale)
}
let request=0,loadingRows=false,loadProblem=false
async function loadPanel(){
 const id=++request,d=current
 if(d.day===panelDay&&d.revision===revision){loadingRows=false;return}
 loadingRows=true;loadProblem=false
 try{
  if(!d.revision){rows=[];panelDay=d.day;revision=null;return}
  await load('sessions/'+d.day)
  if(id!==request)return
  const pack=window.__STOCK_PANEL__
  if(pack.day!==d.day||pack.rev!==d.revision)throw Error('Mismatched close')
  const bytes=Uint8Array.from(atob(pack.data),c=>c.charCodeAt(0))
  const text=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text()
  if(id!==request)return
  rows=JSON.parse(text).map(viewRow)
  panelDay=d.day;revision=pack.rev
 }catch{
  if(id===request){rows=[];panelDay=null;revision='';loadProblem=true}
 }finally{if(id===request)loadingRows=false}
}
function reset(){
 filters=blank();page=0;sort='';desc=false
}
async function navigate(day,mode,which,overrides={}){
 current=manifest.days.find(d=>d.day===day)||manifest.days.at(-1)
 follow=current.day===manifest.days.at(-1).day;view=mode;tab=which
 reset();Object.assign(filters,overrides)
 if(view==='daily'&&tab==='qualified'){
  const wait=loadPanel()
  render();await wait
 }
 render()
}
function stats(d){
 const s=d.signals,a=s.rows.filter(r=>r.approved===true)
 const approved=s.auditAvailable||a.length?a.length:null
 const delivered=s.rows.filter(r=>r.delivered===true)
 const sent=s.coverage!=='unavailable'||delivered.length?delivered.length:null
 const skipped=count(a,r=>r.delivered===false),matched=count(a,r=>r.delivered===true)
 const rate=approved&&matched+skipped===approved&&delivered.length===matched?matched/approved:null
 return {approved,sent,skipped,rate,l1:count(a,r=>r.level===1),l2:count(a,r=>r.level===2),unknown:count(a,r=>r.delivered===null)}
}
function metrics(d){
 const v=stats(d),n=d.five
 const peak=n&&Math.max(1,...categoryNames.map(c=>n[c]??0))
 const bars=n?'<div class="bar-stack" title="Unique qualified tickers by category. A dash means the study is unavailable for this close.">'+categoryNames.map(c=>
  '<div>'+c+'<i><span style="width:'+100*(n[c]??0)/peak+'%"></span></i><b>'+num(n[c])+'</b></div>').join('')+'</div>':''
 const ring=v.rate===null?'':'<div class="ring" aria-label="Confirmed delivery rate"><svg viewBox="0 0 80 80"><circle cx="40" cy="40" r="34" fill="none" stroke="#e8efef" stroke-width="8"/><circle cx="40" cy="40" r="34" fill="none" stroke="#0d997c" stroke-width="8" pathLength="100" stroke-dasharray="'+v.rate*100+' 100" stroke-linecap="round"/></svg><b>'+Math.round(v.rate*100)+'%</b></div>'
 const card=(code,shape,label,amount,note,graphic,cls='')=>action(code,
  '<div><div class="card-label">'+icon(shape)+label+'</div><div class="kpi">'+amount+'</div><small>'+note+'</small></div>'+graphic,'card '+cls)
 $('metrics').innerHTML=card('five','screen','Qualified tickers',num(n?.total),'&gt;90% accuracy · 5+ predictions',bars,'dark')+
  card('approved','wave','Approved signals',num(v.approved),v.approved===null?'No approval audit':v.l1+' Level 1 &nbsp;·&nbsp; '+v.l2+' Level 2','<span class="svgmark">'+icon('bell')+'</span>')+
  card('sent','send','Slack delivered',num(v.sent)+(v.rate===null?'':'<em>/ '+v.approved+'</em>'),v.sent===null?'No delivery evidence':v.skipped?v.skipped+' approved but not sent':v.unknown?v.unknown+' unconfirmed':d.signals.coverage==='partial'?'Partial delivery history':'Confirmed signals',ring)
}
function render(){
 if(!current)return
 const daily=view==='daily',d=current,days=manifest.days,i=days.indexOf(d)
 $('title').textContent=daily?'Signal dashboard':'Session history'
 $('stamp').innerHTML=(daily?'<span>US market close</span><span>'+esc(d.scope)+'</span>':'<span>'+days.length+' trading sessions</span>')+'<span>Updated '+et(manifest.generatedAt)+'</span>'
 for(const name of ['history','daily']){
  if(view===name)$(name).setAttribute('aria-current','page')
  else $(name).removeAttribute('aria-current')
 }
 $('calendar').innerHTML=daily?(!follow?action('latest','Latest','btn'):'')+'<div class="date">'+ib('prev','left','Previous session',!i)+field('date','Trading date',[...days].reverse().map(d=>[d.day,format(d.day)]),d.day,icon('calendar'))+ib('next','right','Next session',i===days.length-1)+'</div>':action('latest','Latest session '+icon('right'),'btn')
 $('warning').textContent=manifest.warnings.length?'Some sources could not refresh. Open Data & definitions for details.':daily&&d.day<manifest.asOf&&follow?'Waiting for the '+format(manifest.asOf)+' close reports. Showing the last saved session.':''
 $('metrics').hidden=!daily
 $('panel').hidden=false
 if(daily)metrics(d)
 controls()
 list()
}

function controls(){
 const d=current,signals=tab==='signals'
 if(view==='history'){
  $('tools').innerHTML='<div class="tools"><b>Saved US closes</b>'+action('export',icon('export')+'Export CSV','btn')+'</div>'
  return
 }
 function mode(code,name,n){return action(code,name+' <span class="badge">'+num(n)+'</span>',tab===code?'selected':'','aria-pressed="'+(tab===code)+'"')}
 const samples=Object.keys(sampleNames).filter(k=>k!=='added'||d.changes).filter(k=>k!=='additional'||d.complete)
 const filters2=signals?field('level','Notification level',[['any','All levels'],['1','Level 1'],['2','Level 2'],...(d.signals.rows.some(r=>!r.level)?[['0','Legacy']]:[])],filters.level)+
  field('delivery','Slack delivery',[['any','All statuses'],['yes','Delivered'],['no','Not sent'],['unknown','Unknown']],filters.delivery):
  field('sample','Qualification evidence',samples.map(k=>[k,sampleNames[k]]),filters.sample)
 const statusHint=signals?'One row per signal':'One row per ticker'
 const label=signals?(d.signals.rows.length?'Search ticker':'Search signals'):'Search ticker'
 const segments=['all',...categoryNames].map(c=>action('category',c==='all'?'All categories':c,filters.category===c?'active':'','data-cat="'+c+'" aria-pressed="'+(filters.category===c)+'" title="'+(descriptions[c]||'All categories')+'"')).join('')
 $('tools').innerHTML='<div class="tools"><div class="tabs">'+mode('signals','Slack signals',d.signals.rows.length||((d.signals.coverage==='unavailable'&&!d.signals.auditAvailable)?null:0))+
   mode('qualified','Qualified tickers',d.five?.total)+'</div><div class="group"><label class="search">'+icon('search')+'<input type="search" id="query" aria-label="Search by ticker" autocomplete="off" placeholder="'+label+'" value="'+esc(filters.q)+'"></label>'+action('export',icon('export')+'Export CSV','btn')+'</div></div>'+
   '<div class="filters"><div class="segments" role="group" aria-label="Categories">'+segments+'</div>'+filters2+'<span id="hint" class="end">'+statusHint+'</span></div>'
}
function universe(d){
 const matches=r=>(filters.category==='all'||r.category===filters.category)&&r.ticker.includes(filters.q.toUpperCase().trim())
 if(view==='history')return [...manifest.days].reverse().map(d=>({...d,...stats(d),ticker:d.day}))
 if(tab==='signals')return d.signals.rows.filter(r=>matches(r)&&(filters.level==='any'||r.level===+filters.level)&&
   (filters.delivery==='any'||filters.delivery===(r.delivered===true?'yes':r.delivered===false?'no':'unknown'))).map(r=>{
    const ordered=[...r.methods].sort(rank)
    return {...r,best:ordered.find(m=>issued(r,m))||ordered[0]}
   })
 if(loadingRows||panelDay!==d.day)return []
 const grouped=new Map(), sample=filters.sample, forward=sample==='forward'||sample==='validated'
 for(const r of rows){
  if(!matches(r)||sample==='added'&&!d.changes?.added.includes(r.ticker)||sample==='additional'&&!r.additional)continue
  const selected=(forward?r.forward:r.methods).filter(m=>rate(m)>90&&
   (forward?(sample==='forward'||m.validated):sample==='all'||m.completed>=5))
  if(!selected.length)continue
  if(!grouped.has(r.ticker))grouped.set(r.ticker,{ticker:r.ticker,close:r.close,methods:[],cats:[],forward})
  const t=grouped.get(r.ticker)
  t.cats.push(r.category)
  for(const m of selected)t.methods.push({...m,category:r.category})
 }
 return [...grouped.values()].map(t=>{
  t.methods.sort(rank)
  return {...t,category:t.cats.sort().join(''),best:t.methods[0]}
 }).sort((a,b)=>rank(a.best,b.best)||a.ticker.localeCompare(b.ticker))
}
const hasSides=m=>m?.completed>0&&[m.bullPct,m.bearPct].every(x=>Number.isFinite(x)&&x>=0&&x<=100)
const sideFacts=m=>[['Bullish first',pct(m.bullPct)],['Bearish first',pct(m.bearPct)],['Both same day',pct(m.bothPct)],['Neither',pct(m.neitherPct)]]
function firstMoves(m){
 if(!hasSides(m))return 'First-move data unavailable'
 return sideFacts(m).map(pair=>pair.join(' ')).join(' · ')
}
function direction(m,c=m?.category){
 if(!twoSided(c)&&m?.direction!=='either')return '<span class="'+(m?.direction==='bull'?'up':'down')+'">'+icon(m?.direction==='bull'?'up':'down')+' '+cap(m?.direction)+'</span>'
 if(!hasSides(m))return '<span class="sub">First move unavailable</span>'
 return '<div class="direction" title="'+firstMoves(m)+'">'+
  '<div class="numline up">Bullish <b>'+pct(m.bullPct)+'</b></div>'+
  '<div class="numline down">Bearish <b>'+pct(m.bearPct)+'</b></div>'+
  '<div class="stack" aria-hidden="true"><i style="width:'+m.bullPct+'%"></i><i style="width:'+m.bearPct+'%"></i></div></div>'
}
function signalMethods(r){
 const sent=twoSided(r.category)?r.methods.filter(m=>issued(r,m)).sort(rank):[]
 return sent.length?sent:[r.best]
}
function signalCell(r,render){
 const methods=signalMethods(r)
 if(methods.length===1)return render(methods[0])
 return methods.map(m=>'<div class="signal-method"><span class="sub">'+methodName(m)+'</span>'+render(m)+'</div>').join('')
}
function targets(r){
 const exact=inclusive(r.category)
 return (r.upper!=null?'<span class="target up">'+icon('up')+(exact?'≥ ':'')+price(r.upper)+'</span>':'')+(r.lower!=null?'<span class="target down">'+icon('down')+(exact?'≤ ':'')+price(r.lower)+'</span>':'')
}
const signalCols=[['ticker','Ticker'],['category','Category'],['close','Close'],['targets','Targets'],['direction','First move'],['accuracy','Accuracy'],['level','Level'],['delivery','Slack status']]
const qualCols=[['ticker','Ticker'],['category','Categories'],['close','Close'],['method','Representative method'],['direction','Direction'],['count','Hits / total'],['accuracy','Accuracy'],['methods','Records']]
const historyCols=[['day','Market close'],['scope','Sources'],['qualified','Qualified'],['delta','Change'],['approved','Approved'],['sent','Delivered'],['missed','Not sent'],['coverage','Receipts']]
const rowStart=r=>'<td class="cell-name"><button class="ticker" data-do="row">'+esc(r.ticker)+'</button>'+
 (tab==='signals'&&r.delivered?action('row','View hit moves','hit-link link','aria-label="View hit moves for '+esc(r.ticker)+' in Category '+esc(r.category)+'"'):'')+'</td>'
const td=(label,value,cls='')=>'<td data-title="'+label+'" class="'+cls+'">'+value+'</td>'
function tableRow(r){
 if(view==='history'){
  const delta=r.changes?r.changes.added.length-r.changes.removed.length:null
  const deltaText=delta==null?'—':(delta>0?'+':'')+delta
  return '<td class="cell-name"><button data-do="row" class="ticker">'+format(r.day)+'</button></td>'+td('Sources',esc(r.scope))+td('Qualified',num(r.five?.total),'strong')+
   td('Change',deltaText,delta>0?'up':delta<0?'down':'muted')+td('Approved',num(r.approved))+td('Delivered',num(r.sent))+td('Not sent',r.approved==null||r.unknown?'—':num(r.skipped))+
   '<td class="cell-state">'+(r.signals.coverage==='observed'?'<span class="pill">Verified</span>':'<span class="pill unknown">'+(r.signals.coverage==='partial'?'Partial':'Unavailable')+'</span>')+'</td>'
 }
 const m=r.best
 if(tab==='signals')return rowStart(r)+td('Category',category(r.category))+td('Close',price(r.close),'strong')+
  td('Targets',targets(r))+td('First move',signalCell(r,x=>direction(x,r.category)))+td('Accuracy',signalCell(r,score))+
  td('Notification','<span class="lvl '+(r.level===2?'validated':'')+'">'+levels[r.level]+'</span>')+'<td class="cell-state">'+pill(r.delivered)+'</td>'
 return rowStart(r)+'<td class="cell-state">'+r.cats.map(tag).join(' ')+'</td>'+td('Close',price(r.close),'strong')+
  td('Representative method',methodName(m)+'<span class="sub">'+esc(m.source)+' · Category '+m.category+'</span>')+
  td('Direction',cap(m.direction))+td('Hits / total',m.hits+' / '+m.completed)+td('Accuracy','<b>'+pct(rate(m))+'</b>')+td('Records',num(r.methods.length))
}
function value(r,k){
 switch(k){
  case 'accuracy':return rate(r.best)
  case 'count':return r.best.completed
  case 'methods':return r.methods.length
  case 'method':return r.best.method
  case 'targets':return r.upper??r.lower
  case 'delivery':return deliveryText(r)
  case 'direction':return r.best?.bullPct??r.best?.direction
  case 'qualified':return r.five?.total
  case 'coverage':return r.signals.coverage
  case 'delta':return r.changes?r.changes.added.length-r.changes.removed.length:null
  case 'missed':return r.approved==null?null:r.skipped
  default:return r[k]
 }
}
function list(){
 const hist=view==='history',signal=!hist&&tab==='signals',d=current
 const cols=hist?historyCols:signal?signalCols:qualCols
 result=universe(d)
 if(sort)result.sort((a,b)=>{
  const x=value(a,sort),y=value(b,sort)
  if(x==null||y==null)return Number(x==null)-Number(y==null)
  return (desc?-1:1)*(typeof x==='number'&&typeof y==='number'?x-y:String(x).localeCompare(String(y)))
 })
 const total=result.length,first=page*size
 if(first>=total&&page){page=0;return list()}
 const shown=result.slice(first,first+size)
 const table='<div class="scroller"><table aria-label="'+(hist?'Daily history':signal?'Slack signals':'Qualified tickers')+'"><thead><tr>'+cols.map(([k,l])=>
  '<th scope="col"'+(sort===k?' aria-sort="'+(desc?'descending':'ascending')+'"':'')+'>'+action('sort',l+'<span class="sort">'+(sort===k?desc?'↓':'↑':'↕')+'</span>','','data-sort="'+k+'"')+'</th>').join('')+'<th aria-label="Details" class="arrow-col"></th></tr></thead><tbody>'+
  shown.map((r,i)=>'<tr data-index="'+(i+first)+'">'+tableRow(r)+'<td class="arrow-col">'+icon('right')+'</td></tr>').join('')+'</tbody></table></div>'
 const nav=total>size?'<div class="group">'+ib('back','left','Previous page',!page)+'Page '+(page+1)+' of '+Math.ceil(total/size)+ib('more','right','Next page',first+size>=total)+'</div>':''
 const pagination='<div class="pagination"><span>Showing '+(first+1)+'–'+(first+shown.length)+' of '+num(total)+' '+(hist?'sessions':signal?'signals':'tickers')+'</span>'+nav+'</div>'
 let headline='No matching '+(signal?'signals':'tickers'),msg='Change your search or filters to see more records.'
 if(!hist&&lacksCoverage(d,filters.category)){
  headline='Category '+filters.category+' unavailable for this close'
  msg='Select another date to see category records.'
 }else if(signal&&!d.signals.rows.length){
  headline=d.signals.coverage==='unavailable'?'Slack history unavailable':'No confirmed signals'
  msg=d.signals.coverage==='observed'?'No deliveries were recorded for this close.':'There is no complete delivery record for this close.'
 }else if(!hist&&!signal){
  if(loadingRows){headline='Loading methods…';msg=''}
  else if(loadProblem||!d.revision){headline='Qualification records unavailable';msg='Check the local files or refresh after the next research cycle.'}
  else if(['validated','forward'].includes(filters.sample)&&!d.completeForward){headline='Forward evidence incomplete';msg='The selected date has limited forward records.'}
  else if(filters.sample==='validated'&&!d.validated?.total){headline='No forward-validated tickers';msg='No recorded method passed all forward validation checks for this close.'}
 }
 $('list').innerHTML=total?table+pagination:'<div class="empty"><b>'+headline+'</b>'+msg+'</div>'
 $('panel').querySelector('[data-do="export"]').disabled=!total
 if(!hist){
  const hint=$('hint')
  const dirty=filters.q||filters.category!=='all'||filters.level!=='any'||filters.delivery!=='any'||filters.sample!=='five'
  const dues=new Set(result.map(r=>r.due))
  hint.innerHTML=(dirty?action('reset','Reset filters','link'):'')+(signal&&dues.size===1?'Through '+format([...dues][0]):num(total)+' '+(signal?'signals':'tickers'))
 }
 $('caption').textContent=hist?'Five or more completed historical predictions. Changes compare adjacent sessions with matching research coverage.':signal?
  'For D and X, bullish and bearish show how often each target was reached first in past predictions. Gray covers same-day ties and misses. Open a signal for details.':
  'One method above 90% qualifies. The table shows the largest qualifying sample per ticker. Open a ticker for all method records.'
}

function show(title,html){
 $('content').innerHTML='<div class="detail-title"><h2 id="detailTitle">'+esc(title)+'</h2>'+ib('close','close','Close details')+'</div>'+html
 $('content').parentElement.scrollTop=0
 if(!$('detail').open)$('detail').showModal()
}
function facts(entries){
 return '<div class="facts">'+entries.map(([k,v])=>'<div><small>'+esc(k)+'</small><b>'+esc(v)+'</b></div>').join('')+'</div>'
}
function methodLine(m){
 const details=[m.source?.length===1?'V1-'+m.source:m.source,m.category?'Category '+m.category:'',cap(m.direction),m.hint&&m.hint!==m.direction?cap(m.hint)+' hint':'',m.validated?'Validated':''].filter(Boolean).join(' · ')
 return '<div class="method"><div><strong>'+methodName(m)+'</strong><span class="sub">'+esc(details)+'</span>'+
  (twoSided(m.category)&&(hasSides(m)||m.category==='D'||m.basis)?'<span class="sub first-moves">'+firstMoves(m)+'</span>':'')+
  (m.policy?'<small title="'+esc(m.policy)+'">Policy '+esc(m.policy.slice(0,10))+'</small>':'')+'</div><div><b>'+pct(rate(m))+'</b><span class="sub">'+m.hits+' / '+m.completed+' hits</span>'+
  (m.basis?'<small>'+(m.basis==='forward'?'Forward':'Historical')+'</small>':'')+'</div></div>'
}
// Move fields belong to one verified method and one evidence period. The
// signal's own outcome is separate from what was known when it was sent.
const signed=n=>(n>0?'+':'')+n.toFixed(2)+'%'
const changes=h=>['high','low'].filter(k=>Number.isFinite(h[k+'Pct'])).map(k=>({
 kind:k,value:h[k+'Pct'],day:h[k+'Date']
}))
const issued=(r,m)=>r.delivered===true&&(m.delivered===true||m.delivered===undefined)
function periods(m){
 const f=m.basis==='forward'
 const forward={phase:'forward',label:'Forward hits',moves:m.forwardMoves,hits:f?m.hits:m.forwardHits,total:f?m.completed:m.forwardCompleted}
 return f?[forward]:[forward,{phase:'historical',label:'Historical hits',moves:m.historyMoves,hits:m.hits,total:m.completed}]
}
const hitTime=d=>'<time datetime="'+esc(d)+'">'+format(d)+'</time>'
function hitRow(h){
 const extremes=changes(h).map(({kind,value,day})=>'<span><b class="hit-pct '+(kind==='high'?'up':'down')+'">'+signed(value)+'</b>'+
  '<small>'+hitTime(day)+'</small></span>').join('')
 return '<li class="hit-row"><div>'+hitTime(h.origin)+'<small>Close '+price(h.base)+'</small></div>'+
  '<div>'+hitTime(h.first)+'<small>End '+hitTime(h.due)+'</small></div><div class="hit-changes">'+extremes+'</div></li>'
}
function hitList({phase,label,moves,hits,total}){
 const known=Number.isInteger(hits)&&Number.isInteger(total)
 const count=known&&total?' · '+hits+' of '+total+' predictions':''
 const n=moves?.length||0
 if(!n){
  const text=known&&total===0?'No completed predictions at issue.':
   (known?hits===0:Array.isArray(moves))?'No hits.':'Individual price moves unavailable.'
  return '<p class="hit-note"><b>'+label+count+'</b> &nbsp;'+text+'</p>'
 }
 return '<details open class="hit-list" data-phase="'+phase+'"><summary>'+label+count+'</summary>'+
  (known&&n<hits?'<p class="hit-note">Verified prices for '+n+' of '+hits+' hits.</p>':'')+
  '<div class="hit-head"><span>Forecast close</span><span>First hit</span><span>Stock move</span></div>'+
  '<ol>'+[...moves].sort((a,b)=>b.origin.localeCompare(a.origin)).map(hitRow).join('')+'</ol></details>'
}
function hitEvidence(r){
 const hasData=(r.status==='win'&&r.outcomeMove)||r.methods.some(m=>issued(r,m)&&periods(m).some(s=>s.moves?.length))
 const outcome=r.status==='win'?hitList({phase:'outcome',label:'This signal',moves:r.outcomeMove?[r.outcomeMove]:undefined}):''
 return '<div class="hit-title"><h3 tabindex="-1">Stock price moves</h3>'+(hasData?action('export-hits',icon('export')+'Export hits','btn'):'')+'</div>'+
  '<p>Changes run from the forecast close to the high or low that reached a target. The extreme can come after the first hit. Each method includes only predictions completed by the signal date.</p>'+
  outcome+r.methods.map(m=>'<section class="hit-method">'+methodLine({basis:'historical',...m,category:r.category})+
   (issued(r,m)?periods(m).map(hitList).join(''):m.delivered===false?'<p>The Slack message omitted this method.</p>':'<p>Delivery unconfirmed for this method.</p>')+
   '</section>').join('')
}
let openSignal
function openRow(r){
 if(view==='history'){navigate(r.day,'daily',r.signals.rows.length?'signals':'qualified');return}
 if(tab==='qualified'){
  const detail=rows.filter(x=>x.ticker===r.ticker)
  const records=key=>detail.flatMap(x=>x[key].map(m=>({...m,category:x.category}))).sort(rank)
  const hist=records('methods'),fwd=records('forward')
  show(r.ticker+' · Qualification records','<p>'+format(current.day)+' · Close '+price(r.close)+' · All categories for this ticker</p>'+
   facts([['Historical records',hist.length],['With 5+ predictions',count(hist,m=>m.completed>=5)],['Validated records',count(fwd,m=>m.validated)]])+
   '<p>Each method is scored separately. D and X count either price barrier. First-move percentages use all completed predictions for that method, including same-day ties and misses.</p>'+
   '<h3>Historical accuracy above 90%</h3>'+(hist.map(methodLine).join('')||'<p>No historical record in this screen.</p>')+
   '<h3>Completed forward accuracy above 90%</h3>'+(fwd.map(methodLine).join('')||'<p>No qualifying forward record available.</p>'))
  return
 }
 openSignal=r
 const m=r.best,exact=inclusive(r.category)
 let body='<div class="item">'+pill(r.delivered)+'<b>'+levels[r.level]+' · '+fullLevels[r.level]+'</b></div>'+
  facts([['Close',price(r.close)],[exact?'At or above':'Target above',price(r.upper)],[exact?'At or below':'Target below',price(r.lower)],['Origin',format(r.origin)],['Through',format(r.due)],['Outcome',stateName(r.status)]])+
  '<p>'+descriptions[r.category]+' The thresholds refer to the underlying price.</p>'
 if(r.delivered===false&&r.approved)body+='<p>Approved in the monitor audit. The confirmed Slack message did not include this signal.</p>'
 if(twoSided(r.category))body+='<h3>Which target was reached first?</h3>'+
  '<p>These percentages use all predictions completed by the signal date. When both targets were reached on the same day, their order is unknown.</p>'+
  signalMethods(r).map(x=>'<p><b>'+methodName(x)+'</b> · '+num(x.completed)+' completed '+(x.basis==='forward'?'forward':'historical')+' predictions</p>'+
   (hasSides(x)?'<div class="first-targets">'+facts(sideFacts(x))+'</div>':'<p>First-move data unavailable for this method.</p>')).join('')
 body+=(r.delivered?hitEvidence(r):'<h3>Method evidence</h3>'+r.methods.map(x=>methodLine({...x,category:r.category})+'<p>'+(x.basis==='forward'?'Forward accuracy':'Historical accuracy')+(x.forwardCompleted!=null?' · '+(x.forwardCompleted?x.forwardHits+'/'+x.forwardCompleted+' completed forward hits':'No completed forward outcomes'):'')+'</p>').join(''))+
  '<h3>Source</h3><p>'+esc(r.source)+'</p>'
 show(r.ticker+' · Category '+r.category,body)
}
function help(){
 const d=current
 if(!d){show('Data status','<p>The local dashboard data has not loaded. Check the dashboard folder and the most recent V1-H cycle.</p>');return}
 const notes=[...new Set([...manifest.warnings,...d.notes,...d.signals.notes])]
 const sent=d.signals.rows.filter(r=>r.delivered)
 const done=sent.filter(r=>['win','loss'].includes(r.status))
 show('Data & definitions','<p><b>'+format(d.day)+'</b> · '+esc(d.scope)+' · Slack coverage '+esc(d.signals.coverage)+'</p>'+
  '<p>The page checks for local updates every minute. V1-H refreshes research every 15 minutes while this PC is running. The selected date is the US close.</p>'+
  (d.roster?.minimumVolume?
   '<h3>Optionable US listings</h3><p>Each stock or ETF must close above $'+num(d.roster.minimum)+
   ' and trade more than '+num(d.roster.minimumVolume)+' shares in the same session.</p>'+
   facts([['Full roster',num(d.roster.total)],['Listed options',num(d.roster.optionable)],['Passed both cutoffs',num(d.roster.above)],
    ['At or below price cutoff',num(d.roster.atOrBelow)],['Above price, low volume',num(d.roster.lowVolume)],['Missing daily bars',num(d.roster.missing)]])
   :d.roster?facts([['Roster',num(d.roster.total)],['Close above $9',num(d.roster.above)],['Missing closes',num(d.roster.missing)]]):'')+
  (notes.length?'<ul>'+notes.map(n=>'<li>'+esc(n.replace('The scanner did not cover Category C on this date.','The scanner did not cover Category X on this date.'))+'</li>').join('')+'</ul>':'')+
  '<h3>Qualification</h3><p>One ticker-specific method strictly above 90% qualifies. The default view highlights methods with at least five completed predictions. Select All historical to include smaller samples. Each ticker counts once overall and once per qualifying category.</p>'+
  facts([['Historical >90%',num(d.all?.total)],['Forward >90%',d.completeForward||d.forward?.total?num(d.forward?.total):'—'],['Forward validated',d.completeForward||d.validated?.total?num(d.validated?.total):'—']])+
  '<p>Additional V1-T means a five-prediction record absent from V1-A and V1-S in that category. Research records alone cannot trigger Slack. Small samples and a large number of method searches can inflate historical accuracy.</p>'+
  '<h3>Price targets</h3>'+Object.entries(descriptions).map(([c,text])=>'<p>'+tag(c)+' &nbsp;'+text+'</p>').join('')+
  '<p>Stock highs and lows are measured from the signal close starting in the next session. C and D include an exact 50% move. A dash in the chart means the study was unavailable.</p>'+
  '<h3>Slack delivery</h3><p>Level 1 means historical opportunity. Level 2 means forward validated under the existing live checks. Legacy messages predate these levels. Each delivered line counts once. A missing receipt leaves delivery unknown unless verified independently.</p>'+
  facts([['Settled hits',done.length?count(done,x=>x.status==='win')+' / '+done.length:'—'],['Pending',num(count(sent,x=>x.status==='pending'))],['Missing prices',num(count(sent,x=>x.status==='missing'))]])+
  '<p>Delivery rate measures message coverage. Outcome scoring starts after the original close and waits for the full window.</p>')
}
function moveText(moves){
 if(!Array.isArray(moves))return 'Unavailable'
 return moves.map(h=>h.origin+' to '+h.due+' (close '+price(h.base)+') first hit '+h.first+' '+
  changes(h).map(c=>signed(c.value)+' on '+c.day).join(' / ')).join(' | ')||'No hits'
}
function downloadHits(r){
 const header=['Signal date','Ticker','Category','Level','Direction','Hint','Method','Evidence','Forecast date','Through','Forecast close','First hit','High pct','High date','Low pct','Low date']
 const records=[]
 const add=(h,phase,m)=>records.push([r.origin,r.ticker,r.category,levels[r.level],r.direction,m?.hint,m?.method,phase,
  h.origin,h.due,h.base,h.first,h.highPct,h.highDate,h.lowPct,h.lowDate])
 if(r.status==='win'&&r.outcomeMove)add(r.outcomeMove,'This signal')
 for(const m of r.methods)if(issued(r,m))for(const s of periods(m))for(const h of s.moves||[])add(h,s.phase,m)
 if(records.length)saveCSV(header,records,'hits-'+r.ticker+'-'+r.category+'-'+r.origin)
}
function download(){
 let header,records
 if(view==='history'){
  header=['Close date','Scope','Qualified five plus',...categoryNames,'Forward validated','Approved','Confirmed delivered','Verified not sent','Slack coverage']
  records=result.map(d=>[d.day,d.scope,d.five?.total,...categoryNames.map(c=>d.five?.[c]),d.completeForward?d.validated?.total:null,d.approved,d.sent,d.approved==null||d.unknown?null:d.skipped,d.signals.coverage])
 }else{
  const signals=tab==='signals'
  header=['Close date','Ticker','Category','Close','Direction','Hint','Method','Source','Evidence','Hits','Completed','Accuracy pct','Validated','Policy']
  if(signals)header.push('Level','Approved','Slack status','Through','Upper target','Lower target','Inclusive')
  header.push('Bullish first pct','Bearish first pct','Both same day pct','Neither pct')
  if(signals)header.push('Outcome','Historical hit moves','Forward hit moves','Signal outcome move')
  records=result.flatMap(r=>r.methods.map(m=>{
   const a=[current.day,r.ticker,m.category||r.category,r.close,m.direction,m.hint,m.method,m.source||r.source,m.basis||(r.forward?'forward':'historical'),m.hits,m.completed,rate(m)?.toFixed(4),m.validated,m.policy]
   if(signals)a.push(levels[r.level],m.approved??r.approved,deliveryText(r),r.due,r.upper,r.lower,inclusive(r.category))
   a.push(m.bullPct,m.bearPct,m.bothPct,m.neitherPct)
   if(signals)a.push(r.status,issued(r,m)&&m.basis!=='forward'?moveText(m.historyMoves):'',
    issued(r,m)?moveText(m.forwardMoves):'',r.status==='win'?moveText(r.outcomeMove?[r.outcomeMove]:undefined):'')
   return a
  }))
 }
 saveCSV(header,records,view==='history'?'history':tab+'-'+current.day)
}
function saveCSV(header,records,name){
 const quote=x=>'"'+(Number.isFinite(x)?x:String(x??'').replace(/^[=+@-]/,"'$&").replaceAll('"','""'))+'"'
 const csv=[header,...records].map(row=>row.map(quote).join(',')).join('\r\n')
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'}))
 a.download='StockUSA-'+name+'.csv'
 a.click()
 setTimeout(()=>URL.revokeObjectURL(a.href),3000)
 toast('Exported '+num(records.length)+(records.length===1?' record':' records'))
}
function go(actionName,b){
 if(actionName==='refresh'){update(true);return}
 if(actionName==='status'){help();return}
 if(actionName==='close'){$('detail').close();return}
 if(!current)return
 const d=current.day,days=manifest.days
 switch(actionName){
  case 'approved':case 'signals':navigate(d,'daily','signals');break
  case 'qualified':case 'five':navigate(d,'daily','qualified');break
  case 'sent':navigate(d,'daily','signals',{delivery:'yes'});break
  case 'history':case 'daily':navigate(d,actionName,tab);break
  case 'prev':case 'next':navigate(days[days.indexOf(current)+(actionName==='prev'?-1:1)].day,'daily',tab);break
  case 'latest':navigate(days.at(-1).day,'daily',tab);break
  case 'category':filters.category=b.dataset.cat;page=0;controls();list();break
  case 'reset':reset();controls();list();break
  case 'back':case 'more':page+=actionName==='back'?-1:1;list();$('panel').scrollIntoView({block:'start'});break
  case 'sort':desc=sort===b.dataset.sort?!desc:['accuracy','count','methods','close','day'].includes(b.dataset.sort);sort=b.dataset.sort;page=0;list();break
  case 'export':download();break
  case 'export-hits':if(openSignal?.delivered)downloadHits(openSignal);break
 }
}
document.addEventListener('click',e=>{
 const row=e.target.closest('tr[data-index]')
 if(row){
  openRow(result[+row.dataset.index])
  if(e.target.closest('.hit-link')){
   const title=$('content').querySelector('.hit-title h3')
   title.focus({preventScroll:true})
   title.scrollIntoView({block:'start'})
  }
  return
 }
 const b=e.target.closest('button[data-do]')
 if(b&&!b.disabled)go(b.dataset.do,b)
})
$('detail').addEventListener('click',e=>{if(e.target===$('detail'))$('detail').close()})
document.addEventListener('input',e=>{
 if(e.target.id==='query'){filters.q=e.target.value;page=0;list()}
})
document.addEventListener('change',e=>{
 const {id,value}=e.target
 if(id==='date')navigate(value,'daily',tab)
 if(['delivery','level','sample'].includes(id)){filters[id]=value;page=0;list()}
})
document.addEventListener('visibilitychange',()=>{if(!document.hidden)update()})
setInterval(()=>{if(!document.hidden)update()},60000)
update()
})()

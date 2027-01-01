'use strict'
const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')
const label=id=>'V1-I-'+id.slice(1)
function table(fields,rows){
 const tr=(kind,row)=>'<tr>'+row.map(x=>'<'+kind+'>'+esc(x)+'</'+kind+'>').join('')+'</tr>'
 return '<div class="scroll"><table><thead>'+tr('th',fields)+'</thead><tbody>'+rows.map(row=>tr('td',row)).join('')+'</tbody></table></div>'
}
const pct=v=>v==null?'Pending':(100*v).toFixed(1)+'%'
const digits=v=>v.map(x=>x.toFixed(5))
function render(r){
 const rounds=r.agents.filter(a=>a.current)
 const total=rounds.reduce((n,a)=>n+a.current.selected,0)
 const summary=table(['Specialist','Configuration','Focus','Picks','Total rounds','State'],r.agents.map(a=>
  [label(a.id),a.current?.choice||'—',a.current?.focus||'—',a.current?.selected??'—',a.rounds,a.state]))
 const cards=r.agents.map(a=>{
  const c=a.current,p=c?.proposal
  let out='<article id="'+a.id+'"><h2>'+label(a.id)+' · '+esc(a.name)+'</h2>'
  if(!c)return out+'<p>'+esc(a.error||a.state)+'</p></article>'
  const data=[['Observation',p.observation],['Hypothesis',p.hypothesis],['Rejection criterion',p.falsifier],['Lesson',p.lesson],['Next idea',p.nextIdea],['Question for '+label(c.recipient),p.question]]
  out+='<strong>'+esc(c.choice)+' · Category '+esc(c.focus)+' · '+c.selected+' selections</strong><dl>'+data.map(([k,v])=>'<dt>'+esc(k)+'</dt><dd>'+esc(v)+'</dd>').join('')+'</dl>'
  out+='<h3>Prospective comparison through '+esc(r.day)+'</h3>'+table(['Category','Hits / settled','Precision','Parent','Pending','Missing','Blocks','Paired lift'],a.stats.map(s=>[s.category,s.hits+' / '+s.n,pct(s.precision),pct(s.controlPrecision),s.pending,s.missing,s.blocks,s.lift==null?'Pending':(s.lift*100).toFixed(2)+' pp']))
  out+='<h3>Historical Brier loss</h3>'+table(['Sample',...r.heads],[['Validation',...digits(c.validation)],['Parent validation',...digits(r.baseline)],['Replay',...digits(c.replay)]])
  out+='<p><a href="memory/'+a.id+'.json">Memory and scorecard</a> · <a href="rounds/'+r.day+'/'+a.id+'/record.json">Frozen selections and controls</a></p></article>'
  return out
 }).join('')
 return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'"><title>Vision specialists · '+esc(r.day)+'</title>'+
 '<style>body{margin:auto;padding:3vw;max-width:1050px;background:#eff4f8;color:#19354c;font:16px/1.5 system-ui}header,article,section{padding:22px;border-radius:12px;background:white;margin-bottom:18px;overflow-wrap:anywhere}header{color:#fff;background:#153954}h1,h2{margin:0 0 12px}a{color:#146295}dt,strong{color:#0a695b;font-weight:650}dd{margin:2px 0 9px}.scroll{overflow:auto}table{border-collapse:collapse;width:100%;white-space:nowrap}td,th{text-align:left;font-variant-numeric:tabular-nums;padding:9px 12px;border-bottom:1px solid #d7e0eb}th{background:#eef6fa}article:target{outline:2px solid #117961}</style>'+
 '<header>V1-I / '+esc(r.day)+' US close / Paper only<h1>Vision research specialists</h1>'+r.issued+' of '+r.total+' specialists issued · '+r.universe+' tickers · '+total+' selections including overlaps</header>'+
 '<section><h2>Research round</h2>'+summary+'<p>'+r.agents.map(a=>'<a href="#'+a.id+'">'+label(a.id)+'</a>').join(' · ')+'</p><p>V1-K compares each specialist with V1-I on the same date and universe. Each side selects up to 20 calls per category. Ties can reduce both counts. Paired lift uses complete, nonoverlapping windows. No specialist can trigger a live alert.</p>'+
 '<p>Lower Brier loss is better. Each CPU model trains on 4,096 windows from 2015–2023. Validation covers 2024–2025. The 2026 replay is diagnostic. Both use the parent’s samples. The parent has a larger training budget and selects winners on validation.</p></section>'+cards+'</html>'
}
module.exports={render}

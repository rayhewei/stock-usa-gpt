'use strict'
const {rule}=require('./feedback.cjs')
const {categoryLabel}=require('../categories.cjs')
const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')
const percent=v=>v==null?'Pending':(100*v).toFixed(1)+'%'
function html(r,organization=''){
 const issued=r.agents.filter(a=>a.current)
 const rows=r.groups.map(g=>'<tr><td>'+esc(categoryLabel(g.category))+'</td><td>'+g.ids.map(id=>'<a href="#'+id+'">V1-'+id+'</a>').join(', ')+'</td><td>'+g.rules.map(x=>esc(x.slice(2))).join('<br>')+'</td><td>'+g.count+'</td><td>'+esc(g.due)+'</td></tr>').join('')
 const cards=r.agents.map(a=>{
  const c=a.current,p=c?.proposal
  const summary='<article id="'+a.id+'"><h3>V1-'+a.id+' · '+esc(a.name)+'</h3>'
  if(!p)return summary+'<p>'+esc(a.error||a.status)+'</p></article>'
  const fields=[['Observation',p.observation],['Hypothesis',p.hypothesis],['Rejection criterion',p.falsifier],['Research note',p.lesson],['Question for V1-'+p.recipient,p.question]]
  const label=c.trial.diagnosticOnly?'Diagnostic · '+(c.trial.measurement??'unavailable'):c.trial.selected+' of '+c.trial.available+' selected · '+c.trial.missing+' missing features'
  const totals=a.history.map(h=>'<p class="sub">Category '+esc(categoryLabel(h.category))+' · '+h.rounds+' rounds · '+h.originsSettled+' dates with outcomes · '+h.hits+'/'+h.n+' hits · Precision '+percent(h.precision)+' · Full panel '+percent(h.baseline)+' · '+h.pending+' pending · '+h.missing+' missing outcomes</p>').join('')
  return summary+'<b>'+esc(rule({...p,category:categoryLabel(p.category)}))+'</b> · '+esc(label)+'<dl>'+fields.map(([k,v])=>'<dt>'+esc(k)+'</dt><dd>'+esc(v)+'</dd>').join('')+'</dl>'+totals+'<p><a href="memory/'+a.id+'.json">All rounds and incoming questions</a></p></article>'
 }).join('')
 return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'"><title>V1 research · '+r.day+'</title>'+
 '<style>body{margin:0 auto;padding:3vw;max-width:1050px;font:16px/1.5 system-ui;background:#f4f7fb;color:#122a40}header,article,section{background:white;padding:22px;border-radius:12px;margin:14px 0;border:1px solid #dce4ee}header{background:#103654;color:white}h1,h3{margin:0 0 12px}article:target{border-color:#098372}dt,b{font-weight:650;color:#04685f}dd{margin:3px 0 12px}a{color:#17598c}section{overflow:auto}table{border-collapse:collapse;width:100%;white-space:nowrap}th,td{text-align:left;padding:8px;border-bottom:1px solid #dce4ee}.sub{color:#425a73}</style>'+
 '<header>V1 &nbsp; / &nbsp; '+esc(r.model)+' &nbsp; / &nbsp; Paper research<h1>Research after the '+esc(r.day)+' US close</h1>'+issued.length+' of '+r.total+' roles completed · '+r.groups.length+' distinct selections · '+r.diagnostics+' diagnostic checks</header>'+
 '<section><h2>Experiments awaiting evaluation</h2><p>Each row groups identical selections. Groups may still overlap. Select an agent to read its rationale. No experiment can issue a live alert.</p><table><thead><tr><th>Category</th><th>Agent</th><th>Filter</th><th>Selected</th><th>Due after close</th></tr></thead><tbody>'+rows+'</tbody></table>'+
 '<p>Selection uses frozen J directions where available and equal votes elsewhere. Category X accepts either direction. Only the listed filters run. Any additional comparisons in a hypothesis are proposed work.</p></section>'+
 '<p><a href="scores.json">Results by rule, ticker and direction</a> · <a href="report.json">Full research report</a></p>'+
 organization+'<h2>Agent notebooks</h2><p>Precision includes settled observations only. Full panel is the unfiltered comparison on those origin dates. These descriptive rates combine successive experiments and can include overlapping windows. They cannot establish a reliable edge.</p>'+cards+'</html>'
}
module.exports={html}

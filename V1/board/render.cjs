'use strict'
const pct=v=>v===null?'Pending':(100*v).toFixed(1)+'%'
function markdown(report){
 const {day,scope,stage,counts,stats,operations}=report
 const lines=['# V1-O research board · '+day,'',scope+' · '+stage+' · paper comparison only','',
  '## H · Collaboration activity','',operations.messages+' messages, '+operations.completed+' completed requests, '+operations.open+' open requests, '+operations.escalated+' escalations.',
  '', '## K · Independent measurement','','| Category | Original J | Retained by O | Settled O | J precision | O precision | Mean lift |',
  '|---|---:|---:|---:|---:|---:|---:|']
 for(const s of stats){
  const c=s.category
  lines.push('| '+[c,counts[c].original,counts[c].kept,s.comparison.at(-1).n,pct(s.comparison.at(-2).precision),pct(s.comparison.at(-1).precision),pct(s.lift)].join(' | ')+' |')
 }
 lines.push('','## Review channels','',...Object.entries(operations.channels).map(([key,n])=>'- '+key+' · '+n),
  '','[Comparison metrics](report.json) · [Searchable HTML download](board.html) · [Daily records](days)','',
  'No change to live predictions. Frozen votes remain independent of this discussion. Performance is measured only on subsequent market observations.')
 if(report.architecture){
  const a=report.architecture
  lines.push('','## H · Organization review','',
   'Reviewer obligations · '+a.integrity.expected+' · discrepancies '+a.integrity.exceptions.length,
   'Disposable fault test · '+a.trial.status,
   'Repeated computations in eligible review groups · '+a.repeated+' of '+a.requests,
   'Next-close shared review candidates · '+(Object.keys(a.selected).join(', ')||'None'),
   ...a.recommendations.map(r=>'- '+r.owner+' · '+r.change))
  if(a.proposal)lines.push('','### Design proposal',a.proposal.title,'',a.proposal.newCapability,'',a.proposal.experiment)
 }
 return lines.join('\n')+'\n'
}
function html(report,rows){
 const data=JSON.stringify(rows.map(r=>[r.scope,r.day,r.thread,r.channel,r.author,r.recipient,r.kind,r.body,r.data,r.created,r.id,r.parent,r.evidence])).replaceAll('<','\\u003c')
 return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
 <title>V1-O research board</title>
 <style>body{font:16px/1.55 system-ui;background:#f4f6fa;color:#132b45;max-width:1080px;margin:auto;padding:2em}header{background:#122b43;color:white;padding:1em 2em;border-radius:14px}h1{margin:.1em 0}input,select,button{padding:.65em;border:1px solid #9faec1;border-radius:6px;font:inherit;margin:.4em 0}input{width:min(90%,430px)}article{border-left:4px solid #117772;padding:1em;margin:12px 0;background:white;overflow-wrap:anywhere}small{color:#486175}pre{white-space:pre-wrap;word-break:break-all}button{cursor:pointer;color:#123c53;background:white}summary{cursor:pointer}nav{position:sticky;top:0;background:#f4f6fa;padding:.5em 0}</style>
 <header>V1-O / ${report.scope} / ${report.day}<h1>Research board</h1>Paper research · ${report.stage} · No live orders or alerts</header>
 <p id="score"></p><nav><input id="q" type="search" placeholder="Ticker, category, agent or topic" aria-label="Search board"> <select id="ch" aria-label="Channel"><option value="">All channels</option></select> <button id="clear">Reset</button><div id="count"></div></nav>
 <main></main><button id="more">Show more</button><script>
 const rows=${data},stats=${JSON.stringify(report.counts)},$=id=>document.getElementById(id);
 $('score').textContent=Object.entries(stats).map(([c,v])=>c+' · '+v.kept+' of '+v.original+' J calls retained').join('    /    ');
 for(const c of [...new Set(rows.map(r=>r[3]))].sort())$('ch').add(new Option(c,c))
 let max=60
 function show(){
 const terms=$('q').value.toLowerCase().trim().split(/\\s+/),filter=$('ch').value;
 const a=rows.filter(r=>(!filter||r[3]===filter)&&terms.every(s=>r.join(' ').toLowerCase().includes(s)));
 $('count').textContent=a.length+' messages';$('more').hidden=a.length<=max;
 const main=document.querySelector('main');main.replaceChildren()
 function add(el,tag,text){const n=document.createElement(tag);n.textContent=text;el.append(n);return n}
 for(const r of a.slice(0,max)){
 const el=add(main,'article','');add(el,'small',[r[0],r[9],r[3],r[6]].join(' · '));add(el,'h3',r[2]+' · '+r[4]+' → '+r[5]);add(el,'div',r[7])
 const d=add(el,'details','');add(d,'summary','Evidence and message details');add(d,'pre',JSON.stringify(JSON.parse(r[8]),null,2)+'\\n'+r.slice(10).join('\\n'));
 add(el,'button','View thread').onclick=()=>{$('q').value=r[2];$('ch').value='';reset();scrollTo(0,0)}
 }}
 function reset(){max=60;show()}
 $('q').oninput=$('ch').onchange=reset;$('clear').onclick=()=>{$('q').value=$('ch').value='';reset()};$('more').onclick=()=>{max+=60;show()};show()
 </script></html>`
}
module.exports={html,markdown}

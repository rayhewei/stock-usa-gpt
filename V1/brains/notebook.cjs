'use strict'
// Render only escaped text. Never insert the model's output into a script.
const digest=require('node:crypto').createHash
const escape=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')
const js=`
const byId=id=>document.getElementById(id)
const entries=Array.from(document.querySelectorAll('article'))
function filter(){
 const terms=byId('text').value.trim().toLowerCase().split(/ +/)
 let n=0
 for(const e of entries){
  const yes=(!byId('state').value||e.dataset.state===byId('state').value)&&terms.every(t=>e.textContent.toLowerCase().includes(t))
  e.hidden=!yes
  if(yes)n++
 }
 byId('shown').textContent=n+' of '+entries.length+' records'
}
byId('text').addEventListener('input',filter)
byId('state').addEventListener('change',filter)
filter()
`
function notebook(db){
 const hash=digest('sha256').update(js).digest('base64')
 const all=[...db.entries.slice().reverse().map(e=>({
  title:e.day+' · V1-'+e.role+' · '+e.method,state:e.state,
  details:[e.hypothesis,'Rejection criterion · '+e.rejection,'Research note · '+e.lesson,
   'Settled selections · '+e.score.hits+'/'+e.score.n+' hit · Full panel '+e.score.controlHits+'/'+e.score.controlN+' hit · Pending '+e.score.pending+' · Missing '+e.score.missing]
 })),...db.tasks.slice().reverse().map(q=>({
  title:q.created+' · V1-'+q.from+' → V1-'+q.owner+' · Due '+q.due,state:q.status,
  details:[q.question,...q.replies.map(r=>r.day+' · '+r.answer),...(q.escalation?['Escalated to V1-'+q.escalation]:[])]
 }))]
 const options=[...new Set(all.map(r=>r.state))].sort().map(s=>'<option>'+escape(s)+'</option>').join('')
 const body=all.map(r=>'<article data-state="'+escape(r.state)+'"><b>'+escape(r.title)+'</b> <mark>'+escape(r.state)+'</mark>'+r.details.map(t=>'<p>'+escape(t)+'</p>').join('')+'</article>').join('')
 return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; script-src \'sha256-'+hash+'\'">'+
  '<title>V1-O · Research memory</title><style>body{font:16px/1.5 system-ui;max-width:960px;margin:auto;padding:20px;color:#12344a;background:#f2f6fa}article{background:white;padding:20px;border-radius:10px;margin:16px 0;overflow-wrap:anywhere}mark{background:#d4f7ed;color:#075446;padding:3px 6px}p{margin:8px 0}input,select{padding:9px;font:inherit;max-width:100%;box-sizing:border-box}nav{background:#f2f6fa;padding:12px 0;display:flex;align-items:center;gap:9px;flex-wrap:wrap;position:sticky;top:0}</style>'+
  '<a href="report.html">Research report</a><h1>V1-O · Research memory</h1><p>Evidence through '+escape(db.day)+'. Comparisons with the full panel describe individual tests. They do not establish a repeatable advantage.</p>'+
  '<nav><input id="text" type="search" aria-label="Search history" placeholder="Agent, test, date or idea"><select id="state" aria-label="Outcome or request status"><option value="">All outcomes and questions</option>'+options+'</select><span id="shown" aria-live="polite"></span></nav>'+
  body+'<script>'+js+'</script></html>'
}
module.exports={notebook}

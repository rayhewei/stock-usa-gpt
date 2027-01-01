'use strict'
const {categoryLabel}=require('../categories.cjs')
const esc=value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')
function table(labels,rows){
 const head=labels.map(k=>'<th>'+esc(k)+'</th>').join('')
 const body=rows.map(row=>'<tr>'+row.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')
 return '<table><thead><tr>'+head+'</tr></thead><tbody>'+body+'</tbody></table>'
}
function view(report,plan,review,k,memory,quality){
 const q=report.quality,t=memory.summary
 const percent=n=>n==null?'Pending':(100*n).toFixed(1)+'%'
 const taskRows=memory.tasks.filter(x=>!x.closed).map(x=>[x.created,x.from+' → '+x.owner,x.due,x.status,x.escalation||'—',x.question])
 const counts=Object.entries(q?.rejectionReasons||{}).map(([reason,n])=>[reason,n,quality.actions[reason]||'Check frozen source'])
 const qualityBlock=!q?'': '<section><h2>V1-P · Data quality</h2><p>'+q.reconciledSources+' of '+q.expectedSources+' sources reconciled · '+q.accepted+' accepted · '+q.collapsed+' duplicates · '+q.rejected+' rejected</p>'+
  table(['Reason','Rows','Review'],counts)+
  '<p>'+q.missingTickers+' uncovered tickers · '+q.unexplainedRejected+' unexplained rejections · '+(q.quoteReviews??'Unknown')+' quotes needing verification</p><a href="quality.json">Source verification and ticker details</a></section>'
 const order=Object.entries(plan.assignments).sort(([a],[b])=>a.localeCompare(b))
 const planBlock='<section><h2>V1-Q · Assignments for '+esc(plan.day)+'</h2><p>Priority category '+esc(categoryLabel(plan.priority))+' · One incoming question per role if all sessions complete. P and Q perform diagnostic checks.</p>'+
  '<details><summary>See all assignments</summary>'+table(['Agent','Experiment','Category','Question to'],order.map(([id,v])=>[id,v.experiment,categoryLabel(v.category)||'Agent chooses',v.recipient]))+'</details><p><a href="strategy.json">Allocation details</a></p></section>'
 const critiqueBlock='<section><h2>V1-R · Scientific review</h2><p>'+review.duplicateGroups+' groups of identical selections among the original roles. Flags require investigation. They do not establish a forecasting error.</p>'+
  table(['Role','Selected','Same selection','Review flags'],review.docket.map(d=>[d.id,d.selected,d.peer.join(', ')||'—',d.flags.join(', ')||'—']))+
  '<p><a href="#R">Competing hypothesis</a> · <a href="critique.json">Review records</a></p></section>'
 const evidenceBlock='<section><h2>V1-K · Incremental contribution</h2><p>Each source comparison removes one vote at a time and recomputes J on the same panel. Other votes and earlier training remain fixed. A changed decision can help or hurt.</p>'+
  '<details><summary>Source comparisons · '+k.sources.length+'</summary>'+table(['Policy','Source','Category','Added','Removed','Flipped','Matched settled','Wins gained','Wins missed'],k.sources.map(x=>[x.policy.slice(0,8),x.id,categoryLabel(x.category),x.added,x.removed,x.flipped,x.matchedN,x.gainedWins,x.missedWins]))+'</details>'+
  '<details><summary>Paper role comparisons · '+k.roles.length+'</summary>'+table(['Policy','Agent','Category','Selections','Unique','Settled','Precision','Panel precision','Missed wins'],k.roles.map(x=>[x.policy.slice(0,8),x.id,categoryLabel(x.category),x.selected,x.unique,x.n,percent(x.precision),percent(x.baselinePrecision),x.missedWins]))+'</details>'+
  '<p>'+k.skipped.length+' skipped replays · <a href="contribution.json">All comparison statistics</a></p></section>'
 const knowledgeBlock='<section><h2>V1-O · Research memory</h2><p>'+t.answered+' answered · '+t.open+' open · '+t.deferred+' deferred · '+t.overdue+' overdue</p><details><summary>Unresolved questions</summary>'+
  table(['From close','Route','Due','Status','Escalation','Question'],taskRows)+'</details><p><a href="knowledge.html">Search research history and questions</a> · <a href="knowledge.json">Full records</a></p></section>'
 return qualityBlock+planBlock+critiqueBlock+evidenceBlock+knowledgeBlock
}
module.exports={view}

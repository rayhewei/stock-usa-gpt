'use strict'
const fs=require('node:fs'),path=require('node:path')
const {work,save,read}=require('./io.cjs')
const {digest}=require('../organization/validation.cjs')
const {monitorCategories,categoryLabel}=require('../categories.cjs')
const {next}=require('../calendar.cjs')
const {Board}=require('../board/store.cjs')

function delta(current,previous){
 if(!previous||next(previous.day)!==current.day)return null
 const common=new Set(previous.roster),eligible=new Set(current.roster.filter(s=>common.has(s)))
 const change={}
 for(const c of monitorCategories){
  if(!current.groups[c]||!previous.groups[c])continue
  change[c]={}
  for(const k of ['five','validated']){
   if(!current.ready[k]||!previous.ready[k])continue
   const a=new Set(previous.groups[c][k].filter(s=>eligible.has(s)))
   const b=new Set(current.groups[c][k].filter(s=>eligible.has(s)))
   change[c][k]={added:[...b].filter(s=>!a.has(s)),lost:[...a].filter(s=>!b.has(s))}
  }
 }
 return {from:previous.day,common:eligible.size,change}
}
function snapshot(report,roster,groups){
 const dir=path.join(work,'sessions')
 fs.mkdirSync(dir,{recursive:true})
 const days=fs.readdirSync(dir).filter(f=>/^20\d\d-\d\d-\d\d\.json\.gz$/.test(f)&&f.slice(0,10)<report.day).sort()
 const previous=days.length?read(path.join(dir,days.at(-1))):null
 const today={day:report.day,roster,groups,ready:{five:report.completeHistory,validated:report.completeForward},
  counts:report.counts,delivery:report.delivery,study:report.experiments,investigations:report.investigations,
  inputs:report.organization,liveEnabled:false}
 save(path.join(dir,report.day+'.json.gz'),today)
 return delta(today,previous)
}
function post(report,focus){
 const board=new Board(path.join(work,'../../board/work/board.sqlite'),'local',report.day)
 const send=(role,channel,subject,data)=>{
  board.send('director/'+report.day+'/'+role,channel,'T',role,'finding',subject,data,'',digest(data))
 }
 try{board.transaction(()=>{
  send('Q','resources','V1-T research priorities',{categories:report.plan.history,counts:report.counts})
  send('K','competition','Independently evaluate retained calls and missed winners',report.experiments||{})
  send('H','supervision','Current input coverage and ownership',{organization:report.organization,investigations:report.investigations})
  send('L','failures','Review confirmed deliveries first',report.delivery)
  send('S8','memory','Specialist corrections on separately frozen model histories',report.experiments?.feedback||{})
  for(const [owner,items] of Object.entries(focus||{})){
   if(items.length)send(owner,'failures','Investigate these cases within the assigned V1-L task',items)
  }
 })}finally{board.close()}
}
function render(r){
 const h=r.counts,d=r.delivery,x=r.experiments,m=r.ml,f=r.investigations
 const categories=monitorCategories.filter(c=>h[c])
 const lines=['# V1-T research director · '+r.day,'',
  'Paper research only. One method strictly above 90% qualifies a ticker for that evidence set. Counts are distinct within each category. New research requires listed options, a close above $3 and volume above 100,000 shares in the latest US session.','',
  '## 1. Historical discovery','',
  '| Category | Above 90% | At least 5 completed | Additional from T with 5+ |',
  '|---|---:|---:|---:|',...categories.map(c=>'| '+[categoryLabel(c),h[c].historical,h[c].five,r.completeHistory?h[c].additional:'—'].join(' | ')+' |'),'',
  'Across these categories, '+r.distinctFive+' distinct tickers have at least five completed predictions.'+
  (r.completeHistory?' V1-T adds '+r.newDistinctFive+' tickers absent from the other sources at that threshold.':' Some historical feeds are unavailable.'),'',
  'Sources include the scanner, V1-S and V1-T when current. Additional means absent from both the scanner and S in that category at the same sample threshold. This search selects on past outcomes. Its results can reflect chance, small samples and multiple testing.','','[Historical methods](historical.csv) · [At least five](historical-five.csv) · [Additional V1-T records](additional.csv)','',
  '## 2. Prospective evidence','',
  '| Category | Above 90% on completed forecasts | Confirmed forward validation | Local or mirrored Level 2 approvals |',
  '|---|---:|---:|---:|',...categories.map(c=>'| '+[categoryLabel(c),h[c].prospective,h[c].validated,h[c].approved].join(' | ')+' |'),'',
  'Each source retains its own denominators. Only existing monitor and ensemble evidence gates can establish validation. Approvals and delivered messages are separate. Missing feeds limit coverage.','',
  '[Prospective methods](prospective.csv) · [Independent comparisons](evaluation.json.gz) · [T experiments](experiments.json.gz)','',
  '## 3. Delivered Slack signals','', 'Receipt coverage is '+d.coverage+'. Each delivered line counts once, including lines with several methods. Missing receipts give no evidence of delivery or non-delivery.','',
  '| Level | Observed lines | Hits | Completed | Pending | Missing prices | Accuracy |','|---|---:|---:|---:|---:|---:|---:|']
 for(const level of [1,2]){
  const v=d.levels[level]
  lines.push('| '+[level,v.delivered,v.hits,v.completed,v.pending,v.missing,v.completed?(100*v.accuracy).toFixed(2)+'%':'—'].join(' | ')+' |')
 }
 lines.push('','## Research operations','',
  '- '+r.roster.above+' eligible tickers out of '+r.roster.total+'. '+r.roster.missing+' missing closes.',
  '- V1-J '+r.organization.stage+' with '+r.organization.aligned+' of 8 current inputs.',
  '- V1-Q design priority by historical coverage gap is '+r.plan.history.map(categoryLabel).join(', ')+'.')
 if(r.discovered)lines.push('- V1-T checked '+r.discovered.events+' historical events and '+r.discovered.tested+' nonempty filter records.')
 if(m)lines.push('- V1-S produced '+m.distinct+' distinct opportunities. '+m.standalone+' had no matching frozen scanner call. '+m.completed+' model calls completed. '+m.agreementCalls+' agreement forecasts are on record.')
 if(x)lines.push('- This close has '+x.discovery.controls+' scanner controls and '+x.feedback.controls+' model controls for specialist feedback. '+x.completed+' controls across all dates have matured. '+x.eligible+' tests meet the independent review criteria.')
 if(f)lines.push('- '+f.openBatches+' mandatory investigations remain open. '+f.overdue+' are overdue. '+f.linkedToTrial+' of '+f.activeNonReplay+' active non-replay cases have a linked later experiment. '+f.withMeasuredEvidence+' have completed controls.')
 lines.push('','[Case histories](investigations.json.gz) · [Detailed status and changes since the prior close](report.json)','',
  'Changes compare common eligible rosters on consecutive closes when the relevant feeds are available. Only later, matched controls can establish improvement. No automatic promotion is enabled.')
 if(r.issues.length)lines.push('','## Evidence gaps','',...r.issues.map(x=>'- '+x))
 return lines.join('\n')+'\n'
}
module.exports={render,delta,snapshot,post}

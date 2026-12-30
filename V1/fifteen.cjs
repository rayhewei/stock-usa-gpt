'use strict'
// Read-only bridge for a close that was already frozen before C and D
// existed. The regular scanner owns both categories from the next close.
const path=require('node:path'),fs=require('node:fs')
const assert=require('node:assert/strict')
const {next}=require('./calendar.cjs')
const {above90}=require('./qualification.cjs')
const {firstMove}=require('./direction.cjs')
const extra=['C15','D']
function withStudy(panel,root=__dirname){
 const file=path.join(root,'supervisor/private/fifteen/latest.json')
 if(!Array.isArray(panel?.snapshot)||panel.snapshot.some(r=>extra.includes(r.category))||!fs.existsSync(file))return panel
 const study=JSON.parse(fs.readFileSync(file,'utf8'))
 if(study.day!==panel.day||study.researchOnly!==true)return panel
 const closes=new Map(panel.snapshot.map(r=>[r.symbol,r.close]))
 const seen=new Set(),due=next(panel.day,15)
 const valid=r=>extra.includes(r.category)&&r.day===panel.day&&r.through===due&&r.close>9&&closes.get(r.symbol)===r.close
 for(const r of study.snapshot){
  const key=r.symbol+'/'+r.category
  assert(valid(r)&&!seen.has(key),'Mismatched 15-day study')
  seen.add(key)
 }
 assert(study.scanned===closes.size&&seen.size===2*closes.size&&study.summary.length===2&&
  extra.every(c=>study.summary.some(r=>r.category===c)),'Incomplete 15-day study')
 for(const r of study.watch){
  assert(valid(r)&&above90(r.wins,r.n)&&['bull','bear'].includes(r.direction))
  if(r.category==='D')firstMove(r)
 }
 // No historic close acquires a retrospective forecast or a live alert.
 return {...panel,supplemental:true,summary:[...(panel.summary||[]),...study.summary.map(r=>({...r,alerts:0}))],
  snapshot:[...panel.snapshot,...study.snapshot.map(r=>({...r,forecast:'abstain',signals:''}))],
  watch:[...panel.watch,...study.watch.map(r=>({...r,active:false}))]}
}
module.exports={withStudy}

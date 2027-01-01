'use strict'
const {categories,spec}=require('../categories.cjs')
const {next}=require('../calendar.cjs')
const {eligible}=require('../universe.cjs')
function dueOn(anchor,day,h){
 let d=anchor
 while(d<day)d=next(d,h)
 return d===day
}
function freeze(state,raw,seed,now,clock){
 const {day,issuedAt,rows}=raw
 if(state.dates[day]||!clock(day,issuedAt,now)||!clock(day,now.toISOString(),now))return
 const anchor=state.anchor||day
 if(day<anchor)throw Error('Backdated calendar control')
 const due=categories.filter(c=>dueOn(anchor,day,spec(c).h))
 if(!due.length)return
 const added=[],seen=new Set()
 for(const [symbol,base] of rows){
  if(seen.has(symbol)||!Number.isFinite(base)||base<=0)throw Error('Invalid control row')
  if(!eligible(base))continue
  seen.add(symbol)
  for(const category of due)for(const direction of category==='C'?[0]:[1,-1]){
   added.push({symbol,base,category,direction,origin:day,due:next(day,spec(category).h),status:'pending'})
  }
 }
 state.anchor=anchor
 state.dates[day]={seed,recorded:now.toISOString(),signature:raw.signature,symbols:seen.size}
 state.entries.push(...added)
}
function compare(calendar,entries){
 const id=e=>[e.symbol,e.category,e.category==='C'?0:e.direction].join('/')
 const by=new Map(),groups=new Map()
 for(const e of calendar.entries){
  if(!by.has(id(e)))by.set(id(e),[])
  by.get(id(e)).push(e)
 }
 for(const e of entries){
  if(e.origin<calendar.anchor)continue
  const k=e.category+'/'+e.id
  if(!groups.has(k))groups.set(k,[])
  groups.get(k).push(e)
 }
 const tally=a=>({wins:a.filter(e=>e.status==='win').length,n:a.filter(e=>['win','loss'].includes(e.status)).length,
   pending:a.filter(e=>e.status==='pending').length,missing:a.filter(e=>e.status==='missing').length})
 return [...groups].map(([series,rows])=>{
  const baseline=by.get(id(rows[0]))||[]
  const days=new Set(baseline.map(e=>e.origin))
  const model=tally(rows),control=tally(baseline)
  return {series,model,control,sharedDates:rows.filter(e=>days.has(e.origin)).length,
    descriptiveChangePP:model.n&&control.n&&!model.missing&&!control.missing?100*(model.wins/model.n-control.wins/control.n):null}
 })
}
module.exports={freeze,compare,dueOn}

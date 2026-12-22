'use strict'
const {next,session}=require('./calendar.cjs')
const {spec}=require('./categories.cjs')
const validPrice=x=>Number.isFinite(x)&&x>0
function position(rows,date){
 if(!Array.isArray(rows))return -1
 let lo=0,hi=rows.length
 while(lo<hi){
  const i=(lo+hi)>>>1
  if(rows[i]?.date<date)lo=i+1
  else hi=i
 }
 return rows[lo]?.date===date&&rows[lo+1]?.date!==date?lo:-1
}
function originClose(rows,origin){
 const close=rows?.[position(rows,origin)]?.close
 return validPrice(close)?close:undefined
}
// Input bars come from the chronologically validated shared price reader.
function windowFor(rows,origin,base,category,due){
 const {h}=spec(category)
 const missing=(date,reason)=>({missingDate:date,missingReason:reason})
 if(!session(origin)||!validPrice(base))return missing(origin,'invalid_origin')
 const i=position(rows,origin)
 if(i<0||!validPrice(rows[i].close))return missing(origin,'missing_origin')
 if(Math.abs(rows[i].close/base-1)>.001+1e-10)return missing(origin,'revised_close')
 let date=origin
 for(let k=1;k<=h;k++){
  date=next(date)
  const r=rows[i+k]
  if(r?.date!==date||rows[i+k+1]?.date===date)return missing(date,'missing_or_duplicate_session')
  if(!validPrice(r.low)||!validPrice(r.high)||r.high<r.low)return missing(date,'invalid_range')
 }
 if(date!==due)return missing(date,'incorrect_expiry')
 return {bars:rows.slice(i+1,i+h+1)}
}
module.exports={originClose,windowFor}

'use strict'
// Display-only pre-level signals. The private snapshot contains sanitized
// lines confirmed in Slack and matched to V1/history by date and price.
// For December 18, the method and counts came from the unique matching
// archive entry. This file never writes a forecast or a receipt.
const fs=require('node:fs'),path=require('node:path')
const {latest,next,session}=require('../calendar.cjs')
const {targets,spec}=require('../categories.cjs')
const {eligibleAtIssue}=require('../universe.cjs')
const {measure}=require('../learning/cases.cjs')
const {prices}=require('../learning/scanner.cjs')
const file=path.join(__dirname,'work','legacy.json')
function read(){
 return fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):[]
}
function days(){
 return [...new Set(read().map(r=>r.origin))].sort()
}
function legacy(day,{asOf=latest(),load=prices,records=read()}={}){
 if(day>asOf||!/^2026-12-1[5-8]$/.test(day)||!session(day))return []
 const result=[],seen=new Set()
 for(const r of records){
  const {origin,ticker,category,direction,due,close,method,hits,completed,target}=r
  if(origin!==day||!eligibleAtIssue(close,origin)||!['A','B'].includes(category)||!['bull','bear'].includes(direction)||
   !/^[A-Z]+(?:[.-][A-Z]+)*$/.test(ticker)||!/^\w+$/.test(method)||
   !Number.isSafeInteger(hits)||!Number.isSafeInteger(completed)||completed<=0||hits<0||hits>completed)continue
  const bull=direction==='bull',barriers=targets(close,category)
  if(due!==next(day,spec(category).h)||target!==(bull?barriers.bullAbove:barriers.bearBelow))continue
  const key=[ticker,category,direction,method].join('/')
  if(seen.has(key))continue
  seen.add(key)
  let status='pending'
  if(due<=asOf){
   let bars
   try{bars=load(ticker,due)}catch{bars=null}
   const outcome=measure({origin,category,base:close,due,direction:bull?1:-1},bars)
   status=outcome.missing?'missing':outcome.hit?'win':'loss'
  }
  result.push({ticker,category,direction,level:0,origin,due,close,upper:bull?target:null,lower:bull?null:target,
   approved:null,delivered:true,status,source:'Legacy Slack',methods:[{method,hits,completed,direction}]})
 }
 return result
}
module.exports={legacy,days}

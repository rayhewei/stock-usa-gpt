'use strict'
const {bars}=require('../scan.cjs')
const {passesScreen,universe}=require('../universe.cjs')

// Keep the entire history of each currently eligible option underlying.
function researchInputs(day,minHistory,screen=universe(day),read=bars){
 const {symbols,requested,missing}=screen
 const data=new Map(),errors=Object.fromEntries(missing.map(s=>[s,'Missing current close']))
 for(const symbol of symbols){
  try{
   const rows=read(symbol,day)
   const last=rows.at(-1)
   if(last?.date!==day||!passesScreen(last.close,last.volume)||
      screen.closes&&screen.closes.get(symbol)!==last.close||
      screen.volumes&&screen.volumes.get(symbol)!==last.volume)throw Error('Ineligible or revised current bar')
   if(rows.length<minHistory)throw Error('Insufficient history')
   data.set(symbol,rows)
  }catch(e){errors[symbol]=e.message}
 }
 if(!data.size||data.size<requested*.9)throw Error('Insufficient current coverage '+data.size+'/'+requested)
 return {data,requested,errors,excluded:Object.keys(errors)}
}

// An issued prediction still needs an outcome if its stock subsequently drops.
// Keep those extra bars separate from the research and training inputs.
function settlementRows(entries,day,data,read=bars){
 const rows=new Map(data),needed=new Set()
 for(const e of entries||[]){
  if(e.due<=day&&e.status!=='win'&&e.status!=='loss'&&!rows.has(e.symbol))needed.add(e.symbol)
 }
 for(const s of needed){
  try{rows.set(s,read(s,day))}catch{} // The ledger records unavailable windows as missing.
 }
 return rows
}
module.exports={researchInputs,settlementRows}

'use strict'

// See ticker-policy.txt. Compare completed counts before rounding for display.
function above90(wins,n){
 return Number.isSafeInteger(n)&&n>0&&Number.isSafeInteger(wins)&&wins<=n&&wins*10>n*9
}

// A qualifying record is sufficient. Never pool sides, methods or symbols.
function historicalTickers(watch){
 const groups=new Map()
 for(const r of watch){
  if(!above90(r.wins,r.n))continue
  const key=r.symbol+'/'+r.category
  if(!groups.has(key))groups.set(key,{symbol:r.symbol,category:r.category,records:[]})
  groups.get(key).records.push(r)
 }
 return [...groups.values()].map(({symbol,category,records})=>{
  const methods=new Set(records.map(r=>r.method)).size
  const atLeastFive=records.some(r=>r.n>=5)
  return {symbol,category,methods,atLeastFive,records}
 }).sort((a,b)=>a.category.localeCompare(b.category)||a.symbol.localeCompare(b.symbol))
}
module.exports={above90,historicalTickers}

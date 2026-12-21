'use strict'
const fs=require('node:fs')
module.exports=function budget(id,day){
 const normal=id==='A'?96:48
 try{
  const state=JSON.parse(fs.readFileSync(process.env.V1_H_STATE,'utf8'))
  if(state.day===day&&Date.now()-Date.parse(state.checked)<8*3600000){
   const n=state.budgets[id]
   if(Number.isInteger(n)&&n>=normal*.75&&n<=normal*1.25)return n
  }
 }catch{}
 return normal
}

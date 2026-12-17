const fs=require('node:fs')
const {validate,simulate,idOf}=require('./sandbox.cjs')
const p=JSON.parse(fs.readFileSync(__dirname+'/private/draft.json','utf8').replace(/^\uFEFF/,''))
validate(p)
const rows=Array.from({length:4},(_,k)=>{
 const xs=[]
 for(let i=0;i<200;i++){
  const c=10+Math.sin(i*(k+1)/7)*2
  xs.push(c,c*1.06,c*.94,c,k?10000:0)
 }
 return Float64Array.from(xs)
})
simulate(p,rows,3500).then(()=>{
 console.log(idOf(p))
}).catch(e=>{console.error(e.message.slice(0,600));process.exitCode=1})
